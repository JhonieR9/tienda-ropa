from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from typing import Optional
import io, qrcode

from reportlab.pdfgen import canvas
from reportlab.lib.units import mm
from reportlab.lib.colors import HexColor, white, black
from reportlab.lib.utils import ImageReader
from PIL import Image as PILImage

from ..database import get_db
from ..models import Producto, Variante
from ..auth import get_usuario_actual

router = APIRouter(prefix="/etiquetas", tags=["etiquetas"])

# ═══════════════════════════════════════════════════════════════
# DIMENSIONES — 60 × 40 mm por etiqueta
# Se imprimen 3 columnas × 7 filas en una hoja A4
# ═══════════════════════════════════════════════════════════════
W_MM, H_MM = 60, 40
W_PT  = W_MM * mm
H_PT  = H_MM * mm
COLS  = 3
ROWS  = 7
A4_W  = 210 * mm
A4_H  = 297 * mm
GAP_X = 4 * mm
GAP_Y = 4 * mm
MARGIN_X   = (A4_W - COLS * W_PT - (COLS - 1) * GAP_X) / 2
MARGIN_TOP = 15 * mm

# ═══════════════════════════════════════════════════════════════
# PALETA
# ═══════════════════════════════════════════════════════════════
NAVY   = HexColor("#0f172a")   # fondo encabezado
BLUE   = HexColor("#2563eb")   # precio / acento
GRAY   = HexColor("#64748b")   # etiquetas pequeñas
LIGHT  = HexColor("#f8fafc")   # fondo cuerpo
BORDER = HexColor("#e2e8f0")   # borde exterior
WHITE  = white


# ═══════════════════════════════════════════════════════════════
# HELPERS
# ═══════════════════════════════════════════════════════════════
def qr_image(texto: str) -> PILImage.Image:
    qr = qrcode.QRCode(
        version=1,
        error_correction=qrcode.constants.ERROR_CORRECT_M,
        box_size=12,
        border=1,
    )
    qr.add_data(texto)
    qr.make(fit=True)
    return qr.make_image(fill_color="black", back_color="white").get_image()


def fit_text(c_obj, texto: str, font: str, size_max: float,
             size_min: float, max_w: float) -> tuple:
    """Reduce el tamaño de fuente hasta que el texto quepa en max_w."""
    sz = size_max
    while sz >= size_min:
        if c_obj.stringWidth(texto, font, sz) <= max_w:
            return texto, sz
        sz -= 0.5
    # si aún no cabe, truncar
    while texto and c_obj.stringWidth(texto + "…", font, size_min) > max_w:
        texto = texto[:-1]
    return texto + "…", size_min


def wrap(c_obj, texto: str, font: str, size: float, max_w: float) -> list:
    words, lines, cur = texto.split(), [], ""
    for w in words:
        test = (cur + " " + w).strip()
        if c_obj.stringWidth(test, font, size) <= max_w:
            cur = test
        else:
            if cur:
                lines.append(cur)
            cur = w
    if cur:
        lines.append(cur)
    return lines


def precio_fmt(precio: float) -> str:
    return "$ {:,.0f}".format(precio).replace(",", ".")


# ═══════════════════════════════════════════════════════════════
# DIBUJADO DE ETIQUETA
# ═══════════════════════════════════════════════════════════════
def dibujar_etiqueta(c: canvas.Canvas, x: float, y: float,
                     nombre: str, talla: str, precio: float,
                     codigo_corto: str, tienda: str = "Tienda"):
    """
    ┌──────────────────────────────────────────────┐  ← 60 mm
    │  TIENDA                             [logo]   │  5 mm  encabezado azul oscuro
    ├──────────────────────────────────────────────┤
    │                                              │
    │  Jean Nacional          ┌──────────────────┐ │
    │  Blanco Clásico         │                  │ │
    │                         │   QR CODE 26×26  │ │
    │  Talla  32              │                  │ │
    │  $ 110.000              └──────────────────┘ │
    │  ╔══════╗                                    │
    │  ║ 1042 ║   ← código destacado               │
    │  ╚══════╝                                    │
    └──────────────────────────────────────────────┘
    """
    PAD = 2.8 * mm
    R   = 2.5 * mm   # radio esquinas

    # ── Fondo general ────────────────────────────────────────────
    c.setFillColor(LIGHT)
    c.setStrokeColor(BORDER)
    c.setLineWidth(0.5)
    c.roundRect(x, y, W_PT, H_PT, R, fill=1, stroke=1)

    # ── Encabezado oscuro ────────────────────────────────────────
    HDR = 7 * mm
    c.setFillColor(NAVY)
    c.roundRect(x, y + H_PT - HDR, W_PT, HDR, R, fill=1, stroke=0)
    c.rect(x, y + H_PT - HDR, W_PT, HDR / 2, fill=1, stroke=0)  # cuadrar abajo

    # nombre tienda
    c.setFillColor(WHITE)
    c.setFont("Helvetica-Bold", 6.5)
    c.drawString(x + PAD, y + H_PT - HDR + 2.2 * mm, tienda.upper())

    # ── QR (esquina derecha del cuerpo) ──────────────────────────
    QR_S = H_PT - HDR - 2 * PAD          # cabe justo en el alto del cuerpo
    QR_X = x + W_PT - PAD - QR_S
    QR_Y = y + PAD

    img = qr_image(codigo_corto)
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    c.drawImage(ImageReader(buf), QR_X, QR_Y,
                width=QR_S, height=QR_S, mask="auto")

    # borde sutil alrededor del QR
    c.setStrokeColor(BORDER)
    c.setLineWidth(0.3)
    c.rect(QR_X, QR_Y, QR_S, QR_S, fill=0, stroke=1)

    # ── Texto (lado izquierdo) ───────────────────────────────────
    TXT_X = x + PAD
    TXT_W = QR_X - TXT_X - PAD           # ancho disponible antes del QR
    TY    = y + H_PT - HDR - PAD - 1*mm  # empezar justo debajo del header

    # Nombre — hasta 3 líneas, font 7.5
    nombre_lines = wrap(c, nombre, "Helvetica-Bold", 7.5, TXT_W)[:3]
    c.setFillColor(NAVY)
    for ln in nombre_lines:
        c.setFont("Helvetica-Bold", 7.5)
        c.drawString(TXT_X, TY, ln)
        TY -= 8

    TY -= 2  # pequeño espacio

    # Talla
    c.setFillColor(GRAY)
    c.setFont("Helvetica", 5.5)
    c.drawString(TXT_X, TY, "TALLA")
    c.setFillColor(NAVY)
    c.setFont("Helvetica-Bold", 10)
    talla_txt, talla_sz = fit_text(c, str(talla), "Helvetica-Bold", 10, 7, TXT_W - 14*mm)
    c.setFont("Helvetica-Bold", talla_sz)
    c.drawString(TXT_X + 14 * mm, TY, talla_txt)
    TY -= 9

    # Precio
    c.setFillColor(GRAY)
    c.setFont("Helvetica", 5.5)
    c.drawString(TXT_X, TY, "PRECIO")
    p_str, p_sz = fit_text(c, precio_fmt(precio), "Helvetica-Bold", 9, 6.5, TXT_W)
    c.setFillColor(BLUE)
    c.setFont("Helvetica-Bold", p_sz)
    c.drawString(TXT_X, TY - 7, p_str)
    TY -= 18

    # Código corto — caja resaltada
    BOX_H = 7.5 * mm
    BOX_W = TXT_W
    BOX_Y = y + PAD
    c.setFillColor(NAVY)
    c.roundRect(TXT_X, BOX_Y, BOX_W, BOX_H, 1.5 * mm, fill=1, stroke=0)
    c.setFillColor(WHITE)
    c.setFont("Helvetica-Bold", 9)
    c.drawCentredString(TXT_X + BOX_W / 2, BOX_Y + 2.3 * mm, f"# {codigo_corto}")

    # ── Líneas de corte punteadas ────────────────────────────────
    c.setStrokeColor(HexColor("#94a3b8"))
    c.setLineWidth(0.25)
    c.setDash([1.5, 3])
    c.roundRect(x, y, W_PT, H_PT, R, fill=0, stroke=1)
    c.setDash([])


# ═══════════════════════════════════════════════════════════════
# GENERADOR DE PDF
# ═══════════════════════════════════════════════════════════════
def _pdf(pares: list) -> io.BytesIO:
    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(A4_W, A4_H))
    col = row = 0
    for producto, variante in pares:
        px = MARGIN_X + col * (W_PT + GAP_X)
        py = A4_H - MARGIN_TOP - (row + 1) * H_PT - row * GAP_Y
        dibujar_etiqueta(c, px, py,
                         producto.nombre, variante.talla,
                         producto.precio, variante.codigo_corto)
        col += 1
        if col >= COLS:
            col = 0
            row += 1
            if row >= ROWS:
                c.showPage()
                row = 0
    c.save()
    buf.seek(0)
    return buf


# ═══════════════════════════════════════════════════════════════
# ENDPOINTS
# ═══════════════════════════════════════════════════════════════
@router.get("/producto/{producto_id}")
def etiquetas_producto(
    producto_id: int,
    solo_talla: Optional[str] = None,
    db: Session = Depends(get_db),
    _ = Depends(get_usuario_actual),
):
    p = db.query(Producto).filter(Producto.id == producto_id).first()
    if not p:
        raise HTTPException(404, "Producto no encontrado")
    variantes = p.variantes
    if solo_talla:
        variantes = [v for v in variantes if v.talla == solo_talla]
    variantes_ok = [v for v in variantes if v.codigo_corto]
    if not variantes_ok:
        raise HTTPException(400,
            "Ninguna variante tiene código corto. Asígnalos primero desde Inventario.")
    buf = _pdf([(p, v) for v in variantes_ok])
    fname = f"etiquetas_{p.nombre.replace(' ','_')}.pdf"
    return StreamingResponse(buf, media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{fname}"'})


@router.get("/variante/{variante_id}")
def etiqueta_variante(
    variante_id: int,
    cantidad: int = 1,
    db: Session = Depends(get_db),
    _ = Depends(get_usuario_actual),
):
    v = db.query(Variante).filter(Variante.id == variante_id).first()
    if not v:
        raise HTTPException(404, "Variante no encontrada")
    if not v.codigo_corto:
        raise HTTPException(400, "Esta variante no tiene código corto.")
    cantidad = max(1, min(cantidad, 60))
    buf = _pdf([(v.producto, v)] * cantidad)
    fname = f"etiqueta_{v.producto.nombre.replace(' ','_')}_T{v.talla}.pdf"
    return StreamingResponse(buf, media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{fname}"'})

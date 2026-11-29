from fastapi import APIRouter, Depends, HTTPException
from fastapi.responses import StreamingResponse
from sqlalchemy.orm import Session
from typing import List, Optional
import io, qrcode, qrcode.image.pil
from reportlab.pdfgen import canvas
from reportlab.lib.units import mm
from reportlab.lib.colors import black, white, HexColor
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from PIL import Image as PILImage

from ..database import get_db
from ..models import Producto, Variante
from ..auth import get_usuario_actual

router = APIRouter(prefix="/etiquetas", tags=["etiquetas"])

# ── Dimensiones de etiqueta ──────────────────────────────────────────────────
# 50mm × 30mm — compatible con stickers Avery, o papel cortado a mano
W_MM = 50
H_MM = 30
W_PT = W_MM * mm
H_PT = H_MM * mm

COLS = 3   # etiquetas por fila en la hoja A4
ROWS = 9   # filas por hoja A4
PAD  = 2 * mm
A4_W = 210 * mm
A4_H = 297 * mm

# colores
DARK  = HexColor("#0f172a")
GRAY  = HexColor("#64748b")
BLUE  = HexColor("#2563eb")
WHITE = white


def generar_qr_bytes(texto: str) -> bytes:
    qr = qrcode.QRCode(version=1, error_correction=qrcode.constants.ERROR_CORRECT_M, box_size=8, border=1)
    qr.add_data(texto)
    qr.make(fit=True)
    img = qr.make_image(fill_color="black", back_color="white")
    buf = io.BytesIO()
    img.save(buf, format="PNG")
    buf.seek(0)
    return buf.read()


def dibujar_etiqueta(c: canvas.Canvas, x: float, y: float, nombre: str, talla: str, precio: float, codigo_corto: str):
    """Dibuja una etiqueta en la posición (x, y) — esquina inferior izquierda."""

    # fondo blanco con borde
    c.setFillColor(WHITE)
    c.setStrokeColor(HexColor("#e2e8f0"))
    c.setLineWidth(0.4)
    c.roundRect(x, y, W_PT, H_PT, 2*mm, fill=1, stroke=1)

    # ── QR (lado izquierdo) ──────────────────────────────────────────
    qr_size = H_PT - 2 * PAD
    qr_bytes = generar_qr_bytes(codigo_corto)
    qr_img   = PILImage.open(io.BytesIO(qr_bytes))
    qr_buf   = io.BytesIO()
    qr_img.save(qr_buf, format="PNG")
    qr_buf.seek(0)

    from reportlab.lib.utils import ImageReader
    c.drawImage(ImageReader(qr_buf), x + PAD, y + PAD, width=qr_size, height=qr_size, mask="auto")

    # ── Texto (lado derecho) ─────────────────────────────────────────
    tx = x + qr_size + PAD * 2
    tw = W_PT - qr_size - PAD * 3

    # nombre del producto (máx 2 líneas)
    c.setFillColor(DARK)
    c.setFont("Helvetica-Bold", 6.5)
    # dividir nombre largo
    words = nombre.split()
    lineas = []
    linea_actual = ""
    for w in words:
        prueba = (linea_actual + " " + w).strip()
        if c.stringWidth(prueba, "Helvetica-Bold", 6.5) < tw:
            linea_actual = prueba
        else:
            if linea_actual:
                lineas.append(linea_actual)
            linea_actual = w
    if linea_actual:
        lineas.append(linea_actual)
    lineas = lineas[:2]  # máx 2 líneas

    ty = y + H_PT - PAD - 7
    for ln in lineas:
        c.drawString(tx, ty, ln)
        ty -= 7.5

    # separador
    ty -= 1
    c.setStrokeColor(HexColor("#e2e8f0"))
    c.setLineWidth(0.3)
    c.line(tx, ty, tx + tw, ty)
    ty -= 5

    # talla
    c.setFillColor(GRAY)
    c.setFont("Helvetica", 6)
    c.drawString(tx, ty, "Talla")
    c.setFillColor(DARK)
    c.setFont("Helvetica-Bold", 7.5)
    c.drawString(tx + 14*mm, ty, str(talla))
    ty -= 8

    # precio
    c.setFillColor(GRAY)
    c.setFont("Helvetica", 6)
    c.drawString(tx, ty, "Precio")
    precio_fmt = f"$ {int(precio):,}".replace(",", ".")
    c.setFillColor(BLUE)
    c.setFont("Helvetica-Bold", 7.5)
    c.drawString(tx + 14*mm, ty, precio_fmt)
    ty -= 8

    # código corto
    c.setFillColor(HexColor("#f1f5f9"))
    c.roundRect(tx, ty - 1, tw, 7*mm, 1*mm, fill=1, stroke=0)
    c.setFillColor(DARK)
    c.setFont("Helvetica-Bold", 7)
    label = f"Cód: {codigo_corto}"
    c.drawCentredString(tx + tw/2, ty + 1.5*mm, label)


@router.get("/producto/{producto_id}")
def generar_etiquetas_producto(
    producto_id: int,
    solo_talla: Optional[str] = None,
    db: Session = Depends(get_db),
    _=Depends(get_usuario_actual)
):
    """Genera un PDF con etiquetas para todas las tallas de un producto."""
    p = db.query(Producto).filter(Producto.id == producto_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Producto no encontrado")

    variantes = p.variantes
    if solo_talla:
        variantes = [v for v in variantes if v.talla == solo_talla]
    if not variantes:
        raise HTTPException(status_code=404, detail="No hay variantes disponibles")

    # filtrar las que tienen código corto
    variantes_ok = [v for v in variantes if v.codigo_corto]
    if not variantes_ok:
        raise HTTPException(status_code=400, detail="Ninguna variante tiene código corto asignado. Asígnalos primero desde Inventario.")

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(A4_W, A4_H))
    c.setTitle(f"Etiquetas — {p.nombre}")

    # calcular posición en grilla
    margin_x = (A4_W - COLS * W_PT - (COLS - 1) * PAD) / 2
    margin_y = A4_H - 15*mm

    col = 0
    row = 0

    for v in variantes_ok:
        x = margin_x + col * (W_PT + PAD)
        y = margin_y - (row + 1) * H_PT - row * PAD

        dibujar_etiqueta(c, x, y, p.nombre, v.talla, p.precio, v.codigo_corto)

        col += 1
        if col >= COLS:
            col = 0
            row += 1
            if row >= ROWS:
                c.showPage()
                row = 0

    c.save()
    buf.seek(0)

    filename = f"etiquetas_{p.nombre.replace(' ','_')}.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'}
    )


@router.get("/variante/{variante_id}")
def generar_etiqueta_variante(
    variante_id: int,
    cantidad: int = 1,
    db: Session = Depends(get_db),
    _=Depends(get_usuario_actual)
):
    """Genera N copias de la etiqueta de una variante específica."""
    v = db.query(Variante).filter(Variante.id == variante_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Variante no encontrada")
    if not v.codigo_corto:
        raise HTTPException(status_code=400, detail="Esta variante no tiene código corto. Asígnalo primero.")

    cantidad = min(max(1, cantidad), 50)  # máx 50 copias
    p = v.producto

    buf = io.BytesIO()
    c = canvas.Canvas(buf, pagesize=(A4_W, A4_H))
    c.setTitle(f"Etiqueta — {p.nombre} T.{v.talla}")

    margin_x = (A4_W - COLS * W_PT - (COLS - 1) * PAD) / 2
    margin_y = A4_H - 15*mm

    for i in range(cantidad):
        col = i % COLS
        row = (i // COLS) % ROWS
        if i > 0 and i % (COLS * ROWS) == 0:
            c.showPage()

        x = margin_x + col * (W_PT + PAD)
        y = margin_y - (row + 1) * H_PT - row * PAD
        dibujar_etiqueta(c, x, y, p.nombre, v.talla, p.precio, v.codigo_corto)

    c.save()
    buf.seek(0)

    filename = f"etiqueta_{p.nombre.replace(' ','_')}_T{v.talla}.pdf"
    return StreamingResponse(
        buf,
        media_type="application/pdf",
        headers={"Content-Disposition": f'inline; filename="{filename}"'}
    )

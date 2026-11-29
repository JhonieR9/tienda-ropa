from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import Optional, List
import random, string

from ..database import get_db
from ..models import Producto, Variante, CategoriaEnum, Usuario
from ..auth import get_usuario_actual, solo_admin

router = APIRouter(prefix="/productos", tags=["productos"])


# ── Schemas ──────────────────────────────────────────────────────────────────

class VarianteCreate(BaseModel):
    talla: str
    color: Optional[str] = None
    stock: int = 0

class VarianteOut(BaseModel):
    id: int
    talla: str
    color: Optional[str]
    stock: int
    codigo_barras: Optional[str]
    codigo_corto: Optional[str]

    class Config:
        from_attributes = True

class ProductoCreate(BaseModel):
    nombre: str
    categoria: CategoriaEnum
    precio: float
    descripcion: Optional[str] = None
    variantes: List[VarianteCreate] = []

class ProductoUpdate(BaseModel):
    nombre: Optional[str] = None
    precio: Optional[float] = None
    descripcion: Optional[str] = None

class CodigoCortoUpdate(BaseModel):
    codigo_corto: str

class ProductoOut(BaseModel):
    id: int
    codigo: str
    nombre: str
    categoria: CategoriaEnum
    precio: float
    descripcion: Optional[str]
    variantes: List[VarianteOut]

    class Config:
        from_attributes = True


# ── Helpers ──────────────────────────────────────────────────────────────────

def generar_codigo(categoria: str) -> str:
    prefijos = {
        "jean_importado": "JI",
        "jean_nacional": "JN",
        "gorra": "GO",
        "zapato": "ZA",
        "polo": "PO",
    }
    pref = prefijos.get(categoria, "XX")
    sufijo = ''.join(random.choices(string.digits, k=5))
    return f"{pref}-{sufijo}"

def generar_codigo_barras(variante_id: int, producto_codigo: str) -> str:
    return f"{producto_codigo}-{variante_id:04d}"

def siguiente_codigo_corto(db: Session) -> str:
    """Genera el siguiente código corto de 4 dígitos disponible (1000-9999)."""
    usados = {v.codigo_corto for v in db.query(Variante.codigo_corto).filter(Variante.codigo_corto != None).all()}
    for n in range(1000, 10000):
        code = str(n)
        if code not in usados:
            return code
    raise HTTPException(status_code=500, detail="No hay códigos cortos disponibles")


# ── Endpoints ─────────────────────────────────────────────────────────────────

@router.post("/", response_model=ProductoOut)
def crear_producto(data: ProductoCreate, db: Session = Depends(get_db), admin: Usuario = Depends(solo_admin)):
    codigo = generar_codigo(data.categoria.value)
    while db.query(Producto).filter(Producto.codigo == codigo).first():
        codigo = generar_codigo(data.categoria.value)

    producto = Producto(
        codigo=codigo,
        nombre=data.nombre,
        categoria=data.categoria,
        precio=data.precio,
        descripcion=data.descripcion,
    )
    db.add(producto)
    db.flush()

    for v in data.variantes:
        variante = Variante(
            producto_id=producto.id,
            talla=v.talla,
            color=v.color,
            stock=v.stock,
        )
        db.add(variante)
        db.flush()
        variante.codigo_barras = generar_codigo_barras(variante.id, codigo)
        variante.codigo_corto = siguiente_codigo_corto(db)

    db.commit()
    db.refresh(producto)
    return producto


@router.get("/", response_model=List[ProductoOut])
def listar_productos(
    categoria: Optional[CategoriaEnum] = None,
    q: Optional[str] = None,
    db: Session = Depends(get_db),
    _: Usuario = Depends(get_usuario_actual)
):
    query = db.query(Producto)
    if categoria:
        query = query.filter(Producto.categoria == categoria)
    if q:
        query = query.filter(Producto.nombre.ilike(f"%{q}%"))
    return query.order_by(Producto.nombre).all()


@router.get("/corto/{codigo_corto}", response_model=ProductoOut)
def obtener_por_codigo_corto(codigo_corto: str, db: Session = Depends(get_db), _: Usuario = Depends(get_usuario_actual)):
    variante = db.query(Variante).filter(Variante.codigo_corto == codigo_corto).first()
    if not variante:
        raise HTTPException(status_code=404, detail="Código no encontrado")
    return variante.producto


@router.get("/codigo/{codigo}", response_model=ProductoOut)
def obtener_por_codigo(codigo: str, db: Session = Depends(get_db), _: Usuario = Depends(get_usuario_actual)):
    p = db.query(Producto).filter(Producto.codigo == codigo).first()
    if not p:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    return p


@router.get("/barras/{codigo_barras}", response_model=ProductoOut)
def obtener_por_barras(codigo_barras: str, db: Session = Depends(get_db), _: Usuario = Depends(get_usuario_actual)):
    variante = db.query(Variante).filter(Variante.codigo_barras == codigo_barras).first()
    if not variante:
        raise HTTPException(status_code=404, detail="Código de barras no encontrado")
    return variante.producto


@router.get("/{producto_id}", response_model=ProductoOut)
def obtener_producto(producto_id: int, db: Session = Depends(get_db), _: Usuario = Depends(get_usuario_actual)):
    p = db.query(Producto).filter(Producto.id == producto_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    return p


@router.patch("/{producto_id}", response_model=ProductoOut)
def actualizar_producto(producto_id: int, data: ProductoUpdate, db: Session = Depends(get_db), _: Usuario = Depends(solo_admin)):
    p = db.query(Producto).filter(Producto.id == producto_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    if data.nombre is not None:
        p.nombre = data.nombre
    if data.precio is not None:
        p.precio = data.precio
    if data.descripcion is not None:
        p.descripcion = data.descripcion
    db.commit()
    db.refresh(p)
    return p


@router.delete("/{producto_id}")
def eliminar_producto(producto_id: int, db: Session = Depends(get_db), _: Usuario = Depends(solo_admin)):
    p = db.query(Producto).filter(Producto.id == producto_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    db.delete(p)
    db.commit()
    return {"ok": True}


# ── Variantes ────────────────────────────────────────────────────────────────

class StockUpdate(BaseModel):
    stock: int

@router.patch("/{producto_id}/variantes/{variante_id}/stock", response_model=VarianteOut)
def actualizar_stock(
    producto_id: int, variante_id: int, data: StockUpdate,
    db: Session = Depends(get_db), _: Usuario = Depends(solo_admin)
):
    v = db.query(Variante).filter(Variante.id == variante_id, Variante.producto_id == producto_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Variante no encontrada")
    v.stock = data.stock
    db.commit()
    db.refresh(v)
    return v


@router.patch("/{producto_id}/variantes/{variante_id}/codigo-corto", response_model=VarianteOut)
def asignar_codigo_corto(
    producto_id: int, variante_id: int, data: CodigoCortoUpdate,
    db: Session = Depends(get_db), _: Usuario = Depends(solo_admin)
):
    if len(data.codigo_corto) != 4 or not data.codigo_corto.isdigit():
        raise HTTPException(status_code=400, detail="El código debe ser exactamente 4 dígitos numéricos")
    existe = db.query(Variante).filter(
        Variante.codigo_corto == data.codigo_corto,
        Variante.id != variante_id
    ).first()
    if existe:
        raise HTTPException(status_code=400, detail=f"El código {data.codigo_corto} ya está en uso")
    v = db.query(Variante).filter(Variante.id == variante_id, Variante.producto_id == producto_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Variante no encontrada")
    v.codigo_corto = data.codigo_corto
    db.commit()
    db.refresh(v)
    return v


@router.post("/{producto_id}/variantes", response_model=VarianteOut)
def agregar_variante(
    producto_id: int, data: VarianteCreate,
    db: Session = Depends(get_db), _: Usuario = Depends(solo_admin)
):
    p = db.query(Producto).filter(Producto.id == producto_id).first()
    if not p:
        raise HTTPException(status_code=404, detail="Producto no encontrado")
    v = Variante(producto_id=producto_id, talla=data.talla, color=data.color, stock=data.stock)
    db.add(v)
    db.flush()
    v.codigo_barras = generar_codigo_barras(v.id, p.codigo)
    v.codigo_corto = siguiente_codigo_corto(db)
    db.commit()
    db.refresh(v)
    return v


@router.patch("/{producto_id}/variantes/{variante_id}/talla", response_model=VarianteOut)
def editar_talla_variante(
    producto_id: int, variante_id: int,
    data: dict,
    db: Session = Depends(get_db), _: Usuario = Depends(solo_admin)
):
    nueva_talla = data.get("talla", "").strip()
    if not nueva_talla:
        raise HTTPException(status_code=400, detail="La talla no puede estar vacía")
    v = db.query(Variante).filter(Variante.id == variante_id, Variante.producto_id == producto_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Variante no encontrada")
    # verificar que no exista ya esa talla en el mismo producto
    existe = db.query(Variante).filter(
        Variante.producto_id == producto_id,
        Variante.talla == nueva_talla,
        Variante.id != variante_id
    ).first()
    if existe:
        raise HTTPException(status_code=400, detail=f"Ya existe la talla {nueva_talla} en este producto")
    v.talla = nueva_talla
    db.commit()
    db.refresh(v)
    return v


@router.delete("/{producto_id}/variantes/{variante_id}")
def eliminar_variante(
    producto_id: int, variante_id: int,
    db: Session = Depends(get_db), _: Usuario = Depends(solo_admin)
):
    v = db.query(Variante).filter(Variante.id == variante_id, Variante.producto_id == producto_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Variante no encontrada")
    # no permitir eliminar si tiene ventas registradas
    if v.items_venta:
        raise HTTPException(status_code=400, detail=f"La talla {v.talla} tiene ventas registradas y no puede eliminarse")
    db.delete(v)
    db.commit()
    return {"ok": True}


@router.post("/asignar-codigos-cortos")
def asignar_codigos_cortos_masivo(db: Session = Depends(get_db), _: Usuario = Depends(solo_admin)):
    """Asigna códigos cortos a todas las variantes que no tengan uno."""
    variantes_sin = db.query(Variante).filter(Variante.codigo_corto == None).all()
    contador = 0
    for v in variantes_sin:
        v.codigo_corto = siguiente_codigo_corto(db)
        contador += 1
    db.commit()
    return {"ok": True, "asignados": contador}

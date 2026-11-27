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
    db.commit()
    db.refresh(v)
    return v

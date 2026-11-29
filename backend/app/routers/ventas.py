from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy.orm import Session
from pydantic import BaseModel
from typing import List, Optional
from datetime import date

from ..database import get_db
from ..models import Venta, ItemVenta, Variante, Producto, Usuario
from ..auth import get_usuario_actual

router = APIRouter(prefix="/ventas", tags=["ventas"])


# ── Schemas ───────────────────────────────────────────────────────────────────

class ItemVentaCreate(BaseModel):
    variante_id: int
    cantidad: int = 1
    precio_unitario: Optional[float] = None  # si None, usa el precio del producto

class VentaCreate(BaseModel):
    items: List[ItemVentaCreate]

class ItemVentaOut(BaseModel):
    id: int
    variante_id: int
    cantidad: int
    precio_unitario: float
    nombre_producto: str
    talla: str
    color: Optional[str]

    class Config:
        from_attributes = True

class VentaOut(BaseModel):
    id: int
    total: float
    creado_en: str
    vendedor: str
    items: List[ItemVentaOut]

    class Config:
        from_attributes = True


# ── Endpoints ───────────────────────────────────────────────────────────��─────

@router.post("/")
def crear_venta(data: VentaCreate, db: Session = Depends(get_db), usuario: Usuario = Depends(get_usuario_actual)):
    if not data.items:
        raise HTTPException(status_code=400, detail="La venta debe tener al menos un item")

    total = 0.0
    items_procesados = []

    for item in data.items:
        variante = db.query(Variante).filter(Variante.id == item.variante_id).first()
        if not variante:
            raise HTTPException(status_code=404, detail=f"Variante {item.variante_id} no encontrada")
        if variante.stock < item.cantidad:
            raise HTTPException(
                status_code=400,
                detail=f"Stock insuficiente para {variante.producto.nombre} talla {variante.talla}. Hay {variante.stock} unidades."
            )
        precio = item.precio_unitario if item.precio_unitario is not None else variante.producto.precio
        if precio < 0:
            raise HTTPException(status_code=400, detail="El precio no puede ser negativo")
        total += precio * item.cantidad
        items_procesados.append((variante, item.cantidad, precio))

    # registrar venta
    venta = Venta(usuario_id=usuario.id, total=total)
    db.add(venta)
    db.flush()

    for variante, cantidad, precio in items_procesados:
        item_venta = ItemVenta(
            venta_id=venta.id,
            variante_id=variante.id,
            cantidad=cantidad,
            precio_unitario=precio,
        )
        db.add(item_venta)
        variante.stock -= cantidad  # descontar stock

    db.commit()
    db.refresh(venta)

    return {
        "ok": True,
        "venta_id": venta.id,
        "total": venta.total,
        "items": [
            {
                "nombre": iv.variante.producto.nombre,
                "talla": iv.variante.talla,
                "color": iv.variante.color,
                "cantidad": iv.cantidad,
                "precio_unitario": iv.precio_unitario,
                "subtotal": iv.precio_unitario * iv.cantidad,
            }
            for iv in venta.items
        ]
    }


@router.get("/")
def listar_ventas(
    desde: Optional[date] = None,
    hasta: Optional[date] = None,
    db: Session = Depends(get_db),
    usuario: Usuario = Depends(get_usuario_actual)
):
    query = db.query(Venta)
    if desde:
        query = query.filter(Venta.creado_en >= desde)
    if hasta:
        from datetime import datetime, timedelta
        hasta_fin = datetime.combine(hasta, datetime.max.time())
        query = query.filter(Venta.creado_en <= hasta_fin)
    ventas = query.order_by(Venta.creado_en.desc()).limit(200).all()

    return [
        {
            "id": v.id,
            "total": v.total,
            "creado_en": v.creado_en.isoformat(),
            "vendedor": v.usuario.nombre,
            "cantidad_items": sum(i.cantidad for i in v.items),
        }
        for v in ventas
    ]


@router.get("/{venta_id}")
def detalle_venta(venta_id: int, db: Session = Depends(get_db), _: Usuario = Depends(get_usuario_actual)):
    v = db.query(Venta).filter(Venta.id == venta_id).first()
    if not v:
        raise HTTPException(status_code=404, detail="Venta no encontrada")
    return {
        "id": v.id,
        "total": v.total,
        "creado_en": v.creado_en.isoformat(),
        "vendedor": v.usuario.nombre,
        "items": [
            {
                "nombre": i.variante.producto.nombre,
                "categoria": i.variante.producto.categoria,
                "talla": i.variante.talla,
                "color": i.variante.color,
                "cantidad": i.cantidad,
                "precio_unitario": i.precio_unitario,
                "subtotal": i.precio_unitario * i.cantidad,
            }
            for i in v.items
        ]
    }


@router.get("/reportes/resumen")
def resumen_ventas(db: Session = Depends(get_db), _: Usuario = Depends(get_usuario_actual)):
    from sqlalchemy import func
    from ..models import CategoriaEnum

    total_ventas = db.query(func.count(Venta.id)).scalar()
    total_ingresos = db.query(func.sum(Venta.total)).scalar() or 0

    # productos más vendidos
    top = (
        db.query(Producto.nombre, func.sum(ItemVenta.cantidad).label("total_vendido"))
        .join(Variante, Variante.producto_id == Producto.id)
        .join(ItemVenta, ItemVenta.variante_id == Variante.id)
        .group_by(Producto.id)
        .order_by(func.sum(ItemVenta.cantidad).desc())
        .limit(5)
        .all()
    )

    return {
        "total_ventas": total_ventas,
        "total_ingresos": total_ingresos,
        "top_productos": [{"nombre": n, "unidades": t} for n, t in top],
    }

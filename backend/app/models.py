from sqlalchemy import Column, Integer, String, Float, DateTime, ForeignKey, Enum
from sqlalchemy.orm import relationship
from sqlalchemy.sql import func
import enum
from .database import Base


class RolEnum(str, enum.Enum):
    admin = "admin"
    vendedor = "vendedor"


class CategoriaEnum(str, enum.Enum):
    jean_importado = "jean_importado"
    jean_nacional = "jean_nacional"
    gorra = "gorra"
    zapato = "zapato"
    polo = "polo"


class Usuario(Base):
    __tablename__ = "usuarios"

    id = Column(Integer, primary_key=True, index=True)
    nombre = Column(String(100), nullable=False)
    email = Column(String(150), unique=True, index=True, nullable=False)
    hashed_password = Column(String(255), nullable=False)
    rol = Column(Enum(RolEnum), default=RolEnum.vendedor, nullable=False)
    activo = Column(Integer, default=1)
    creado_en = Column(DateTime(timezone=True), server_default=func.now())

    ventas = relationship("Venta", back_populates="usuario")


class Producto(Base):
    """Referencia del producto (ej: Jean Nacional Azul Desgastado)"""
    __tablename__ = "productos"

    id = Column(Integer, primary_key=True, index=True)
    codigo = Column(String(50), unique=True, index=True, nullable=False)
    nombre = Column(String(200), nullable=False)
    categoria = Column(Enum(CategoriaEnum), nullable=False)
    precio = Column(Float, nullable=False)
    descripcion = Column(String(500), nullable=True)
    creado_en = Column(DateTime(timezone=True), server_default=func.now())
    actualizado_en = Column(DateTime(timezone=True), onupdate=func.now())

    variantes = relationship("Variante", back_populates="producto", cascade="all, delete-orphan")


class Variante(Base):
    """Talla/color de un producto con su propio stock"""
    __tablename__ = "variantes"

    id = Column(Integer, primary_key=True, index=True)
    producto_id = Column(Integer, ForeignKey("productos.id"), nullable=False)
    talla = Column(String(20), nullable=False)   # "28", "30", "S", "M", "Única"
    color = Column(String(50), nullable=True)
    stock = Column(Integer, default=0, nullable=False)
    codigo_barras = Column(String(100), unique=True, index=True, nullable=True)
    codigo_corto = Column(String(4), unique=True, index=True, nullable=True)

    producto = relationship("Producto", back_populates="variantes")
    items_venta = relationship("ItemVenta", back_populates="variante")


class Venta(Base):
    __tablename__ = "ventas"

    id = Column(Integer, primary_key=True, index=True)
    usuario_id = Column(Integer, ForeignKey("usuarios.id"), nullable=False)
    total = Column(Float, nullable=False)
    creado_en = Column(DateTime(timezone=True), server_default=func.now())

    usuario = relationship("Usuario", back_populates="ventas")
    items = relationship("ItemVenta", back_populates="venta", cascade="all, delete-orphan")


class ItemVenta(Base):
    __tablename__ = "items_venta"

    id = Column(Integer, primary_key=True, index=True)
    venta_id = Column(Integer, ForeignKey("ventas.id"), nullable=False)
    variante_id = Column(Integer, ForeignKey("variantes.id"), nullable=False)
    cantidad = Column(Integer, nullable=False, default=1)
    precio_unitario = Column(Float, nullable=False)  # precio al momento de la venta

    venta = relationship("Venta", back_populates="items")
    variante = relationship("Variante", back_populates="items_venta")

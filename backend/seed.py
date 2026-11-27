"""Crea el usuario admin inicial y carga el catálogo base de la tienda."""
import sys, os
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from dotenv import load_dotenv
load_dotenv(os.path.join(os.path.dirname(__file__), ".env"))

from app.database import SessionLocal, engine, Base
from app.models import Usuario, Producto, Variante, CategoriaEnum, RolEnum
from app.security import hash_password

TALLAS_JEAN = [str(t) for t in range(26, 43, 2)]  # 26 a 42
TALLAS_ZAPATO = [str(t) for t in range(36, 45)]
TALLAS_POLO = ["S", "M", "L", "XL"]


def crear(db, nombre, categoria, precio, tallas, stock=3, color=None):
    codigo_base = nombre.upper().replace(" ", "")[:8]
    p = Producto(
        codigo=f"{categoria.value[:2].upper()}-{abs(hash(nombre)) % 100000:05d}",
        nombre=nombre, categoria=categoria, precio=precio
    )
    db.add(p)
    db.flush()
    for t in tallas:
        v = Variante(producto_id=p.id, talla=t, color=color, stock=stock)
        db.add(v)
        db.flush()
        v.codigo_barras = f"{p.codigo}-{v.id:04d}"
    return p


def main():
    Base.metadata.create_all(bind=engine)
    db = SessionLocal()

    # ── Usuario admin inicial ──
    if not db.query(Usuario).filter(Usuario.email == "admin@tienda.com").first():
        db.add(Usuario(
            nombre="Administrador",
            email="admin@tienda.com",
            hashed_password=hash_password("admin123"),
            rol=RolEnum.admin,
        ))
        print("Usuario admin creado: admin@tienda.com / admin123  (¡cambiala luego!)")

    # ── Catálogo base ──
    if db.query(Producto).count() > 0:
        print("Ya hay productos cargados, no se duplica el catálogo.")
        db.commit()
        return

    # Jeans importados
    crear(db, "Jean Importado Clásico", CategoriaEnum.jean_importado, 160000, TALLAS_JEAN, stock=5)

    # Jeans nacionales
    crear(db, "Jean Nacional Blanco", CategoriaEnum.jean_nacional, 105000, TALLAS_JEAN, stock=5)
    crear(db, "Jean Nacional Negro", CategoriaEnum.jean_nacional, 105000, TALLAS_JEAN, stock=5)
    crear(db, "Jean Nacional Modelo 110", CategoriaEnum.jean_nacional, 110000, TALLAS_JEAN)
    crear(db, "Jean Nacional Modelo 115", CategoriaEnum.jean_nacional, 115000, TALLAS_JEAN)
    crear(db, "Jean Nacional Modelo 120", CategoriaEnum.jean_nacional, 120000, TALLAS_JEAN)
    crear(db, "Jean Nacional Modelo 125", CategoriaEnum.jean_nacional, 125000, TALLAS_JEAN)

    # Gorras (talla única)
    crear(db, "Gorra Básica", CategoriaEnum.gorra, 48000, ["Única"], stock=10)
    crear(db, "Gorra Premium", CategoriaEnum.gorra, 55000, ["Única"], stock=10)

    # Polos
    crear(db, "Polo Básico", CategoriaEnum.polo, 79000, TALLAS_POLO, stock=6)
    crear(db, "Polo Premium", CategoriaEnum.polo, 85000, TALLAS_POLO, stock=6)

    # Zapatos
    crear(db, "Zapato Casual", CategoriaEnum.zapato, 0, TALLAS_ZAPATO, stock=4)  # precio por definir

    db.commit()
    print("Catálogo base cargado.")
    print("NOTA: el Zapato Casual quedó en $0 — actualizale el precio cuando lo definas.")


if __name__ == "__main__":
    main()

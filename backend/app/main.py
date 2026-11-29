from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from contextlib import asynccontextmanager
import os

from .database import Base, engine
from .routers import auth, productos, ventas, etiquetas


@asynccontextmanager
async def lifespan(app: FastAPI):
    try:
        Base.metadata.create_all(bind=engine)
    except Exception as e:
        print(f"WARNING: no se pudo crear tablas: {e}")

    # migración segura: agregar columnas nuevas si no existen
    from sqlalchemy import text
    migraciones = [
        "ALTER TABLE variantes ADD COLUMN IF NOT EXISTS codigo_corto VARCHAR(4)",
        "CREATE UNIQUE INDEX IF NOT EXISTS ix_variantes_codigo_corto ON variantes(codigo_corto)",
    ]
    with engine.connect() as conn:
        for sql in migraciones:
            try:
                conn.execute(text(sql))
                conn.commit()
            except Exception as e:
                print(f"Migración omitida ({sql[:40]}...): {e}")
    yield


app = FastAPI(title="Sistema Tienda de Ropa", version="1.0.0", lifespan=lifespan)

app.include_router(auth.router)
app.include_router(productos.router)
app.include_router(ventas.router)
app.include_router(etiquetas.router)

static_dir = os.path.join(os.path.dirname(__file__), "..", "static")
app.mount("/static", StaticFiles(directory=os.path.abspath(static_dir)), name="static")


@app.get("/")
def home():
    return FileResponse(os.path.join(os.path.abspath(static_dir), "index.html"))

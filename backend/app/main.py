from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
import os

from .database import Base, engine
from .routers import auth, productos, ventas

app = FastAPI(title="Sistema Tienda de Ropa", version="1.0.0")

# crear tablas (en producción se usa alembic)
Base.metadata.create_all(bind=engine)

app.include_router(auth.router)
app.include_router(productos.router)
app.include_router(ventas.router)

static_dir = os.path.join(os.path.dirname(__file__), "..", "static")
app.mount("/static", StaticFiles(directory=os.path.abspath(static_dir)), name="static")


@app.get("/")
def home():
    return FileResponse(os.path.join(os.path.abspath(static_dir), "index.html"))

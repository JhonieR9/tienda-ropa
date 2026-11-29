from fastapi import FastAPI
from fastapi.staticfiles import StaticFiles
from fastapi.responses import FileResponse
from contextlib import asynccontextmanager
import os

from .database import Base, engine
from .routers import auth, productos, ventas


@asynccontextmanager
async def lifespan(app: FastAPI):
    # crear tablas al arrancar (safe en PostgreSQL: IF NOT EXISTS)
    try:
        Base.metadata.create_all(bind=engine)
    except Exception as e:
        print(f"WARNING: no se pudo crear tablas: {e}")
    yield


app = FastAPI(title="Sistema Tienda de Ropa", version="1.0.0", lifespan=lifespan)

app.include_router(auth.router)
app.include_router(productos.router)
app.include_router(ventas.router)

static_dir = os.path.join(os.path.dirname(__file__), "..", "static")
app.mount("/static", StaticFiles(directory=os.path.abspath(static_dir)), name="static")


@app.get("/")
def home():
    return FileResponse(os.path.join(os.path.abspath(static_dir), "index.html"))

from fastapi import APIRouter, Depends, HTTPException, Response, Request
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session
from pydantic import BaseModel, EmailStr
from datetime import timedelta

from ..database import get_db
from ..models import Usuario, RolEnum
from ..security import hash_password, verify_password, create_access_token, ACCESS_TOKEN_EXPIRE_MINUTES
from ..auth import get_usuario_actual

router = APIRouter(prefix="/auth", tags=["auth"])


class LoginRequest(BaseModel):
    email: str
    password: str


class UsuarioCreate(BaseModel):
    nombre: str
    email: str
    password: str
    rol: RolEnum = RolEnum.vendedor


class UsuarioOut(BaseModel):
    id: int
    nombre: str
    email: str
    rol: RolEnum
    activo: int

    class Config:
        from_attributes = True


@router.post("/login")
def login(data: LoginRequest, response: Response, db: Session = Depends(get_db)):
    usuario = db.query(Usuario).filter(Usuario.email == data.email).first()
    if not usuario or not verify_password(data.password, usuario.hashed_password):
        raise HTTPException(status_code=401, detail="Email o contraseña incorrectos")
    if not usuario.activo:
        raise HTTPException(status_code=403, detail="Usuario desactivado")

    token = create_access_token(
        {"sub": str(usuario.id)},
        timedelta(minutes=ACCESS_TOKEN_EXPIRE_MINUTES)
    )
    response.set_cookie(
        key="session_token",
        value=token,
        httponly=True,
        max_age=ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        samesite="lax",
        secure=False  # cambiar a True en producción con HTTPS
    )
    return {"ok": True, "usuario": UsuarioOut.from_orm(usuario)}


@router.post("/logout")
def logout(response: Response):
    response.delete_cookie("session_token")
    return {"ok": True}


@router.get("/me", response_model=UsuarioOut)
def me(usuario: Usuario = Depends(get_usuario_actual)):
    return usuario


@router.post("/usuarios", response_model=UsuarioOut)
def crear_usuario(data: UsuarioCreate, db: Session = Depends(get_db), admin: Usuario = Depends(get_usuario_actual)):
    from ..auth import solo_admin
    from ..models import RolEnum as R
    if admin.rol != R.admin:
        raise HTTPException(status_code=403, detail="Solo administradores pueden crear usuarios")
    existe = db.query(Usuario).filter(Usuario.email == data.email).first()
    if existe:
        raise HTTPException(status_code=400, detail="Email ya registrado")
    nuevo = Usuario(
        nombre=data.nombre,
        email=data.email,
        hashed_password=hash_password(data.password),
        rol=data.rol
    )
    db.add(nuevo)
    db.commit()
    db.refresh(nuevo)
    return nuevo


@router.get("/usuarios", response_model=list[UsuarioOut])
def listar_usuarios(db: Session = Depends(get_db), admin: Usuario = Depends(get_usuario_actual)):
    from ..models import RolEnum as R
    if admin.rol != R.admin:
        raise HTTPException(status_code=403, detail="Solo administradores")
    return db.query(Usuario).all()


@router.delete("/usuarios/{usuario_id}")
def desactivar_usuario(usuario_id: int, db: Session = Depends(get_db), admin: Usuario = Depends(get_usuario_actual)):
    from ..models import RolEnum as R
    if admin.rol != R.admin:
        raise HTTPException(status_code=403, detail="Solo administradores")
    u = db.query(Usuario).filter(Usuario.id == usuario_id).first()
    if not u:
        raise HTTPException(status_code=404, detail="Usuario no encontrado")
    u.activo = 0
    db.commit()
    return {"ok": True}

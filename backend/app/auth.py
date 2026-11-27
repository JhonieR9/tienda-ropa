from fastapi import Depends, HTTPException, Request
from sqlalchemy.orm import Session
from .database import get_db
from .models import Usuario
from .security import decode_token
from .models import RolEnum


def get_usuario_actual(request: Request, db: Session = Depends(get_db)) -> Usuario:
    token = request.cookies.get("session_token")
    if not token:
        raise HTTPException(status_code=401, detail="No autenticado")
    payload = decode_token(token)
    if payload is None:
        raise HTTPException(status_code=401, detail="Sesión inválida o expirada")
    sub = payload.get("sub")
    if sub is None:
        raise HTTPException(status_code=401, detail="Sesión inválida")
    usuario = db.query(Usuario).filter(Usuario.id == int(sub)).first()
    if usuario is None or not usuario.activo:
        raise HTTPException(status_code=401, detail="Usuario no válido")
    return usuario


def solo_admin(usuario: Usuario = Depends(get_usuario_actual)) -> Usuario:
    if usuario.rol != RolEnum.admin:
        raise HTTPException(status_code=403, detail="Solo administradores")
    return usuario

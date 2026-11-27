# Sistema de Tienda de Ropa

Sistema de inventario, caja y ventas para tienda de ropa.

## Stack
- **Backend**: Python + FastAPI
- **Base de datos**: PostgreSQL (producción) / SQLite (desarrollo local)
- **Frontend**: HTML + JS vanilla (sin frameworks)
- **Deploy**: Railway.app

## Correr localmente

```bash
cd backend
python -m venv venv
venv\Scripts\activate   # Windows
pip install -r requirements.txt
# crear .env con DATABASE_URL y SECRET_KEY
python seed.py
uvicorn app.main:app --reload
```

Abre http://localhost:8000

## Variables de entorno requeridas

```
DATABASE_URL=postgresql://...
SECRET_KEY=clave-secreta-aleatoria
ACCESS_TOKEN_EXPIRE_MINUTES=480
```

## Usuario inicial
- Email: `admin@tienda.com`
- Contraseña: `admin123` ← **cambiar después del primer login**

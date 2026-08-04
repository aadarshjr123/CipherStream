from fastapi import HTTPException, Request
from fastapi.security import HTTPBearer
from app.auth import verify_token

security = HTTPBearer()

def get_current_user(request: Request):
    auth_header = request.headers.get("Authorization")
    if not auth_header or not auth_header.startswith("Bearer "):
        raise HTTPException(401, "Missing token")

    try:
        token = auth_header.split(" ", 1)[1]
        return verify_token(token)
    except Exception:
        raise HTTPException(401, "Invalid token")

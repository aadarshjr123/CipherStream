import hmac
import hashlib
import os
import time

SECRET = os.getenv("SIGNED_URL_SECRET", "change-me-in-production").encode()
SIGNED_URL_EXPIRE_SECONDS = int(os.getenv("SIGNED_URL_EXPIRE_SECONDS", "3600"))

def generate_signed_url(path:str,expires_in: int = SIGNED_URL_EXPIRE_SECONDS):
    expires = int(time.time()) + expires_in
    data = f"{path}:{expires}".encode()

    signature = hmac.new(SECRET,data,hashlib.sha256).hexdigest()
    return f"{path}?expires={expires}&signature={signature}"

def verify_signature(path: str, expires:int,signature:str):
    if time.time() > int(expires):
        return False

    data = f"{path}:{expires}".encode()
    expected = hmac.new(SECRET,data,hashlib.sha256).hexdigest()

    return hmac.compare_digest(expected,signature)

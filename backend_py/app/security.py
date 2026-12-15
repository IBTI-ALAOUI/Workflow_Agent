"""
JWT + password hashing + AES-256-GCM encryption
"""
import os
import base64
import json
from datetime import datetime, timedelta
from typing import Optional

from jose import JWTError, jwt
from passlib.context import CryptContext
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.backends import default_backend

from .config import get_settings

settings = get_settings()
pwd_context = CryptContext(schemes=["bcrypt"], deprecated="auto")


# ── Password ──────────────────────────────────────────────────────────────────

def hash_password(password: str) -> str:
    return pwd_context.hash(password)


def verify_password(plain: str, hashed: str) -> bool:
    return pwd_context.verify(plain, hashed)


# ── JWT ───────────────────────────────────────────────────────────────────────

def create_access_token(data: dict, expires_minutes: Optional[int] = None) -> str:
    to_encode = data.copy()
    expire = datetime.utcnow() + timedelta(
        minutes=expires_minutes or settings.jwt_expires_minutes
    )
    to_encode["exp"] = expire
    return jwt.encode(to_encode, settings.jwt_secret, algorithm=settings.jwt_algorithm)


def decode_token(token: str) -> Optional[dict]:
    try:
        return jwt.decode(token, settings.jwt_secret, algorithms=[settings.jwt_algorithm])
    except JWTError:
        return None


# ── AES-256-GCM Encryption ────────────────────────────────────────────────────

def _derive_key() -> bytes:
    """Derive 32-byte AES key from the configured ENCRYPTION_KEY string."""
    from cryptography.hazmat.primitives import hashes
    from cryptography.hazmat.backends import default_backend
    digest = hashes.Hash(hashes.SHA256(), backend=default_backend())
    digest.update(settings.encryption_key.encode())
    return digest.finalize()


def encrypt(plaintext: str) -> str:
    """Encrypt a string → base64-encoded 'nonce:ciphertext'."""
    key = _derive_key()
    aesgcm = AESGCM(key)
    nonce = os.urandom(12)
    ct = aesgcm.encrypt(nonce, plaintext.encode(), None)
    # Format: base64(nonce) + ":" + base64(ciphertext)
    return base64.b64encode(nonce).decode() + ":" + base64.b64encode(ct).decode()


def decrypt(ciphertext: str) -> str:
    """Decrypt a 'nonce:ciphertext' base64 string."""
    key = _derive_key()
    aesgcm = AESGCM(key)
    nonce_b64, ct_b64 = ciphertext.split(":", 1)
    nonce = base64.b64decode(nonce_b64)
    ct = base64.b64decode(ct_b64)
    return aesgcm.decrypt(nonce, ct, None).decode()

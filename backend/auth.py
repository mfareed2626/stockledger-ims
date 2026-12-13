"""Salted SHA-256 password hashing, HS256 JWT and role-based access control."""
from __future__ import annotations
import base64
import hashlib
import hmac
import json
import os
import secrets
import time

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from .database import PROJECT_DIR, db

TOKEN_TTL_SECONDS = 8 * 60 * 60
PBKDF2_ROUNDS = 120_000
SECRET_FILE = PROJECT_DIR / ".jwt_secret"


def _load_secret() -> bytes:
    """Use STOCKLEDGER_SECRET, else a random key persisted across reloads."""
    env = os.getenv("STOCKLEDGER_SECRET")
    if env:
        return env.encode()
    if os.environ.get("VERCEL"):
        # Read-only filesystem and many instances: use a stable key so tokens
        # stay valid across instances. Set STOCKLEDGER_SECRET in production.
        return hashlib.sha256(b"stockledger-vercel-demo-secret").hexdigest().encode()
    if not SECRET_FILE.exists():
        SECRET_FILE.write_text(secrets.token_hex(32), encoding="utf-8")
    return SECRET_FILE.read_text(encoding="utf-8").strip().encode()


SECRET_KEY = _load_secret()
bearer = HTTPBearer(auto_error=False)


def hash_password(password: str, salt: str | None = None) -> str:
    salt = salt or secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode(), salt.encode(), PBKDF2_ROUNDS
    ).hex()
    return f"{salt}${digest}"


def verify_password(password: str, stored: str) -> bool:
    salt, _, _ = stored.partition("$")
    return hmac.compare_digest(hash_password(password, salt), stored)


def _b64encode(data: bytes) -> str:
    return base64.urlsafe_b64encode(data).rstrip(b"=").decode()


def _b64decode(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


def _sign(message: str) -> str:
    return _b64encode(hmac.new(SECRET_KEY, message.encode(), hashlib.sha256).digest())


def create_token(user_id: int, role: str) -> str:
    now = int(time.time())
    header = {"alg": "HS256", "typ": "JWT"}
    payload = {
        "sub": str(user_id),
        "role": role,
        "iat": now,
        "exp": now + TOKEN_TTL_SECONDS,
    }
    body = ".".join(
        _b64encode(json.dumps(part, separators=(",", ":")).encode())
        for part in (header, payload)
    )
    return f"{body}.{_sign(body)}"


def decode_token(token: str) -> dict:
    """Return the payload, or raise ValueError if invalid or expired."""
    try:
        header_b64, payload_b64, signature = token.split(".")
        expected = _sign(f"{header_b64}.{payload_b64}")
        if not hmac.compare_digest(signature.encode(), expected.encode()):
            raise ValueError("Bad signature")
        if json.loads(_b64decode(header_b64)).get("alg") != "HS256":
            raise ValueError("Unsupported algorithm")
        payload = json.loads(_b64decode(payload_b64))
        if payload["exp"] < time.time():
            raise ValueError("Token expired")
        return payload
    except (ValueError, KeyError, TypeError, AttributeError) as exc:
        raise ValueError("Invalid token") from exc


def get_current_user(
    credentials: HTTPAuthorizationCredentials | None = Depends(bearer),
) -> dict:
    unauthorized = HTTPException(
        status.HTTP_401_UNAUTHORIZED,
        "Your session is missing or has expired. Sign in again.",
        headers={"WWW-Authenticate": "Bearer"},
    )
    if credentials is None:
        raise unauthorized
    try:
        payload = decode_token(credentials.credentials)
    except ValueError:
        raise unauthorized
    # Read the user from the DB so role changes and deletions apply immediately.
    with db() as conn:
        row = conn.execute(
            "SELECT user_id, full_name, email, role FROM users WHERE user_id = ?",
            (payload["sub"],),
        ).fetchone()
    if row is None:
        raise unauthorized
    return dict(row)


def require_roles(*roles: str):
    def dependency(user: dict = Depends(get_current_user)) -> dict:
        if user["role"] not in roles:
            raise HTTPException(
                status.HTTP_403_FORBIDDEN,
                f"Your role ({user['role']}) cannot perform this action.",
            )
        return user

    return dependency

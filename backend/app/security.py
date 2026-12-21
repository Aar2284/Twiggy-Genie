"""Argon2 hashing, JWT encode/decode, current-user dependency, MCP bearer middleware.

Only password hashing is needed by seeding; token helpers are added with auth (2.2).
"""

from __future__ import annotations

from pwdlib import PasswordHash

_password_hash = PasswordHash.recommended()


def hash_password(password: str) -> str:
    return _password_hash.hash(password)


def verify_password(password: str, hashed: str) -> bool:
    return _password_hash.verify(password, hashed)

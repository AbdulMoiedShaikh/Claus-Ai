from __future__ import annotations

import secrets
from typing import Iterable

from fastapi import Depends, HTTPException, Request, status

LOOPBACK_HOSTS = {"127.0.0.1", "::1", "localhost", "testclient"}


def generate_launch_token() -> str:
    return secrets.token_urlsafe(32)


def is_loopback_client(host: str | None) -> bool:
    if not host:
        return True
    return host in LOOPBACK_HOSTS


def create_auth_dependency(expected_token: str | None, *, allowed_hosts: Iterable[str] = LOOPBACK_HOSTS):
    allowed = set(allowed_hosts)

    async def verify_request(request: Request) -> None:
        client_host = request.client.host if request.client else None
        if client_host and client_host not in allowed:
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="Access is restricted to local loopback connections.",
            )

        if not expected_token:
            return

        auth_header = request.headers.get("authorization", "")
        token_header = request.headers.get("x-claus-token", "")
        candidate = ""
        if auth_header.lower().startswith("bearer "):
            candidate = auth_header[7:].strip()
        elif token_header:
            candidate = token_header.strip()

        if not candidate or not secrets.compare_digest(candidate, expected_token):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Missing or invalid session token.",
            )

    return Depends(verify_request)

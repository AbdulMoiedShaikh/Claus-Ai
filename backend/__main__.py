from __future__ import annotations

import argparse
import json
import os
import socket
import sys

import uvicorn

from backend.app import create_app
from backend.security import generate_launch_token


def _bind_loopback_socket(port: int) -> socket.socket:
    sock = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    sock.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    sock.bind(("127.0.0.1", port))
    sock.listen(128)
    return sock


def main() -> None:
    parser = argparse.ArgumentParser(description="Run the Claus AI local FastAPI backend.")
    parser.add_argument("--port", type=int, default=0, help="Loopback port (0 = dynamic).")
    parser.add_argument("--token", type=str, default=None, help="Per-launch auth token.")
    parser.add_argument("--no-auth", action="store_true", help="Disable token auth (testing only).")
    parser.add_argument("--announce-json", action="store_true", help="Print ready JSON line with port.")
    args = parser.parse_args()

    token = None if args.no_auth else (args.token or os.getenv("CLAUS_API_TOKEN") or generate_launch_token())
    sock = _bind_loopback_socket(args.port)
    actual_port = sock.getsockname()[1]

    if args.announce_json:
        # Print only non-secret connection info (port & auth requirement); token is supplied by parent env or --token
        sys.stdout.write(
            json.dumps(
                {
                    "event": "claus_backend_ready",
                    "host": "127.0.0.1",
                    "port": actual_port,
                    "auth_required": bool(token),
                }
            )
            + "\n"
        )
        sys.stdout.flush()

    app = create_app(api_token=token)
    config = uvicorn.Config(
        app,
        host="127.0.0.1",
        port=actual_port,
        log_level="warning",
        access_log=False,  # Avoid logging paths/queries or sensitive data by default
    )
    server = uvicorn.Server(config)
    try:
        server.run(sockets=[sock])
    finally:
        sock.close()


if __name__ == "__main__":
    main()

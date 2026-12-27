#!/usr/bin/env python3
"""Start the Claus AI FastAPI backend on loopback 127.0.0.1:8765 for local development."""

from __future__ import annotations

import os
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))

import uvicorn
from backend.app import create_app


if __name__ == "__main__":
    token = os.getenv("CLAUS_API_TOKEN") or None
    port = int(os.getenv("CLAUS_PORT", "8765"))
    app = create_app(api_token=token)
    print(f"Claus AI backend listening on http://127.0.0.1:{port} (auth={'on' if token else 'off'})")
    uvicorn.run(app, host="127.0.0.1", port=port, access_log=False)

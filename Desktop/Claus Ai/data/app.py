import subprocess


def open_app(app_name: str) -> None:
    cleaned = (app_name or "").strip()
    if not cleaned:
        raise ValueError("App name cannot be empty.")
    if cleaned.startswith("-") or "\x00" in cleaned or "\n" in cleaned:
        raise ValueError("Invalid app name.")
    subprocess.run(["open", "-a", cleaned], check=True)

import webbrowser
from urllib.parse import quote_plus


def play_music(song: str) -> str:
    cleaned = (song or "").strip()
    if not cleaned:
        raise ValueError("Song name cannot be empty.")
    search_url = f"https://music.youtube.com/search?q={quote_plus(cleaned)}"
    webbrowser.open(search_url)
    return search_url

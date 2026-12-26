import subprocess
from pathlib import Path


_QUIT_APP = """
on run argv
    set appName to item 1 of argv
    tell application "System Events" to set runningApps to name of (every application process whose background only is false)
    set matches to {}
    repeat with processName in runningApps
        set processName to contents of processName as text
        if processName is appName or processName contains appName then
            set end of matches to processName
        end if
    end repeat
    if (count of matches) is not 1 then return false
    tell application (item 1 of matches) to quit
    return true
end run
"""

_CLOSE_WEBSITE = """
on run argv
    set targetURL to item 1 of argv
    tell application "System Events" to set runningApps to name of every application process
    repeat with browserName in {"Safari", "Google Chrome"}
        set appName to contents of browserName
        if runningApps contains appName then
            tell application appName
                repeat with browserWindow in windows
                    repeat with browserTab in tabs of browserWindow
                        if (URL of browserTab as text) contains targetURL then
                            close browserTab
                            return true
                        end if
                    end repeat
                end repeat
            end tell
        end if
    end repeat
    return false
end run
"""

_CLOSE_FILE = """
on run argv
    set targetName to item 1 of argv
    tell application "System Events"
        repeat with appProcess in application processes
            try
                repeat with appWindow in windows of appProcess
                    if (name of appWindow as text) contains targetName then
                        set closeButtons to buttons of appWindow whose subrole is "AXCloseButton"
                        if (count of closeButtons) > 0 then
                            perform action "AXPress" of item 1 of closeButtons
                            return true
                        end if
                    end if
                end repeat
            end try
        end repeat
    end tell
    return false
end run
"""


def _validate_target(value: str, label: str) -> str:
    cleaned = (value or "").strip()
    if not cleaned:
        raise ValueError(f"{label} cannot be empty.")
    if cleaned.startswith("-") or "\x00" in cleaned or "\n" in cleaned:
        raise ValueError(f"Invalid {label.lower()}.")
    return cleaned


def _run_osascript(script: str, argument: str) -> str:
    result = subprocess.run(
        ["osascript", "-e", script, "--", argument],
        capture_output=True,
        text=True,
        check=True,
    )
    return result.stdout.strip()


def open_file(filename: str) -> str:
    filename = _validate_target(filename, "File name")

    result = subprocess.run(
        ["mdfind", "-name", filename],
        capture_output=True,
        text=True,
        check=True,
    )
    matches = sorted(
        {
            str(Path(path))
            for path in result.stdout.splitlines()
            if Path(path).name.casefold() == filename.casefold()
        }
    )
    if not matches:
        raise FileNotFoundError(f"No indexed file named {filename} was found.")
    if len(matches) > 1:
        raise ValueError(f"More than one file is named {filename}; use a unique name.")

    subprocess.run(["open", matches[0]], check=True)
    return matches[0]


def close_app(app_name: str) -> bool:
    app_name = _validate_target(app_name, "App name")
    return _run_osascript(_QUIT_APP, app_name).casefold() == "true"


def close_website(url: str) -> bool:
    url = _validate_target(url, "Website URL")
    return _run_osascript(_CLOSE_WEBSITE, url).casefold() == "true"


def close_file(filename: str) -> bool:
    filename = _validate_target(filename, "File name")
    return _run_osascript(_CLOSE_FILE, filename).casefold() == "true"


def shutdown_mac() -> None:
    subprocess.run(
        ["osascript", "-e", 'tell application "System Events" to shut down'],
        check=True,
    )

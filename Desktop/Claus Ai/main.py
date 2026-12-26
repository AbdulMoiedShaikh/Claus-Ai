"""Claus AI terminal voice assistant entry point.

Refactored so importing this module has zero side effects (no API key requirement,
no infinite microphone loop, no macOS actions). Run directly with:
    python main.py
"""

from __future__ import annotations

import datetime
import os
import subprocess
import webbrowser
from pathlib import Path

from claus_learning_hub import hub
from data import (
    add_note,
    add_reminder,
    close_app,
    close_file,
    close_website,
    get_notes,
    get_reminders,
    open_app,
    open_file,
    parse_duration,
    parse_reminder,
    play_music,
    shutdown_mac,
    sites,
    start_reminder_service,
    start_timer,
    stop_reminder_service,
)


DEFAULT_MODEL = "gemini-2.5-flash"
DEFAULT_OPENROUTER_MODEL = "nvidia/nemotron-3.5-lightning:free"
SYSTEM_INSTRUCTION = "You are Claus, a helpful voice assistant. Keep answers concise."


def _ask_openrouter(prompt: str, model: str | None = None) -> str:
    import httpx
    from dotenv import load_dotenv

    load_dotenv()
    api_key = os.getenv("OPENROUTER_API_KEY", "").strip()
    if not api_key:
        raise RuntimeError("Set OPENROUTER_API_KEY in your environment or project .env file.")
    chosen_model = (model or os.getenv("CLAUS_MODEL") or DEFAULT_OPENROUTER_MODEL).strip()
    with httpx.Client(timeout=60.0) as http_client:
        resp = http_client.post(
            "https://openrouter.ai/api/v1/chat/completions",
            headers={
                "Authorization": f"Bearer {api_key}",
                "Content-Type": "application/json",
                "X-Title": "Claus AI",
            },
            json={
                "model": chosen_model,
                "messages": [
                    {"role": "system", "content": SYSTEM_INSTRUCTION},
                    {"role": "user", "content": prompt},
                ],
            },
        )
        resp.raise_for_status()
        data = resp.json()
    answer = data.get("choices", [{}])[0].get("message", {}).get("content", "")
    if not answer:
        raise ValueError("OpenRouter returned an empty response.")
    return str(answer)


def _create_chat_session():
    from dotenv import load_dotenv
    from google import genai
    from google.genai import types

    load_dotenv()
    api_key = os.getenv("GEMINI_API_KEY")
    if not api_key:
        raise RuntimeError("Set GEMINI_API_KEY in your environment or project .env file.")

    client = genai.Client(api_key=api_key)
    chat = client.chats.create(
        model=os.getenv("CLAUS_GEMINI_MODEL", DEFAULT_MODEL),
        config=types.GenerateContentConfig(system_instruction=SYSTEM_INSTRUCTION),
    )
    return client, chat


def ask_ai(prompt: str, chat=None) -> str:
    chosen_model = os.getenv("CLAUS_MODEL", "").strip()
    if "/" in chosen_model:
        return _ask_openrouter(prompt, model=chosen_model)
    owns_client = False
    client = None
    if chat is None:
        client, chat = _create_chat_session()
        owns_client = True
    try:
        response = chat.send_message(prompt)
        answer = response.text
        if not answer:
            raise ValueError("The AI returned an empty response.")
        return answer
    finally:
        if owns_client and client is not None:
            client.close()


def say(text: str) -> None:
    subprocess.run(["say", str(text)], check=True)


def listen_user() -> str:
    import speech_recognition as sr

    recognizer = sr.Recognizer()
    with sr.Microphone() as source:
        recognizer.pause_threshold = 1
        audio = recognizer.listen(source)
        try:
            print("Recognizing...")
            query = recognizer.recognize_google(audio, language="en-in")
            print(f"User said: {query}")
            return query
        except Exception:
            return ""


def run_voice_loop() -> None:
    from google.genai import errors

    client = None
    chat = None
    try:
        client, chat = _create_chat_session()
    except RuntimeError as exc:
        print(f"Warning: {exc} Local commands remain available.")

    say("Initializing Claus")
    start_reminder_service(say)
    try:
        while True:
            print("Listening...")
            query = listen_user()
            if not query:
                continue
            command = query.strip()
            lower = command.casefold()
            wake_word_used = False
            for wake_phrase in ("hey claus", "claus"):
                if lower == wake_phrase or any(
                    lower.startswith(wake_phrase + separator)
                    for separator in (" ", ",", ".", ":", "!", "?")
                ):
                    command = command[len(wake_phrase):].lstrip(" ,.!?:;")
                    lower = command.casefold()
                    wake_word_used = True
                    break

            if wake_word_used and not command:
                say("Yes? What can I help you with?")
                continue

            if lower.startswith("note "):
                try:
                    number = add_note(command[len("note "):])
                    say(f"Saved note {number}.")
                except (OSError, ValueError) as error:
                    say(str(error))
                continue
            if lower in {"show notes", "list notes"}:
                try:
                    notes = get_notes()
                    say(
                        "No saved notes."
                        if not notes
                        else " ".join(f"Note {number}: {note}." for number, note in enumerate(notes, 1))
                    )
                except (OSError, ValueError) as error:
                    say(str(error))
                continue
            if lower.startswith("set timer "):
                try:
                    start_timer(parse_duration(command[len("set timer "):]), say)
                    say("Timer started.")
                except ValueError as error:
                    say(str(error))
                continue
            if lower.startswith("remind me "):
                try:
                    text, due_at = parse_reminder(command)
                    add_reminder(text, due_at)
                    say(f"Reminder set for {due_at.strftime('%I:%M %p')}.")
                except (OSError, ValueError) as error:
                    say(str(error))
                continue
            if lower in {"show reminders", "list reminders"}:
                try:
                    reminders = get_reminders()
                    say("No pending reminders." if not reminders else " ".join(reminders))
                except (OSError, ValueError) as error:
                    say(str(error))
                continue

            if lower in {"shutdown", "shut down", "shut down mac", "shut down my mac", "shutdown my mac"}:
                say("Are you sure? Say confirm shutdown to shut down this Mac.")
                confirmation = listen_user().strip().casefold().strip(" .!?")
                if confirmation == "confirm shutdown":
                    say("Shutting down.")
                    try:
                        shutdown_mac()
                    except subprocess.CalledProcessError:
                        say("Shutdown failed. Allow Claus to control System Events in macOS settings.")
                    else:
                        break
                else:
                    say("Shutdown cancelled.")
                continue

            if lower.startswith("close file "):
                name = command[len("close file "):].strip()
                if not name:
                    say("Say close file followed by the file name.")
                else:
                    try:
                        closed = close_file(name)
                        say(f"Closed {name}" if closed else f"No open file window matched {name}.")
                    except (ValueError, subprocess.CalledProcessError):
                        say("Allow Claus Accessibility access in macOS Privacy and Security settings.")
                continue
            if lower.startswith("close "):
                name = command[len("close "):].strip()
                force_app = name.casefold().startswith("app ")
                force_website = name.casefold().startswith("website ")
                if force_app:
                    name = name[len("app "):].strip()
                elif force_website:
                    name = name[len("website "):].strip()

                site = None if force_app else next(
                    (item for item in sites if item[0].casefold() == name.casefold()),
                    None,
                )
                if force_website and not site:
                    say(f"I don't know the website {name}.")
                elif site:
                    try:
                        closed = close_website(site[1])
                        say(f"Closed {name}" if closed else f"No open tab found for {name}.")
                    except (ValueError, subprocess.CalledProcessError):
                        say("Allow Claus to control Safari or Google Chrome in macOS settings.")
                elif not name:
                    say("Say close followed by an app or website name.")
                else:
                    try:
                        closed = close_app(name)
                        say(f"Closed {name}" if closed else f"{name} is not running.")
                    except (ValueError, subprocess.CalledProcessError):
                        say("Allow Claus to control apps in macOS Privacy and Security settings.")
                continue
            if lower.startswith("open file "):
                name = command[len("open file "):].strip()
                try:
                    path = open_file(name)
                    say(f"Opening {Path(path).name}")
                except (FileNotFoundError, ValueError, subprocess.CalledProcessError) as error:
                    say(str(error))
                continue
            if lower.startswith("play "):
                song = command[len("play "):].strip()
                if song:
                    say(f"Searching for {song} on YouTube Music")
                    play_music(song)
                continue
            if "the time" in lower:
                str_time = datetime.datetime.now().strftime("%H:%M:%S")
                say(f"The time is {str_time}")
                continue
            if lower.startswith("open app "):
                name = command[len("open app "):].strip()
                if not name:
                    say("Say open app followed by the app name.")
                else:
                    try:
                        open_app(name)
                        say(f"Opening {name}")
                    except (ValueError, subprocess.CalledProcessError):
                        say(f"I couldn't find the app {name}.")
                continue
            if lower.startswith("open website "):
                name = command[len("open website "):].strip()
                site = next((item for item in sites if item[0].casefold() == name.casefold()), None)
                if site:
                    say(f"Opening {name}")
                    webbrowser.open(site[1])
                else:
                    say(f"I don't know the website {name}.")
                continue
            if lower.startswith("open "):
                name = command[len("open "):].strip()
                site = next((item for item in sites if item[0].casefold() == name.casefold()), None)
                if site:
                    say(f"Opening {site[0]}")
                    webbrowser.open(site[1])
                elif name:
                    try:
                        open_app(name)
                        say(f"Opening {name}")
                    except (ValueError, subprocess.CalledProcessError):
                        say(f"I couldn't find {name}.")
                continue
            if lower.startswith("learn "):
                payload = command[len("learn "):].strip()
                if " as " in payload:
                    text, intent = payload.rsplit(" as ", 1)
                    try:
                        hub.add_example(text.strip(), intent.strip(), source="speech")
                        say(f"Learned {text.strip()} as {intent.strip()}.")
                    except ValueError as error:
                        say(str(error))
                else:
                    say("Say learn followed by text as intent.")
                continue
            if lower.startswith("ask ") or wake_word_used:
                question = command[len("ask "):].strip() if lower.startswith("ask ") else command
                if question:
                    if chat is None:
                        say("Gemini API key is not configured.")
                        continue
                    say(f"Thinking about {question}")
                    try:
                        answer = ask_ai(question, chat=chat)
                    except errors.APIError:
                        say("Google AI Studio returned an error.")
                    except ValueError as error:
                        say(str(error))
                    else:
                        say(answer)
                continue
    except KeyboardInterrupt:
        print("\nStopping Claus...")
    finally:
        stop_reminder_service()
        if client is not None:
            client.close()


if __name__ == "__main__":
    run_voice_loop()

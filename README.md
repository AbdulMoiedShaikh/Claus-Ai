# Claus AI — macOS Desktop Assistant

Claus AI is a local-first macOS desktop chatbot and assistant combining a **FastAPI** Python backend (reusing your existing `data/` and `claus_learning_hub.py` modules), a **React 19 + TypeScript** UI inspired by the cool-paper & rose design system, and a **Tauri 2** macOS desktop shell.

---

## Architecture

- **`data/`** — Existing macOS automation & productivity modules preserved and enhanced safely:
  - `app.py` / `mac.py` — Open/close apps, Spotlight file open, close file windows, close Safari/Chrome tabs, confirmed shutdown (parameterized `osascript` with input validation).
  - `music.py` — YouTube Music search in default browser.
  - `productivity.py` — Thread-safe notes & reminders (`assistant_data.json`), managed reminder watcher lifecycle, live timer registry with cancellation.
  - `sites.py` — 100+ known website definitions.
  - Original `Claus_learning.db` and `jarvis_learning.db` are **never modified or deleted**.
- **`claus_learning_hub.py`** — Lazy-initialized `scikit-learn` (`TfidfVectorizer` + `SGDClassifier`) intent hub stored in `~/Library/Application Support/Claus/`.
- **`backend/`** — FastAPI local service bound strictly to `127.0.0.1` with:
  - Per-launch Bearer token authentication (`CLAUS_API_TOKEN`)
  - Restricted CORS allowlist (`tauri://localhost`, local dev ports)
  - SQLite WAL storage for conversations, messages, action history, notifications, and non-secret preferences
  - Gemini API integration with SSE streaming, cancellation, and graceful missing-key degradation (local commands work offline!)
  - Explicit allowlisted action engine with single-use confirmation tokens for `shutdown_mac`
  - One-shot, opt-in voice service (never auto-activates on launch, never retains audio)
  - Keychain-backed Gemini API key configuration (`keyring`), falling back to a `0600` local file or `.env` (keys are never returned or logged)
- **Local Claus Code** — An optional workspace-aware coding assistant powered by Ollama and `qwen2.5-coder:7b`. It searches eligible source and documentation files in this repository, sends bounded excerpts only to Ollama on `127.0.0.1`, and returns proposed explanations/patches. It is read-only: it does not edit files or run commands.
- **Local document learning** — Add PDF, DOCX, and TXT files from the chat home page. Claus extracts text, retrieves relevant passages, and answers or summarizes with a small local `SmolLM2 1.7B` model through Apple MLX. Document questions never fall back to Gemini or Qwen. Uploads automatically start a local LoRA fine-tune; the library stays searchable while the model is idle, and questions pause during training.
- **`frontend/`** — React 19 + TypeScript + Vite + Tailwind CSS v4:
  - Logo-matched monochrome palette with white surfaces and near-black accents, plus restrained blue for links, focus rings, and analytics; uses `Hanken Grotesk`, `Inter`, and `JetBrains Mono`
  - Slim 64px left nav rail, searchable conversation sidebar, max-760px answer column, 320px contextual right rail
  - **Radiant Prompt Input** with rotating conic-gradient border, quick command menu, model chip, opt-in mic control, and stop/send button
  - **Performance Visualiser** using the authentic blueprint `PlotReveal` sketch-to-UI loader backed by live `/api/metrics` data + Replay button
  - Supporting panels: Notes, Reminders, Timers, Intent Learning Hub, Known Websites, Settings, and About
- **`src-tauri/`** — Tauri 2 macOS shell that spawns the FastAPI backend on a dynamic loopback port with a per-launch token, handles readiness checks, supports restart, and stops the child process on exit.
- **`main.py`** — Refactored CLI voice entry point (safe to import with zero side effects).

---

## Local Data Storage

All user data is stored under `~/Library/Application Support/Claus/`:

| Data | Path |
| --- | --- |
| Conversations, messages, actions, preferences, notifications | `claus_chat.db` (SQLite WAL) |
| Notes & reminders | `assistant_data.json` |
| Intent learning examples | `Claus_learning.db` (migrated safely from repo copy without modifying original) |
| Trained intent model | `Claus_learning_model.pkl` |
| Document text index | `documents.db` (extracted passages and metadata; local Application Support) |
| Uploaded originals, base model, training data, fine-tuned adapter | Chosen Google Drive for Desktop folder under `Claus AI/` |
| Gemini API key (when saved in UI) | macOS Keychain (`service="ClausAI"`, `account="GEMINI_API_KEY"`) or `0600` `secrets.json` |

The first document-model use downloads the small 1.7B base model into `Models/base-model` in the selected Drive folder. Fine-tuning uses MLX LoRA on Apple silicon and saves source-verified Q&A training data and the adapter there. Drive for Desktop will sync those files to your Google account; choose a Drive folder with enough free space. The chat prompt and reply for document questions are excluded from Supabase account-activity logging. Scanned/image-only PDFs are not OCR'd and must contain selectable text.

---

## Installation & Setup

### 1. Python backend environment

```bash
cd "/Users/abdulmshaikh/Desktop/Claus Ai"
uv venv --python python3 --system-site-packages .venv-app
uv pip install --python .venv-app/bin/python -r requirements.txt
```

> **Note:** Your original `.venv/` contained a broken `pip` shebang from an earlier folder rename (`Jarvis Ai`). `.venv-app/` is a clean replacement that includes `fastapi`, `uvicorn`, `pydantic`, `google-genai`, `scikit-learn`, `SpeechRecognition`, `keyring`, `pytest`, and `httpx`.
> For live microphone capture in Python, install PortAudio (`brew install portaudio`) and `PyAudio` into `.venv-app` (or ensure your Python environment provides `pyaudio`).
> On Apple silicon, `requirements.txt` also installs `mlx-lm[train]` for local document Q&A and LoRA fine-tuning. Other platforms can still use the rest of Claus, but this local model requires an Apple silicon Mac.

### 2. Frontend dependencies

```bash
cd frontend
npm install
```

### 3. Run in development (Backend + React UI)

```bash
chmod +x scripts/dev.sh scripts/build_macos.sh
./scripts/dev.sh
```

The script generates a per-launch token, starts FastAPI on `127.0.0.1:8765`, and prints the local URL with `?token=...` to open in your browser.

### 4. Run the test suite

```bash
.venv-app/bin/pytest -v tests
```

### 5. Build frontend typecheck & production bundle

```bash
cd frontend
npm run build
```

### 6. Build the native macOS Tauri 2 app bundle

Requires **Rust / Cargo** (`rustc` + `cargo`) installed on macOS:

```bash
curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh
./scripts/build_macos.sh
```

The script builds the `.app` bundle without requiring Finder automation. To build a DMG as well, run `npx --yes @tauri-apps/cli@2 build` after allowing Terminal to control Finder in **System Settings → Privacy & Security → Automation**.

> **Signing & notarization:** Local builds are **unsigned** and **not notarized** unless you configure an Apple Developer ID certificate (`APPLE_SIGNING_IDENTITY`) and notarization credentials.

---

## macOS Permissions

Claus requests permissions only when you invoke a feature that requires them:

- **Microphone** — System Settings → Privacy & Security → Microphone (only when clicking the mic button).
- **Automation** — Needed for System Events (quitting apps, confirmed shutdown) and closing Safari/Chrome tabs.
- **Accessibility** — Needed only for closing open file windows by name.

---

## API Key Configuration

- Never commit `.env` or paste keys into frontend code.
- Configure your `GEMINI_API_KEY` either in the existing project `.env` file, as an environment variable, or inside **Settings → Gemini API Key** (stored in macOS Keychain).
- The UI only displays `Configured (source)` / `Not configured` — never the key value.
- All local Claus features (notes, reminders, timers, app/file/website actions, YouTube Music search, intent learning) work even without a Gemini API key.

## Local PDF and Document Learning

1. Install and sign in to **Google Drive for Desktop**.
2. In the chat home page, expand **My documents** and choose the folder Google Drive syncs. Claus creates a `Claus AI/` subfolder for uploaded files, the downloaded base model, training data, and the fine-tuned adapter.
3. Add up to 10 PDF, DOCX, or TXT files per upload (20 MB maximum per file). Newly uploaded documents are indexed immediately and start a background local fine-tune. Select the documents to include beside the prompt, then ask a question or request a summary.

The first answer or fine-tune downloads `mlx-community/SmolLM2-1.7B-Instruct` into the chosen Drive folder, so an internet connection is needed once. The model uses local Apple MLX; no Gemini or Qwen request is made for selected document questions. The extracted text index stays in local Application Support, while the original files, generated training data, base weights, and adapter are in the Drive-synced folder. Removing a source file does not automatically erase information already learned by an adapter; retrain after removing documents to create the next active adapter. Uploading documents to a Drive-synced folder means Google Drive will sync their contents to your account.

## Local Coding Assistant

The **Code AI** section uses the locally installed `qwen2.5-coder:7b` model through Ollama. Start Ollama before launching Claus:

```bash
ollama serve
ollama pull qwen2.5-coder:7b
```

The Ollama service must be reachable at `http://127.0.0.1:11434`. Claus Code only reads source/documentation files inside this repository; it excludes environment files, hidden directories, databases, dependencies, and build output, and redacts common API-key formats before building context. Questions and selected excerpts are sent to the local Ollama service, not an external model provider. The first version only suggests changes; it does not write files, execute shell commands, make commits, or automatically collect fine-tuning data. Review generated code before applying it.

Claus Code uses a coding-focused system prompt that favors small, repository-grounded suggestions and explicitly avoids guessing when relevant source is missing. Ollama generation is configured with temperature `0.1`, a `4096`-token context, and a `384`-token output cap to keep routine responses concise. This tunes inference only; it does not fine-tune or alter the Qwen model. Ask for focused changes if a longer patch is needed.

## Google Sign-in & Account Activity (Optional)

Claus can use Supabase Auth for Google sign-in and Supabase Postgres for account-scoped activity history. Local SQLite remains the source for the desktop app's working conversations and local productivity data; signed-in chat prompts, replies, and app activity are additionally written to Supabase. Each activity record is protected by row-level security and belongs to the authenticated Supabase user.

1. Create a Supabase project and enable **Google** under **Authentication → Providers**.
2. In the Google OAuth client, use the Supabase project's callback URL (`https://<project-ref>.supabase.co/auth/v1/callback`) as an authorized redirect URI.
3. In Supabase **Authentication → URL Configuration**, allow the web app origin and `claus://auth/callback` as redirect URLs.
4. Apply `supabase/migrations/202606120001_activity_events.sql` to the project using the Supabase SQL editor or CLI.
5. Create `frontend/.env.local` with the project's public URL and anon/publishable key:

   ```dotenv
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<public-anon-or-publishable-key>
   ```

6. Configure the Google OAuth client ID and secret in the Supabase Google provider settings, then restart the frontend or rebuild the app.

Never put a Supabase service-role key in the frontend or commit OAuth credentials. When these public frontend settings are absent, Claus shows a disabled Google sign-in option and offers an explicitly labeled local preview. Native macOS OAuth opens the system browser and returns through the `claus://auth/callback` deep link. OS app/file controls are gated to macOS; chat and account activity can be used on other detected platforms when the FastAPI backend is reachable.

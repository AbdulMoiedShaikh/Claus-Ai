#![cfg_attr(not(debug_assertions), windows_subsystem = "windows")]

use rand::{distributions::Alphanumeric, Rng};
use serde::{Deserialize, Serialize};
use std::io::{BufRead, BufReader};
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::Mutex;
use std::time::Duration;
use tauri::{Manager, RunEvent, State};

#[derive(Clone, Serialize)]
struct BackendConnection {
    base_url: String,
    token: String,
}

#[derive(Deserialize)]
struct ReadyEvent {
    event: String,
    host: String,
    port: u16,
}

struct BackendState {
    child: Option<Child>,
    connection: Option<BackendConnection>,
}

fn generate_token() -> String {
    rand::thread_rng()
        .sample_iter(&Alphanumeric)
        .take(40)
        .map(char::from)
        .collect()
}

fn locate_project_root() -> PathBuf {
    if let Ok(explicit) = std::env::var("CLAUS_PROJECT_DIR") {
        return PathBuf::from(explicit);
    }
    // During `tauri dev`, current_dir is usually repo root or src-tauri
    let cwd = std::env::current_dir().unwrap_or_else(|_| PathBuf::from("."));
    if cwd.join("backend").is_dir() {
        return cwd;
    }
    if let Some(parent) = cwd.parent() {
        if parent.join("backend").is_dir() {
            return parent.to_path_buf();
        }
    }
    PathBuf::from(".")
}

fn locate_python(root: &PathBuf) -> PathBuf {
    if let Ok(explicit) = std::env::var("CLAUS_PYTHON") {
        return PathBuf::from(explicit);
    }
    let venv_app = root.join(".venv-app").join("bin").join("python");
    if venv_app.exists() {
        return venv_app;
    }
    let venv = root.join(".venv").join("bin").join("python");
    if venv.exists() {
        return venv;
    }
    PathBuf::from("python3")
}

fn spawn_backend(state: &mut BackendState) -> Result<BackendConnection, String> {
    stop_backend(state);

    let root = locate_project_root();
    let python = locate_python(&root);
    let token = generate_token();

    let mut child = Command::new(&python)
        .current_dir(&root)
        .env("CLAUS_API_TOKEN", &token)
        .args(["-m", "backend", "--port", "0", "--announce-json"])
        .stdout(Stdio::piped())
        .stderr(Stdio::inherit())
        .spawn()
        .map_err(|e| format!("Failed to start Python backend ({}): {e}", python.display()))?;

    let stdout = child
        .stdout
        .take()
        .ok_or_else(|| "Backend stdout pipe unavailable.".to_string())?;
    let mut reader = BufReader::new(stdout);
    let mut line = String::new();

    // Wait for explicit JSON readiness event from FastAPI launcher
    for _ in 0..10 {
        line.clear();
        let bytes = reader
            .read_line(&mut line)
            .map_err(|e| format!("Failed reading backend startup status: {e}"))?;
        if bytes == 0 {
            let _ = child.kill();
            return Err("Backend exited before reporting readiness.".to_string());
        }
        if let Ok(evt) = serde_json::from_str::<ReadyEvent>(line.trim()) {
            if evt.event == "claus_backend_ready" {
                let conn = BackendConnection {
                    base_url: format!("http://{}:{}", evt.host, evt.port),
                    token,
                };
                state.child = Some(child);
                state.connection = Some(conn.clone());
                std::thread::sleep(Duration::from_millis(120));
                return Ok(conn);
            }
        }
    }

    let _ = child.kill();
    Err("Timed out waiting for Claus backend ready event.".to_string())
}

fn stop_backend(state: &mut BackendState) {
    if let Some(mut child) = state.child.take() {
        let _ = child.kill();
        let _ = child.wait();
    }
    state.connection = None;
}

#[tauri::command]
fn get_backend_connection(state: State<'_, Mutex<BackendState>>) -> Result<BackendConnection, String> {
    let mut guard = state
        .lock()
        .map_err(|_| "Backend state lock poisoned.".to_string())?;
    if let Some(conn) = guard.connection.clone() {
        return Ok(conn);
    }
    spawn_backend(&mut guard)
}

#[tauri::command]
fn restart_backend(state: State<'_, Mutex<BackendState>>) -> Result<BackendConnection, String> {
    let mut guard = state
        .lock()
        .map_err(|_| "Backend state lock poisoned.".to_string())?;
    spawn_backend(&mut guard)
}

fn main() {
    let app = tauri::Builder::default()
        .plugin(tauri_plugin_deep_link::init())
        .plugin(tauri_plugin_dialog::init())
        .plugin(tauri_plugin_opener::init())
        .manage(Mutex::new(BackendState {
            child: None,
            connection: None,
        }))
        .setup(|app| {
            let state = app.state::<Mutex<BackendState>>();
            if let Ok(mut guard) = state.lock() {
                if let Err(err) = spawn_backend(&mut guard) {
                    eprintln!("[Claus] Backend startup warning: {err}");
                }
            }
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            get_backend_connection,
            restart_backend
        ])
        .build(tauri::generate_context!())
        .expect("Failed to build Claus AI desktop application");

    app.run(|app_handle, event| {
        if let RunEvent::Exit = event {
            let state = app_handle.state::<Mutex<BackendState>>();
            if let Ok(mut guard) = state.lock() {
                stop_backend(&mut guard);
            };
        }
    });
}

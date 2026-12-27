#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"

if [ -x "$HOME/.cargo/bin/cargo" ]; then
  export PATH="$HOME/.cargo/bin:$PATH"
fi

echo "1/3 Type-checking & building React frontend..."
npm --prefix "$ROOT/frontend" run build

echo "2/3 Checking Rust/Cargo availability for Tauri 2 macOS bundle..."
if ! command -v cargo >/dev/null 2>&1; then
  echo "ERROR: Rust/Cargo is not installed on this Mac."
  echo "Install Rust via: curl --proto '=https' --tlsv1.2 -sSf https://sh.rustup.rs | sh"
  echo "Then install the Tauri CLI: npm install -D @tauri-apps/cli (or cargo install tauri-cli)"
  echo "And run: npx tauri build"
  exit 1
fi

echo "3/3 Building Tauri 2 macOS app bundle..."
cd "$ROOT"
npx --yes @tauri-apps/cli@2 build --bundles app
echo "Note: The .app is unsigned unless APPLE_SIGNING_IDENTITY is configured."
echo "DMG packaging is optional and requires Terminal permission to control Finder in macOS Automation settings."

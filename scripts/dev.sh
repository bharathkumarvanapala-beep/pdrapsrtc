#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
BACKEND_DIR="${PROJECT_ROOT}/backend"
FRONTEND_DIR="${PROJECT_ROOT}/frontend"

if ! command -v node >/dev/null 2>&1; then
  echo "Error: Node.js is required on PATH." >&2
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "Error: npm is required on PATH." >&2
  exit 1
fi

if [ ! -d "${BACKEND_DIR}/node_modules" ]; then
  echo "Installing backend dependencies..."
  npm --prefix "${BACKEND_DIR}" install
fi
if [ ! -d "${FRONTEND_DIR}/node_modules" ]; then
  echo "Installing frontend dependencies..."
  npm --prefix "${FRONTEND_DIR}" install
fi

if [ ! -f "${BACKEND_DIR}/.env" ]; then
  echo "Note: backend/.env not found; using built-in development defaults. Copy backend/.env.example to backend/.env to customize."
fi

BACKEND_PID=""
cleanup() {
  if [ -n "${BACKEND_PID}" ] && kill -0 "${BACKEND_PID}" 2>/dev/null; then
    echo "Stopping backend watcher (PID ${BACKEND_PID})..."
    kill "${BACKEND_PID}" 2>/dev/null || true
    wait "${BACKEND_PID}" 2>/dev/null || true
  fi
}
trap cleanup EXIT INT TERM

(
  cd "${BACKEND_DIR}"
  exec node --watch src/server.js
) &
BACKEND_PID=$!
echo "Started backend watcher (PID ${BACKEND_PID}) on http://localhost:4000"

cd "${FRONTEND_DIR}"
npm run dev

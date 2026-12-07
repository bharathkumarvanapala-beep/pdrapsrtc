# APSRTC Smart Track — Deployment & Operations Guide

**Date:** 2026-12-01

This guide documents local development scripts, container build manifests, Nginx reverse-proxy security hardening, and production environment requirements.

---

## 1. Local Development (Without Docker)

### Prerequisites
- Node.js `20.19+` / `22.12+` (verified on Node `v24.x` in workspace)
- Optional: MongoDB (`MONGODB_URI`); when omitted, the API runs against the in-memory demonstration repository.

### Quick Start Scripts
- **Windows PowerShell**: `./scripts/dev.ps1` (installs missing `node_modules`, starts backend `--watch` job, runs Vite dev server, cleans up backend on exit).
- **Linux / macOS**: `./scripts/dev.sh` (same flow using POSIX trap cleanup).

### Manual Start
```sh
cd backend && npm install && npm run dev
cd frontend && npm install && npm run dev
```
- Frontend dev URL: `http://localhost:5173` (proxies `/api` and `/socket.io` to `http://localhost:4000`).
- Health check: `http://localhost:4000/api/health`.

---

## 2. Container Deployment (`docker-compose.yml`)

### Hardened Defaults
- `docker-compose.yml` defaults to **non-demo production posture**:
  - `NODE_ENV=${NODE_ENV:-production}`
  - `DEMO_MODE=${DEMO_MODE:-false}`
  - `GPS_SIMULATION_ENABLED=${GPS_SIMULATION_ENABLED:-false}`
- **Required secrets** (set in root `.env` or deployment secret manager — never committed):
  - `JWT_SECRET` (minimum 32 characters when `NODE_ENV=production`)
  - `MONGO_INITDB_ROOT_USERNAME` / `MONGO_INITDB_ROOT_PASSWORD` / `MONGO_INITDB_DATABASE` (uses `?authSource=admin`)
- Only `frontend` (`${FRONTEND_PORT:-8080}:80`) exposes a host port; `mongo` and `backend` stay on the internal Compose network with `no-new-privileges:true` and container healthchecks.
- For **local Compose demo mode**, override `NODE_ENV=development`, `DEMO_MODE=true`, and `GPS_SIMULATION_ENABLED=true`.
- Both `backend/Dockerfile` (non-root `node` user) and `frontend/Dockerfile` use `COPY package.json package-lock.json` + `npm ci` and image `HEALTHCHECK` probes.

---

## 3. Reverse Proxy & Security Headers (`frontend/nginx.conf`)

- Disabled `server_tokens`, set `client_max_body_size 2m`.
- Security headers (`always`):
  - `X-Frame-Options: DENY`
  - `X-Content-Type-Options: nosniff`
  - `Referrer-Policy: strict-origin-when-cross-origin`
  - `Permissions-Policy: camera=(), microphone=(), geolocation=(self)`
  - `Content-Security-Policy` allowing `'self'`, Google Fonts (`https://fonts.googleapis.com`, `https://fonts.gstatic.com`), OSM tiles (`https://*.tile.openstreetmap.org`), `data:`/`blob:` images, `ws:`/`wss:` Socket.IO, `frame-ancestors 'none'`, and `object-src 'none'`.
- Proxy headers for `/api/` and `/socket.io/`: `X-Real-IP`, `X-Forwarded-For`, `X-Forwarded-Proto`, `X-Forwarded-Host`, plus WebSocket `Upgrade` / `$connection_upgrade` handling (matched by Express `app.set('trust proxy', 1)`).

---

## 4. Environment & Verification Boundary

- **Verified locally**: `node --test backend/test/*.test.js` (46/46), `npm --prefix frontend test` (9/9), `node --test offline-preview/test/*.test.mjs` (10/10), `npm --prefix frontend run build` (2907 modules, `1.06s`), PowerShell AST parse (`scripts/dev.ps1`), and LF line endings (`scripts/dev.sh`, `frontend/nginx.conf`).
- **Not exercised in this environment**: `docker` CLI, `bash`, and a live `mongod` instance are not installed on PATH in this environment, so `docker compose up --build` and live MongoDB runtime persistence remain unexecuted here. Terminate TLS/HSTS at an upstream load balancer before any public deployment.

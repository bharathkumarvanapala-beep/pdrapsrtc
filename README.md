# APSRTC Smart Track

A transport information and fleet intelligence demonstration platform. It combines local sample data, publicly referenced Paderu/APSRTC corridor metadata, optional Google Maps Platform road routing/maps, real-time GPS telemetry ingestion, and a grounded multilingual (English / Telugu / Hindi) AI assistant. It does **not** connect to live APSRTC or OPRS operational systems.

## Project structure

```text
frontend/         React, Vite, Tailwind CSS, React Router, Recharts, Google Maps / Leaflet and Socket.IO client
backend/          Express 5 API, Mongoose/MongoDB, Socket.IO, JWT auth, GPS ingest, Google Routes proxy and Zod validation
offline-preview/  Zero-dependency static browser preview and Node logic tests
scripts/          Cross-platform local development helpers (dev.ps1, dev.sh)
docs/             Architecture, API, security, data sources and deployment notes
```

## Requirements

- **Node.js 20.19+** (or **22.12+ / 24 LTS**) and **npm**
- **MongoDB 8+** (optional for local development; if `MONGODB_URI` is omitted, the API runs in in-memory mode and `/api/health` reports `not_configured`)
- **Docker** with **Compose v2** (optional, for containerized deployment)
- **Google Cloud / Google Maps Platform API keys** (optional; the app automatically falls back to Leaflet + OpenStreetMap tiles and corridor-polyline distance estimates when keys are omitted)

## Environment configuration

### Backend (`backend/.env`)

Copy `backend/.env.example` to `backend/.env` before customizing local backend settings:

- **PowerShell (Windows):** `Copy-Item backend\.env.example backend\.env`
- **Bash (Linux/macOS):** `cp backend/.env.example backend/.env`

| Variable | Default | Notes |
|---|---|---|
| `PORT` | `4000` | Backend HTTP and Socket.IO port |
| `NODE_ENV` | `development` | `development`, `test`, or `production` |
| `CLIENT_ORIGIN` | `http://localhost:5173` | Allowed CORS and Socket.IO origin (`http://localhost:8080` behind Docker Nginx) |
| `MONGODB_URI` | *(empty)* | Optional in dev; e.g. `mongodb://<user>:<pass>@127.0.0.1:27017/apsrtc_smart_track?authSource=admin` |
| `JWT_SECRET` | *(empty)* | Required (`>= 32` chars) when `NODE_ENV=production`; recommended in dev so tokens survive restarts |
| `DEMO_MODE` | `true` | Enables `/api/auth/demo-session` in dev; **must be `false` when `NODE_ENV=production`** |
| `GPS_SIMULATION_ENABLED` | `true` | Starts the 5-second simulated GPS emitter (`gpsSource: "simulated"`) |
| `GOOGLE_MAPS_SERVER_API_KEY` | *(empty)* | Optional **server-only** key for Google Routes API / Places API (New); never expose in `VITE_*` |
| `GPS_INGEST_API_KEY` | *(empty)* | Optional shared secret (`x-gps-api-key` header) for hardware/gateway `POST /api/gps/ingest` |
| `GPS_LIVE_MAX_AGE_SECONDS` | `60` | Max fix age (seconds) considered `live` |
| `GPS_AGING_MAX_AGE_SECONDS` | `180` | Max fix age (seconds) considered `aging` |
| `GPS_STALE_MAX_AGE_SECONDS` | `300` | Max fix age (seconds) before marking `unavailable` |

### Frontend (`frontend/.env`)

Copy `frontend/.env.example` to `frontend/.env` if enabling browser-side Google Maps:

- **PowerShell (Windows):** `Copy-Item frontend\.env.example frontend\.env`
- **Bash (Linux/macOS):** `cp frontend/.env.example frontend/.env`

| Variable | Default | Notes |
|---|---|---|
| `VITE_GOOGLE_MAPS_API_KEY` | *(empty)* | Optional browser key for Maps JavaScript API; falls back to Leaflet + OpenStreetMap when empty |
| `VITE_GOOGLE_MAPS_MAP_ID` | *(empty)* | Optional Google Cloud Map ID for styled maps / Advanced Markers |

## Google Maps Platform setup, billing & key restrictions

Google Maps Platform is **optional**. Without API keys, `MapShell` renders OpenStreetMap via Leaflet and backend journey calculations use verified corridor polylines (`distanceSource: "corridor-polyline"`).

To enable live Google Maps rendering and Google Routes API road distances:

1. **Google Cloud Billing & Quotas**: Enable billing on your Google Cloud project and configure monthly budget alerts / per-minute API quotas before enabling keys in production.
2. **Enable Required APIs**:
   - Browser key: **Maps JavaScript API** (and **Places API** if client autocomplete widgets are enabled).
   - Server key: **Routes API** (`computeRoutes`) and **Places API (New)**.
3. **Use Two Separate Restricted Keys** (never share one unrestricted key):
   - **`VITE_GOOGLE_MAPS_API_KEY` (Browser Key)**: Set **Application restrictions** to **HTTP referrers (websites)** (e.g. `http://localhost:5173/*`, `http://localhost:8080/*`, `https://your-domain/*`) and **API restrictions** to **Maps JavaScript API** only. Note `frontend/nginx.conf` preserves `Referrer-Policy: strict-origin-when-cross-origin` so referrer checks succeed.
   - **`GOOGLE_MAPS_SERVER_API_KEY` (Server Key)**: Set **Application restrictions** to your backend server **IP address(es)** and **API restrictions** to **Routes API** + **Places API (New)**. Never place this key in `frontend/.env*` or any `VITE_*` variable; `/api/maps/config` never returns it.

## Real-time GPS tracking & ingestion

- **Authenticated Hardware / Gateway Ingest**: `POST /api/gps/ingest` accepts `{ busId | registrationNumber | serviceNumber, lat, lng, speedKph, heading, accuracyMeters, recordedAt, tripId?, provider? }` and requires either a matching `x-gps-api-key` header (`GPS_INGEST_API_KEY`) or an `admin` JWT.
- **Crew App Ping**: `POST /api/crew/gps` requires a `crew` JWT and records updates with `gpsSource: "crew-gps"`.
- **Freshness & Source Separation**: Updates write `VehicleLocation` history and compute `trackingStatus` (`live` `<= 60s`, `aging` `<= 180s`, `stale` `<= 300s`, `unavailable` `> 300s` or no fix, `simulated` for simulator buses). Simulated GPS ticks never overwrite actively reporting genuine/crew GPS buses.

## Start local development

### One-command helpers

- **Windows (PowerShell):**
  ```powershell
  .\scripts\dev.ps1
  ```
- **Linux / macOS (Bash):**
  ```sh
  chmod +x scripts/dev.sh
  ./scripts/dev.sh
  ```

Both helpers check for `node`/`npm`, install missing `node_modules` if needed, start the backend watcher on `http://localhost:4000`, and run the Vite dev server on `http://localhost:5173` (stopping the backend cleanly on exit).

### Manual terminals

```sh
cd backend
npm install
npm run dev
```

In a second terminal:

```sh
cd frontend
npm install
npm run dev
```

- Frontend dev server: `http://localhost:5173` (proxies `/api` and `/socket.io` to `http://localhost:4000`)
- Backend health check: `http://localhost:4000/api/health`

### Offline dependency-free preview

```sh
node offline-preview/server.mjs
```

## Build and test

```sh
# Backend unit and integration tests
npm --prefix backend test

# Frontend unit tests
npm --prefix frontend test

# Frontend production build (outputs to frontend/dist/)
npm --prefix frontend run build

# Offline preview logic tests
node --test offline-preview/test/*.test.mjs
```

## Docker Compose deployment

`docker-compose.yml` runs `mongo` (authenticated), `backend` (non-root Node 24 Alpine), and `frontend` (Nginx 1.27 Alpine reverse proxy on port `8080`) with healthchecks, CSP allowing Google Maps + OSM fallback, and hardened defaults (`NODE_ENV=production`, `DEMO_MODE=false`, `GPS_SIMULATION_ENABLED=false`, no exposed MongoDB or backend host ports).

1. Create a root `.env` file (ignored by Git and Docker build contexts):
   ```env
   MONGO_INITDB_ROOT_USERNAME=apsrtc_admin
   MONGO_INITDB_ROOT_PASSWORD=replace-with-a-strong-database-password
   MONGO_INITDB_DATABASE=apsrtc_smart_track
   JWT_SECRET=replace-with-a-random-secret-of-at-least-32-characters
   CLIENT_ORIGIN=http://localhost:8080

   # Optional: Google Maps Platform & GPS hardware ingest
   GOOGLE_MAPS_SERVER_API_KEY=
   VITE_GOOGLE_MAPS_API_KEY=
   VITE_GOOGLE_MAPS_MAP_ID=
   GPS_INGEST_API_KEY=
   ```
   To run Compose in **local demo mode** instead of production mode, also set:
   ```env
   NODE_ENV=development
   DEMO_MODE=true
   GPS_SIMULATION_ENABLED=true
   ```
2. Build and start the stack (rebuild `frontend` whenever `VITE_GOOGLE_MAPS_API_KEY` changes because Vite bakes `VITE_*` variables at build time):
   ```sh
   docker compose up --build
   ```
3. Access the app at `http://localhost:8080` and health check at `http://localhost:8080/api/health`.
4. Stop the stack with `docker compose down` (add `-v` only to delete the `apsrtc-mongo-data` volume).

> For internet-facing deployments, terminate TLS/HTTPS at an upstream reverse proxy, set `CLIENT_ORIGIN` to the `https://` origin, keep `DEMO_MODE=false`, and manage secrets in your platform secret store.

## Demo and integration boundary

All simulated vehicle locations (`gpsSource: "simulated"`), demo reservations, complaints, and incident records are illustrative demonstration content. Official APSRTC OPRS live feeds, payment gateways, and production SSO integrations are not connected. See [docs/security.md](docs/security.md), [docs/deployment.md](docs/deployment.md), [docs/api.md](docs/api.md), and [docs/architecture.md](docs/architecture.md).

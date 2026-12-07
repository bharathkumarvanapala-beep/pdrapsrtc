# Current Implementation Review

Reviewed on 2026-11-30 before passenger-first development.

## Project structure

- `frontend/`: Vite + React 19, React Router 7, Tailwind 4, Recharts, Leaflet/react-leaflet and Socket.IO client.
- `backend/`: Node.js 24 / Express 5 API, Zod request validation, Mongoose models, Socket.IO and in-memory demo repository when MongoDB is not configured.
- `offline-preview/`: separate dependency-free HTML/CSS/ES module demonstration. It is preserved as a standalone fallback and is not the implementation target for this phase.
- `docs/`, `scripts/`, Docker Compose, frontend Nginx and Dockerfiles: deployment/security/architecture materials and local development helper.

## Frontend application and current behavior

- `frontend/src/app/App.jsx` mounts the four portals and routes unknown paths to `/passenger`.
- `frontend/src/components/PortalLayout.jsx` provides shared sidebar navigation, responsive menu, portal switcher, topbar, notifications link and demo-environment footer.
- `frontend/src/data/portals.js` defines the Passenger, Crew, Administration and Smart Intelligence navigation trees.
- `frontend/src/features/overview/Overview.jsx` shows a shared dashboard with API-derived or labelled sample metrics, a Recharts sample-week chart, `FleetMap` and fleet activity rows. Non-passenger portals use this overview and should retain it.
- `frontend/src/features/overview/components/FleetMap.jsx` renders simulated fleet markers on OpenStreetMap/Leaflet and subscribes to `fleet:positions` over Socket.IO.
- `frontend/src/features/portals/PortalPage.jsx` is a reusable, API-connected feature form/table for passenger route search, bus-stop search, assistance, complaints and profile, as well as crew and admin resource workflows. Passenger route search posts no data; it calls `GET /journeys/search`. Stops use `GET /stops?q=`. Complaints require a passenger demo JWT. Route search currently renders generic key/value rows, not journey option cards.
- `frontend/src/features/portals/LiveTracking.jsx` is the existing live-feeling simulated fleet map. It consumes fleet and socket position updates. Passenger-specific journey selection/details/next-stop progress are not yet represented as a dedicated follow journey flow.
- Browser storage currently holds role demo JWTs. Journey selections, passenger location preference and reservation state do not yet have a passenger workflow.

## Backend, database and API

- `backend/src/app.js` exposes `/api/health`, `/api/auth`, `/api/simulation`, and resource routes under `/api`; it applies CORS, JSON limits, security headers, rate limiting, and centralized errors.
- `backend/src/server.js` connects to MongoDB only if configured, otherwise runs on the in-memory demo repository; Socket.IO and the server-side simulated GPS feed are initialized here.
- Mongoose models exist for Bus, Route, Stop, Trip, Crew, Passenger, Complaint and Incident. `backend/src/services/repository.js` selects MongoDB or in-memory demo records.
- Existing passenger-facing public endpoints include `GET /api/routes`, `/api/routes/search`, `/api/journeys/search`, `/api/stops`, `/api/stops/:id`, `/api/stops/:id/eta`, `/api/eta`, `/api/eta/stops`, and `/api/fleet`.
- `GET /api/journeys/search` currently returns direct route matches and their bus records. It does not calculate transfers, distance-to-stop, fares, schedules or reservations.
- `GET /api/stops` filters sample stops by text/city and returns next-bus ETAs when simulated buses serve those stops. `eta.service.js` calculates distance and direction-aware upcoming-stop ETAs from route geometry and demo GPS.
- `gpsSimulation.service.js` moves active/delayed sample buses along route paths every five seconds and emits `fleet:positions`, explicitly labelled simulated.
- Passenger complaints, crew workflows and admin status updates are stored through APIs and protected by demo role JWT. No reservation model or booking/seat/cancellation API exists.

## Current data and run status

- Five sample intercity routes, corresponding stops, six fictional buses, four crew records, four trips, three passengers and sample complaint/incident records are seeded as demo data.
- Actual APSRTC system feeds, authorized credentials and MongoDB configuration are absent. The app must continue to label records appropriately.
- No frontend `node_modules/vite` or backend `node_modules/express` is installed. `npm ping` on 2026-11-30 failed with `ENOTFOUND registry.npmjs.org`. No packages or project versions were changed to work around registry access.
- Existing API logic tests are present under `backend/test`; the previous progress report records 23 passing backend tests. This phase will rerun what can run locally, but Vite build/browser checks depend on dependency availability.

## Existing functionality to preserve

1. Four portal routes, shared shell, responsive sidebar and visual system.
2. Existing API-backed dashboard, all existing non-passenger screens and role-specific sign-in/workflows.
3. Leaflet + OpenStreetMap and Socket.IO-based simulated bus movement.
4. MongoDB-optional in-memory repository and all current Mongoose models.
5. Demo data source labels, API validation, health/security/error handling, and the stand-alone offline preview.
6. Existing passenger route/stop search and complaint/profile API links; new screens should reuse those APIs rather than replace them.

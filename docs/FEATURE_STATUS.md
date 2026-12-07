# APSRTC Smart Track — Feature Implementation Status

**Date:** 2026-12-01

Each feature is classified honestly across three operational categories:
- **Implemented (App DB/In-Memory)**: Fully functional end-to-end across React UI, Express API, validation, RBAC, and repository persistence (MongoDB when `MONGODB_URI` is set, mutable in-memory store otherwise).
- **Simulated / Illustrative Demo**: Operational demonstration logic using seeded/synthetic telemetry, simulated GPS ticks, or indicative aggregator fare/timing bands.
- **External / Blocked Integration**: Requires official APSRTC OPRS/AIS-140/payment gateway authorization or runtime infrastructure not present in this environment.

---

## Feature Matrix

| Domain | Feature | Status | Details & Boundaries |
|---|---|---|---|
| **Authentication & RBAC** | Email/password register, login, logout (`jti` revocation), `/me` | **Implemented (App DB/In-Memory)** | `scrypt` password hashing, `HS256` JWTs with `aud`/`iss`, `profileId` binding. |
| **Demo Role Sessions** | One-click `passenger`/`crew`/`admin`/`intelligence` demo sign-in | **Simulated / Illustrative Demo** | Blocked automatically when `NODE_ENV=production` or `DEMO_MODE=false`. |
| **Journey Planner** | Direct, reverse-leg 1-transfer, and 2-transfer hub routing | **Implemented (App DB/In-Memory)** | Supports Paderu corridors, `busType`/`date`/`maxTransfers` filters, indicative fare bands. Official dynamic OPRS schedules are **External / Blocked**. |
| **Stop Explorer & Station Guide** | Text/mandal/district search + `lat`/`lng` nearby distance ranking + Paderu directory | **Implemented (App DB/In-Memory)** | Straight-line Haversine distance (`geo.utils.js`). OpenStreetMap tiles require internet access. |
| **Live Tracking & GPS** | 5-second simulated fleet feed over Socket.IO + Crew GPS push (`POST /api/crew/gps`) | **Simulated / Illustrative Demo** | Explicitly tagged `simulated` vs `crew-live`. Real APSRTC AIS-140 vehicle telemetry is **External / Blocked**. |
| **ETA Calculation** | Polyline-aware distance, ghat speed cap (`35` kph), slow/stopped bus reporting | **Simulated / Illustrative Demo** | Calculated demo estimates (`source: "demo-calculation"`), not guaranteed public timetables. |
| **Follow My Journey** | Multi-leg map tracking, leg switching, shareable summary, local browser alerts | **Implemented (App DB/In-Memory)** + Local Browser | Trusted-contact notifications and browser `Notification` alerts run locally in the browser; SMS/WhatsApp gateway delivery is **External / Blocked**. |
| **Seat Reservation & Tickets** | 2+2 seat selection, server-side fare/concession, `409` conflict lock, `DEMO-PNR-*`, SVG QR, cancel/refund | **Implemented (App DB/In-Memory)** + **Simulated / Illustrative Demo** | Stored in backend repository as functional demo bookings; **not** an official APSRTC OPRS ticket or real payment/UPI transaction. |
| **Passenger Account** | Profile edit, saved co-travellers CRUD, saved journeys CRUD, notification prefs | **Implemented (App DB/In-Memory)** | Strictly isolated to authenticated `request.user.profileId`. |
| **Complaints & Assistance** | Complaint submission (with image attachment) & admin response; Assistance & Lost Property | **Implemented (App DB/In-Memory)** | Stored locally/in MongoDB; not transmitted to APSRTC Central Complaint Cell. |
| **SOS Emergency Alerts** | Passenger & Crew SOS trigger (`POST /api/sos`) with real-time Socket.IO `sos:alert` | **Implemented (App DB/In-Memory)** | Broadcasts to connected Admin/Crew sessions inside the app; direct 112/police dispatch is **External / Blocked**. |
| **Crew Operations** | Duty check-in/break/out, trip lifecycle (`boarding`/`start`/`delay`/`complete`/`cancel`), stop occupancy, PNR verify | **Implemented (App DB/In-Memory)** | Scoped to authenticated crew `profileId`. |
| **Admin Control Centre** | Full CRUD + `PATCH` modals for Depots, Buses, Routes, Stops, Trips, Crew, Bookings, Complaints, Incidents, SOS, Broadcasts | **Implemented (App DB/In-Memory)** | Includes interactive `MapShell` coordinate pickers and Recharts + CSV reporting. |
| **AI Travel Assistant & Insights** | Grounded RAG chat (`POST /api/ai/chat`) + Smart Intelligence narratives (`GET /api/ai/insights`) | **Implemented (App DB/In-Memory)** | Deterministic retrieval over `knowledgeDocs`, `paderu.data.js`, and live fleet/trip data with anti-hallucination citations; no external paid LLM API required. |
| **Offline Fallback Preview** | Standalone dependency-free preview (`offline-preview/`) | **Simulated / Illustrative Demo** | Preserved with XSS sanitization and HTTP security headers (`10/10` tests pass). |
| **Live DB & Container Runtime** | MongoDB persistence & Docker Compose full-stack startup | **External / Blocked Integration** | Code/Compose manifests are implemented; `docker` CLI and live `mongod` service are unavailable in this execution environment. |

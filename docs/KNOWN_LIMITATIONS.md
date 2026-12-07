# APSRTC Smart Track — Known Limitations & Trust Boundaries

**Date:** 2026-12-01

This report documents verified technical, operational, and environment boundaries of the current platform.

---

## 1. Official APSRTC System Boundaries
- **No Official OPRS / Ticketing / Payment Integration**: All reservations, `DEMO-PNR-*` codes, QR payloads, fare quotes, and cancellations (`demo_refund_processed`) are demonstration workflows stored in the app's own database or in-memory repository. No real APSRTC seat inventory is locked and no real money or payment gateway is connected.
- **No Live AIS-140 Vehicle GPS Feed**: Fleet tracking uses the server-side 5-second simulator (`gpsSource: "simulated"`) or manual crew GPS pings (`gpsSource: "crew-live"`).
- **Unverified Paderu Schedules & Interior Mandals**: Official 4-digit APSRTC service numbers, full departure timetables, stage-wise Pallevelugu fare tables, and rural village coordinates for ASR interior mandals (Pedabayalu, Munchingiput, Hukumpeta, G. Madugula, Koyyuru, G.K. Veedhi) are not published via an open API and are intentionally **not** fabricated. Aggregator timings/fares are explicitly marked indicative.

## 2. Environment & Infrastructure Not Exercised Locally
- **MongoDB Runtime**: No local `mongod` service is running in this workspace (`MONGODB_URI` is unset in `.env`). Mongoose schemas, indexes, and `database.js` seeding logic were verified by static inspection and in-memory repository tests, not against a live MongoDB daemon.
- **Docker & Bash Runtime**: `docker` and `bash` binaries are unavailable in this Windows sandbox environment; `docker compose up --build` and `scripts/dev.sh` runtime execution could not be tested locally.
- **Live Browser E2E & OSM Tile Delivery**: All 65 automated tests (`46` backend + `9` frontend unit + `10` offline-preview) and Vite production bundling (`2907` modules) pass, but interactive headless browser click-through (Playwright/Cypress) and live OpenStreetMap tile rendering over the internet were not automated here.

## 3. Single-Instance Process Boundaries
- **In-Process Rate Limiter & Token Revocation**: `backend/src/middleware/rateLimit.js` and `auth.js` revoked-token `jti` tracking use process-local memory (`Map` / `Set`). Multi-instance horizontal scaling requires backing both with Redis or a shared store.
- **In-Process Simulation State & Concurrency Locks**: `gpsSimulation.service.js` (`progressByBus`) and `booking.service.js` (`withTripLock`) synchronize state within a single Node.js process. Multi-replica deployments must move seat locking to MongoDB atomic transactions/unique constraints and externalize telemetry workers.
- **AI Assistant Retrieval Engine**: `aiAssistant.service.js` uses deterministic keyword/entity RAG over local `knowledgeDocs`, `paderu.data.js`, and live app fleet/journey services rather than a vector store or external LLM. Complex open-ended phrasing outside the transport domain is intentionally declined.

## 4. Client Bundle Size Note
- `npm --prefix frontend run build` splits `index-*.js` down to `29.65 kB` (`8.77 kB` gzipped) with lazy route loading across all 4 portals; however, the lazy-loaded `charts-vendor` (`recharts`) chunk is `502.19 kB` minified (`139.80 kB` gzipped), producing Vite's default `> 500 kB` informational warning when bundling Recharts.

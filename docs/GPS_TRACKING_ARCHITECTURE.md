# Real-Time Bus GPS Tracking Architecture

## Overview
The GPS tracking subsystem supports authorized vehicle/OBU telemetry ingestion, crew-reported GPS pings, historical location persistence, timestamp freshness classification, and real-time Socket.IO broadcasting, while preserving simulated GPS strictly for demonstrations.

## Backend Components
- **Database Model (`backend/src/models/VehicleLocation.js`):** Stores `{ _id, busId, tripId, routeId, registrationNumber, serviceNumber, gpsSource, provider, lat, lng, geo (2dsphere), speedKph, heading, accuracyMeters, trackingStatus, recordedAt, receivedAt }` with `{ busId: 1, recordedAt: -1 }`, `{ tripId: 1, recordedAt: -1 }`, and a 7-day `receivedAt` TTL index.
- **Bus & Trip Extensions (`Bus.js`, `Trip.js`):** Track `registrationNumber`, `serviceNumber`, `gpsSource` (`simulated | crew-gps | authorized-gps | obu-telemetry | none`), `gpsProvider`, `lastGpsAt`, `gpsAccuracyMeters`, `heading`, and `trackingStatus` (`live | aging | stale | unavailable | simulated`).
- **Tracking Service (`backend/src/services/gpsTracking.service.js`) & Routes (`backend/src/modules/gps/gps.routes.js`):**
  - `POST /api/gps/ingest` — authenticated via `x-gps-api-key` (`timingSafeEqual` against `GPS_INGEST_API_KEY`) or `admin` JWT; validates coordinates, speed (`0–140 km/h`), heading (`0–360°`), accuracy (`<= 2000m`), ISO `recordedAt` (rejects invalid dates, `>60s` future drift, `>24h` stale fixes, out-of-order timestamps older than `lastGpsAt`, and `>180 km/h` implausible coordinate jumps); associates with active `Trip`; persists `VehicleLocation`; recalculates route progress & ETA; emits Socket.IO `fleet:positions` and `bus:location`.
  - `GET /api/gps/fleet`, `GET /api/gps/buses/:id`, `GET /api/gps/buses/:id/history?limit=&since=` (with `crewId` redacted for public callers).
  - `POST /api/crew/gps` delegates to `ingestGpsTelemetry` with `gpsSource: 'crew-gps'`.
- **Freshness Thresholds (configurable via `env.js`):**
  - `live`: `<= GPS_LIVE_MAX_AGE_SECONDS` (default `60s`)
  - `aging`: `<= GPS_AGING_MAX_AGE_SECONDS` (default `180s`)
  - `stale`: `<= GPS_STALE_MAX_AGE_SECONDS` (default `300s`)
  - `unavailable`: `> 300s`, missing `lastGpsAt`, or `gpsSource: 'none'`
  - `simulated`: `gpsSource: 'simulated'` (simulator skips buses with active `crew-gps`, `authorized-gps`, or `obu-telemetry`).
- **Socket.IO (`backend/src/config/socket.js`):** Allows public read-only `fleet`, `bus:<id>`, and `route:<code>` subscriptions while keeping `role:*`, `user:*`, and `profile:*` rooms JWT-authenticated.

## Frontend (`PassengerTracking.jsx`, `FollowJourney.jsx`, `MapShell.jsx`)
- Displays registration number, service number, coordinates, next stop, destination, trip progress, ETA, last GPS timestamp, accuracy (`±m`), and breadcrumb trail.
- Clearly distinguishes `SIMULATED GPS`, `CREW-REPORTED GPS`, `OFFICIAL/AUTHORIZED GPS`, and `TRACKING UNAVAILABLE`, withholding stale/unavailable coordinates from being shown as current live positions.

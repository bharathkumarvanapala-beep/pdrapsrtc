# API reference

All API responses are JSON except `204 No Content`. Unless stated otherwise, read endpoints return `{ status, data, count? }`. The API currently uses demonstration records. Data is held in memory when `MONGODB_URI` is absent and persists to the configured MongoDB when present.

## Service and demo access

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| GET | `/api/health` | Public | Service and optional DB state |
| POST | `/api/auth/demo-session` | Local demo only | Create an eight-hour demo JWT for `passenger`, `crew`, `admin` or `intelligence` role |
| GET | `/api/simulation/status` | Public | Clearly labeled GPS simulator state |
| POST | `/api/simulation/start`, `/stop` | Admin demo JWT | Start or stop simulated GPS updates |

Send protected access tokens in `Authorization: Bearer <token>`. Demo role tokens are not APSRTC accounts.

## Passenger and fleet information

- `GET /api/routes` and `GET /api/routes/search?from=Vijayawada&to=Guntur`
- `GET /api/journeys/search?from=Vijayawada&to=Guntur`
- `GET /api/stops?q=Guntur` and `GET /api/stops/:id`
- Stop search returns `nextBuses` with direction-aware stop-by-stop demo ETAs. `GET /api/stops/:id/eta` returns arrivals for one stop; `GET /api/eta/stops?busId=bus-01` returns the upcoming stop sequence for a bus.
- `GET /api/fleet`, `GET /api/buses`, `GET /api/trips`, `GET /api/eta`
- `GET /api/passenger/me` (passenger demo JWT) returns the sample passenger profile and their local complaints.
- `POST /api/complaints` (passenger demo JWT) accepts category, description and optional route code. It stores a local demo record and returns a demo reference.

Fleet locations contain `source: "simulated"`. ETA responses contain `source: "demo-calculation"`; the estimate uses straight-line distance and recent sample speed, with a route-duration fallback. It is not a guaranteed public timetable.

## Crew and operations

- `GET /api/crew/me` (crew), `GET /api/crew` (admin)
- `GET /api/passengers` (admin) returns fictional sample passenger profiles.
- `POST /api/crew/trips/:id/start`, `/complete`, `/report-delay` (crew)
- `POST /api/incidents` (crew), `GET /api/incidents` (crew or admin)
- Admin-only create/update/delete operations for `/api/buses`, `/api/routes` and `/api/stops`.
- Admin-only review lists and status changes for `/api/complaints` and `/api/incidents`.

All request bodies are validated with Zod. Public complaint and demo-login endpoints have rate limits; the API also applies a process-local request limit.

## Analytics

- `GET /api/analytics/overview`
- `GET /api/analytics/delays`
- `GET /api/analytics/routes`
- `GET /api/analytics/history` (illustrative sample series)
- `GET /api/analytics/anomalies` (demo rules and open demo incidents)

## Socket.IO

Connect using the default Socket.IO path. The server emits `fleet:positions` every five seconds while the simulator is enabled. Each event includes `gpsSource: "simulated"`; each position includes `gpsSource: "simulated"` and a timestamp. Resource, complaint, incident and trip mutations also emit `demo:data-updated` so open operations and intelligence dashboards refresh. No real GPS devices are connected.

## Health payload

```json
{
  "status": "ok",
  "service": "apsrtc-smart-track-api",
  "timestamp": "2026-11-24T00:00:00.000Z",
  "database": { "status": "not_configured" }
}
```

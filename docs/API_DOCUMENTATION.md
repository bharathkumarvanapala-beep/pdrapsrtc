# APSRTC Smart Track — API & Real-Time Documentation

**Base URL (Dev):** `http://localhost:4000/api` (proxied from Vite `/api` and Nginx `/api/`)  
**Format:** JSON (`204 No Content` on empty deletes/logout). Protected routes require `Authorization: Bearer <JWT>`.

---

## 1. Health & Simulation

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/health` | Public | API status, timestamp, and MongoDB connection state (`connected` / `not_configured`) |
| `GET` | `/api/simulation/status` | Public | Simulator running state and GPS notice |
| `POST` | `/api/simulation/start`, `/api/simulation/stop` | `admin` | Start or stop the 5-second GPS simulation loop |

## 2. Authentication (`/api/auth`)

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `POST` | `/api/auth/register` | Public (10/min) | Register passenger account (`scrypt` hashed password) -> `{ user, token }` |
| `POST` | `/api/auth/login` | Public (15/min) | Authenticate email/password -> `{ user, token }` |
| `POST` | `/api/auth/demo-session` | Demo only (`DEMO_MODE=true && NODE_ENV !== 'production'`) | Issue 8h `HS256` JWT for `passenger`, `crew`, `admin`, or `intelligence` (`profileId` selectable) |
| `GET` | `/api/auth/demo-profiles` | Public | List seeded demo passenger & crew profiles when demo mode is enabled |
| `GET` | `/api/auth/me` | Authenticated | Return active token user & linked profile metadata |
| `POST` | `/api/auth/logout` | Authenticated | Revoke current JWT `jti` until expiration |

## 3. Journeys, Stops, Fleet & ETAs

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/journeys/search` | Public | Direct, 1-transfer (forward & reverse), and 2-transfer `hubConnections` (`?from=&to=&busType=&date=&maxTransfers=`) |
| `GET` | `/api/journeys/paderu-network` | Public | Paderu Depot contacts, verified corridors, connecting hubs, and source notices |
| `GET` | `/api/stops` | Public | Filter stops (`?q=&city=&mandal=&district=&lat=&lng=&radiusKm=`) with distance sorting & `nextBuses` |
| `GET` | `/api/stops/:id`, `/api/stops/:id/eta` | Public | Stop details and direction-aware arrival estimates |
| `GET` | `/api/routes`, `/api/routes/search` | Public | Route listings (`?active=&depotId=&isGhat=`) and origin/destination search |
| `GET` | `/api/buses`, `/api/depots` | Public | Fleet and depot directory (`?status=&routeId=&depotId=&busType=&district=`) |
| `GET` | `/api/trips` | Public (redacts `crewId` unless `admin`/`crew`) | Scheduled/active trip list |
| `GET` | `/api/fleet`, `/api/eta`, `/api/eta/stops` | Public | Live simulated/crew-live fleet positions and upcoming stop ETAs |

## 4. Passenger Self-Service & Bookings

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` / `PATCH` | `/api/passenger/me` | `passenger` | Read or update authenticated passenger profile (`request.user.profileId`) |
| `GET` | `/api/passenger/complaints` | `passenger` | List authenticated passenger's own complaints |
| `POST` / `DELETE` | `/api/passenger/saved-passengers`, `/:id` | `passenger` | Manage saved co-travellers |
| `POST` / `DELETE` | `/api/passenger/saved-journeys`, `/:id` | `passenger` | Manage saved routes/journeys |
| `POST` | `/api/complaints` | `passenger` (15/hr) | Submit complaint (with optional image data URL `<= 200 KB`) |
| `GET` | `/api/bookings/trips/:id/seats` | Public | Live 2+2 coach seat layout, booked/available seats, and base fare |
| `POST` | `/api/bookings` | `passenger` | Create demo booking with per-trip lock (`409` on seat conflict), server fare calculation, `DEMO-PNR-*`, and `qrPayload` |
| `GET` | `/api/bookings` | Authenticated | `passenger` sees own; `admin` sees all; `crew` requires assigned `?tripId=` (`403` otherwise) |
| `GET` | `/api/bookings/:id` | Authenticated | Ownership / assigned crew / admin verified booking lookup |
| `POST` | `/api/bookings/:id/cancel` | `passenger` (own) or `admin` | Cancel booking, set `demo_refund_processed`, release seats |
| `GET` | `/api/bookings/verify/:pnr` | `crew`, `admin` | Verify passenger PNR boarding status |

## 5. Crew Operations, Safety & Notifications

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `GET` | `/api/crew/me` | `crew` | Authenticated crew profile, assigned depot, bus, and active trip |
| `PATCH` | `/api/crew/me/duty` | `crew` | Update `dutyStatus` (`on-duty` \| `break` \| `off-duty`) & shift timestamps |
| `GET` | `/api/crew/trips` | `crew` | Trips assigned to authenticated crew member |
| `POST` | `/api/crew/trips/:id/{boarding,start,report-delay,complete,cancel}` | `crew` (`cancel` also `admin`) | Validated trip lifecycle transitions & delay reporting |
| `POST` | `/api/crew/trips/:id/occupancy`, `/stop` | `crew` | Update passenger occupancy/boarded/alighted counts and current stop |
| `POST` | `/api/crew/gps` | `crew` | Submit crew-live coordinates (`gpsSource: "crew-live"`) |
| `POST` / `GET` | `/api/assistance` | `passenger` (`POST`); role-scoped `GET` | Request or list boarding/accessibility assistance |
| `PATCH` | `/api/assistance/:id` | `crew`, `admin` | Acknowledge/resolve assistance request |
| `POST` / `GET` / `PATCH` | `/api/lost-property`, `/:id` | `passenger`/`crew`/`admin` (`POST`/`GET`); `crew`/`admin` (`PATCH`) | Log, list, and update lost & found items |
| `POST` | `/api/sos` | `passenger`, `crew` (6/min) | Trigger SOS alert + emit `sos:alert` over Socket.IO |
| `GET` / `PATCH` | `/api/sos`, `/api/sos/:id` | `crew`, `admin` | Inspect and acknowledge/resolve SOS alerts |
| `GET` | `/api/notifications` | Authenticated | Role/user-scoped notification feed |
| `PATCH` | `/api/notifications/:id/read` | Authenticated (recipient-checked) | Mark notification read (`404` on cross-role/user mismatch) |
| `POST` | `/api/notifications/broadcast` | `admin` | Broadcast advisory notification to `all` or specific role |

## 6. Admin CRUD, Analytics & AI

| Method | Endpoint | Access | Purpose |
|---|---|---|---|
| `POST` / `PATCH` / `DELETE` | `/api/depots`, `/buses`, `/routes`, `/stops`, `/trips`, `/crew` (+ `/:id`) | `admin` | Full validated resource management (`nonEmptyPartial` strips defaults on `PATCH`) |
| `GET` / `PATCH` | `/api/passengers`, `/api/passengers/:id` | `admin` | Passenger inspection & status management |
| `GET` / `PATCH` | `/api/complaints`, `/api/complaints/:id` | `admin` | Complaint queue review and `adminResponse` updates |
| `POST` / `GET` / `PATCH` | `/api/incidents` (`crew`/`admin`), `/:id` (`admin`) | `crew` / `admin` | Operational incident reporting and resolution notes |
| `GET` | `/api/analytics/overview` | `optionalAuth` | Summary metrics (public overview-safe) |
| `GET` | `/api/analytics/{delays,routes,history,anomalies,revenue}` | `admin`, `intelligence` | Operational analytics & revenue breakdowns (`?depotId=&days=`) |
| `POST` | `/api/ai/chat` | `optionalAuth` (30/min) | Grounded RAG travel & Paderu assistant with citations & anti-hallucination |
| `GET` | `/api/ai/insights` | `admin`, `intelligence` | AI-summarized operational delay hotspots & anomaly explanations |

## 7. Socket.IO Events & Rooms (`backend/src/config/socket.js`)

- **Authentication**: Enforces JWT verification in `io.use(...)` via `socket.handshake.auth.token` or `Authorization` header (unauthenticated sockets are rejected).
- **Rooms Joined**: `fleet`, `role:<role>`, `user:<sub >`, and `profile:<profileId>`.
- **Emitted Events**: `system:ready`, `fleet:positions` (5s simulator loop), `demo:data-updated`, `sos:alert`, `sos:updated`, `assistance:new`, `notification:new`.

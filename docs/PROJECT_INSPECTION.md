# APSRTC Smart Track — Stage 1 Project Inspection & Stage 2 Execution Plan

**Inspected:** 2026-12-01  
**Workspace:** `C:\Users\AI PC\Downloads\APSRTC_Project (1)`  
**Sources Integrated:** Direct inspection of architecture, routing, layout, backend entrypoint, auth, docs, plus Stage 1 audits from `@backend-dev`, `@passenger-dev`, `@qa-security`, and `@journey-dev`.

---

## Baseline Build & Test Status

| Check | Command | Result | Notes |
|---|---|---|---|
| Backend unit tests | `node --test backend/test/*.test.js` | **28 passed, 0 failed** (`331.59ms`) | Pure unit/service/data tests only; zero HTTP route, auth, DB, or Socket.IO integration tests. |
| Offline preview tests | `node --test offline-preview/test/demo-logic.test.mjs` | **5 passed, 0 failed** (`126.72ms`) | Covers `demo-logic.mjs` only; `server.mjs` and `app.js` DOM rendering are untested. |
| Frontend production build | `npm --prefix frontend run build` | **Passed** (`6.89s`, `2876` modules) | Emits chunk-size warning: `dist/assets/index-CG4jNv0x.js` is `967.72 kB` (`> 500 kB`). |
| Frontend unit tests | — | **Not configured** | `frontend/test/passengerUtils.test.js` exists, but `frontend/package.json` has no `"test"` script. |

*(Note: `backend/node_modules` and `frontend/node_modules` are now present locally, unlike earlier `DEVELOPMENT_PROGRESS.md` entries.)*

---

## 1. Working Features

### Backend (`backend/src/`)
- **Core service & health (`app.js`, `server.js`, `modules/health/health.routes.js`)**: Express 5 API with `GET /` and `GET /api/health` (reports service uptime and optional MongoDB status or `not_configured`), optional Mongoose connection (`config/database.js`), and graceful shutdown.
- **Demo session auth (`modules/auth/auth.routes.js`, `middleware/auth.js`)**: `POST /api/auth/demo-session` (rate-limited 8/min) issues 8-hour HS256 JWTs for `passenger`, `crew`, `admin`, and `intelligence` when `DEMO_MODE=true` and `NODE_ENV !== 'production'`.
- **Simulated GPS & Socket.IO (`services/gpsSimulation.service.js`, `config/socket.js`, `modules/simulation/simulation.routes.js`)**: 5-second server-side simulation emits `fleet:positions` (`gpsSource: "simulated"`) and `demo:data-updated`. Public `GET /api/simulation/status`; admin-protected `POST /api/simulation/start` and `/stop`.
- **Public read & search APIs (`modules/resources/resources.routes.js`)**: `GET /api/buses`, `/api/routes`, `/api/routes/search`, `/api/stops` (with computed `nextBuses`), `/api/stops/:id`, `/api/stops/:id/eta`, `/api/trips`, `/api/fleet`, `/api/journeys/search`, `/api/eta`, `/api/eta/stops`.
- **Analytics endpoints (`services/analytics.service.js`)**: `GET /api/analytics/overview`, `/delays`, `/routes`, `/history` (static sample), `/anomalies` (rule-based + open demo incidents).
- **Protected demo workflows (`modules/resources/resources.routes.js`)**:
  - Admin CRUD (`POST/PATCH/DELETE`) for `/api/buses`, `/api/routes`, `/api/stops`; `GET /api/crew`, `/api/passengers`.
  - Passenger `POST /api/complaints` (10/hr rate limit); Admin `GET/PATCH /api/complaints`.
  - Crew/Admin `POST/GET /api/incidents`; Admin `PATCH /api/incidents/:id`.
  - Crew `POST /api/crew/trips/:id/start`, `/report-delay`, `/complete`.

### Frontend (`frontend/src/`)
- **App shell & navigation (`app/App.jsx`, `components/PortalLayout.jsx`, `data/portals.js`)**: Four portals (`/passenger`, `/crew`, `/admin`, `/intelligence`) with responsive sidebar, mobile drawer, breadcrumbs, and top portal-switcher tabs.
- **Passenger screens (`features/overview/Overview.jsx`, `features/portals/PortalPage.jsx`, `features/passenger/*`)**:
  - `/passenger` (`PassengerHome.jsx`): Map-first home with opt-in geolocation, nearest-stop discovery, fleet markers, quick-search redirect, and shortcut cards.
  - `/passenger/routes` (`JourneyPlanner.jsx`): Calls `GET /api/journeys/search` for direct + 1-transfer sample journeys and saves follow state to `localStorage`.
  - `/passenger/tracking` (`PassengerTracking.jsx`): Subscribes to Socket.IO `fleet:positions`, polls `/fleet` and `/eta/stops`, renders bus progress and stop ETAs.
  - `/passenger/stops` (`StopExplorer.jsx`): Calls `GET /api/stops?q=` and supports client-side geolocation distance sorting.
  - `/passenger/follow-journey` (`FollowJourney.jsx`): Polls `/fleet` & `/eta/stops` for a locally saved itinerary and triggers optional browser `Notification` alerts.
  - `/passenger/reservations` (`Reservations.jsx`): Local-only interactive seat selection, demo reference generation, and cancellation history in `localStorage`.
- **Operations & Intelligence screens**:
  - `/admin/live-fleet` (`LiveTracking.jsx`): Live simulated map, fleet table, and simulator status/controls.
  - `/admin/buses`, `/admin/routes`, `/admin/stops`: List, create, and delete via `PortalPage.jsx`.
  - `/admin/complaints`, `/admin/incidents`: Status listing and `PATCH` status updates.
  - `/crew/assigned-bus`, `/crew/active-trip`, `/crew/report-delay`, `/crew/report-incident`: Reads `/crew/me` and submits trip lifecycle / incident mutations.

---

## 2. Partially Working Features

- **Passenger & Crew Identity Resolution (`backend/src/modules/resources/resources.routes.js`)**:
  - `GET /api/passenger/me` (L96–100) and `POST /api/complaints` (L102–107) ignore `request.user.sub` and always bind to `(await listRecords('passengers'))[0]` (`Aarav Kumar`).
  - `GET /api/crew/me` (L141–147) runs `request.user.sub.replace('demo-', 'crew-')`, turning `'demo-crew'` into `'crew-crew'` (matches no record) and falling back to `crew[0]` (`crew-01`).
  - `POST /api/crew/trips/:id/{start,report-delay,complete}` (L148–184) hardcode `crew[0]` (`crew-01`) instead of resolving the authenticated crew member; `/complete` does not update the bus status.
- **Journey Search & Transfers (`backend/src/services/journey.service.js`, `frontend/src/features/passenger/JourneyPlanner.jsx`)**:
  - `searchJourneys` handles reverse stop slices (`endIndex < startIndex`) on direct routes, **but** L66 (`for (let transferIndex = startIndex + 1; ...)`) only scans forward on the first leg, missing 1-transfer trips where leg 1 runs in reverse.
  - L53 calls `routeSegment(...)` twice redundantly; `transferWaitMins` is hardcoded to `15`; duration uses stop-count ratio rather than distance/timetable; `bus.etaMinutes` (L31) is always `null` because buses do not store `etaMinutes`; `activeBus` (L24) picks the first active/delayed bus regardless of direction.
  - `JourneyPlanner.jsx` renders only `firstRoute` (L91) on `PassengerMap` (2nd transfer leg is not drawn) and disables `follow()` when no active bus is simulated.
  - `JourneyPlanner.jsx` L64–68 sets `loading = true` before `setParams()`; submitting unchanged parameters can leave the loading state stuck.
- **ETA Calculation (`backend/src/services/eta.service.js`)**:
  - Uses straight-line Haversine distance (underestimates ghat roads like Visakhapatnam–Paderu), substitutes `30` km/h whenever `speedKph < 10` (hides stopped/stalled buses), ignores polyline path in `estimateEtaMinutes`, and `GET /api/eta` omits `trips`/`delayMinutes` (unlike `GET /api/fleet`).
- **Stop Explorer & Map UX (`StopExplorer.jsx`, `PassengerMap.jsx`)**:
  - `StopExplorer.jsx` L24 uses `useEffect(..., [])`, ignoring subsequent `?q=` URL parameter changes and switches between `/stops` and `/station-guide`.
  - `PassengerMap.jsx` L21 keys `<MapContainer>` on `center` and `selectedRoute?.code`, remounting the entire Leaflet map and resetting zoom/pan on every selection.
- **PortalPage State & Crew/Passenger Feedback (`PortalPage.jsx`)**:
  - Navigating between `PortalPage` routes (e.g., `/admin/buses` → `/admin/routes`) does not reset `form`, `error`, `notice`, or `payload`.
  - `/crew/assigned-bus` renders raw `{crew, bus, trip, gpsSource}` JSON rows beneath the bus card.
  - `/crew/report-incident` refreshes `/crew/me` instead of `/incidents` after `POST`, and hides the table so crew cannot see reported incidents.
  - `/passenger/complaints` omits `endpointByPath`, so passengers cannot view their submitted complaints on that page (only a count on `/passenger/profile`).
- **Analytics (`backend/src/services/analytics.service.js`, `frontend/src/features/overview/Overview.jsx`)**:
  - `/api/analytics/history` returns static `demoHistory` (L44); `/intelligence/*` pages render raw `KeyValueTable` dumps with zero Recharts visualizations; `Overview.jsx` L72 renders static `weeklyService` from `data/demo.js` instead of backend analytics.
- **Hybrid MongoDB vs In-Memory Persistence (`backend/src/services/repository.js`, `config/database.js`)**:
  - `POST /api/incidents` sets `reportedBy: request.user.sub`, which is missing from `models/Incident.js` (preserved in memory, stripped by Mongoose in MongoDB mode).
  - `listRecords` caps MongoDB at `.limit(200)` with no pagination, while in-memory returns unbounded arrays; `createRecord` in memory skips Mongoose schema validation/defaults; `database.js` seeds only when `estimatedDocumentCount() === 0`.

---

## 3. Non-Functional Buttons, Controls & Dead UI

| Location | Control / Element | Defect |
|---|---|---|
| `frontend/src/features/portals/PortalPage.jsx:175` | `<div className="module-next">` cards | Styled with an `ArrowRight` icon like interactive navigation links, but is a static non-clickable `<div>`. |
| `frontend/src/components/PortalLayout.jsx:24-27` | `.portal-switcher` | Looks like a dropdown switcher (`Strong label + Portal`), but is static (actual switching uses `.portal-strip`). |
| `frontend/src/components/PortalLayout.jsx:32` | Admin `Complaints` badge | Hardcodes `<span className="nav-count">4</span>` regardless of actual open complaint count. |
| `frontend/src/components/PortalLayout.jsx:37,45` | `.user-row` / `.top-avatar` (`ST`) | Static badge with no user profile menu, active role status, or sign-out button. |
| `frontend/src/components/PortalLayout.jsx:45` | `.search-box` in topbar | Non-editable `<Link>` pretending to be a search input; `.notification-button` bell is a static link with a permanent orange dot and no notification drawer. |
| `frontend/src/features/overview/Overview.jsx` | `.select-chip` (`"Sample week"`) & `.date-chip` | Static decorative chips; dropdown does not switch ranges and clock never updates. |
| `frontend/src/features/passenger/PassengerHome.jsx` | Search submit with empty origin | Submits `/passenger/routes?from=&to=...` producing an empty result without validation prompt or guidance. |
| `frontend/src/features/passenger/PassengerHome.jsx` & `JourneyPlanner.jsx` | `<datalist>` place suggestions | Hardcoded to 4 stops (`Visakhapatnam Railway Station`, `RK Beach`, `Araku`, `Simhachalam`) — not loaded from `/api/stops` and missing Paderu/Narsipatnam/Chintapalli. |
| `frontend/src/features/portals/PortalPage.jsx` | `FormForPage` / `submit` branches for `/passenger/routes`, `/passenger/assistance`, `/passenger/stops` | Unreachable dead code due to early returns at L142–144. |
| `frontend/src/data/demo.js` | `demoStats`, `demoRoutes` | Unused exported constants. |

---

## 4. Missing API Integrations

### Frontend Ignoring Existing Backend APIs
- **`PATCH` updates on `/api/buses/:id`, `/api/routes/:id`, `/api/stops/:id`**: Backend supports updates, but Admin UI only supports list/create/delete. Moreover, `/admin/routes` hardcodes `stops: []` and `/admin/stops` hardcodes `routeCodes: []`.
- **`GET /api/stops/:id`, `GET /api/stops/:id/eta`, `GET /api/routes/search`**: Unused by frontend.
- **`POST /api/simulation/start`, `/stop` in Crew GPS Status**: `/crew/gps-status` only reads `GET /simulation/status`; simulator controls exist only in `/admin/live-fleet`.
- **`/api/analytics/*` in `Overview.jsx` and `/intelligence/*`**: `Overview.jsx` hardcodes `weeklyService`; `/intelligence/*` does not render Recharts charts from analytics endpoints.
- **Reservations (`Reservations.jsx`) & Follow Journey (`FollowJourney.jsx`)**: 100% browser `localStorage` (`apsrtc.demo.reservations`, `apsrtc.passenger.follow`); zero backend API persistence.

### Missing Backend APIs Entirely
- **Bookings & Digital Tickets**: `POST /api/bookings`, `GET /api/bookings` (passenger own + admin all), `GET /api/bookings/:id`, `POST /api/bookings/:id/cancel`, `GET /api/bookings/verify/:pnr`, seat availability & fare quote endpoints (`GET /api/trips/:id/seats`, `GET /api/fares/quote`).
- **Passenger Account & Self-Service**: `PATCH /api/passenger/me`, saved co-passengers CRUD (`/api/passenger/saved-passengers`), saved/recent journeys & favorite stops (`/api/passenger/saved-journeys`), `GET /api/passenger/complaints`.
- **Crew Operations & Safety**: `PATCH /api/crew/me/duty` (check-in/out/break), `GET /api/crew/trips` (roster/assigned trips), `POST /api/crew/trips/:id/occupancy` (live seat/load updates), `POST /api/crew/gps` (live crew location ping), `boarding`/`cancelled` trip transitions (defined in `trip.service.js`, missing routes), **Assistance Requests** (`/api/assistance`), **Lost Property** (`/api/lost-property`), **SOS Emergency Alerts** (`/api/sos`).
- **Admin Full CRUD & Operations**: Depots CRUD (`/api/depots`), Trips/Schedules `POST/PATCH/DELETE` (`/api/trips`), Crew `POST/PATCH/DELETE` & duty assignment (`/api/crew`), Passengers `GET/PATCH` (`/api/passengers/:id`), `crewId`/`depotId`/`busType`/`capacity` in `busSchema`, `path`/`stops`/`fareRules`/`timetables` in `routeSchema`, revenue/depot/booking analytics.
- **Notifications**: `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/broadcast` (admin), targeted Socket.IO rooms/events.
- **AI Assistant & Intelligence**: `POST /api/ai/chat` (grounded RAG over routes, stops, Paderu network, fares, and operational data with strict anti-hallucination citations) and `GET /api/ai/insights` (natural-language delay/anomaly explanations).
- **Auth Lifecycle**: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me` (complementing demo-session for non-production demo mode).

---

## 5. Missing Database Operations & Schema/Index Gaps

- **Missing Mongoose Models (`backend/src/models/`)**:
  - `Booking` (PNR, passengerId, tripId, routeId, busId, boardingStop, alightingStop, seats[], passengerDetails[], fareTotal, status, qrPayload, timestamps)
  - `Depot` (code, name, district, phone, email, address, location)
  - `Notification` (recipientRole, recipientId, title, message, type, relatedId, read, createdAt)
  - `AssistanceRequest` (passengerId, tripId, stopCode, category, description, status, assignedCrewId)
  - `LostProperty` (reportedByRole, reporterId, tripId, routeCode, itemSummary, description, status, claimNotes)
  - `SosAlert` (reporterRole, reporterId, tripId, busId, location, message, severity, status, acknowledgedBy)
  - `KnowledgeDoc` (slug, category, title, content, sourceUrl, verified, tags) for grounded RAG
  - `UserAccount` (email/phone, passwordHash, role, linkedProfileId, displayName) for real auth beyond demo tokens
- **Existing Model Field Gaps**:
  - `Bus`: missing `depotId`, `busType` (`Pallevelugu | Express | Ultra Deluxe | Super Luxury | Metro Express`), `capacity`, `amenities`.
  - `Route`: missing `depotId`, `via`, `busTypes`, `isGhat`, `baseFare`, `farePerKm`, `timetables`.
  - `Stop`: missing `depotId`, `district`, `mandal`, `isHub`, `facilities`, `enquiryPhone`, GeoJSON `geo: { type: 'Point', coordinates: [lng, lat] }`.
  - `Trip`: missing `serviceNumber`, `depotId`, `busType`, `direction`, `fare`, `availableSeats`, `occupancyCount`, `stopTimings`.
  - `Crew`: missing `depotId`, `phone`, `shift`.
  - `Passenger`: missing `email`, `phone`, `savedPassengers`, `savedJourneys`, `favoriteStops`.
  - `Incident`: missing `reportedBy`, `tripId`, `location`.
- **Missing MongoDB Indexes**:
  - `2dsphere` geospatial index on `Stop.geo` and `Bus` location for `/api/stops/nearby`.
  - Text index on `Stop` (`name`, `code`, `city`, `mandal`).
  - Lookup indexes: `Bus.crewId`, `Route.{origin,destination,active}`, `Stop.{city,routeCodes}`, `Trip.{crewId,scheduledDeparture}` & compound `{ routeId: 1, status: 1, scheduledDeparture: 1 }`, `Crew.{busId,role,dutyStatus}`, `Complaint.{passengerId,routeCode}`, `Incident.{busId,routeCode}`.
- **Repository & Simulation Gaps (`services/repository.js`, `gpsSimulation.service.js`)**:
  - No pagination (`limit`/`skip`/total), sorting, or schema normalization in memory mode.
  - `gpsSimulation.service.js` keeps `progressByBus` in process memory (resets on restart) while persisting every 5-second bus tick to MongoDB.
  - `database.js` skips seeding if any records exist; new Paderu/depot seed records will not upsert into an existing non-empty database.

---

## 6. Broken Navigation & Routing

- **Hijacked / Misrouted Passenger Links (`frontend/src/data/portals.js`, `features/portals/PortalPage.jsx`)**:
  - `/passenger/assistance` ("Journey Assistance") mounts `<JourneyPlanner />` instead of a dedicated Journey Assistance / SOS / AI Help screen.
  - `/passenger/station-guide` ("Station Guide") mounts `<StopExplorer />` with the same search UI instead of a station guide (platforms, depot contacts, facilities, helplines).
- **Non-Functional Navigation Affordances (`PortalLayout.jsx`, `PortalPage.jsx`)**:
  - Topbar `.search-box` and `.notification-button` redirect to fixed pages rather than performing contextual search or opening alerts.
  - `PortalPage.jsx` `.module-next` cards imply navigation links (`ArrowRight`) but have no `Link` or `onClick` handler.
- **Unreachable / Stale Route Transitions**:
  - Navigating between `PortalPage` sub-routes retains previous page `form`/`error`/`payload` state in React state until manually cleared.
  - Navigating to `/passenger/stops?q=...` after `StopExplorer` has already mounted fails to re-query because `useEffect` has `[]` dependencies.
  - `PortalPage.jsx` has no clean dedicated route components for `/admin/trips`, `/admin/crew`, `/admin/reports`, `/crew/dashboard`, or `/intelligence/*` — all fall back to generic `KeyValueTable` + `Overview`.

---

## 7. Security Problems

| Severity | Finding | Location |
|---|---|---|
| **Critical** | **Passwordless role-minting & privilege escalation**: `POST /api/auth/demo-session` accepts `{ role }` with no password/verification and issues an 8h JWT (including `admin`). No real auth routes exist (`503` if `DEMO_MODE=false`). | `backend/src/modules/auth/auth.routes.js:8-16`, `middleware/auth.js:8-15` |
| **High** | **Stored DOM XSS in `offline-preview`**: `route.code`, `bus.route`, `c.id`, `x.id` are interpolated into `innerHTML` without `esc(...)` across `fleetRows`, `searchResults`, `adminTablePage`, `routeAnalyticsTable`, `crewForm`, while `add-admin-routes` persists arbitrary `code` to `localStorage`. | `offline-preview/app.js:124,176-177,191,202-207,219,280` |
| **High** | **Broken identity binding / IDOR**: `GET /passenger/me`, `POST /complaints`, `GET /crew/me`, and `POST /crew/trips/:id/*` ignore `request.user.sub` and hardcode `passengers[0]` or `crew[0]`. | `backend/src/modules/resources/resources.routes.js:96-107,141-184` |
| **High** | **Unauthenticated Socket.IO & Analytics**: `socket.js` has no auth handshake (`io.use`); `/api/analytics/*` and `GET /api/trips` (exposing `crewId` & schedules) have no auth; `intelligence` role is never enforced anywhere. | `backend/src/config/socket.js:4-9`, `resources.routes.js:94,218-242` |
| **Medium** | **Missing `:id` validation on 7 endpoints & permissive `idParam`**: `PATCH /complaints/:id`, `PATCH /incidents/:id`, `POST /crew/trips/:id/*`, `GET /stops/:id/eta`, `GET /stops/:id` omit `idParam`; `idParam` allows arbitrary chars up to length 80. | `backend/src/modules/resources/resources.routes.js:17,109,122,148-175,244,258` |
| **Medium** | **Unvalidated query filters & empty `PATCH` bodies**: `list()` passes raw query strings directly to Mongoose `.find(safeFilters)`; `PATCH` accepts `{}`; `POST /crew/trips/:id/{start,complete}` accept unvalidated bodies. | `backend/src/modules/resources/resources.routes.js:18-35` |
| **Medium** | **Nginx & offline-preview lack security headers**: `frontend/nginx.conf` sets zero security headers (`CSP`, `X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`, `Permissions-Policy`); `offline-preview/server.mjs` lacks `CSP`, `X-Frame-Options`, `Referrer-Policy`. | `frontend/nginx.conf`, `offline-preview/server.mjs:39-44` |
| **Medium** | **Rate limiting collapses behind proxy**: Express `trust proxy` is unset and Nginx forwards only `X-Real-IP`, so all proxied clients share one IP bucket in the in-memory `Map`; 429 omits `Retry-After`. | `backend/src/app.js`, `frontend/nginx.conf:10-11`, `middleware/rateLimit.js` |
| **Medium** | **JWT hardening & client token storage**: `jwt.verify` lacks `algorithms: ['HS256']` & `audience`; random fallback `localDemoSecret` invalidates tokens across restarts; `frontend/src/lib/api.js:16` stores JWTs in `localStorage` (XSS-readable). | `backend/src/middleware/auth.js:5-6,22`, `frontend/src/lib/api.js:16` |
| **Low** | **Error classification & Docker defaults**: Mongoose `ValidationError`/`CastError`/`11000` fall through `errorHandler.js` as `500` instead of `400`/`409`; `docker-compose.yml` defaults to `DEMO_MODE=true` and unauthenticated MongoDB. | `backend/src/middleware/errorHandler.js:1-9`, `docker-compose.yml` |

---

## 8. Duplicate Functionality

- **Three separate Leaflet `<MapContainer>` implementations**: `frontend/src/features/overview/components/FleetMap.jsx`, `frontend/src/features/portals/LiveTracking.jsx`, and `frontend/src/features/passenger/PassengerMap.jsx`.
- **Duplicated Passenger route/stop pages**: `/passenger/routes` and `/passenger/assistance` mount identical `<JourneyPlanner>`; `/passenger/stops` and `/passenger/station-guide` mount identical `<StopExplorer>`.
- **Duplicated Follow payload builder**: `apsrtc.passenger.follow` `localStorage` state is constructed separately in `JourneyPlanner.jsx` and `PassengerTracking.jsx`.
- **Duplicated demo metrics**: `demoStats` in `frontend/src/data/demo.js` duplicates `fallbackStats` in `Overview.jsx`.
- **Duplicated backend route-geometry helpers**: `gpsSimulation.service.js` (`routeDistances`, `nearestProgress`) duplicates `eta.service.js` (`routeLengthKm`, `routeProgressKm`).
- **Duplicated stop-ETA mapping**: `resources.routes.js` repeats `buses -> routes -> trips -> estimateStopEtas` across `GET /stops` (L77–85), `GET /eta/stops` (L209–214), and `GET /stops/:id/eta` (L248–254).
- **Duplicated crew trip lookup**: `resources.routes.js` repeats `crew -> bus -> trip` ownership lookup across `/start`, `/report-delay`, and `/complete` (L149–180).
- **Duplicated route search endpoints**: `GET /api/routes/search` is a weaker duplicate of `GET /api/journeys/search`.

---

## 9. Missing Workflows (Passenger, Crew, Admin, Paderu, AI)

### Passenger Workflows
- Authenticated account lifecycle (sign up / sign in / sign out, editable profile, saved co-travellers, saved routes/favorite stops).
- End-to-end Ticket Booking & Reservations backed by DB/API: fare calculation by service type (`Pallevelugu`, `Express`, `Ultra Deluxe`, `Super Luxury`), timetable slot selection, live seat map & seat locking, PNR/QR digital ticket, booking history, and cancellation.
- Multi-leg journey tracking (visualizing leg 1 + transfer + leg 2 on map and switching segments in `FollowJourney`).
- Dedicated **Station Guide** (platforms, depot enquiry numbers, amenities, accessibility) and **Journey Assistance / SOS** screen.
- Interactive **Complaints** tracking (view own complaints + status updates) and **Notification Center** (service alerts, delay advisories).

### Crew Workflows
- Crew-specific Dashboard (shift summary, assigned depot/bus, today's trip schedule, quick actions).
- Duty check-in / break / check-out (`dutyStatus`).
- Stop-by-stop boarding/alighting & live passenger occupancy counter.
- Crew GPS location ping + simulator toggle visibility + `boarding`/`cancelled` trip transitions.
- Passenger Assistance queue (view & resolve passenger requests), Lost Property logging/handoff, and Crew SOS panic button with live Admin alert.
- Full history table of crew's submitted delays and incidents.

### Admin Workflows
- Complete CRUD + edit (`PATCH`) modals/forms for **Buses** (assign `depotId`, `crewId`, `busType`, `capacity`), **Routes** (ordered `stops[]`, `path[]`, `busTypes`, `isGhat`, `fareRules`, `timetables`), **Stops** (`routeCodes`, `depotId`, `mandal`, `district`, `facilities`, map coordinate picker), **Depots**, **Trips/Schedules** (create, assign bus+crew, cancel), and **Crew** (roster & shift management).
- Dynamic notification counts in sidebar (replacing hardcoded `4`) and Complaint/Incident detail drawer with resolution notes & admin broadcast advisories.
- Real Recharts dashboards on `/admin/reports` and `/intelligence/*` (replacing raw JSON `KeyValueTable` dumps).

### Paderu Connectivity Network (Verified Public Gaps & Requirements)
- **Current state**: Only 1 demo route (`DEMO-VSK-ARAKU`) touches `PDR-CBS` (`18.08, 82.66`), incorrectly routing via Simhachalam with `crewId: null` and `0` trips in `demo.data.js`.
- **Publicly verified Paderu Depot & Corridors to add** (explicitly labelling aggregator-observed timings/fares as indicative and marking unpublished official OPRS 4-digit service numbers / interior timetables as unverified):
  - **Depot & Contacts**: Paderu Depot (ASR District; near ITDA Office & Tara Sitara theater), DM `dmpdr@apsrtc.ap.gov.in` / `9440628092`, Enquiry `9491016325`, `8332085505`; APSRTC Helpline `149` / `0866-2570005`; nearby enquiries (Visakhapatnam `0891-2588170` / `9959225602`, Anakapalle `9642222238`, Madugula `7799082143`, Sileru `9440363760`, Koyyuru `8500797460`).
  - **Direct Corridors**:
    1. Paderu ⇄ Visakhapatnam (Dwaraka Bus Station / RTC Complex) via NAD, Pendurthi, Chodavaram, Ghat Rd (~114 km, ~3–4 hrs; Pallevelugu, Express, Deluxe/Ultra Deluxe; ~30–60 min day frequency ~05:00–19:30; indicative aggregator fare ~₹130–₹180).
    2. Paderu ⇄ Narsipatnam (~79 km, ~3–4 hrs ghat road; Pallevelugu, Express, Ultra Deluxe; indicative fare ~₹134–₹137).
    3. Paderu ⇄ Araku (~40–50 km, ~1.25–1.5 hrs; Pallevelugu, Express; indicative fare ~₹49).
    4. Paderu ⇄ Chintapalli (~2–2.5 hrs; Pallevelugu, Express).
    5. Paderu ⇄ Chodavaram (via Vaddadi) / Madugula / Anakapalle (incl. Lambasingi–Lothugedda corridor; ~1–2 hrs to Chodavaram, indicative ~₹74).
    6. Passing-through corridor: Visakhapatnam / Anakapalle ⇄ Sileru / Mothugudem via Narsipatnam, Chintapalli, Paderu, Koyyuru.
    7. Interior ASR Mandal links (Pallevelugu; official timetables unpublished): G. Madugula (incl. Gemmili), Hukumpeta, Pedabayalu, Munchingiput.
    8. Inter-district direct: Paderu ⇄ Rajamahendravaram (~225 km, ~6–7 hrs, Ultra Deluxe/Super Luxury via Narsipatnam/Gokavaram) and Paderu ⇄ Kakinada (~7–7.5 hrs, Ultra Deluxe via Narsipatnam).
  - **Connecting (1-transfer) corridors**: Paderu → Vijayawada, Guntur, Tirupati, Srisailam, Hyderabad, Vizianagaram, Srikakulam transferring at **Visakhapatnam** or **Narsipatnam** (requires fixing reverse-leg transfer bug and adding 2-transfer / hub routing in `journey.service.js`).

### AI Workflows
- **Zero AI UI or backend currently exists**. Missing:
  - **Passenger AI Travel & Paderu Assistant** (chat drawer/page backed by `POST /api/ai/chat`): answers route, transfer, Paderu ghat corridor, depot contact, fare-band, and live-bus questions strictly grounded in backend DB/RAG (`KnowledgeDoc` + live `/journeys`, `/stops`, `/fleet`, `/eta`), explicitly refusing to fabricate unpublished OPRS service numbers or timetables.
  - **Smart Intelligence AI Narratives** (`GET /api/ai/insights`): human-readable explanations of delay hotspots, ghat-road slowdowns, and detected anomalies in `/intelligence/*`.

---

## Stage 2 Execution Plan — File Ownership & API Contracts

To prevent merge conflicts and duplicate edits during parallel implementation, each builder owns strictly disjoint files and builds against the frozen contracts below.

### A. Wave 1 (Sequential Foundation — Before Parallel Feature UI)
1. **Shared Contracts & Shell (`architect` or designated lead)**:
   - Freeze API payloads below; update `frontend/src/data/portals.js`, `frontend/src/app/App.jsx`, `frontend/src/components/PortalLayout.jsx`, `frontend/src/lib/api.js`, `frontend/src/lib/socket.js`, `frontend/vite.config.js` (manualChunks for `leaflet`, `recharts`, `react-router-dom`), and `frontend/src/components/MapShell.jsx` (shared Leaflet wrapper).
   - Coordinate `frontend/package.json` (`"test": "node --test"`).
2. **`backend-dev` Core Schema & Auth Foundation**:
   - Models (`backend/src/models/*`), middleware (`auth.js`, `validate.js`, `errorHandler.js`, `rateLimit.js`), `repository.js`, `database.js`, and `app.js` route mounting hooks.

### B. Conflict-Free File Ownership Matrix (Stage 2)

| Builder | Owned Files (Exclusive Write Access) | Must NOT Edit |
|---|---|---|
| **`backend-dev`** | `backend/src/app.js`, `backend/src/server.js`, `backend/src/config/{env,database,socket}.js`, `backend/src/middleware/*`, `backend/src/models/*`, `backend/src/modules/auth/*`, `backend/src/modules/health/*`, `backend/src/modules/simulation/*`, `backend/src/modules/resources/*`, `backend/src/modules/bookings/*`, `backend/src/modules/crew/*`, `backend/src/modules/admin/*`, `backend/src/modules/notifications/*`, `backend/src/modules/ai/*`, `backend/src/services/{repository,trip,analytics,realtime,gpsSimulation,booking,aiAssistant}.service.js`, `backend/src/data/demo.data.js` (imports `paderu.data.js`) | `journey.service.js`, `eta.service.js`, `geo.utils.js`, `paderu.data.js`, `journeys.routes.js`, all `frontend/**`, all `offline-preview/**` |
| **`journey-dev`** | `backend/src/data/paderu.data.js` (new), `backend/src/services/geo.utils.js` (new), `backend/src/services/journey.service.js`, `backend/src/services/eta.service.js`, `backend/src/modules/journeys/journeys.routes.js` (new, mounted by `backend-dev` at `/api/journeys`), `frontend/src/features/passenger/{JourneyPlanner,StopExplorer,PassengerMap,StationGuide}.jsx`, `frontend/src/features/passenger/passengerUtils.js` | `backend/src/app.js`, `backend/src/models/*`, `resources.routes.js`, `App.jsx`, `PortalLayout.jsx`, `Reservations.jsx`, `FollowJourney.jsx`, `PassengerHome.jsx`, `crew/*`, `admin/*` |
| **`passenger-dev`** | `frontend/src/features/passenger/{PassengerHome,PassengerTracking,FollowJourney,Reservations,PassengerProfile,PassengerComplaints,JourneyAssistance,AiAssistant}.jsx`, `frontend/src/features/crew/*` (new modular crew screens), `frontend/src/features/admin/*` (new modular admin CRUD/ops screens), `frontend/src/features/intelligence/*` (Recharts + AI insights), `frontend/src/features/overview/Overview.jsx`, `frontend/src/features/portals/{LiveTracking,PortalPage}.jsx`, `frontend/src/styles.css` *(Note: if coordinator spawns an `ops-dev` for `features/crew/*`, `features/admin/*`, `features/intelligence/*`, hand those 3 folders to `ops-dev` and keep `passenger-dev` on `features/passenger/*` + `styles.css`)* | `JourneyPlanner.jsx`, `StopExplorer.jsx`, `PassengerMap.jsx`, `StationGuide.jsx`, `passengerUtils.js`, `App.jsx` (after Wave 1), `backend/**` |
| **`qa-security`** | `frontend/nginx.conf`, `offline-preview/app.js`, `offline-preview/server.mjs`, `offline-preview/test/*.test.mjs`, `backend/test/*.test.js` (all existing + new HTTP/RBAC/booking/journey/AI integration tests), `frontend/test/*.test.js` | Application implementation files under `backend/src/**` and `frontend/src/**` (report bugs to owners via board) |
| **`architect`** | `frontend/src/app/App.jsx`, `frontend/src/data/portals.js`, `frontend/src/components/{PortalLayout,MapShell}.jsx`, `frontend/src/lib/{api,socket}.js`, `frontend/vite.config.js`, `frontend/package.json`, `docs/*` | Feature business logic inside `backend/src/modules/*`, `backend/src/services/*`, `frontend/src/features/*` |

---

### C. Frozen Stage 2 API Contracts

1. **Identity & Auth (`/api/auth`)**
   - `POST /api/auth/register` `{ name, email, phone?, password, role?: 'passenger' }` → `201 { status, user, token }`
   - `POST /api/auth/login` `{ email, password }` → `200 { status, user, token }`
   - `POST /api/auth/demo-session` `{ role, profileId? }` → `200 { status, demo: true, user: { id, role, profileId, displayName }, token, expiresIn }` *(strictly `DEMO_MODE=true && NODE_ENV !== 'production'`; JWT carries `sub`, `profileId`, `role`, `aud: 'apsrtc-smart-track'`, `iss: 'apsrtc-smart-track-demo'`, `alg: 'HS256'`)*
   - `GET /api/auth/me` (auth) → `{ status, data: user }`
   - `POST /api/auth/logout` (auth) → `204`

2. **Journey, Paderu Network & Stops (`/api/journeys`, `/api/stops`, `/api/eta`)**
   - `GET /api/journeys/search?from=&to=&busType=&date=&maxTransfers=2`
     - Response preserves `{ status, data: direct[], direct: [...], alternatives: [...], hubConnections: [...], meta: { dataSource, unverifiedSchedulesNote } }`.
     - Each leg includes `{ routeCode, routeName, serviceType, isGhat, depotName, fromStop, toStop, orderedStops[], distanceKm, estimatedMinutes, indicativeFareInr, activeBus, dataLabel }`.
   - `GET /api/journeys/paderu-network` → returns Paderu depot metadata, official helpline/enquiry contacts, verified corridors, unverified interior mandal list, and source attributions.
   - `GET /api/stops?q=&city=&mandal=&lat=&lng=&radiusKm=` → stops sorted by distance when `lat`/`lng` provided, each with `distanceKm?`, `depot`, `facilities`, `enquiryPhone`, `nextBuses[]`.
   - `GET /api/stops/:id` & `GET /api/stops/:id/eta` → validates `:id` (`^[a-zA-Z0-9_-]{1,80}$`).

3. **Passenger Account, Bookings & Tickets (`/api/passenger`, `/api/bookings`)**
   - `GET /api/passenger/me` / `PATCH /api/passenger/me` (passenger auth; resolves `request.user.profileId`, never `passengers[0]`).
   - `GET /api/passenger/complaints` (passenger auth; filtered by `passengerId === profileId`).
   - `POST /api/passenger/saved-passengers` & `DELETE /api/passenger/saved-passengers/:id`.
   - `POST /api/passenger/saved-journeys` & `DELETE /api/passenger/saved-journeys/:id`.
   - `GET /api/trips/:id/seats` → `{ status, data: { tripId, busType, capacity, bookedSeats[], availableSeats[], fareInr, source: 'demo-booking' } }`.
   - `POST /api/bookings` (passenger auth) `{ tripId, boardingStop, alightingStop, seats[], passengers[] }` → `201 { status, data: { id, pnr, qrPayload, status: 'confirmed', fareTotal, demoNotice } }`.
   - `GET /api/bookings` (passenger sees own; admin sees all), `GET /api/bookings/:id`, `POST /api/bookings/:id/cancel`, `GET /api/bookings/verify/:pnr` (crew/admin).

4. **Crew Operations, Assistance, Lost Property & SOS (`/api/crew`, `/api/assistance`, `/api/lost-property`, `/api/sos`)**
   - `GET /api/crew/me`, `PATCH /api/crew/me/duty` `{ dutyStatus: 'on-duty'|'break'|'off-duty' }`, `GET /api/crew/trips` (crew auth; resolved via `profileId`).
   - `POST /api/crew/trips/:id/{start,boarding,report-delay,complete,cancel}` & `POST /api/crew/trips/:id/occupancy` `{ occupancyCount }` & `POST /api/crew/gps` `{ lat, lng, speedKph }`.
   - `POST /api/assistance` (passenger), `GET /api/assistance` (crew/admin/passenger own), `PATCH /api/assistance/:id` (crew/admin).
   - `POST /api/lost-property` (passenger/crew), `GET /api/lost-property`, `PATCH /api/lost-property/:id` (crew/admin).
   - `POST /api/sos` (passenger/crew) `{ tripId?, busId?, lat?, lng?, message }` → `201` + emits Socket.IO `sos:alert` to admin/crew room; `GET/PATCH /api/sos` (admin/crew).

5. **Admin CRUD, Notifications & Analytics (`/api/admin`, `/api/depots`, `/api/notifications`, `/api/analytics`)**
   - Full CRUD (`GET/POST/PATCH/DELETE`, admin auth on writes): `/api/depots`, `/api/buses`, `/api/routes`, `/api/stops`, `/api/trips`, `/api/crew`, plus `GET/PATCH /api/passengers/:id`.
   - `GET /api/notifications`, `PATCH /api/notifications/:id/read`, `POST /api/notifications/broadcast` (admin).
   - `GET /api/analytics/{overview,delays,routes,history,anomalies,revenue}` (supports optional `?depotId=&days=`, requires `admin` or `intelligence` role for operational analytics, or scoped public summary on `/overview`).

6. **AI Assistant & Intelligence (`/api/ai`)**
   - `POST /api/ai/chat` `{ message, context?: { from?, to?, role? } }` → `{ status, data: { reply, citations: [{ title, source, verified }], suggestedActions: [{ label, path }], grounded: true } }`.
   - `GET /api/ai/insights` (`intelligence` or `admin` auth) → `{ status, data: { summary, delayHotspots[], anomalyExplanations[], generatedAt } }`.

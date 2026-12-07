# Passenger-first implementation report

Date: 2026-11-30

## Delivered

- Added a passenger-first home screen with place suggestions from the project's seeded stops/routes, location opt-in, linked journey search, stop map, nearby stop list, fleet markers, and route/tracking/reservation shortcuts.
- Reworked passenger route search into a direct and one-transfer planner using seeded route/stop records. Homepage searches now open with results loaded. Transfer waits and duration are explicitly illustrative.
- Added the backend journey search service and kept the existing `data` response field compatible for direct-route clients while also returning `direct` and `alternatives`.
- Added fictional intercity and local demonstration records across Vijayawada, Eluru, Tadepalligudem, Rajamahendravaram, Kakinada, Visakhapatnam, RK Beach and Araku.
- Added location-sorted stop discovery and station orientation. Distances use straight-line coordinates; the dashed map guide is explicitly not walking directions.
- Added passenger fleet tracking with simulated GPS positions, route progress, speed, destination ETA and stop-level ETAs. Selected journeys can be followed locally, with optional browser alerts and socket/polling updates.
- Added a seat selection and reservation-history walkthrough stored in browser local storage. It does not issue tickets, PNRs, fares, payments or real reservations.
- Existing crew, administration and intelligence portals, backend architecture, data models and demo workflows remain in place.

## Data and integration boundary

All added buses, routes, stops, occupancy, GPS and journey times are demonstration records/calculations. Current device location is requested only after the user taps the location button; the coordinates are used in browser memory to rank stops and render the map and are not sent to the backend or persisted by this feature. OpenStreetMap tiles need network access. If tiles cannot load, route and stop lists remain available. Official APSRTC schedules, fares, booking, identity and live vehicle feeds are not connected. Integration with official systems requires APSRTC authorization and approved interfaces.

## Verification

- Ran all dependency-free backend and frontend unit tests with Node's built-in test runner: **30 passed, 0 failed**.
- Added seeded-data integrity checks and journey cases for local sample destinations, a real route-derived Vijayawada-to-Kakinada transfer, geospatial distance and direction-aware progress.
- Confirmed `frontend/node_modules/vite` and `backend/node_modules/express` are absent.
- Retried `npm ping --fetch-retries=0 --fetch-timeout=5000`; it failed with `ENOTFOUND registry.npmjs.org`. No registry or package version changes were made.
- Attempted `npm run build` in `frontend/`; it stops because `vite` is not installed. Attempted `npm start` in `backend/`; it stops with `ERR_MODULE_NOT_FOUND` for `cors`.
- Consequently the Vite production build, Express runtime/API integration, browser rendering/click-through and map-tile delivery remain unverified. MongoDB was not required for the pure service tests and was not exercised.

## Start when dependencies are available

Install packages in `backend/` and `frontend/` using the existing manifests. Start the backend with `npm run dev` from `backend/`, then start the UI with `npm run dev` from `frontend/`. Open the Vite URL printed by the frontend (normally `http://localhost:5173/`). MongoDB remains optional for the in-memory demo mode. Network access is needed for OpenStreetMap tiles.

## Official reference boundary

The feature gap analysis refers to public product surfaces only, not privileged APIs or an integration agreement:

- APSRTC official home: <https://apsrtc.ap.gov.in/>
- APSRTC official IT initiatives: <https://apsrtc.ap.gov.in/IT_Initiatives.php>
- APSRTC official site map: <https://apsrtc.ap.gov.in/Site_Map.php>
- TGSRTC reservation and app information: <https://www.tgsrtcbus.in/> and <https://www.tgsrtc.telangana.gov.in/>
- KSRTC reservation portal: <https://ksrtc.in/>

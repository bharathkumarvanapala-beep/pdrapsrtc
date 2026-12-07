# Google Maps Platform & Road Journey Integration

## Architecture
Google Maps Platform powers interactive map visualization, place autocomplete, and server-side road distance/duration/polyline calculation when API keys are configured, with automatic fallback when keys are absent.

### Backend (`backend/src/services/googleMaps.service.js`, `backend/src/modules/maps/maps.routes.js`)
- Uses `GOOGLE_MAPS_SERVER_API_KEY` strictly on the server (never returned in `/api/maps/config` or any client response).
- **Endpoints:**
  - `GET /api/maps/config` — returns non-secret provider availability (`provider: 'google' | 'leaflet'`, `googleMapsBrowserEnabled`, `serverRoutesEnabled`, `placesEnabled`, `fallbackProvider`).
  - `POST /api/maps/routes` — computes road distance (`distanceMeters`), travel duration, decoded `path[]`, `encodedPolyline`, `alternatives[]`, `steps[]`, and `googleMapsDirectionsUrl` via Google Routes API v2 (`computeRoutes`), with 5-minute TTL caching.
  - `GET /api/maps/places?q=&lat=&lng=&limit=` — merges local APSRTC stops (`source: 'apsrtc-stop'`) first with optional Google Places (New) predictions (`source: 'google-places'`).
  - `GET /api/maps/places/:placeId` — resolves coordinates and formatted address for a selected Google Place.
- **No Straight-Line Road Distance Fallback:** When `GOOGLE_MAPS_SERVER_API_KEY` is unset, `geo.utils.js` and `journey.service.js` compute road distances along verified route polylines (`distanceSource: 'corridor-polyline'`) or return `roadDistanceKm: null` with `distanceSource: 'unavailable-google-maps-key-required'` for off-corridor pairs. Straight-line Haversine is restricted strictly to radial stop sorting (`radialSortKm`, `distanceBasis: 'radial-sort-only'`).

### Frontend (`frontend/src/lib/googleMaps.js`, `components/GoogleMapCanvas.jsx`, `components/MapShell.jsx`, `components/PlaceAutocomplete.jsx`)
- `MapShell.jsx` lazy-loads `GoogleMapCanvas.jsx` when `VITE_GOOGLE_MAPS_API_KEY` is configured and falls back cleanly to Leaflet + OpenStreetMap on missing key or `gm_authFailure`.
- `PlaceAutocomplete.jsx` provides station + Google Places autocomplete inside `PassengerHome.jsx`, `JourneyPlanner.jsx`, `StopExplorer.jsx`, and `StationGuide.jsx`.

## Required Google Cloud Configuration & Security
1. Enable **Maps JavaScript API**, **Routes API**, and **Places API (New)** with billing enabled on Google Cloud.
2. Restrict `VITE_GOOGLE_MAPS_API_KEY` by HTTP referrer (e.g., `http://localhost:5173/*` and production domain) and limit to Maps JavaScript API.
3. Restrict `GOOGLE_MAPS_SERVER_API_KEY` by server IP and limit to Routes API and Places API (New).
4. `frontend/nginx.conf` CSP permits `https://maps.googleapis.com`, `https://maps.gstatic.com`, `https://places.googleapis.com`, and `https://routes.googleapis.com` alongside OSM tile fallback.

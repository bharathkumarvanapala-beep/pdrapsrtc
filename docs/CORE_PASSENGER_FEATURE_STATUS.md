# Core Passenger Systems — Feature Status

**Reviewed:** 2026-12-07

## 1. System Status Matrix

| System | Capability | Status | Notes |
|---|---|---|---|
| **AI Transport Assistant** | Multi-turn context & clarifying questions | Implemented & Tested | `POST /api/ai/chat`, `AiAssistant.jsx` |
| **AI Transport Assistant** | RAG over transport docs & live DB | Implemented & Tested | BM25F retrieval (`ragRetrieval.service.js`) |
| **AI Transport Assistant** | Multilingual (English, Telugu, Hindi) | Implemented & Tested | Unicode + transliteration/Hinglish |
| **AI Transport Assistant** | 8 operational troubleshooting playbooks | Implemented & Tested | Truthful `submitted: false` guardrails |
| **Google Maps & Journey Planner** | Dual-provider `MapShell` (Google + Leaflet fallback) | Implemented & Tested | Activates Google Maps JS when `VITE_GOOGLE_MAPS_API_KEY` is set |
| **Google Maps & Journey Planner** | Routes API road distance, duration, alternatives | Implemented & Tested | Corridor-polyline fallback or `unavailable-google-maps-key-required` when key unset; never uses Haversine as road distance |
| **Google Maps & Journey Planner** | Places + station autocomplete & station navigation | Implemented & Tested | `PlaceAutocomplete.jsx`, `/api/maps/places` |
| **Real-Time GPS Tracking** | `POST /api/gps/ingest` + `VehicleLocation` history | Implemented & Tested | API key / admin auth, timestamp & jump validation |
| **Real-Time GPS Tracking** | Freshness (`live`/`aging`/`stale`/`unavailable`/`simulated`) | Implemented & Tested | Prominent `SIMULATED GPS` vs `OFFICIAL`/`CREW` labels |
| **Real-Time GPS Tracking** | Socket.IO `fleet`, `bus:<id>`, `route:<code>` rooms | Implemented & Tested | Public read-only tracking + authenticated role rooms |
| **Cross-System Integration** | AI -> Journey Search -> Live Tracking -> Map | Implemented & Tested | Inline journey/bus cards, `<MapShell>` preview, URL deep links |

## 2. Verification Summary
- `node --test backend/test/*.test.js` — **64/64 passed**
- `npm --prefix frontend test` — **15/15 passed**
- `node --test offline-preview/test/*.test.mjs` — **10/10 passed**
- `npm --prefix frontend run build` — **passed**

## 3. Remaining External Dependencies / Limitations
- **Google Maps Live Calls:** Live Google Maps JS rendering, Places Autocomplete, and Routes API calls require billing-enabled `VITE_GOOGLE_MAPS_API_KEY` and `GOOGLE_MAPS_SERVER_API_KEY` (unconfigured in local demo env; fallback verified).
- **Genuine GPS Hardware Feed:** No live APSRTC OBU/GPS device feed is connected; simulated GPS remains active for demonstration and is clearly labelled.
- **MongoDB & Docker Runtime:** Live MongoDB persistence and Docker Compose container builds were not executed in this environment (in-memory repository used for tests and local dev).
- **Official APSRTC OPRS Integration:** Official 4-digit service numbers, exact timetables, fares, and real ticket issuance require authorized APSRTC integration.

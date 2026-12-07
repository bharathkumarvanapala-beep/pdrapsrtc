# AI Transport Assistant Architecture

## Overview
The APSRTC Smart Track AI Transport Assistant provides multi-turn, multilingual passenger support backed by grounded Retrieval-Augmented Generation (RAG) and live journey, road-routing, and GPS tracking integrations.

## Components
- **Backend Route:** `backend/src/modules/ai/ai.routes.js`
  - `POST /api/ai/chat` (Zod-validated `{ message, language?: 'auto'|'en'|'te'|'hi', history?: [{ role, text }], context?: { from, to, busId, routeCode, stopCode, busType, lastIntent, role } }`, rate-limited at 30 req/min).
  - `GET /api/ai/insights` (`requireAuth`, `requireRoles('intelligence', 'admin')`).
- **Assistant Orchestrator:** `backend/src/services/aiAssistant.service.js`
  - Multi-turn context tracking (`updatedContext`) and clickable `clarifyingQuestions[]` when origin, destination, or bus/service context is incomplete.
  - Eight structured problem-solving workflows (`emergency_sos`, `crew_complaint`, `lost_luggage`, `breakdown`, `missed_connection`, `ticket_payment`, `bus_not_arrived`, `route_confusion`) returning `troubleshootingStep` action checklists.
  - Strict truthfulness guardrails: never fabricates 4-digit OPRS service numbers, unpublished schedules, or exact fares; never claims a complaint, lost-property report, or SOS alert was submitted (`submitted: false`) unless a backend record is created via its dedicated API.
- **RAG & Multilingual Engine:** `backend/src/services/ragRetrieval.service.js` & `backend/src/data/knowledge.data.js`
  - BM25F-weighted retrieval over `KnowledgeDoc` DB records, `knowledge.data.js` (18 structured transport policy/FAQ/corridor docs), `paderu.data.js`, and live `routes`/`stops`/`depots` records.
  - Language detection & place extraction across English (`en`), Telugu (`te` Unicode + `te-en` transliteration), and Hindi (`hi` Devanagari + `hi-en` Hinglish).
- **Frontend UI:** `frontend/src/features/passenger/AiAssistant.jsx`
  - Language selector (`Auto / English / తెలుగు / हिन्दी`), URL query context (`?prompt=`, `?from=`, `?to=`, `?busId=`, `?routeCode=`, `?stopCode=`), clarifying quick-reply chips, inline journey/live-bus cards, `<MapShell>` preview, citations, and deep links into Journey Planner, Live Tracking, and Complaints.

## Cross-System Integration
- Calls `searchJourneysWithRoadRouting` / `searchJourneys` (`journey.service.js`) for direct & connecting journeys with road distances and wait-time basis.
- Calls `enrichBusTelemetry` (`gpsTracking.service.js`) for bus location freshness (`live`, `aging`, `stale`, `unavailable`, `simulated`), coordinates, next stop, and ETA.
- Calls `buildGoogleMapsDirectionsUrl` (`googleMaps.service.js`) for station navigation links.

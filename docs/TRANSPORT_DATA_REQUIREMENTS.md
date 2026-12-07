# Transport Data Requirements & Verification Boundaries

## Data Categories in APSRTC Smart Track

1. **Verified Public & Depot Reference Data (`backend/src/data/paderu.data.js`, `knowledge.data.js`)**
   - Official APSRTC helpline (`149`, `0866-2570005`, WhatsApp `95523 00009`) and Paderu Depot contacts (`dmpdr@apsrtc.ap.gov.in`, `9440628092`, enquiry `9491016325`, `8332085505`) plus ASR jurisdiction mandals.
   - Publicly documented passenger rules (50 kg luggage allowance, reservation/cancellation/complaint procedures via `apsrtc.ap.gov.in` and `apsrtconline.in`).

2. **Indicative Corridor & Unverified Schedule Data**
   - Paderu regional corridors (Visakhapatnam, Narsipatnam, Araku, Chintapalli, Chodavaram, Madugula, Sileru passing-through, Rajamahendravaram, Kakinada) carry explicit `verificationStatus`, `operatingWindowNote`, and `indicativeFareInr` metadata.
   - Official OPRS 4-digit service numbers, exact departure timetables, and interior ASR mandal village timings remain **unverified** and are never fabricated by the API or AI assistant.

3. **Calculated & Simulated Data**
   - **Road Distances & Durations:** Calculated by Google Routes API (`distanceSource: 'google-routes'`) when `GOOGLE_MAPS_SERVER_API_KEY` is configured, or along verified route polylines (`distanceSource: 'corridor-polyline'`). Straight-line Haversine is never used as road distance (`unavailable-google-maps-key-required` is returned instead for off-corridor pairs without a key).
   - **Simulated GPS & Demo Records:** Demonstration buses (`DEMO-*`), trips, bookings (`DEMO-PNR-*`), and simulated GPS coordinates (`gpsSource: 'simulated'`) are explicitly labelled as non-official demonstrations.

## External Requirements for Production Go-Live
- **Official APSRTC Feed Integration:** Authorized OPRS API credentials for live service schedules, seat inventory, ticketing, and fares.
- **Authorized GPS / OBU Feed:** Device/telematics gateway posting signed telemetry to `POST /api/gps/ingest` with `GPS_INGEST_API_KEY`.
- **Google Maps Platform:** Billing-enabled GCP project with `GOOGLE_MAPS_SERVER_API_KEY` and `VITE_GOOGLE_MAPS_API_KEY`.
- **Database:** Live MongoDB instance (`MONGODB_URI`) for persistent `VehicleLocation`, `Booking`, `KnowledgeDoc`, and operational records.

# APSRTC Smart Track — Data Sources & Attribution

**Date:** 2026-12-01

All data in APSRTC Smart Track is categorized explicitly so users never mistake demonstration or indicative reference data for live official APSRTC OPRS feeds.

---

## 1. Official APSRTC Reference Portals (External Links)

- **APSRTC Official Home**: <https://apsrtc.ap.gov.in/>
- **APSRTC Online Reservation (OPRS)**: <https://www.apsrtconline.in/>
- **APSRTC Live Tracking**: <https://apsrtclivetrack.com/>
- **APSRTC IT Initiatives**: <https://apsrtc.ap.gov.in/IT_Initiatives.php>
- **APSRTC Marketing Schemes & Cancellation**: <https://apsrtc.ap.gov.in/marketing_schemes.php>
- **APSRTC Site Map**: <https://apsrtc.ap.gov.in/Site_Map.php>
- **APSRTC 24/7 Helpline**: `149` / `0866-2570005` / WhatsApp `95523 00009`

---

## 2. Publicly Verifiable Paderu Depot & ASR Network Data (`backend/src/data/paderu.data.js`)

### Depot & Enquiry Contacts
- **Paderu Depot (`depot-pdr`)**: Alluri Sitharama Raju (ASR) District, Andhra Pradesh (near ITDA Office & Tara Sitara theater, Paderu — <https://mapcarta.com/>).
- **Depot Manager**: Email `dmpdr@apsrtc.ap.gov.in`, Phone `9440628092` (<https://ap.gov.in/>).
- **Paderu Bus Station Enquiry**: `9491016325`, `8332085505` (<https://ap.gov.in/>).
- **Nearby Station Enquiries**: Visakhapatnam (`0891-2588170`, `9959225602`), Anakapalle (`9642222238`), Madugula (`7799082143`), Sileru (`9440363760`), Koyyuru (`8500797460`).
- **ASR Jurisdiction Mandals**: Paderu, Araku Valley, Pedabayalu, Dumbriguda, Munchingiput, Hukumpeta, Ananthagiri, G. Madugula, Chintapalli, G.K. Veedhi, Koyyuru (<https://aptransport.org/>).

### Verified Corridors & Indicative Reference Bands
*(Timings and fare ranges observed on public aggregators `redbus.in`, `abhibus.com`, `makemytrip.com`, `goibibo.com`, `ixigo.com`, and `apsrtconline.in` are stored as indicative reference ranges only—never as guaranteed official timetables.)*

1. **Paderu ⇄ Visakhapatnam** (`PDR-VSK-01`, via NAD, Pendurthi, Chodavaram, Ghat Rd): ~114 km, ~3–4 hrs, Pallevelugu / Express / Deluxe / Ultra Deluxe, ~30–60 min day frequency (~05:00–19:30), indicative fare ~₹130–₹180.
2. **Paderu ⇄ Narsipatnam** (`PDR-NSP-01`, via ghat road): ~79 km, ~3–4 hrs, Pallevelugu / Express / Ultra Deluxe, indicative ~₹134–₹137.
3. **Paderu ⇄ Araku** (`PDR-ARK-01`): ~40–50 km, ~1.25–1.5 hrs, Pallevelugu / Express, indicative ~₹49.
4. **Paderu ⇄ Chintapalli** (`PDR-CHP-01`): ~2–2.5 hrs, Pallevelugu / Express.
5. **Paderu ⇄ Chodavaram / Madugula / Anakapalle** (`PDR-CHO-01`, `PDR-MDG-01`, incl. Lambasingi–Lothugedda corridor): ~1–2 hrs to Chodavaram, indicative ~₹74.
6. **Visakhapatnam / Anakapalle ⇄ Sileru / Mothugudem** (`VSK-SLR-01`, passing through Narsipatnam / Chintapalli / Paderu / Koyyuru).
7. **Paderu ⇄ Rajamahendravaram** (`PDR-RJY-01`): ~225 km, ~6–7 hrs, Ultra Deluxe / Super Luxury via Narsipatnam / Gokavaram.
8. **Paderu ⇄ Kakinada** (`PDR-KKD-01`): ~7–7.5 hrs, Ultra Deluxe via Narsipatnam.
9. **Interior Tribal Mandal Links** (`PDR-GMD-01` G. Madugula / Gemmili, `PDR-PBY-01` Pedabayalu, plus Hukumpeta & Munchingiput): Pallevelugu connectivity confirmed via `aptransport.org`; detailed timetables are **unverified / unpublished online**.
10. **Inter-District 1-Transfer Hubs**: Vijayawada, Guntur, Tirupati, Srisailam, Hyderabad, Vizianagaram, and Srikakulam connect from Paderu via **Visakhapatnam** or **Narsipatnam** (`apsrtconline.in`, `ap.gov.in`, `bustimings.in`).

### Explicitly Unverified Data (Never Fabricated)
- Official 4-digit APSRTC OPRS **service numbers** and departure-by-departure **timetables**.
- Official stage-wise **Pallevelugu fare tables** and interior village stop coordinates.
- Both `backend/src/services/journey.service.js` and `backend/src/services/aiAssistant.service.js` explicitly flag unverified schedules and refuse to fabricate missing service numbers or fares.

---

## 3. Demonstration & Simulated Datasets
- **Sample Fleet, Routes, Trips, Crew, Passengers & Bookings (`backend/src/data/demo.data.js`)**: Fictional records for demonstration across Andhra Pradesh corridors.
- **Simulated GPS & ETAs**: Server-side 5-second simulator (`gpsSimulation.service.js`, `gpsSource: "simulated"`) and polyline/ghat speed calculations (`eta.service.js`, `source: "demo-calculation"`).
- **Knowledge Base (`backend/src/data/knowledge.data.js`)**: Curated operational FAQs, luggage rules (50 kg adult allowance), concession/accessibility notes, and English+Telugu transliteration travel phrases.
- **Map Tiles**: OpenStreetMap (`https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png`, `© OpenStreetMap contributors`).

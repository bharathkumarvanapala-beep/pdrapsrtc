# Passenger Feature Gap Analysis

**Reviewed:** 2026-11-30  
**Scope:** Compare the existing APSRTC Smart Track prototype with publicly advertised passenger service categories. This is a design and implementation assessment, not an audit of APSRTC internal systems or service availability.

## Evidence and existing services

The official APSRTC site currently lists fare/timing information, reservation timetable, all-service timetable/tracking, reservations and passenger app/live-track links. APSRTC's IT initiatives page describes OPRS, online/e-ticket booking channels, live tracking/mobile app, and a central complaint cell. APSRTC marketing pages describe ticket reservation and ticket changes/cancellation. These are existing APSRTC offerings; Smart Track must not suggest it is replacing them or that its own sample results are official.

- [APSRTC official home](https://apsrtc.ap.gov.in/index.php) — Fare & Timings, service timetable/tracking, reservations, passenger app/live-track links, and grievance contact are listed.
- [APSRTC IT Initiatives](https://apsrtc.ap.gov.in/it_initiatives.php) — OPRS and passenger-facing IT services are described.
- [APSRTC marketing schemes and reservation services](https://apsrtc.ap.gov.in/marketing_schemes.php) — reservation and ticket-change/cancellation service information.
- [APSRTC sitemap](https://apsrtc.ap.gov.in/Site_Map.php) — reservation, fare/timing, city timetable, service timetable/tracking, station enquiry and grievance sections.

Other state-transport references show comparable passenger channels: TGSRTC describes its OPRS, bus service categories, e-ticketing and call-centre support; Karnataka KSRTC lists online/mobile booking through AWATAR and reservation/cancellation terms.

- [TGSRTC Online Bus Ticket Booking Service](https://tgsrtc.telangana.gov.in/reservation-booking-service-home)
- [TGSRTC IT Initiatives](https://tgsrtc.telangana.gov.in/about-it-initiatives)
- [KSRTC official portal](https://www.ksrtc.in/) and [reservation terms](https://www.ksrtc.in/reservation_terms)

## Existing APSRTC Smart Track prototype

| Area | Present in project | Passenger-facing gap in this prototype |
|---|---|---|
| Navigation | Passenger portal links to Home, Search Routes, Live Tracking, Bus Stops, Journey Assistance, Complaints and Profile. | Home is a general dashboard. Important actions are not organized around the first-time travel task. |
| Routes | `GET /api/routes`, route search, and `GET /api/journeys/search` provide demo route records and direct origin/destination matches. | Search form/table is generic; no direct/transfer journey cards, map route, clear boarding/transfer instructions, or robust matching to stop/station names. |
| Stops | `GET /api/stops?q=` searches sample stop name/code/city and returns demo next-bus ETAs. | No location permission/manual location workflow, nearby distance sorting, map selection, or persistent selected stop details. |
| Live bus data | `GET /api/fleet`, `/api/eta`, `/api/eta/stops`; server-side simulated GPS over Socket.IO; Leaflet map. | No passenger bus-detail panel with last update, stop progress, next stops, or “follow this journey” state. All positions remain simulated. |
| Reservation | None in the prototype. | No seat selection/history/cancellation interface. Any new interface must say local demo booking and never imply ticket issuance, official availability or payment. |
| Journey follow-up | Current trip is represented in crew portal and backend. | No passenger-selected itinerary tracker, progress/remaining-stop view, or optional approaching-stop notification. |
| Passenger information | Route and stop data provide a basic source for exploration. | No bus-station guide, facilities/contact information, verified-data distinction, accessibility or help content beyond generic forms. |
| Complaints | Authenticated demo complaint submission and administration status review are present. | Passenger UI requires a demo sign-in and displays generic record table; needs a friendlier tracked reference/status view. |
| AI / assistance | Journey Assistance page uses the route-search API. | No natural-language assistant; reliable-data constraints and unavailable-data response need explicit treatment before adding one. |

## Passenger problems and proposed solutions

1. **First-time traveler cannot tell where to begin.** Make the home view map-first, with clear origin/destination controls, nearest-stop option and task-based quick actions.
2. **Place names are not always bus-stop names.** Support manual place/landmark text, suggestions derived from available sample stop/route records, and explicitly request location only after the user chooses it.
3. **Route result is hard to act on.** Render direct and one-transfer choices as cards, with route segments, boarding and transfer stops, estimated time, sample bus and link to tracking. Only return paths represented by demo route data; do not fabricate fare or timetable values.
4. **Stop discovery has no spatial context.** Sort coordinates with a documented distance calculation, show distances only when the passenger location is available, and map stops, buses and current location. Browser geolocation requires explicit user permission; text search remains available without it.
5. **Tracking lacks a personal journey.** Let the passenger choose a demo bus, retain the selection locally, and show route progress/remaining stops using the same simulated fleet and stop-ETA APIs.
6. **Passengers may expect a real ticket if they see a seat map.** Build an isolated local reservation walkthrough with illustrative capacity/seat data, generated demo reference, cancellation and history. Put a persistent “not an APSRTC reservation; no payment or ticket” label on every state.
7. **Service info can be stale or unavailable.** Keep source categories visible: verified public official information (link out), sample project records, calculated demo estimates, simulated GPS, and not available / needs official confirmation.

## Implementation priority

**P0:** Keep existing portals and API contracts; passenger map-first home; location/manual origin; nearby stop listing; direct/connection journey search; bus detail and ETA map selection.  
**P1:** Persist a selected journey locally, Follow My Journey progress and optional browser alerts, reservation demo and local booking history/cancellation.  
**P2:** Station guide, passenger help/information, accessibility and multilingual content; only publish verified official facts and direct passengers to official APSRTC services for transactions.

## Integration boundaries

- Current locations, times, stop ETAs, seat capacity/availability, booking references and calculated distance/duration added to this prototype are demonstration or calculated values and must be labelled as such.
- Official booking, live feeds, precise schedules/fares, occupancy, cancellation and personal notifications require approved APSRTC integration. Do not scrape protected APIs or imply authorization.
- OpenStreetMap tiles need an internet connection. If tiles are unavailable, route/stop/bus listings and manual search should remain usable with an understandable map fallback.

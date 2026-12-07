# Single-Service Render Deployment Guide — APSRTC Smart Track

## Architecture (Unified Render Web Service)
One Render Web Service (`apsrtc-smart-track`, defined in `render.yaml`) builds the React + Vite frontend (`frontend/dist`) and serves:
- **Frontend SPA:** `GET /*` via Express static + SPA fallback (`frontend/dist/index.html`)
- **Backend REST API:** `/api/*` (Health, Auth, Journeys, Maps, GPS Ingest, AI RAG/Gemini, Bookings, Crew, Notifications, Analytics)
- **Live Real-Time Bus Tracking:** Socket.IO `/socket.io/` on the same origin (zero cross-origin CORS/cookie friction)

## Cost Transparency
- **Render Web Service (`plan: free`):** \$0/month (spins down after 15 minutes of inactivity; cold starts take ~30–60s). For always-on persistent Socket.IO WebSockets and zero cold starts, upgrade to **Render `starter` (\$7/month)** in the Render Dashboard.
- **Database:** MongoDB Atlas **M0 Free Tier** (\$0/month, 512 MB) via `MONGODB_URI`, or dedicated paid tier.
- **APIs:** Google Gemini API & Google Maps Platform (billed per usage if beyond free tier; set daily quota caps in Google Cloud Console).

## Deploy Steps (One Render Dashboard)
1. Push `render.yaml` and the updated `backend/src/app.js` & `backend/src/config/env.js` to GitHub (`origin main`).
2. In the **Render Dashboard**, click **New + -> Blueprint** (or **New + -> Web Service**), connect `https://github.com/bharathkumarvanapala-beep/pdrapsrtc`, and select `main`.
3. Configure your secret environment variables in Render (`Environment` tab):
   - `MONGODB_URI`: MongoDB Atlas connection string (`mongodb+srv://...`)
   - `JWT_SECRET`: Strong random secret (>= 32 characters)
   - `GEMINI_API_KEY`: Google Gemini API key (`GEMINI_MODEL=gemini-3.5-flash-lite`)
   - `GOOGLE_MAPS_SERVER_API_KEY`: Server-restricted Google Maps Routes/Places key
   - `VITE_GOOGLE_MAPS_API_KEY`: HTTP-referrer-restricted Google Maps JS key (used during `npm run build --prefix frontend`)
   - `GPS_INGEST_API_KEY`: Shared secret for `POST /api/gps/ingest`
   *(Note: If you want demonstration mode with simulated buses on Render, set `NODE_ENV=development` or keep `NODE_ENV=production`, `DEMO_MODE=false` with real `/api/auth/register` accounts, and set `GPS_SIMULATION_ENABLED=true` if simulated demo buses are desired.)*
4. Render builds and deploys to `https://<your-service>.onrender.com`.
5. Verify `/api/health`, `/passenger/assistant`, `/passenger/routes`, and `/passenger/tracking`.

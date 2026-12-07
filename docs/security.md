# Security and trust boundaries

## Demonstration mode

- `POST /api/auth/demo-session` lets a local user select a demonstration role. It is available only when `DEMO_MODE=true` and `NODE_ENV` is not `production`.
- Demo JWTs expire after eight hours. If `JWT_SECRET` is not supplied in development, the API generates a random process-local secret; tokens become invalid when the process restarts.
- Demo users are not official APSRTC accounts. Sample crew names and vehicle records do not identify real staff or fleet records.
- Demo complaints and incidents are saved only to local memory or the configured demo MongoDB. They are not delivered to APSRTC.
- Every simulator location has `source: "simulated"`; the simulator is identified in API responses and portal screens.

## Deployment requirements

- Do not deploy with `DEMO_MODE=true` or expose the demo session endpoint publicly.
- Production startup requires `NODE_ENV=production`, `DEMO_MODE=false`, and a `JWT_SECRET` of at least 32 characters. Store secrets in the deployment platform's secret manager; never commit `.env` files.
- A production identity provider and authorized account provisioning are still required. The demo JWT role selector is not production authentication.
- Terminate TLS at a trusted reverse proxy, restrict `CLIENT_ORIGIN`, use least-privilege MongoDB credentials and network rules, and back up production data.
- The process-local rate limiter is suitable only for a single demonstration instance. Use a shared store and edge controls before horizontal scaling.
- No official APSRTC integration, credential or authorization is configured. Any future integration must be explicitly authorized and reviewed.

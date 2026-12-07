# Foundation architecture

## Applications

- `frontend/src/app`: application routing and shared app-level layout.
- `frontend/src/components`: reusable design-system and navigation components.
- `frontend/src/features`: portal-specific overview screens and dashboard widgets.
- `frontend/src/data`: clearly labeled demonstration data.
- `backend/src/config`: validated environment, optional database connection and Socket.IO setup.
- `backend/src/data`: named demonstration records used without MongoDB and to seed an empty demo database.
- `backend/src/middleware`: authentication, validation, rate limits and centralized errors.
- `backend/src/models`: Mongoose domain schemas.
- `backend/src/modules`: health, authentication, simulation and resource API routes.
- `backend/src/services`: in-memory/Mongo repository, ETA calculation and clearly labeled GPS simulator.

## Trust boundaries

The platform has a hybrid local-demo data layer: the same repository reads/writes Mongoose models when MongoDB is configured and uses mutable in-memory sample data otherwise. A Mongo connection seeds an empty database with the named sample dataset. It never contacts an APSRTC system.

Demo JWT sessions grant role-gated workflows only in non-production demo mode. An approved identity provider is required before real operations deployment.

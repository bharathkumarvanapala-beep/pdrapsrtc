import cors from 'cors';
import express from 'express';
import { existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { env } from './config/env.js';
import healthRoutes from './modules/health/health.routes.js';
import authRoutes from './modules/auth/auth.routes.js';
import simulationRoutes from './modules/simulation/simulation.routes.js';
import crewRoutes from './modules/crew/crew.routes.js';
import notificationRoutes from './modules/notifications/notifications.routes.js';
import journeyRoutes from './modules/journeys/journeys.routes.js';
import bookingRoutes from './modules/bookings/bookings.routes.js';
import aiRoutes from './modules/ai/ai.routes.js';
import gpsRoutes from './modules/gps/gps.routes.js';
import mapsRoutes from './modules/maps/maps.routes.js';
import resourceRoutes from './modules/resources/resources.routes.js';
import { errorHandler } from './middleware/errorHandler.js';
import { notFoundHandler } from './middleware/notFound.js';
import { rateLimit } from './middleware/rateLimit.js';

const here = dirname(fileURLToPath(import.meta.url));
const frontendDistDir = resolve(here, '../../frontend/dist');
const frontendIndexPath = resolve(frontendDistDir, 'index.html');
const serveBuiltFrontend = env.NODE_ENV !== 'test' && existsSync(frontendIndexPath);

const API_CSP = "default-src 'none'; frame-ancestors 'none'";
const SPA_CSP = [
  "default-src 'self'",
  "script-src 'self' https://maps.googleapis.com https://maps.gstatic.com",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com https://maps.googleapis.com https://maps.gstatic.com",
  "font-src 'self' https://fonts.gstatic.com data:",
  "img-src 'self' data: blob: https://*.tile.openstreetmap.org https://maps.gstatic.com https://maps.googleapis.com https://*.ggpht.com https://*.googleusercontent.com",
  "connect-src 'self' ws: wss: https://maps.googleapis.com https://places.googleapis.com https://routes.googleapis.com https://maps.gstatic.com",
  "worker-src 'self' blob:",
  "frame-ancestors 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "object-src 'none'",
].join('; ');

export const app = express();

app.set('trust proxy', 1);
app.disable('x-powered-by');
app.locals.dataMode = env.MONGODB_URI ? 'mongodb-demo' : 'memory-demo';

app.use((request, response, next) => {
  const isApi = request.path.startsWith('/api') || !serveBuiltFrontend;
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('X-Frame-Options', 'DENY');
  response.setHeader('Referrer-Policy', isApi ? 'no-referrer' : 'strict-origin-when-cross-origin');
  response.setHeader('Permissions-Policy', isApi ? 'camera=(), microphone=(), geolocation=()' : 'camera=(), microphone=(), geolocation=(self)');
  response.setHeader('Content-Security-Policy', isApi ? API_CSP : SPA_CSP);
  next();
});

const allowedOrigins = env.CLIENT_ORIGIN.split(',').map((item) => item.trim()).filter(Boolean);
app.use(cors({
  origin: allowedOrigins.length <= 1 ? allowedOrigins[0] : allowedOrigins,
  credentials: true,
}));
app.use(express.json({ limit: '1mb' }));

// High-frequency GPS telemetry gateway limiter mounted ahead of general /api limiter
app.use('/api/gps', rateLimit({ windowMs: 60_000, max: 1200 }), gpsRoutes);
app.use('/api', rateLimit({ windowMs: 60_000, max: 240 }));

if (!serveBuiltFrontend) {
  app.get('/', (_request, response) =>
    response.json({ service: 'apsrtc-smart-track-api', message: 'API is running. See /api/health.' }),
  );
}
app.use('/api/health', healthRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/simulation', simulationRoutes);
app.use('/api/notifications', notificationRoutes);
app.use('/api/crew', crewRoutes);
app.use('/api/journeys', journeyRoutes);
app.use('/api/bookings', bookingRoutes);
app.use('/api/ai', aiRoutes);
app.use('/api/maps', mapsRoutes);
app.use('/api', resourceRoutes);

if (serveBuiltFrontend) {
  app.use(express.static(frontendDistDir, { index: false }));
  app.get(/^(?!\/api(?:\/|$)|\/socket\.io(?:\/|$)).*/, (_request, response) => {
    response.sendFile(frontendIndexPath);
  });
}

app.use(notFoundHandler);
app.use(errorHandler);

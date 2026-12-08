import { Router } from 'express';
import mongoose from 'mongoose';
import { env } from '../../config/env.js';

const router = Router();

router.get('/', (_request, response) => {
  const mongoState = mongoose.connection.readyState;
  const databaseStatus = !env.MONGODB_URI
    ? 'not_configured'
    : mongoState === 1
      ? 'connected'
      : mongoState === 2
        ? 'connecting'
        : 'disconnected';
  response.status(200).json({
    status: 'ok',
    service: 'apsrtc-smart-track-api',
    timestamp: new Date().toISOString(),
    demoAuthEnabled: Boolean(env.DEMO_MODE && env.NODE_ENV !== 'production'),
    database: { status: databaseStatus },
  });
});

export default router;

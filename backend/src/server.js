import { createServer } from 'node:http';
import { app } from './app.js';
import { connectDatabase } from './config/database.js';
import { env } from './config/env.js';
import { attachSocketServer } from './config/socket.js';
import { startGpsSimulation } from './services/gpsSimulation.service.js';
import mongoose from 'mongoose';

const httpServer = createServer(app);
const io = attachSocketServer(httpServer);
const gpsSimulation = startGpsSimulation(io);
app.locals.gpsSimulation = gpsSimulation;
app.locals.io = io;
app.locals.dataMode = 'demo';

try {
  await connectDatabase();
  app.locals.dataMode = env.MONGODB_URI ? 'mongodb-demo' : 'memory-demo';
  if (env.GPS_SIMULATION_ENABLED) gpsSimulation.start();
} catch (error) {
  console.error('MongoDB connection failed:', error.message);
  process.exit(1);
}

httpServer.listen(env.PORT, () => {
  console.info(`APSRTC Smart Track API listening on http://localhost:${env.PORT}`);
});

async function shutdown(signal) {
  console.info(`${signal} received; closing APSRTC Smart Track services.`);
  gpsSimulation.stop();
  io.close(async () => {
    await mongoose.disconnect().catch(() => {});
    process.exit(0);
  });
  setTimeout(() => process.exit(1), 10_000).unref();
}

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));

import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const stopTimingSchema = new mongoose.Schema({
  stopName: { type: String, required: true },
  stopCode: { type: String, default: '' },
  scheduledTime: { type: String, default: '' },
  actualTime: Date,
  boarded: { type: Number, min: 0, default: 0 },
  alighted: { type: Number, min: 0, default: 0 },
}, { _id: false });

const tripSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  tripCode: { type: String, required: true, unique: true },
  serviceNumber: { type: String, default: '', trim: true, index: true },
  routeId: { type: String, required: true, index: true },
  busId: { type: String, required: true, index: true },
  crewId: { type: String, required: true, index: true },
  depotId: { type: String, default: null, index: true },
  busType: { type: String, default: 'Express' },
  direction: { type: String, enum: ['forward', 'reverse'], default: 'forward' },
  scheduledDeparture: { type: Date, required: true, index: true },
  actualDeparture: Date,
  estimatedArrival: Date,
  status: { type: String, enum: ['scheduled', 'boarding', 'in_progress', 'completed', 'delayed', 'cancelled'], default: 'scheduled', index: true },
  delayMinutes: { type: Number, default: 0 },
  delayReason: { type: String, default: '' },
  currentStopName: { type: String, default: '' },
  fare: { type: Number, min: 0, default: 0 },
  capacity: { type: Number, min: 1, default: 40 },
  occupancyCount: { type: Number, min: 0, default: 0 },
  gpsSource: {
    type: String,
    enum: ['simulated', 'crew-gps', 'authorized-gps', 'obu-telemetry', 'none'],
    default: 'simulated',
  },
  trackingStatus: {
    type: String,
    enum: ['live', 'aging', 'stale', 'unavailable', 'simulated'],
    default: 'simulated',
  },
  lastGpsAt: { type: Date, default: null },
  roadDistanceKm: { type: Number, min: 0, default: null },
  distanceSource: { type: String, default: '' },
  stopTimings: [stopTimingSchema],
}, { timestamps: true, versionKey: false });

tripSchema.index({ routeId: 1, status: 1, scheduledDeparture: 1 });
tripSchema.index({ busId: 1, status: 1 });

export default mongoose.models.Trip || mongoose.model('Trip', tripSchema);

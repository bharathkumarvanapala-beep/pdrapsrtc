import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const timetableEntrySchema = new mongoose.Schema({
  departureTime: { type: String, required: true },
  arrivalTime: { type: String, default: '' },
  busType: { type: String, default: 'Express' },
  serviceNumber: { type: String, default: '' },
  verified: { type: Boolean, default: false },
  note: { type: String, default: '' },
}, { _id: false });

const routeSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  code: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  origin: { type: String, required: true, index: true },
  destination: { type: String, required: true, index: true },
  via: [{ type: String }],
  distanceKm: { type: Number, min: 0, default: 0 },
  estimatedDurationMins: { type: Number, min: 1, default: 60 },
  stops: [{ type: String }],
  path: [{ lat: Number, lng: Number }],
  encodedPolyline: { type: String, default: '' },
  roadDistanceKm: { type: Number, min: 0, default: null },
  roadDurationMins: { type: Number, min: 0, default: null },
  distanceSource: { type: String, default: 'corridor-polyline' },
  roadDataUpdatedAt: { type: Date, default: null },
  depotId: { type: String, default: null, index: true },
  busTypes: [{ type: String }],
  serviceType: { type: String, default: 'Express' },
  isGhat: { type: Boolean, default: false },
  baseFare: { type: Number, min: 0, default: 15 },
  farePerKm: { type: Number, min: 0, default: 1.2 },
  timetables: [timetableEntrySchema],
  dataLabel: { type: String, default: 'demo' },
  active: { type: Boolean, default: true, index: true },
}, { timestamps: true, versionKey: false });

routeSchema.index({ stops: 1 });
routeSchema.index({ origin: 1, destination: 1, active: 1 });
routeSchema.index(
  { name: 'text', code: 'text', origin: 'text', destination: 'text' },
  { default_language: 'none', language_override: 'textIndexLanguage' },
);

export default mongoose.models.Route || mongoose.model('Route', routeSchema);

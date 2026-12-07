import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const busSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  busNumber: { type: String, required: true, unique: true, trim: true },
  registrationNumber: { type: String, required: true, unique: true, trim: true },
  serviceNumber: { type: String, default: '', trim: true, index: true },
  routeId: { type: String, default: null, index: true },
  crewId: { type: String, default: null, index: true },
  depotId: { type: String, default: null, index: true },
  busType: {
    type: String,
    enum: ['Pallevelugu', 'Express', 'Ultra Deluxe', 'Super Luxury', 'Metro Express', 'Indra'],
    default: 'Express',
    index: true,
  },
  capacity: { type: Number, min: 10, max: 100, default: 40 },
  amenities: [{ type: String }],
  status: { type: String, enum: ['active', 'delayed', 'maintenance', 'offline'], default: 'active', index: true },
  gpsSource: {
    type: String,
    enum: ['simulated', 'crew-gps', 'authorized-gps', 'obu-telemetry', 'none'],
    default: 'simulated',
    index: true,
  },
  gpsProvider: { type: String, default: 'simulator', trim: true },
  lastGpsAt: { type: Date, default: null, index: true },
  gpsAccuracyMeters: { type: Number, min: 0, default: null },
  heading: { type: Number, min: 0, max: 360, default: null },
  trackingStatus: {
    type: String,
    enum: ['live', 'aging', 'stale', 'unavailable', 'simulated'],
    default: 'simulated',
    index: true,
  },
  location: {
    lat: Number, lng: Number, updatedAt: Date,
    source: {
      type: String,
      enum: ['simulated', 'crew-gps', 'authorized-system', 'authorized-gps', 'obu-telemetry', 'none'],
      default: 'simulated',
    },
    progressKm: { type: Number, min: 0 },
    direction: { type: Number, enum: [-1, 1], default: 1 },
  },
  geo: {
    type: { type: String, enum: ['Point'] },
    coordinates: { type: [Number], default: undefined },
  },
  speedKph: { type: Number, default: 0 },
  occupancyPercent: { type: Number, min: 0, max: 100, default: 0 },
  occupancyCount: { type: Number, min: 0, default: 0 },
}, { timestamps: true, versionKey: false });

busSchema.pre('save', function syncGeo() {
  if (Number.isFinite(this.location?.lat) && Number.isFinite(this.location?.lng)) {
    this.geo = { type: 'Point', coordinates: [this.location.lng, this.location.lat] };
  }
});

busSchema.index({ routeId: 1, status: 1 });
busSchema.index({ geo: '2dsphere' }, { sparse: true });

export default mongoose.models.Bus || mongoose.model('Bus', busSchema);

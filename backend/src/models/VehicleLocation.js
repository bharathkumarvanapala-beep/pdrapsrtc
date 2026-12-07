import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const vehicleLocationSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  busId: { type: String, required: true, index: true },
  tripId: { type: String, default: null, index: true },
  routeId: { type: String, default: '', index: true },
  registrationNumber: { type: String, default: '', trim: true, index: true },
  serviceNumber: { type: String, default: '', trim: true },
  gpsSource: {
    type: String,
    enum: ['simulated', 'crew-gps', 'authorized-gps', 'obu-telemetry'],
    required: true,
    default: 'authorized-gps',
  },
  provider: { type: String, default: '', trim: true },
  lat: { type: Number, required: true, min: -90, max: 90 },
  lng: { type: Number, required: true, min: -180, max: 180 },
  geo: {
    type: { type: String, enum: ['Point'] },
    coordinates: { type: [Number], default: undefined },
  },
  speedKph: { type: Number, min: 0, max: 180, default: 0 },
  heading: { type: Number, min: 0, max: 360, default: null },
  accuracyMeters: { type: Number, min: 0, default: null },
  trackingStatus: {
    type: String,
    enum: ['live', 'aging', 'stale', 'unavailable', 'simulated'],
    default: 'live',
  },
  recordedAt: { type: Date, required: true, index: true },
  receivedAt: { type: Date, default: () => new Date() },
}, { timestamps: false, versionKey: false });

vehicleLocationSchema.pre('save', function syncGeo() {
  if (Number.isFinite(this.lat) && Number.isFinite(this.lng)) {
    this.geo = { type: 'Point', coordinates: [this.lng, this.lat] };
  }
});

vehicleLocationSchema.index({ busId: 1, recordedAt: -1 });
vehicleLocationSchema.index({ tripId: 1, recordedAt: -1 });
vehicleLocationSchema.index({ geo: '2dsphere' }, { sparse: true });
vehicleLocationSchema.index({ receivedAt: 1 }, { expireAfterSeconds: 7 * 86400 });

export default mongoose.models.VehicleLocation || mongoose.model('VehicleLocation', vehicleLocationSchema);

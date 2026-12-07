import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const sosAlertSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  reference: { type: String, required: true, unique: true },
  reporterRole: { type: String, enum: ['passenger', 'crew'], required: true },
  reporterId: { type: String, required: true, index: true },
  reporterName: { type: String, default: '' },
  tripId: { type: String, default: '', index: true },
  busId: { type: String, default: '', index: true },
  routeCode: { type: String, default: '' },
  location: { lat: Number, lng: Number },
  message: { type: String, required: true, maxlength: 1000 },
  severity: { type: String, enum: ['high', 'critical'], default: 'critical' },
  status: { type: String, enum: ['active', 'acknowledged', 'dispatched', 'resolved'], default: 'active', index: true },
  acknowledgedBy: { type: String, default: '' },
  acknowledgedAt: Date,
  resolutionNotes: { type: String, default: '', maxlength: 1000 },
  resolvedAt: Date,
}, { timestamps: true, versionKey: false });

export default mongoose.models.SosAlert || mongoose.model('SosAlert', sosAlertSchema);

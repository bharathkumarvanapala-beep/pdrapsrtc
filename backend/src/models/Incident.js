import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const incidentSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  reference: { type: String, required: true, unique: true },
  type: { type: String, enum: ['delay', 'breakdown', 'safety', 'traffic', 'other'], default: 'other' },
  severity: { type: String, enum: ['low', 'medium', 'high', 'critical'], default: 'low', index: true },
  description: { type: String, required: true, maxlength: 2000 },
  busId: { type: String, default: '', index: true },
  routeCode: { type: String, default: '', index: true },
  tripId: { type: String, default: '', index: true },
  reportedBy: { type: String, default: '', index: true },
  location: { lat: Number, lng: Number },
  status: { type: String, enum: ['open', 'monitoring', 'closed'], default: 'open', index: true },
  source: { type: String, enum: ['demo', 'crew-report', 'passenger-report', 'authorized-system'], default: 'crew-report' },
  resolutionNotes: { type: String, default: '', maxlength: 2000 },
  resolvedAt: Date,
}, { timestamps: true, versionKey: false });

export default mongoose.models.Incident || mongoose.model('Incident', incidentSchema);

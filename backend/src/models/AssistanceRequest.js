import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const assistanceRequestSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  reference: { type: String, required: true, unique: true },
  passengerId: { type: String, required: true, index: true },
  tripId: { type: String, default: '', index: true },
  busId: { type: String, default: '' },
  stopCode: { type: String, default: '' },
  category: { type: String, enum: ['wheelchair', 'elderly', 'medical', 'luggage', 'boarding_help', 'other'], default: 'boarding_help' },
  description: { type: String, required: true, maxlength: 1000 },
  status: { type: String, enum: ['open', 'acknowledged', 'in_progress', 'resolved'], default: 'open', index: true },
  assignedCrewId: { type: String, default: '', index: true },
  crewNotes: { type: String, default: '', maxlength: 1000 },
  resolvedAt: Date,
}, { timestamps: true, versionKey: false });

export default mongoose.models.AssistanceRequest || mongoose.model('AssistanceRequest', assistanceRequestSchema);

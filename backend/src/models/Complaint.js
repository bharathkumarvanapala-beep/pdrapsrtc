import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const complaintSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  reference: { type: String, required: true, unique: true },
  category: { type: String, enum: ['service', 'staff', 'cleanliness', 'accessibility', 'safety', 'other'], default: 'other', index: true },
  description: { type: String, required: true, maxlength: 2000 },
  routeCode: { type: String, default: '', index: true },
  busNumber: { type: String, default: '' },
  serviceNumber: { type: String, default: '' },
  journeyDate: { type: String, default: '' },
  passengerId: { type: String, default: '', index: true },
  attachmentMeta: {
    name: { type: String, default: '' },
    mimeType: { type: String, default: '' },
    sizeBytes: { type: Number, default: 0 },
    previewDataUrl: { type: String, default: '' },
  },
  status: { type: String, enum: ['received', 'reviewing', 'resolved'], default: 'received', index: true },
  adminResponse: { type: String, default: '', maxlength: 2000 },
  resolvedAt: Date,
  resolvedBy: { type: String, default: '' },
}, { timestamps: true, versionKey: false });

export default mongoose.models.Complaint || mongoose.model('Complaint', complaintSchema);

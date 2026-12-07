import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const notificationSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  recipientRole: { type: String, enum: ['all', 'passenger', 'crew', 'admin', 'intelligence'], default: 'all', index: true },
  recipientId: { type: String, default: null, index: true },
  title: { type: String, required: true, trim: true, maxlength: 160 },
  message: { type: String, required: true, maxlength: 1000 },
  type: { type: String, enum: ['info', 'success', 'warning', 'alert', 'delay', 'advisory', 'booking', 'sos', 'assistance', 'system'], default: 'info' },
  relatedCollection: { type: String, default: '' },
  relatedId: { type: String, default: '' },
  readBy: [{ type: String }],
  createdBy: { type: String, default: 'system' },
}, { timestamps: true, versionKey: false });

notificationSchema.index({ recipientRole: 1, createdAt: -1 });

export default mongoose.models.Notification || mongoose.model('Notification', notificationSchema);

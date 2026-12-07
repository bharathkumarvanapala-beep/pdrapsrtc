import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const bookedPassengerDetailSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true },
  age: { type: Number, min: 1, max: 120, default: 25 },
  gender: { type: String, enum: ['female', 'male', 'other', 'prefer_not_to_say'], default: 'prefer_not_to_say' },
  seat: { type: String, required: true, trim: true },
  concessionType: { type: String, enum: ['none', 'senior_citizen', 'student', 'divyangjan'], default: 'none' },
}, { _id: false });

const bookingSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  pnr: { type: String, required: true, unique: true, trim: true },
  passengerId: { type: String, required: true, index: true },
  tripId: { type: String, required: true, index: true },
  routeId: { type: String, required: true, index: true },
  busId: { type: String, default: '' },
  busType: { type: String, default: 'Express' },
  boardingStop: { type: String, required: true, trim: true },
  alightingStop: { type: String, required: true, trim: true },
  journeyDate: { type: String, default: '' },
  seats: [{ type: String, required: true }],
  passengers: [bookedPassengerDetailSchema],
  farePerSeat: { type: Number, min: 0, required: true },
  fareTotal: { type: Number, min: 0, required: true },
  status: { type: String, enum: ['confirmed', 'cancelled', 'checked_in', 'completed'], default: 'confirmed', index: true },
  refundStatus: { type: String, enum: ['none', 'demo_refund_processed'], default: 'none' },
  refundAmount: { type: Number, min: 0, default: 0 },
  cancelledAt: Date,
  cancellationReason: { type: String, default: '' },
  qrPayload: { type: String, default: '' },
  demoNotice: { type: String, default: 'Functional demonstration reservation only; not an official APSRTC ticket or payment.' },
}, { timestamps: true, versionKey: false });

bookingSchema.index({ tripId: 1, status: 1 });
bookingSchema.index({ passengerId: 1, createdAt: -1 });

export default mongoose.models.Booking || mongoose.model('Booking', bookingSchema);

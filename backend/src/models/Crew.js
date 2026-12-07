import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const crewSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  employeeCode: { type: String, required: true, unique: true },
  displayName: { type: String, required: true },
  role: { type: String, enum: ['driver', 'conductor', 'supervisor'], default: 'driver', index: true },
  busId: { type: String, default: null, index: true },
  depotId: { type: String, default: null, index: true },
  dutyStatus: { type: String, enum: ['on_duty', 'break', 'off_duty', 'leave'], default: 'off_duty', index: true },
  phone: { type: String, default: '' },
  shift: { type: String, default: 'Morning' },
  lastCheckInAt: Date,
  lastCheckOutAt: Date,
}, { timestamps: true, versionKey: false });

export default mongoose.models.Crew || mongoose.model('Crew', crewSchema);

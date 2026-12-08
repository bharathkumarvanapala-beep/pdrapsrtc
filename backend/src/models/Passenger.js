import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const savedPassengerSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  name: { type: String, required: true, trim: true },
  age: { type: Number, min: 1, max: 120 },
  gender: { type: String, enum: ['female', 'male', 'other', 'prefer_not_to_say'], default: 'prefer_not_to_say' },
  concessionType: { type: String, enum: ['none', 'senior_citizen', 'student', 'divyangjan'], default: 'none' },
}, { versionKey: false });

const savedJourneySchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  label: { type: String, default: '', trim: true },
  from: { type: String, required: true, trim: true },
  to: { type: String, required: true, trim: true },
  preferredBusType: { type: String, default: '' },
  createdAt: { type: Date, default: () => new Date() },
}, { versionKey: false });

const passengerSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  demoCode: { type: String, required: true, unique: true },
  displayName: { type: String, required: true },
  email: { type: String, default: '', index: true },
  phone: { type: String, default: '' },
  homeCity: { type: String, default: '' },
  favoriteRouteCodes: [{ type: String }],
  favoriteStops: [{ type: String }],
  accessibilityNotes: { type: String, maxlength: 300, default: '' },
  notificationPreferences: {
    delayAlerts: { type: Boolean, default: true },
    boardingAlerts: { type: Boolean, default: true },
    serviceAdvisories: { type: Boolean, default: true },
  },
  savedPassengers: [savedPassengerSchema],
  savedJourneys: [savedJourneySchema],
  trustedContact: {
    name: { type: String, default: '', trim: true },
    contact: { type: String, default: '', trim: true },
  },
  activeFollowPlan: { type: mongoose.Schema.Types.Mixed, default: null },
}, { timestamps: true, versionKey: false });

export default mongoose.models.Passenger || mongoose.model('Passenger', passengerSchema);

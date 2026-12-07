import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const userAccountSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  email: { type: String, required: true, unique: true, lowercase: true, trim: true },
  phone: { type: String, default: '', trim: true },
  displayName: { type: String, required: true, trim: true },
  passwordHash: { type: String, required: true },
  role: { type: String, enum: ['passenger', 'crew', 'admin', 'intelligence'], default: 'passenger', index: true },
  profileId: { type: String, default: null, index: true },
  active: { type: Boolean, default: true },
}, { timestamps: true, versionKey: false });

export default mongoose.models.UserAccount || mongoose.model('UserAccount', userAccountSchema);

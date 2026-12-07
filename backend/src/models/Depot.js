import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const depotSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  code: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  district: { type: String, required: true, trim: true, index: true },
  region: { type: String, default: '', trim: true },
  phone: { type: String, default: '', trim: true },
  enquiryPhones: [{ type: String }],
  email: { type: String, default: '', trim: true },
  address: { type: String, default: '', trim: true },
  location: { lat: Number, lng: Number },
  active: { type: Boolean, default: true, index: true },
}, { timestamps: true, versionKey: false });

export default mongoose.models.Depot || mongoose.model('Depot', depotSchema);

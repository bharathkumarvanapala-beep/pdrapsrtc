import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const stopSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  code: { type: String, required: true, unique: true, trim: true },
  name: { type: String, required: true, trim: true },
  city: { type: String, required: true, index: true },
  mandal: { type: String, default: '', trim: true },
  district: { type: String, default: '', trim: true },
  depotId: { type: String, default: null, index: true },
  isHub: { type: Boolean, default: false },
  facilities: [{ type: String }],
  accessibilityFeatures: [{ type: String }],
  enquiryPhone: { type: String, default: '' },
  placeId: { type: String, default: '', trim: true, index: true },
  googleFormattedAddress: { type: String, default: '', trim: true },
  location: { lat: Number, lng: Number },
  geo: {
    type: { type: String, enum: ['Point'] },
    coordinates: { type: [Number], default: undefined },
  },
  routeCodes: [{ type: String }],
}, { timestamps: true, versionKey: false });

stopSchema.pre('save', function syncGeo() {
  if (Number.isFinite(this.location?.lat) && Number.isFinite(this.location?.lng)) {
    this.geo = { type: 'Point', coordinates: [this.location.lng, this.location.lat] };
  }
});

stopSchema.index({ routeCodes: 1 });
stopSchema.index({ geo: '2dsphere' }, { sparse: true });
stopSchema.index(
  { name: 'text', code: 'text', city: 'text', mandal: 'text' },
  { default_language: 'none', language_override: 'textIndexLanguage' },
);

export default mongoose.models.Stop || mongoose.model('Stop', stopSchema);

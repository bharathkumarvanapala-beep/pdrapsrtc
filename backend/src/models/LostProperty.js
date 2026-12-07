import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const lostPropertySchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  reference: { type: String, required: true, unique: true },
  reportedByRole: { type: String, enum: ['passenger', 'crew', 'admin'], default: 'passenger' },
  reporterId: { type: String, required: true, index: true },
  tripId: { type: String, default: '', index: true },
  busId: { type: String, default: '' },
  routeCode: { type: String, default: '', index: true },
  depotId: { type: String, default: '', index: true },
  itemSummary: { type: String, required: true, trim: true, maxlength: 150 },
  description: { type: String, required: true, maxlength: 1500 },
  contactInfo: { type: String, default: '', maxlength: 200 },
  status: { type: String, enum: ['reported', 'found_by_crew', 'at_depot', 'claimed', 'closed'], default: 'reported', index: true },
  claimNotes: { type: String, default: '', maxlength: 1000 },
}, { timestamps: true, versionKey: false });

export default mongoose.models.LostProperty || mongoose.model('LostProperty', lostPropertySchema);

import mongoose from 'mongoose';
import { randomUUID } from 'node:crypto';

const actionLinkSchema = new mongoose.Schema({
  label: { type: String, required: true, trim: true },
  path: { type: String, required: true, trim: true },
}, { _id: false });

const knowledgeDocSchema = new mongoose.Schema({
  _id: { type: String, default: () => randomUUID() },
  slug: { type: String, required: true, unique: true, trim: true },
  category: { type: String, required: true, trim: true, index: true },
  intent: { type: String, default: '', trim: true, index: true },
  title: { type: String, required: true, trim: true },
  content: { type: String, required: true },
  tags: [{ type: String }],
  transliterations: [{ type: String }],
  actions: [actionLinkSchema],
  priority: { type: Number, default: 0 },
  sourceUrl: { type: String, default: '' },
  verified: { type: Boolean, default: true },
  lastVerifiedAt: { type: Date, default: null },
  language: { type: String, enum: ['en', 'te', 'hi', 'multi'], default: 'en', index: true },
}, { timestamps: true, versionKey: false });

knowledgeDocSchema.index({ language: 1, category: 1, verified: 1 });
knowledgeDocSchema.index(
  { title: 'text', content: 'text', tags: 'text', transliterations: 'text' },
  { default_language: 'none', language_override: 'textIndexLanguage' },
);

export default mongoose.models.KnowledgeDoc || mongoose.model('KnowledgeDoc', knowledgeDocSchema);

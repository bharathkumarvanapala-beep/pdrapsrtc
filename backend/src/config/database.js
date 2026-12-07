import mongoose from 'mongoose';
import { env } from './env.js';
import { demoData } from '../data/demo.data.js';
import { models } from '../models/index.js';

export async function syncDemoSeedData() {
  for (const [collection, model] of Object.entries(models)) {
    const sampleRecords = demoData[collection] ?? [];
    if (!sampleRecords.length) continue;

    const existingCount = await model.estimatedDocumentCount();
    if (existingCount === 0) {
      await model.insertMany(sampleRecords, { ordered: false }).catch((error) => {
        if (error?.code !== 11000) throw error;
      });
      continue;
    }

    if (env.DEMO_MODE) {
      const existingIds = new Set(await model.distinct('_id'));
      const missing = sampleRecords.filter((item) => item._id && !existingIds.has(item._id));
      if (missing.length) {
        await model.insertMany(missing, { ordered: false }).catch((error) => {
          if (error?.code !== 11000) throw error;
        });
      }
    }
  }
}

export async function connectDatabase() {
  if (!env.MONGODB_URI) {
    console.info('MongoDB not configured; starting API without database connection.');
    return { status: 'not_configured' };
  }

  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await syncDemoSeedData();
  await Promise.all(
    Object.values(models).map((model) =>
      model.syncIndexes().catch(() => model.createIndexes().catch(() => {})),
    ),
  );
  console.info('MongoDB connection established.');
  return { status: 'connected' };
}

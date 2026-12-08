import mongoose from 'mongoose';
import { env } from './env.js';
import { demoData } from '../data/demo.data.js';
import { models } from '../models/index.js';
import { hashPassword } from '../middleware/auth.js';

async function repairLegacyTextIndexes() {
  for (const model of Object.values(models)) {
    try {
      const existingIndexes = await model.collection.indexes();
      for (const index of existingIndexes) {
        const isTextIndex = Boolean(index?.weights) || index?.key?._fts === 'text';
        if (!isTextIndex) continue;
        if (index.language_override !== 'textIndexLanguage' || index.default_language !== 'none') {
          await model.collection.dropIndex(index.name).catch(() => {});
        }
      }
    } catch (error) {
      // Collection may not exist on first startup (NamespaceNotFound / code 26)
      if (error?.code !== 26 && error?.codeName !== 'NamespaceNotFound') {
        console.warn(`Index inspection warning on ${model.modelName}:`, error.message);
      }
    }
  }
}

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

    if (env.DEMO_MODE || collection === 'knowledgeDocs') {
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

export async function bootstrapStaffAccounts() {
  const seeds = [
    {
      role: 'admin',
      email: env.BOOTSTRAP_ADMIN_EMAIL,
      password: env.BOOTSTRAP_ADMIN_PASSWORD,
      displayName: env.BOOTSTRAP_ADMIN_NAME || 'Operations Admin',
      profileId: 'admin-bootstrap',
    },
    {
      role: 'crew',
      email: env.BOOTSTRAP_CREW_EMAIL,
      password: env.BOOTSTRAP_CREW_PASSWORD,
      displayName: env.BOOTSTRAP_CREW_NAME || 'Duty Crew Officer',
      profileId: env.BOOTSTRAP_CREW_PROFILE_ID || 'crew-01',
    },
    {
      role: 'intelligence',
      email: env.BOOTSTRAP_INTELLIGENCE_EMAIL,
      password: env.BOOTSTRAP_INTELLIGENCE_PASSWORD,
      displayName: env.BOOTSTRAP_INTELLIGENCE_NAME || 'Transit Intelligence Analyst',
      profileId: 'intelligence-bootstrap',
    },
  ];

  for (const seed of seeds) {
    if (!seed.email || !seed.password) continue;
    if (seed.password.length < 8) {
      console.warn(`Skipping ${seed.role} bootstrap account: password must be at least 8 characters.`);
      continue;
    }
    const email = seed.email.toLowerCase();
    const existing = await models.users.findOne({ email }).lean();
    if (existing) continue;
    await models.users.create({
      email,
      displayName: seed.displayName,
      passwordHash: hashPassword(seed.password),
      role: seed.role,
      profileId: seed.profileId,
      active: true,
    });
    console.info(`Bootstrapped persistent ${seed.role} account in MongoDB.`);
  }
}

export async function connectDatabase() {
  if (!env.MONGODB_URI) {
    console.info('MongoDB not configured; starting API without database connection.');
    return { status: 'not_configured' };
  }

  await mongoose.connect(env.MONGODB_URI, { serverSelectionTimeoutMS: 5000 });
  await repairLegacyTextIndexes();
  await Promise.all(
    Object.values(models).map((model) =>
      model.syncIndexes().catch(() => model.createIndexes().catch(() => {})),
    ),
  );
  await syncDemoSeedData();
  await bootstrapStaffAccounts();
  console.info('MongoDB connection established.');
  return { status: 'connected' };
}

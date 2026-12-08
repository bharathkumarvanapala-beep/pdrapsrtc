import dotenv from 'dotenv';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

const here = dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: resolve(here, '../../.env') });
dotenv.config();

const originListSchema = z
  .string()
  .default(process.env.RENDER_EXTERNAL_URL || 'http://localhost:5173')
  .refine((value) => {
    const origins = value.split(',').map((item) => item.trim()).filter(Boolean);
    return origins.length > 0 && origins.every((item) => {
      try {
        const parsed = new URL(item);
        return parsed.protocol === 'http:' || parsed.protocol === 'https:';
      } catch {
        return false;
      }
    });
  }, 'CLIENT_ORIGIN must contain valid HTTP/HTTPS URL(s).');

const envSchema = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().positive().default(4000),
  CLIENT_ORIGIN: originListSchema,
  MONGODB_URI: z.string().trim().optional().transform((value) => value || undefined),
  JWT_SECRET: z.string().trim().optional().transform((value) => value || undefined),
  DEMO_MODE: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  GPS_SIMULATION_ENABLED: z.enum(['true', 'false']).default('true').transform((value) => value === 'true'),
  GOOGLE_MAPS_SERVER_API_KEY: z.string().trim().optional().transform((value) => value || undefined),
  GEMINI_API_KEY: z.string().trim().optional().transform((value) => value || undefined),
  GEMINI_MODEL: z.string().trim().default('gemini-3.5-flash-lite'),
  GPS_INGEST_API_KEY: z.string().trim().optional().transform((value) => value || undefined),
  GPS_LIVE_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(60),
  GPS_AGING_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(180),
  GPS_STALE_MAX_AGE_SECONDS: z.coerce.number().int().positive().default(300),
  BOOTSTRAP_ADMIN_EMAIL: z.string().trim().optional().transform((value) => value || undefined),
  BOOTSTRAP_ADMIN_PASSWORD: z.string().optional().transform((value) => value || undefined),
  BOOTSTRAP_ADMIN_NAME: z.string().trim().optional().transform((value) => value || 'Operations Admin'),
  BOOTSTRAP_CREW_EMAIL: z.string().trim().optional().transform((value) => value || undefined),
  BOOTSTRAP_CREW_PASSWORD: z.string().optional().transform((value) => value || undefined),
  BOOTSTRAP_CREW_NAME: z.string().trim().optional().transform((value) => value || 'Duty Crew Officer'),
  BOOTSTRAP_CREW_PROFILE_ID: z.string().trim().optional().transform((value) => value || 'crew-01'),
  BOOTSTRAP_INTELLIGENCE_EMAIL: z.string().trim().optional().transform((value) => value || undefined),
  BOOTSTRAP_INTELLIGENCE_PASSWORD: z.string().optional().transform((value) => value || undefined),
  BOOTSTRAP_INTELLIGENCE_NAME: z.string().trim().optional().transform((value) => value || 'Transit Intelligence Analyst'),
}).superRefine((value, context) => {
  if (value.NODE_ENV === 'production' && (!value.JWT_SECRET || value.JWT_SECRET.length < 32)) {
    context.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'Production requires a JWT_SECRET of at least 32 characters.' });
  }
  if (value.NODE_ENV === 'production' && value.DEMO_MODE) {
    context.addIssue({ code: 'custom', path: ['DEMO_MODE'], message: 'Set DEMO_MODE=false in production.' });
  }
});

const parsed = envSchema.safeParse(process.env);
if (!parsed.success) {
  const fieldErrors = Object.fromEntries(parsed.error.issues.map((issue) => [issue.path.join('.') || 'environment', issue.message]));
  console.error('Invalid environment configuration:', fieldErrors);
  process.exit(1);
}

export const env = parsed.data;

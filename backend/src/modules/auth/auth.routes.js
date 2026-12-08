import { Router } from 'express';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { env } from '../../config/env.js';
import { asyncHandler } from '../../utils/asyncHandler.js';
import {
  createDemoToken,
  hashPassword,
  requireAuth,
  requireRoles,
  revokeToken,
  signAuthToken,
  verifyPassword,
} from '../../middleware/auth.js';
import { rateLimit } from '../../middleware/rateLimit.js';
import { validateBody, validateIdParam } from '../../middleware/validate.js';
import { createRecord, findOneRecord, getRecord, listRecords, updateRecord } from '../../services/repository.js';

const router = Router();

const demoLoginSchema = z.object({
  role: z.enum(['passenger', 'crew', 'admin', 'intelligence']),
  profileId: z.string().trim().regex(/^[a-zA-Z0-9_-]{1,80}$/).optional(),
});

const registerSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(120).transform((value) => value.toLowerCase()),
  phone: z.string().trim().max(24).optional().default(''),
  homeCity: z.string().trim().max(80).optional().default(''),
  password: z.string().min(8).max(128),
  role: z.enum(['passenger']).optional().default('passenger'),
});

const loginSchema = z.object({
  email: z.string().trim().email().max(120).transform((value) => value.toLowerCase()),
  password: z.string().min(1).max(128),
});

const adminCreateUserSchema = z.object({
  name: z.string().trim().min(2).max(100),
  email: z.string().trim().email().max(120).transform((value) => value.toLowerCase()),
  phone: z.string().trim().max(24).optional().default(''),
  homeCity: z.string().trim().max(80).optional().default(''),
  password: z.string().min(8).max(128),
  role: z.enum(['passenger', 'crew', 'admin', 'intelligence']),
  profileId: z.string().trim().max(80).nullable().optional(),
});

const adminPatchUserSchema = z.object({
  displayName: z.string().trim().min(2).max(100).optional(),
  phone: z.string().trim().max(24).optional(),
  role: z.enum(['passenger', 'crew', 'admin', 'intelligence']).optional(),
  profileId: z.string().trim().max(80).nullable().optional(),
  active: z.boolean().optional(),
  password: z.string().min(8).max(128).optional(),
}).refine((value) => Object.keys(value).length > 0, 'Provide at least one field to update.');

function sanitizeUser(account, extra = {}) {
  return {
    id: account._id ?? account.id,
    email: account.email ?? '',
    phone: account.phone ?? '',
    displayName: account.displayName,
    role: account.role,
    profileId: account.profileId ?? null,
    active: account.active !== false,
    ...extra,
  };
}

router.post('/register', rateLimit({ windowMs: 60_000, max: 10 }), validateBody(registerSchema), asyncHandler(async (request, response) => {
  const { name, email, phone, homeCity, password } = request.validatedBody;
  const existing = await findOneRecord('users', { email });
  if (existing) {
    return response.status(409).json({ status: 'error', message: 'An account with this email already exists.' });
  }

  const passenger = await createRecord('passengers', {
    demoCode: `USR-${randomUUID().slice(0, 8).toUpperCase()}`,
    displayName: name,
    email,
    phone,
    homeCity,
    favoriteRouteCodes: [],
    favoriteStops: [],
    accessibilityNotes: '',
    savedPassengers: [],
    savedJourneys: [],
  });

  const user = await createRecord('users', {
    email,
    phone,
    displayName: name,
    passwordHash: hashPassword(password),
    role: 'passenger',
    profileId: passenger._id,
    active: true,
  });

  const token = signAuthToken({
    id: user._id,
    role: user.role,
    profileId: passenger._id,
    displayName: user.displayName,
    demo: false,
  });

  response.status(201).json({
    status: 'ok',
    demo: false,
    user: sanitizeUser(user),
    token,
    expiresIn: '8h',
  });
}));

router.post('/login', rateLimit({ windowMs: 60_000, max: 15 }), validateBody(loginSchema), asyncHandler(async (request, response) => {
  const { email, password } = request.validatedBody;
  const user = await findOneRecord('users', { email });
  if (!user || !verifyPassword(password, user.passwordHash)) {
    return response.status(401).json({ status: 'error', message: 'Invalid email or password.' });
  }
  if (user.active === false) {
    return response.status(403).json({ status: 'error', message: 'This account is inactive.' });
  }

  const token = signAuthToken({
    id: user._id,
    role: user.role,
    profileId: user.profileId,
    displayName: user.displayName,
    demo: false,
  });

  response.json({
    status: 'ok',
    demo: false,
    user: sanitizeUser(user),
    token,
    expiresIn: '8h',
  });
}));

router.post('/demo-session', rateLimit({ windowMs: 60_000, max: 15 }), asyncHandler(async (request, response) => {
  if (!env.DEMO_MODE || env.NODE_ENV === 'production') {
    return response.status(503).json({ status: 'error', message: 'Demo sign-in is disabled. Use registered credentials.' });
  }
  const parsed = demoLoginSchema.safeParse(request.body);
  if (!parsed.success) return response.status(400).json({ status: 'error', message: 'Choose a valid demonstration portal.' });

  const { role, profileId } = parsed.data;
  let resolvedProfileId = profileId ?? null;
  let displayName = {
    passenger: 'Aarav Kumar',
    crew: 'Demo Driver One',
    admin: 'Demo Operations Manager',
    intelligence: 'Demo Analyst',
  }[role];

  if (role === 'passenger') {
    const passengers = await listRecords('passengers');
    const matched = resolvedProfileId
      ? passengers.find((item) => item._id === resolvedProfileId)
      : passengers[0];
    if (resolvedProfileId && !matched) {
      return response.status(404).json({ status: 'error', message: 'Demonstration passenger profile not found.' });
    }
    resolvedProfileId = matched?._id ?? 'passenger-demo-01';
    displayName = matched?.displayName ?? displayName;
  } else if (role === 'crew') {
    const crewMembers = await listRecords('crew');
    const matched = resolvedProfileId
      ? crewMembers.find((item) => item._id === resolvedProfileId)
      : crewMembers[0];
    if (resolvedProfileId && !matched) {
      return response.status(404).json({ status: 'error', message: 'Demonstration crew profile not found.' });
    }
    resolvedProfileId = matched?._id ?? 'crew-01';
    displayName = matched?.displayName ?? displayName;
  } else {
    resolvedProfileId = resolvedProfileId ?? `demo-${role}`;
  }

  const token = createDemoToken(role, resolvedProfileId, displayName);
  response.json({
    status: 'ok',
    demo: true,
    user: {
      id: `demo-${role}-${resolvedProfileId}`,
      role,
      profileId: resolvedProfileId,
      displayName,
    },
    token,
    expiresIn: '8h',
  });
}));

router.get('/demo-profiles', asyncHandler(async (_request, response) => {
  if (!env.DEMO_MODE || env.NODE_ENV === 'production') {
    return response.status(503).json({ status: 'error', message: 'Demo profiles are disabled.' });
  }
  const [passengers, crew] = await Promise.all([listRecords('passengers'), listRecords('crew')]);
  response.json({
    status: 'ok',
    demo: true,
    data: {
      passengers: passengers.map((item) => ({ id: item._id, displayName: item.displayName, homeCity: item.homeCity })),
      crew: crew.map((item) => ({ id: item._id, employeeCode: item.employeeCode, displayName: item.displayName, role: item.role })),
    },
  });
}));

router.get('/me', requireAuth, asyncHandler(async (request, response) => {
  const { sub, role, profileId, displayName, demo } = request.user;
  let account = null;
  if (!demo && sub) {
    account = await getRecord('users', sub);
  }
  response.json({
    status: 'ok',
    data: {
      id: sub,
      role,
      profileId: profileId ?? null,
      displayName: account?.displayName ?? displayName ?? role,
      email: account?.email ?? '',
      phone: account?.phone ?? '',
      demo: Boolean(demo),
    },
  });
}));

router.get('/status', (_request, response) => {
  response.json({
    status: 'ok',
    data: {
      demoAuthEnabled: Boolean(env.DEMO_MODE && env.NODE_ENV !== 'production'),
    },
  });
});

router.post('/logout', requireAuth, asyncHandler(async (request, response) => {
  revokeToken(request.user?.jti);
  response.status(204).end();
}));

router.get('/users', requireAuth, requireRoles('admin'), asyncHandler(async (_request, response) => {
  const users = await listRecords('users', {}, { sort: { createdAt: -1 } });
  const data = users.map((account) => sanitizeUser(account, { createdAt: account.createdAt ?? null }));
  response.json({ status: 'ok', data, count: data.length });
}));

router.post('/users', requireAuth, requireRoles('admin'), validateBody(adminCreateUserSchema), asyncHandler(async (request, response) => {
  const { name, email, phone, homeCity, password, role, profileId } = request.validatedBody;
  const existing = await findOneRecord('users', { email });
  if (existing) {
    return response.status(409).json({ status: 'error', message: 'An account with this email already exists.' });
  }

  let resolvedProfileId = profileId || null;
  if (role === 'passenger' && !resolvedProfileId) {
    const passenger = await createRecord('passengers', {
      demoCode: `USR-${randomUUID().slice(0, 8).toUpperCase()}`,
      displayName: name,
      email,
      phone,
      homeCity,
      favoriteRouteCodes: [],
      favoriteStops: [],
      accessibilityNotes: '',
      savedPassengers: [],
      savedJourneys: [],
    });
    resolvedProfileId = passenger._id;
  } else if (role === 'crew' && resolvedProfileId) {
    const crewMember = await getRecord('crew', resolvedProfileId);
    if (!crewMember) {
      return response.status(400).json({ status: 'error', message: `Crew roster profile "${resolvedProfileId}" was not found.` });
    }
  } else if (role === 'crew') {
    const crewMember = await createRecord('crew', {
      employeeCode: `STAFF-${randomUUID().slice(0, 6).toUpperCase()}`,
      displayName: name,
      role: 'driver',
      phone,
      shift: 'Morning',
      dutyStatus: 'off_duty',
    });
    resolvedProfileId = crewMember._id;
  } else if (!resolvedProfileId) {
    resolvedProfileId = `${role}-${randomUUID().slice(0, 8)}`;
  }

  const created = await createRecord('users', {
    email,
    phone,
    displayName: name,
    passwordHash: hashPassword(password),
    role,
    profileId: resolvedProfileId,
    active: true,
  });

  response.status(201).json({
    status: 'ok',
    data: sanitizeUser(created, { createdAt: created.createdAt ?? null }),
  });
}));

router.patch('/users/:id', requireAuth, requireRoles('admin'), validateIdParam(), validateBody(adminPatchUserSchema), asyncHandler(async (request, response) => {
  const { password, ...rest } = request.validatedBody;
  const patch = { ...rest };
  if (password) patch.passwordHash = hashPassword(password);
  const updated = await updateRecord('users', request.params.id, patch);
  if (!updated) return response.status(404).json({ status: 'error', message: 'User account not found.' });
  response.json({ status: 'ok', data: sanitizeUser(updated, { createdAt: updated.createdAt ?? null }) });
}));

export default router;

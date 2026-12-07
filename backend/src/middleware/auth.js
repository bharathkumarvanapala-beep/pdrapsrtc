import jwt from 'jsonwebtoken';
import { randomBytes, randomUUID, scryptSync, timingSafeEqual } from 'node:crypto';
import { env } from '../config/env.js';

export const JWT_AUDIENCE = 'apsrtc-smart-track';
export const JWT_ISSUERS = ['apsrtc-smart-track-demo', 'apsrtc-smart-track'];

const localDemoSecret = randomBytes(32).toString('hex');
const signingSecret = env.JWT_SECRET ?? localDemoSecret;
const revokedTokenIds = new Set();

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  const derived = scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password, storedHash) {
  if (!storedHash || typeof storedHash !== 'string' || !storedHash.includes(':')) return false;
  const [salt, expectedHex] = storedHash.split(':');
  if (!salt || !expectedHex) return false;
  const derivedBuffer = scryptSync(String(password), salt, 64);
  const expectedBuffer = Buffer.from(expectedHex, 'hex');
  if (derivedBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(derivedBuffer, expectedBuffer);
}

export function signAuthToken({ id, role, profileId = null, displayName = '', demo = false }) {
  const issuer = demo ? 'apsrtc-smart-track-demo' : 'apsrtc-smart-track';
  return jwt.sign(
    {
      sub: id,
      profileId,
      role,
      displayName,
      demo,
      jti: randomUUID(),
    },
    signingSecret,
    {
      expiresIn: '8h',
      algorithm: 'HS256',
      issuer,
      audience: JWT_AUDIENCE,
    },
  );
}

export function createDemoToken(role, profileId = null, displayName = '') {
  if (!env.DEMO_MODE || env.NODE_ENV === 'production') {
    const error = new Error('Demo sign-in is disabled. Configure an authorized identity provider.');
    error.statusCode = 503;
    throw error;
  }
  const sub = profileId ? `demo-${role}-${profileId}` : `demo-${role}`;
  return signAuthToken({ id: sub, role, profileId, displayName, demo: true });
}

export function verifyAuthToken(token) {
  const payload = jwt.verify(token, signingSecret, {
    algorithms: ['HS256'],
    issuer: JWT_ISSUERS,
    audience: JWT_AUDIENCE,
  });
  if (payload?.jti && revokedTokenIds.has(payload.jti)) {
    throw new Error('Token has been revoked.');
  }
  return payload;
}

export function revokeToken(jti) {
  if (!jti) return;
  revokedTokenIds.add(jti);
  if (revokedTokenIds.size > 10_000) {
    const oldest = revokedTokenIds.values().next().value;
    if (oldest) revokedTokenIds.delete(oldest);
  }
}

export function requireAuth(request, _response, next) {
  const header = request.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return next(Object.assign(new Error('Authentication required.'), { statusCode: 401 }));
  try {
    request.user = verifyAuthToken(token);
    next();
  } catch {
    next(Object.assign(new Error('Invalid or expired access token.'), { statusCode: 401 }));
  }
}

export function optionalAuth(request, _response, next) {
  const header = request.get('authorization') ?? '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!token) return next();
  try {
    request.user = verifyAuthToken(token);
  } catch {
    // Ignore invalid optional tokens on public endpoints
  }
  next();
}

export function requireRoles(...roles) {
  return (request, _response, next) => {
    if (!request.user || !roles.includes(request.user.role)) {
      return next(Object.assign(new Error('Insufficient permissions.'), { statusCode: 403 }));
    }
    next();
  };
}

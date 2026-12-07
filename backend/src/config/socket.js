import { Server } from 'socket.io';
import { env } from './env.js';
import { verifyAuthToken } from '../middleware/auth.js';

const ROOM_ID_PATTERN = /^[a-zA-Z0-9_-]{1,80}$/;

function extractRoomId(payload, key) {
  const raw = typeof payload === 'string' ? payload : payload?.[key];
  if (typeof raw !== 'string') return null;
  const trimmed = raw.trim();
  return ROOM_ID_PATTERN.test(trimmed) ? trimmed : null;
}

export function attachSocketServer(httpServer) {
  const allowedOrigins = env.CLIENT_ORIGIN.split(',').map((item) => item.trim()).filter(Boolean);
  const io = new Server(httpServer, {
    cors: {
      origin: allowedOrigins.length <= 1 ? allowedOrigins[0] : allowedOrigins,
      credentials: true,
    },
  });

  io.use((socket, next) => {
    const authHeader = socket.handshake.headers?.authorization ?? '';
    const bearerToken = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
    const token = socket.handshake.auth?.token || bearerToken;
    if (!token) {
      socket.user = { role: 'guest', authenticated: false };
      return next();
    }
    try {
      const payload = verifyAuthToken(token);
      socket.user = { ...payload, authenticated: true };
      next();
    } catch {
      next(new Error('Invalid or expired real-time token.'));
    }
  });

  io.on('connection', (socket) => {
    const user = socket.user ?? { role: 'guest', authenticated: false };
    socket.join('fleet');

    if (user.authenticated) {
      if (user.role) socket.join(`role:${user.role}`);
      if (user.sub) socket.join(`user:${user.sub}`);
      if (user.profileId) socket.join(`profile:${user.profileId}`);
    }

    socket.on('subscribe:bus', (payload) => {
      const id = extractRoomId(payload, 'busId');
      if (id) socket.join(`bus:${id}`);
    });

    socket.on('unsubscribe:bus', (payload) => {
      const id = extractRoomId(payload, 'busId');
      if (id) socket.leave(`bus:${id}`);
    });

    socket.on('subscribe:route', (payload) => {
      const code = extractRoomId(payload, 'routeCode');
      if (code) socket.join(`route:${code}`);
    });

    socket.on('unsubscribe:route', (payload) => {
      const code = extractRoomId(payload, 'routeCode');
      if (code) socket.leave(`route:${code}`);
    });

    socket.emit('system:ready', {
      service: 'apsrtc-smart-track-api',
      mode: env.DEMO_MODE ? 'demo' : 'live',
      role: user.role ?? 'guest',
      authenticated: Boolean(user.authenticated),
    });
  });

  return io;
}

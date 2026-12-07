import { io } from 'socket.io-client';
import { readActiveToken } from './api.js';

let socket;
let lastToken = '';

export function getDemoSocket(preferredRole) {
  const token = readActiveToken(preferredRole);
  if (!socket) {
    lastToken = token;
    socket = io(import.meta.env?.VITE_SOCKET_URL || undefined, {
      autoConnect: false,
      reconnectionAttempts: 5,
      timeout: 5000,
      auth: token ? { token } : {},
    });
  } else if (token !== lastToken) {
    lastToken = token;
    socket.auth = token ? { token } : {};
    if (socket.connected) {
      socket.disconnect().connect();
    }
  }
  return socket;
}

export function resetSocketAuth(preferredRole) {
  const instance = getDemoSocket(preferredRole);
  const token = readActiveToken(preferredRole);
  lastToken = token;
  instance.auth = token ? { token } : {};
  return instance;
}

export function subscribeBus(busId, preferredRole) {
  if (!busId) return () => {};
  const instance = getDemoSocket(preferredRole);
  const id = String(busId);
  if (!instance.connected) instance.connect();
  instance.emit('subscribe:bus', id);
  return () => {
    if (instance.connected) instance.emit('unsubscribe:bus', id);
  };
}

export function subscribeRoute(routeCode, preferredRole) {
  if (!routeCode) return () => {};
  const instance = getDemoSocket(preferredRole);
  const code = String(routeCode);
  if (!instance.connected) instance.connect();
  instance.emit('subscribe:route', code);
  return () => {
    if (instance.connected) instance.emit('unsubscribe:route', code);
  };
}

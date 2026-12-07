function resolveIo(target) {
  if (!target) return null;
  if (typeof target.emit === 'function') return target;
  return target.app?.locals?.io ?? null;
}

export function notifyDemoDataChanged(request, collection) {
  const io = resolveIo(request);
  io?.emit('demo:data-updated', { collection, updatedAt: new Date().toISOString(), mode: 'demo' });
}

export function emitToRoles(requestOrIo, roles = [], event, payload) {
  const io = resolveIo(requestOrIo);
  if (!io) return;
  if (typeof io.to === 'function') {
    for (const role of roles) {
      io.to(`role:${role}`).emit(event, payload);
    }
    return;
  }
  io.emit?.(event, payload);
}

export function emitToRecipient(requestOrIo, { role, recipientId } = {}, event, payload) {
  const io = resolveIo(requestOrIo);
  if (!io) return;
  if (typeof io.to !== 'function') {
    io.emit?.(event, payload);
    return;
  }
  if (recipientId) {
    io.to(`user:${recipientId}`).to(`profile:${recipientId}`).emit(event, payload);
    return;
  }
  if (role === 'all') {
    io.to('fleet').emit(event, payload);
    return;
  }
  if (role) {
    io.to(`role:${role}`).emit(event, payload);
  }
}

export function emitFleetPositions(requestOrIo, payload) {
  const io = resolveIo(requestOrIo);
  if (!io) return;
  if (typeof io.to !== 'function') {
    io.emit?.('fleet:positions', payload);
    return;
  }
  let broadcaster = io.to('fleet');
  const positions = Array.isArray(payload?.positions) ? payload.positions : [];
  for (const position of positions) {
    if (position?.busId) broadcaster = broadcaster.to(`bus:${position.busId}`);
    if (position?.routeCode) broadcaster = broadcaster.to(`route:${position.routeCode}`);
  }
  broadcaster.emit('fleet:positions', payload);

  for (const position of positions) {
    if (position?.busId) {
      io.to(`bus:${position.busId}`).emit('bus:location', {
        ...position,
        generatedAt: payload?.generatedAt ?? new Date().toISOString(),
      });
    }
  }
}

export function emitBusGpsUpdate(requestOrIo, { position, generatedAt } = {}) {
  if (!position) return;
  const timestamp = generatedAt ?? new Date().toISOString();
  emitFleetPositions(requestOrIo, {
    gpsSource: position.gpsSource ?? 'authorized-gps',
    generatedAt: timestamp,
    positions: [position],
  });
}

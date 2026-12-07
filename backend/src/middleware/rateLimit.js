export function rateLimit({ windowMs = 60_000, max = 60, message = 'Too many requests. Please try again shortly.' } = {}) {
  const requests = new Map();
  return (request, response, next) => {
    const now = Date.now();
    const key = request.ip ?? request.socket?.remoteAddress ?? 'unknown';
    let entry = requests.get(key);
    if (!entry || now - entry.start >= windowMs) {
      entry = { start: now, count: 0 };
      requests.set(key, entry);
    }
    entry.count += 1;
    const retryAfterSeconds = Math.max(1, Math.ceil((entry.start + windowMs - now) / 1000));
    response.setHeader('RateLimit-Limit', max);
    response.setHeader('RateLimit-Remaining', Math.max(0, max - entry.count));
    response.setHeader('RateLimit-Reset', retryAfterSeconds);
    if (entry.count > max) {
      response.setHeader('Retry-After', retryAfterSeconds);
      return response.status(429).json({ status: 'error', message });
    }
    if (requests.size > 10_000) {
      for (const [client, value] of requests) {
        if (now - value.start > windowMs * 2) requests.delete(client);
      }
    }
    next();
  };
}

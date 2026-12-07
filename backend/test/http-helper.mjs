import { IncomingMessage, ServerResponse } from 'node:http';
import { Duplex } from 'node:stream';

class MockSocket extends Duplex {
  constructor(remoteAddress = '127.0.0.1') {
    super();
    this.remoteAddress = remoteAddress;
    this.encrypted = false;
  }
  _read() {}
  _write(_chunk, _encoding, callback) {
    callback();
  }
  setTimeout() {}
  destroy() {
    super.destroy();
  }
}

export async function invokeApp(app, { method = 'GET', url = '/', headers = {}, body, ip = '127.0.0.1' } = {}) {
  const socket = new MockSocket(ip);
  const request = new IncomingMessage(socket);
  request.method = method.toUpperCase();
  request.url = url;
  request.headers = Object.fromEntries(
    Object.entries(headers).map(([key, value]) => [key.toLowerCase(), value])
  );

  let payloadBuffer = null;
  if (body !== undefined && body !== null) {
    const raw = typeof body === 'string' ? body : JSON.stringify(body);
    payloadBuffer = Buffer.from(raw, 'utf8');
    if (!request.headers['content-type']) request.headers['content-type'] = 'application/json';
    if (!request.headers['content-length']) request.headers['content-length'] = String(payloadBuffer.length);
  }

  const response = new ServerResponse(request);
  const chunks = [];
  const originalWrite = response.write.bind(response);
  const originalEnd = response.end.bind(response);

  response.write = (chunk, encoding, cb) => {
    if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof encoding === 'string' ? encoding : 'utf8'));
    return originalWrite(chunk, encoding, cb);
  };

  const done = new Promise((resolve) => {
    response.end = (chunk, encoding, cb) => {
      if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk), typeof encoding === 'string' ? encoding : 'utf8'));
      const result = originalEnd(chunk, encoding, cb);
      resolve();
      return result;
    };
    response.on('finish', resolve);
  });

  app(request, response);
  if (payloadBuffer) request.push(payloadBuffer);
  request.push(null);

  await done;

  const text = Buffer.concat(chunks).toString('utf8');
  let json = null;
  try {
    json = text ? JSON.parse(text) : null;
  } catch {
    json = null;
  }

  return {
    status: response.statusCode,
    headers: response.getHeaders(),
    text,
    json,
  };
}

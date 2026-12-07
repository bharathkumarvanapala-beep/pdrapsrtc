import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const defaultRoot = resolve(fileURLToPath(new URL('.', import.meta.url)));
const port = Number(process.env.PREVIEW_PORT || 8765);
const contentTypes = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const securityHeaders = {
  'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'none'; font-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'",
  'X-Frame-Options': 'DENY',
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Permissions-Policy': 'camera=(), microphone=(), geolocation=()',
  'Cache-Control': 'no-store',
};

export function createPreviewHandler(root = defaultRoot) {
  const resolvedRoot = resolve(root);
  return async (request, response) => {
    if (!['GET', 'HEAD'].includes(request.method || '')) {
      response.writeHead(405, { ...securityHeaders, Allow: 'GET, HEAD', 'Content-Type': 'text/plain; charset=utf-8' }).end('Method not allowed');
      return;
    }

    let pathname;
    try {
      pathname = decodeURIComponent(new URL(request.url || '/', 'http://localhost').pathname);
    } catch {
      response.writeHead(400, { ...securityHeaders, 'Content-Type': 'text/plain; charset=utf-8' }).end('Bad request');
      return;
    }
    if (pathname === '/') pathname = '/index.html';
    const filePath = resolve(resolvedRoot, `.${pathname}`);
    if (filePath !== resolvedRoot && !filePath.startsWith(`${resolvedRoot}${sep}`)) {
      response.writeHead(403, { ...securityHeaders, 'Content-Type': 'text/plain; charset=utf-8' }).end('Forbidden');
      return;
    }

    try {
      const file = await readFile(filePath);
      response.writeHead(200, {
        ...securityHeaders,
        'Content-Type': contentTypes[extname(filePath).toLowerCase()] || 'application/octet-stream',
        'Content-Length': file.length,
      });
      if (request.method === 'HEAD') response.end();
      else response.end(file);
    } catch (error) {
      response.writeHead(error.code === 'ENOENT' ? 404 : 500, { ...securityHeaders, 'Content-Type': 'text/plain; charset=utf-8' });
      response.end(error.code === 'ENOENT' ? 'Not found' : 'Preview server error');
    }
  };
}

export function createPreviewServer(root = defaultRoot) {
  return createServer(createPreviewHandler(root));
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const server = createPreviewServer();
  server.listen(port, '127.0.0.1', () => {
    console.log(`APSRTC offline preview available at http://127.0.0.1:${port}/`);
  });
}

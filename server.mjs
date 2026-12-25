import http from 'node:http';
import fsSync from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CONFIG, PUBLIC_DIR } from './src/config.mjs';
import { dataStore } from './src/dataStore.mjs';
import { handleApiRoute } from './src/routes.mjs';

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
};

let initPromise = null;

async function ensureInitialized() {
  if (!initPromise) {
    initPromise = dataStore.init().catch((err) => {
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

function isHttpsRequest(req) {
  const proto = String(req?.headers?.['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req?.socket?.encrypted);
}

function applySecurityHeaders(req, res) {
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self' data:; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'"
  );
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), browsing-topics=()');
  res.setHeader('X-DNS-Prefetch-Control', 'off');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  if (isHttpsRequest(req)) {
    res.setHeader('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
  }
}

async function serveStaticFile(req, res, pathname) {
  let targetPath = pathname === '/' ? '/index.html' : pathname;
  try {
    targetPath = decodeURIComponent(targetPath);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad Request');
    return;
  }

  const resolved = path.resolve(PUBLIC_DIR, `.${targetPath}`);
  if (!resolved.startsWith(PUBLIC_DIR + path.sep) && resolved !== PUBLIC_DIR) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }

  const isHead = req.method === 'HEAD';

  try {
    const stat = await fs.stat(resolved);
    if (stat.isDirectory()) {
      return serveStaticFile(req, res, '/index.html');
    }
    const ext = path.extname(resolved).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';
    const data = await fs.readFile(resolved);
    res.writeHead(200, {
      'Content-Type': contentType,
      'Cache-Control': ext === '.html' ? 'no-cache' : 'public, max-age=3600',
    });
    res.end(isHead ? undefined : data);
  } catch (err) {
    if (err.code === 'ENOENT') {
      try {
        // Fallback to index.html for client-side navigation paths
        const indexHtml = await fs.readFile(path.join(PUBLIC_DIR, 'index.html'));
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
        res.end(isHead ? undefined : indexHtml);
        return;
      } catch {
        res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
        res.end('Not Found');
        return;
      }
    }
    res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Internal Server Error');
  }
}

function parseRequestUrl(rawUrl) {
  try {
    // Use fixed local base so malformed proxy Host headers cannot throw in URL()
    return new URL(rawUrl || '/', 'http://localhost');
  } catch {
    return new URL('/', 'http://localhost');
  }
}

async function handleRequest(req, res) {
  try {
    applySecurityHeaders(req, res);

    const urlObj = parseRequestUrl(req.url);

    // Ensure health probes (GET or HEAD) succeed immediately for cloud load balancers
    if ((req.method === 'GET' || req.method === 'HEAD') && urlObj.pathname === '/api/health') {
      await ensureInitialized();
      const mailerReady = Boolean(
        CONFIG.notifications.notifyEmail &&
          (CONFIG.notifications.resendApiKey ||
            (CONFIG.notifications.smtpHost && CONFIG.notifications.smtpUser && CONFIG.notifications.smtpPass) ||
            CONFIG.notifications.webhookUrl)
      );
      const payload = JSON.stringify({
        status: 'ok',
        service: 'peaceful-place',
        encryption: 'aes-256-gcm',
        mailerReady,
      });
      res.writeHead(200, {
        'Content-Type': 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(req.method === 'HEAD' ? undefined : payload);
      return;
    }

    if (urlObj.pathname.startsWith('/api/')) {
      await ensureInitialized();
      await handleApiRoute(req, res, urlObj);
      return;
    }

    if (req.method !== 'GET' && req.method !== 'HEAD') {
      res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Method Not Allowed');
      return;
    }

    await serveStaticFile(req, res, urlObj.pathname);
  } catch (err) {
    console.error('Unhandled request error:', err);
    if (!res.headersSent) {
      res.writeHead(500, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('Internal Server Error');
    } else if (!res.writableEnded) {
      res.end();
    }
  }
}

export function createAppServer() {
  return http.createServer(handleRequest);
}

// Default export supports serverless Node runtimes (e.g., Vercel)
export default async function handler(req, res) {
  await handleRequest(req, res);
}

function isMainEntrypoint() {
  if (process.env.VERCEL) return false;
  if (!process.argv[1]) return false;
  try {
    const __filename = fileURLToPath(import.meta.url);
    return fsSync.realpathSync(process.argv[1]) === fsSync.realpathSync(__filename);
  } catch {
    return false;
  }
}

if (isMainEntrypoint()) {
  try {
    await ensureInitialized();
    const server = createAppServer();
    server.on('error', (err) => {
      console.error('Server startup error:', err);
      process.exit(1);
    });
    server.listen(CONFIG.port, CONFIG.host, () => {
      console.log(`Peaceful Place listening at http://${CONFIG.host}:${CONFIG.port}`);
      console.log(`Cloud Vault Provider: ${CONFIG.cloud.provider} (AES-256-GCM encrypted)`);
      console.log(`Booking Email Alerts: ${CONFIG.notifications.notifyEmail ? 'configured' : 'not configured'}`);
    });

    const shutdown = () => {
      server.close(() => process.exit(0));
    };
    process.on('SIGTERM', shutdown);
    process.on('SIGINT', shutdown);
  } catch (err) {
    console.error('Failed to initialize Peaceful Place server:', err);
    process.exit(1);
  }
}

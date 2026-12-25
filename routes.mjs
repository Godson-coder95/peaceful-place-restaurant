import crypto from 'node:crypto';
import { CONFIG } from './config.mjs';
import { dataStore, RESTAURANT_ZONES, TIME_SLOTS } from './dataStore.mjs';
import { notifyOwnerOfBooking } from './mailer.mjs';
import {
  buildSessionCookie,
  createRateLimiter,
  createSessionToken,
  parseCookies,
  verifySessionToken,
} from './security.mjs';

const authLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 25 });
const apiLimiter = createRateLimiter({ windowMs: 60_000, maxRequests: 120 });
// Ephemeral per-boot salt so rate-limit keys never store raw visitor IPs in memory
const rateLimitSalt = crypto.randomBytes(32);

function getAnonymousRateKey(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const rawIp = forwarded || req.socket?.remoteAddress || 'unknown';
  return crypto.createHmac('sha256', rateLimitSalt).update(rawIp).digest('hex');
}

function isHttpsRequest(req) {
  const proto = String(req.headers['x-forwarded-proto'] || '').split(',')[0].trim().toLowerCase();
  return proto === 'https' || Boolean(req.socket?.encrypted);
}

function sendJson(res, statusCode, data, extraHeaders = {}) {
  const payload = JSON.stringify(data);
  res.writeHead(statusCode, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    ...extraHeaders,
  });
  res.end(payload);
}

async function readJsonBody(req, maxBytes = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Request payload too large.'), { statusCode: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) return resolve({});
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('Invalid JSON body.'), { statusCode: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function getAuthenticatedUserId(req) {
  const cookies = parseCookies(req.headers.cookie || '');
  const token = cookies[CONFIG.cookieName];
  if (!token) return null;
  const payload = verifySessionToken(token);
  return payload ? payload.sub : null;
}

function verifySameOrigin(req) {
  const origin = req.headers.origin;
  if (!origin) return true; // Same-origin curl/non-browser or explicit local tool
  const host = String(req.headers['x-forwarded-host'] || req.headers.host || '').split(',')[0].trim();
  if (!host) return false;
  try {
    const parsed = new URL(origin);
    return parsed.host === host;
  } catch {
    return false;
  }
}

export async function handleApiRoute(req, res, urlObj) {
  const clientKey = getAnonymousRateKey(req);
  if (!apiLimiter(clientKey)) {
    return sendJson(res, 429, { error: 'Too many requests. Please pause briefly.' });
  }

  const isMutation = ['POST', 'PATCH', 'PUT', 'DELETE'].includes(req.method);
  if (isMutation && !verifySameOrigin(req)) {
    return sendJson(res, 403, { error: 'Cross-origin mutation blocked for client security.' });
  }

  const pathname = urlObj.pathname;

  try {
    // Public Infrastructure & Seat Availability
    if (req.method === 'GET' && pathname === '/api/health') {
      return sendJson(res, 200, { status: 'ok', service: 'peaceful-place', encryption: 'aes-256-gcm' });
    }

    if (req.method === 'GET' && pathname === '/api/infrastructure') {
      return sendJson(res, 200, {
        restaurantName: 'Peaceful Place',
        subtitle: 'Where Heritage Craft Meets Acoustic Glass Modernity',
        zones: RESTAURANT_ZONES,
        timeSlots: TIME_SLOTS,
      });
    }

    if (req.method === 'GET' && pathname === '/api/availability') {
      const date = urlObj.searchParams.get('date') || undefined;
      const timeSlot = urlObj.searchParams.get('timeSlot') || undefined;
      const availability = await dataStore.getSeatAvailability(date, timeSlot);
      return sendJson(res, 200, availability);
    }

    // Auth Routes
    if (req.method === 'POST' && pathname === '/api/auth/register') {
      if (!authLimiter(clientKey)) {
        return sendJson(res, 429, { error: 'Too many authentication attempts. Please wait a minute.' });
      }
      const body = await readJsonBody(req);
      const { userId } = await dataStore.registerUser(body);
      const token = createSessionToken(userId);
      const client = await dataStore.getSanitizedClientView(userId, { revealSensitive: false });
      return sendJson(
        res,
        201,
        { authenticated: true, client },
        { 'Set-Cookie': buildSessionCookie(token, { isHttps: isHttpsRequest(req) }) }
      );
    }

    if (req.method === 'POST' && pathname === '/api/auth/login') {
      if (!authLimiter(clientKey)) {
        return sendJson(res, 429, { error: 'Too many authentication attempts. Please wait a minute.' });
      }
      const body = await readJsonBody(req);
      const record = await dataStore.authenticateUser(body.email, body.password);
      if (!record) {
        return sendJson(res, 401, { error: 'Invalid email or password.' });
      }
      const token = createSessionToken(record.userId);
      const client = await dataStore.getSanitizedClientView(record.userId, { revealSensitive: false });
      return sendJson(
        res,
        200,
        { authenticated: true, client },
        { 'Set-Cookie': buildSessionCookie(token, { isHttps: isHttpsRequest(req) }) }
      );
    }

    if (req.method === 'POST' && pathname === '/api/auth/logout') {
      return sendJson(
        res,
        200,
        { authenticated: false, message: 'Signed out securely and session token cleared.' },
        { 'Set-Cookie': buildSessionCookie('', { clear: true, isHttps: isHttpsRequest(req) }) }
      );
    }

    if (req.method === 'GET' && pathname === '/api/auth/session') {
      const userId = getAuthenticatedUserId(req);
      if (!userId) {
        return sendJson(res, 200, { authenticated: false, client: null });
      }
      const reveal = urlObj.searchParams.get('reveal') === '1';
      const client = await dataStore.getSanitizedClientView(userId, { revealSensitive: reveal });
      if (!client) {
        return sendJson(
          res,
          200,
          { authenticated: false, client: null },
          { 'Set-Cookie': buildSessionCookie('', { clear: true, isHttps: isHttpsRequest(req) }) }
        );
      }
      return sendJson(res, 200, { authenticated: true, client });
    }

    // Concierge communication works both for guests (logged to encrypted inquiry vault) and authenticated clients
    if (req.method === 'POST' && pathname === '/api/concierge/messages') {
      const userId = getAuthenticatedUserId(req);
      const body = await readJsonBody(req);
      const result = await dataStore.addConciergeMessage(userId, body);
      const client = userId ? await dataStore.getSanitizedClientView(userId, { revealSensitive: false }) : null;
      return sendJson(res, 201, { ...result, client });
    }

    // Protected Client Routes
    const userId = getAuthenticatedUserId(req);
    if (!userId) {
      return sendJson(res, 401, { error: 'Please sign in to access your private account, profile, prebooking, or history.' });
    }

    if (req.method === 'GET' && pathname === '/api/profile') {
      const reveal = urlObj.searchParams.get('reveal') === '1';
      const client = await dataStore.getSanitizedClientView(userId, { revealSensitive: reveal });
      return sendJson(res, 200, { client });
    }

    if (req.method === 'PATCH' && pathname === '/api/profile') {
      const body = await readJsonBody(req);
      const result = await dataStore.updateProfile(userId, body);
      const client = await dataStore.getSanitizedClientView(userId, { revealSensitive: Boolean(body.reveal) });
      return sendJson(res, 200, { client, syncInfo: result.syncInfo });
    }

    if (req.method === 'GET' && pathname === '/api/history') {
      const client = await dataStore.getSanitizedClientView(userId, { revealSensitive: false });
      return sendJson(res, 200, {
        visitStats: client.visitStats,
        visits: client.visits,
        cloudVault: client.cloudVault,
      });
    }

    if (req.method === 'POST' && pathname === '/api/bookings') {
      const body = await readJsonBody(req);
      const result = await dataStore.createPrebooking(userId, body);
      const [clientRecord, client, availability] = await Promise.all([
        dataStore.getClientRecord(userId),
        dataStore.getSanitizedClientView(userId, { revealSensitive: false }),
        dataStore.getSeatAvailability(body.date, body.timeSlot),
      ]);

      // Await owner email notification (capped at 4.5s) so serverless/Render delivery completes reliably
      try {
        const notifyStatus = await Promise.race([
          notifyOwnerOfBooking({
            booking: result.booking,
            guest: clientRecord?.profile || {},
          }),
          new Promise((resolve) => setTimeout(() => resolve({ sent: false, reason: 'timeout' }), 4500)),
        ]);
        if (notifyStatus?.sent) {
          console.log(`Booking email sent for ${result.booking.id} via ${notifyStatus.channels.join(', ')}`);
        } else {
          console.warn(`Booking email not sent for ${result.booking.id}: ${notifyStatus?.reason || 'unknown'}`);
        }
      } catch (err) {
        console.error('Owner booking notification failed:', err.message);
      }

      return sendJson(res, 201, { booking: result.booking, syncInfo: result.syncInfo, client, availability });
    }

    if (req.method === 'PATCH' && pathname.startsWith('/api/visits/')) {
      const visitId = decodeURIComponent(pathname.slice('/api/visits/'.length));
      const body = await readJsonBody(req);
      const result = await dataStore.updateVisitStatus(userId, visitId, body.action);
      const client = await dataStore.getSanitizedClientView(userId, { revealSensitive: false });
      return sendJson(res, 200, { visit: result.visit, syncInfo: result.syncInfo, client });
    }

    if (req.method === 'DELETE' && pathname === '/api/concierge/messages') {
      const result = await dataStore.clearMessages(userId);
      const client = await dataStore.getSanitizedClientView(userId, { revealSensitive: false });
      return sendJson(res, 200, { client, syncInfo: result.syncInfo });
    }

    if (req.method === 'GET' && pathname === '/api/account/export') {
      const client = await dataStore.getSanitizedClientView(userId, { revealSensitive: true });
      return sendJson(res, 200, {
        exportedAt: new Date().toISOString(),
        encryptionStandard: 'AES-256-GCM',
        data: client,
      });
    }

    return sendJson(res, 404, { error: 'API endpoint not found.' });
  } catch (err) {
    const status = err.statusCode || 400;
    return sendJson(res, status, { error: err.message || 'Unexpected server error.' });
  }
}

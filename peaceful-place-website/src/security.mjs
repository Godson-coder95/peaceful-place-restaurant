import crypto from 'node:crypto';
import { CONFIG } from './config.mjs';

const SCRYPT_PARAMS = { N: 16384, r: 8, p: 1 };
const KEY_LEN = 64;

/**
 * Hash a password using scrypt with a 16-byte random salt.
 */
export function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('Password must be at least 8 characters long.');
  }
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, KEY_LEN, SCRYPT_PARAMS).toString('hex');
  return `scrypt:${salt}:${derived}`;
}

/**
 * Constant-time verification of a password against its stored scrypt hash.
 */
export function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') return false;
  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') return false;
  const [, salt, expectedHex] = parts;
  const expectedBuf = Buffer.from(expectedHex, 'hex');
  const actualBuf = crypto.scryptSync(password, salt, expectedBuf.length, SCRYPT_PARAMS);
  if (actualBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(actualBuf, expectedBuf);
}

/**
 * Encrypt arbitrary JSON-serializable data with AES-256-GCM authenticated encryption.
 */
export function encryptEnvelope(payload, aadContext = 'aangan-vault') {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', CONFIG.masterKey, iv);
  cipher.setAAD(Buffer.from(aadContext, 'utf8'));
  const plaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const ciphertext = Buffer.concat([cipher.update(plaintext), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const sha256 = crypto.createHash('sha256').update(ciphertext).digest('hex');

  return {
    keyVersion: 1,
    algorithm: 'aes-256-gcm',
    aad: aadContext,
    iv: iv.toString('base64'),
    authTag: authTag.toString('base64'),
    ciphertext: ciphertext.toString('base64'),
    sha256,
    encryptedAt: new Date().toISOString(),
  };
}

/**
 * Decrypt an AES-256-GCM envelope and verify integrity.
 */
export function decryptEnvelope(envelope) {
  if (!envelope || envelope.algorithm !== 'aes-256-gcm') {
    throw new Error('Invalid or unsupported encrypted envelope.');
  }
  const ciphertext = Buffer.from(envelope.ciphertext, 'base64');
  const expectedHash = crypto.createHash('sha256').update(ciphertext).digest('hex');
  if (envelope.sha256 && expectedHash !== envelope.sha256) {
    throw new Error('Cloud envelope integrity check failed.');
  }
  const iv = Buffer.from(envelope.iv, 'base64');
  const authTag = Buffer.from(envelope.authTag, 'base64');
  const decipher = crypto.createDecipheriv('aes-256-gcm', CONFIG.masterKey, iv);
  decipher.setAAD(Buffer.from(envelope.aad || 'aangan-vault', 'utf8'));
  decipher.setAuthTag(authTag);
  const plaintext = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(plaintext.toString('utf8'));
}

/**
 * Sign a session payload using HMAC-SHA256.
 */
export function createSessionToken(userId) {
  const nowSec = Math.floor(Date.now() / 1000);
  const payloadObj = {
    sub: userId,
    iat: nowSec,
    exp: nowSec + CONFIG.sessionTtlSeconds,
    jti: crypto.randomUUID(),
  };
  const payloadB64 = Buffer.from(JSON.stringify(payloadObj), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', CONFIG.sessionSecret).update(payloadB64).digest('base64url');
  return `${payloadB64}.${sig}`;
}

/**
 * Verify and decode an HMAC-SHA256 session token.
 */
export function verifySessionToken(token) {
  if (typeof token !== 'string' || !token.includes('.')) return null;
  const [payloadB64, sig] = token.split('.');
  if (!payloadB64 || !sig) return null;
  const expectedSig = crypto.createHmac('sha256', CONFIG.sessionSecret).update(payloadB64).digest('base64url');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expectedBuf = Buffer.from(expectedSig, 'utf8');
  if (sigBuf.length !== expectedBuf.length) return null;
  if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;
  try {
    const payload = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    if (!payload.sub || !payload.exp || payload.exp < Math.floor(Date.now() / 1000)) {
      return null;
    }
    return payload;
  } catch {
    return null;
  }
}

export function parseCookies(cookieHeader = '') {
  const cookies = {};
  if (!cookieHeader) return cookies;
  for (const part of cookieHeader.split(';')) {
    const idx = part.indexOf('=');
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = decodeURIComponent(part.slice(idx + 1).trim());
    cookies[key] = val;
  }
  return cookies;
}

export function buildSessionCookie(token, { clear = false, isHttps = false } = {}) {
  const parts = [
    `${CONFIG.cookieName}=${clear ? '' : encodeURIComponent(token)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Strict',
    `Max-Age=${clear ? 0 : CONFIG.sessionTtlSeconds}`,
  ];
  if (isHttps) parts.push('Secure');
  return parts.join('; ');
}

export function maskEmail(email = '') {
  const [local, domain] = String(email).split('@');
  if (!local || !domain) return '***';
  const visible = local.slice(0, Math.min(2, local.length));
  return `${visible}${'*'.repeat(Math.max(2, local.length - visible.length))}@${domain}`;
}

export function maskPhone(phone = '') {
  const clean = String(phone).trim();
  if (clean.length <= 4) return '****';
  return `${'*'.repeat(clean.length - 4)}${clean.slice(-4)}`;
}

/**
 * Simple sliding-window in-memory rate limiter.
 */
export function createRateLimiter({ windowMs = 60_000, maxRequests = 40 } = {}) {
  const hits = new Map();
  return function checkRateLimit(key) {
    const now = Date.now();
    const cutoff = now - windowMs;
    const list = (hits.get(key) || []).filter((ts) => ts > cutoff);
    if (list.length >= maxRequests) {
      hits.set(key, list);
      return false;
    }
    list.push(now);
    hits.set(key, list);
    return true;
  };
}

export function getMasterKeyFingerprint() {
  return crypto.createHash('sha256').update(CONFIG.masterKey).digest('hex').slice(0, 12);
}

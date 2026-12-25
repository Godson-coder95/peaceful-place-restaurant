import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
export const ROOT_DIR = __dirname ? path.resolve(__dirname, '..') : process.cwd();
export const PUBLIC_DIR = path.join(ROOT_DIR, 'public');

function resolveWritableDataDir() {
  const preferred = process.env.AANGAN_DATA_DIR
    ? path.resolve(process.env.AANGAN_DATA_DIR)
    : path.join(ROOT_DIR, 'data');
  try {
    fs.mkdirSync(preferred, { recursive: true });
    fs.accessSync(preferred, fs.constants.W_OK);
    return preferred;
  } catch {
    // Fallback for read-only serverless/container filesystems
    const fallback = path.join(os.tmpdir(), 'aangan-data');
    fs.mkdirSync(fallback, { recursive: true });
    return fallback;
  }
}

export const DATA_DIR = resolveWritableDataDir();

// Load .env if present (simple zero-dependency parser)
const envPath = path.join(ROOT_DIR, '.env');
if (fs.existsSync(envPath)) {
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eqIdx = trimmed.indexOf('=');
    if (eqIdx <= 0) continue;
    const key = trimmed.slice(0, eqIdx).trim();
    const val = trimmed.slice(eqIdx + 1).trim();
    if (!(key in process.env)) {
      process.env[key] = val;
    }
  }
}

function ensureVaultKeys() {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const keyFile = path.join(DATA_DIR, '.vault-keys.json');
  if (process.env.APP_MASTER_KEY && process.env.SESSION_HMAC_SECRET) {
    return {
      masterKeyHex: process.env.APP_MASTER_KEY,
      sessionSecretHex: process.env.SESSION_HMAC_SECRET,
    };
  }
  if (fs.existsSync(keyFile)) {
    const parsed = JSON.parse(fs.readFileSync(keyFile, 'utf8'));
    return {
      masterKeyHex: process.env.APP_MASTER_KEY || parsed.masterKeyHex,
      sessionSecretHex: process.env.SESSION_HMAC_SECRET || parsed.sessionSecretHex,
    };
  }
  const generated = {
    masterKeyHex: crypto.randomBytes(32).toString('hex'),
    sessionSecretHex: crypto.randomBytes(32).toString('hex'),
    createdAt: new Date().toISOString(),
  };
  fs.writeFileSync(keyFile, JSON.stringify(generated, null, 2), { mode: 0o600 });
  return generated;
}

const vaultKeys = ensureVaultKeys();

/**
 * Normalize a 64-char hex key directly, or derive a 32-byte key from any host-generated secret.
 */
function normalizeKey32(rawKey) {
  if (/^[0-9a-f]{64}$/i.test(rawKey)) {
    return Buffer.from(rawKey, 'hex');
  }
  return crypto.createHash('sha256').update(rawKey, 'utf8').digest();
}

const rawPort = Number(process.env.PORT || 3456);
export const CONFIG = {
  port: Number.isFinite(rawPort) && rawPort > 0 ? rawPort : 3456,
  host: process.env.HOST || (process.env.PORT ? '0.0.0.0' : '127.0.0.1'),
  masterKey: normalizeKey32(vaultKeys.masterKeyHex),
  sessionSecret: normalizeKey32(vaultKeys.sessionSecretHex),
  sessionTtlSeconds: 60 * 60 * 24 * 7, // 7 days
  cookieName: 'aangan_sid',
  cloud: {
    provider: process.env.CLOUD_STORAGE_ENDPOINT && process.env.CLOUD_STORAGE_BUCKET
      ? (process.env.CLOUD_PROVIDER || 's3-compatible')
      : 'encrypted-cloud-vault',
    endpoint: process.env.CLOUD_STORAGE_ENDPOINT || '',
    region: process.env.CLOUD_STORAGE_REGION || 'auto',
    bucket: process.env.CLOUD_STORAGE_BUCKET || 'aangan-client-vault',
    accessKey: process.env.CLOUD_STORAGE_ACCESS_KEY || '',
    secretKey: process.env.CLOUD_STORAGE_SECRET_KEY || '',
  },
  notifications: {
    notifyEmail: (process.env.NOTIFY_EMAIL || '').trim(),
    fromEmail: (
      process.env.NOTIFY_FROM_EMAIL ||
      (process.env.RESEND_API_KEY ? 'onboarding@resend.dev' : '') ||
      process.env.SMTP_USER ||
      'reservations@peacefulplace.local'
    ).trim(),
    resendApiKey: (process.env.RESEND_API_KEY || '').trim(),
    smtpHost: (process.env.SMTP_HOST || '').trim(),
    smtpPort: Number(process.env.SMTP_PORT || 465),
    smtpUser: (process.env.SMTP_USER || '').trim(),
    smtpPass: (process.env.SMTP_PASS || '').trim(),
    webhookUrl: (process.env.BOOKING_WEBHOOK_URL || '').trim(),
  },
};

import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { CONFIG, DATA_DIR } from './config.mjs';
import { decryptEnvelope, encryptEnvelope, getMasterKeyFingerprint } from './security.mjs';

const VAULT_DIR = path.join(DATA_DIR, 'cloud-vault');

function sha256Hex(data) {
  return crypto.createHash('sha256').update(data).digest('hex');
}

function hmacSha256(key, data) {
  return crypto.createHmac('sha256', key).update(data).digest();
}

/**
 * Minimal AWS Signature Version 4 request signer for S3-compatible Cloud Object Storage
 * (AWS S3, Cloudflare R2, MinIO, etc.) with zero external dependencies.
 */
async function s3SignedRequest(method, objectKey, bodyStr = '') {
  const endpoint = new URL(CONFIG.cloud.endpoint);
  const bucket = CONFIG.cloud.bucket;
  const region = CONFIG.cloud.region || 'auto';
  const service = 's3';

  const now = new Date();
  const amzDate = now.toISOString().replace(/[:-]|\.\d{3}/g, '');
  const dateStamp = amzDate.slice(0, 8);

  const encodedKey = objectKey
    .split('/')
    .map((seg) => encodeURIComponent(seg))
    .join('/');
  const canonicalUri = `/${encodeURIComponent(bucket)}/${encodedKey}`;
  const payloadHash = sha256Hex(bodyStr);

  const canonicalHeaders =
    `host:${endpoint.host}\n` +
    `x-amz-content-sha256:${payloadHash}\n` +
    `x-amz-date:${amzDate}\n`;
  const signedHeaders = 'host;x-amz-content-sha256;x-amz-date';

  const canonicalRequest = [
    method,
    canonicalUri,
    '',
    canonicalHeaders,
    signedHeaders,
    payloadHash,
  ].join('\n');

  const credentialScope = `${dateStamp}/${region}/${service}/aws4_request`;
  const stringToSign = [
    'AWS4-HMAC-SHA256',
    amzDate,
    credentialScope,
    sha256Hex(canonicalRequest),
  ].join('\n');

  const kDate = hmacSha256(`AWS4${CONFIG.cloud.secretKey}`, dateStamp);
  const kRegion = hmacSha256(kDate, region);
  const kService = hmacSha256(kRegion, service);
  const kSigning = hmacSha256(kService, 'aws4_request');
  const signature = crypto.createHmac('sha256', kSigning).update(stringToSign).digest('hex');

  const authorization =
    `AWS4-HMAC-SHA256 Credential=${CONFIG.cloud.accessKey}/${credentialScope}, ` +
    `SignedHeaders=${signedHeaders}, Signature=${signature}`;

  const targetUrl = `${endpoint.origin}${canonicalUri}`;
  const headers = {
    'x-amz-date': amzDate,
    'x-amz-content-sha256': payloadHash,
    Authorization: authorization,
  };
  if (bodyStr) {
    headers['Content-Type'] = 'application/json';
  }

  return fetch(targetUrl, {
    method,
    headers,
    body: method === 'PUT' ? bodyStr : undefined,
  });
}

function isRemoteS3Enabled() {
  return Boolean(
    CONFIG.cloud.endpoint &&
      CONFIG.cloud.bucket &&
      CONFIG.cloud.accessKey &&
      CONFIG.cloud.secretKey
  );
}

/**
 * Encrypted Cloud Storage Service
 * - Encrypts every object with AES-256-GCM before persisting.
 * - Writes atomically to the local encrypted cloud vault mirror (`data/cloud-vault/`)
 *   and syncs to an S3/R2 cloud bucket when credentials are configured.
 */
export class EncryptedCloudStorage {
  constructor() {
    this.lastSyncAt = null;
    this.syncCount = 0;
  }

  async init() {
    await fs.mkdir(VAULT_DIR, { recursive: true });
  }

  async resetLocalVault() {
    const backupDir = `${VAULT_DIR}-bak-${Date.now()}`;
    try {
      await fs.rename(VAULT_DIR, backupDir);
    } catch {
      await fs.rm(VAULT_DIR, { recursive: true, force: true });
    }
    await fs.mkdir(VAULT_DIR, { recursive: true });
  }

  getObjectPath(objectKey) {
    const safeName = objectKey.replace(/[^a-zA-Z0-9._-]/g, '_');
    return path.join(VAULT_DIR, `${safeName}.enc.json`);
  }

  async putEncryptedObject(objectKey, data, aadContext = objectKey) {
    await this.init();
    const envelope = encryptEnvelope(data, aadContext);
    const serialized = JSON.stringify(envelope, null, 2);

    // Atomic write to encrypted vault file
    const filePath = this.getObjectPath(objectKey);
    const tmpPath = `${filePath}.${crypto.randomUUID()}.tmp`;
    await fs.writeFile(tmpPath, serialized, { mode: 0o600 });
    await fs.rename(tmpPath, filePath);

    let remoteSynced = false;
    if (isRemoteS3Enabled()) {
      const res = await s3SignedRequest('PUT', `${objectKey}.enc.json`, serialized);
      if (!res.ok) {
        const text = await res.text().catch(() => '');
        throw new Error(`Cloud bucket sync failed (${res.status}): ${text}`);
      }
      remoteSynced = true;
    }

    this.lastSyncAt = envelope.encryptedAt;
    this.syncCount += 1;
    return {
      objectKey,
      provider: isRemoteS3Enabled() ? CONFIG.cloud.provider : 'encrypted-cloud-vault',
      bucket: CONFIG.cloud.bucket,
      remoteSynced,
      checksum: envelope.sha256,
      encryptedAt: envelope.encryptedAt,
    };
  }

  async getEncryptedObject(objectKey) {
    await this.init();
    const filePath = this.getObjectPath(objectKey);

    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const envelope = JSON.parse(raw);
      return decryptEnvelope(envelope);
    } catch (err) {
      if (err.code !== 'ENOENT') throw err;
    }

    if (isRemoteS3Enabled()) {
      const res = await s3SignedRequest('GET', `${objectKey}.enc.json`);
      if (res.status === 404) return null;
      if (!res.ok) {
        throw new Error(`Cloud bucket read failed (${res.status})`);
      }
      const envelope = JSON.parse(await res.text());
      return decryptEnvelope(envelope);
    }

    return null;
  }

  async getVaultMetadata(objectKey) {
    const filePath = this.getObjectPath(objectKey);
    try {
      const raw = await fs.readFile(filePath, 'utf8');
      const envelope = JSON.parse(raw);
      return {
        exists: true,
        algorithm: envelope.algorithm,
        keyVersion: envelope.keyVersion,
        keyFingerprint: getMasterKeyFingerprint(),
        sha256: envelope.sha256,
        encryptedAt: envelope.encryptedAt,
        provider: isRemoteS3Enabled() ? CONFIG.cloud.provider : 'encrypted-cloud-vault',
        bucket: CONFIG.cloud.bucket,
        remoteCloudConfigured: isRemoteS3Enabled(),
      };
    } catch {
      return {
        exists: false,
        algorithm: 'aes-256-gcm',
        keyFingerprint: getMasterKeyFingerprint(),
        provider: isRemoteS3Enabled() ? CONFIG.cloud.provider : 'encrypted-cloud-vault',
        bucket: CONFIG.cloud.bucket,
        remoteCloudConfigured: isRemoteS3Enabled(),
      };
    }
  }
}

export const cloudStorage = new EncryptedCloudStorage();

import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

// Isolate test data directory before importing config/server modules
const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'aangan-test-'));
process.env.AANGAN_DATA_DIR = tmpDir;

const { createAppServer } = await import('../server.mjs');
const { dataStore } = await import('../src/dataStore.mjs');
const { encryptEnvelope, decryptEnvelope } = await import('../src/security.mjs');
const { buildBookingEmailContent, notifyOwnerOfBooking } = await import('../src/mailer.mjs');

await dataStore.init();

const server = createAppServer();
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const { port } = server.address();
const BASE = `http://127.0.0.1:${port}`;

test.after(async () => {
  await new Promise((resolve) => server.close(resolve));
  await fs.rm(tmpDir, { recursive: true, force: true });
});

test('AES-256-GCM envelope encryption protects client details and detects tampering', () => {
  const payload = { name: 'Rohan', visits: 5, lastTiming: '08:00 PM' };
  const envelope = encryptEnvelope(payload, 'test-context');
  assert.equal(envelope.algorithm, 'aes-256-gcm');
  assert.ok(!JSON.stringify(envelope).includes('Rohan'));

  const decrypted = decryptEnvelope(envelope);
  assert.deepEqual(decrypted, payload);

  const tampered = { ...envelope, ciphertext: Buffer.from('tampered').toString('base64') };
  assert.throws(() => decryptEnvelope(tampered), /integrity check failed/i);
});

test('Landing serves infrastructure HTML and security headers', async () => {
  const res = await fetch(`${BASE}/`);
  assert.equal(res.status, 200);
  assert.equal(res.headers.get('x-frame-options'), 'DENY');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.ok(res.headers.get('content-security-policy')?.includes("default-src 'self'"));

  const html = await res.text();
  assert.ok(html.includes('Where <em>Carved Heritage</em> Meets <em>Acoustic Glass</em>'));
  assert.ok(html.includes('menuToggleBtn'));
  assert.ok(!/AES-256-GCM|scrypt|HMAC-SHA256|SHA-256|SameSite=Strict|privacy-showcase/i.test(html));
});

test('Unauthenticated client cannot read private profile or history', async () => {
  const profRes = await fetch(`${BASE}/api/profile`);
  assert.equal(profRes.status, 401);

  const histRes = await fetch(`${BASE}/api/history`);
  assert.equal(histRes.status, 401);
});

test('Full flow: register -> masked profile -> seat availability -> prebooking -> check-in increments visit count -> encrypted cloud file -> sign out', async () => {
  const regRes = await fetch(`${BASE}/api/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      fullName: 'Kabir Sen',
      email: 'kabir.sen@example.com',
      phone: '+91 98111 22334',
      password: 'VaultPassword#99',
      discretionMode: true,
    }),
  });
  assert.equal(regRes.status, 201);
  const setCookie = regRes.headers.get('set-cookie');
  assert.ok(setCookie && setCookie.includes('HttpOnly') && setCookie.includes('SameSite=Strict'));
  const cookieHeader = setCookie.split(';')[0];

  const regBody = await regRes.json();
  assert.equal(regBody.authenticated, true);
  assert.equal(regBody.client.profile.masked, true);
  assert.ok(regBody.client.profile.email.includes('*'));
  assert.ok(regBody.client.profile.phone.endsWith('2334'));
  assert.equal(regBody.client.visitStats.totalVisits, 0);

  // Check seat availability on future date
  const targetDate = '2026-12-25';
  const availBeforeRes = await fetch(`${BASE}/api/availability?date=${targetDate}&timeSlot=${encodeURIComponent('08:00 PM')}`);
  const availBefore = await availBeforeRes.json();
  const s1Before = availBefore.zones.find((z) => z.id === 'sanctum').tables.find((t) => t.code === 'S1');
  assert.equal(s1Before.available, true);

  // Create Prebooking
  const bookRes = await fetch(`${BASE}/api/bookings`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
    body: JSON.stringify({
      date: targetDate,
      timeSlot: '08:00 PM',
      tableCode: 'S1',
      partySize: 4,
      notes: 'Quiet corner anniversary',
    }),
  });
  assert.equal(bookRes.status, 201);
  const bookBody = await bookRes.json();
  assert.equal(bookBody.booking.status, 'Upcoming');

  // Verify S1 is now reserved in seat availability
  const s1After = bookBody.availability.zones.find((z) => z.id === 'sanctum').tables.find((t) => t.code === 'S1');
  assert.equal(s1After.available, false);

  // Check-in visit -> increments totalVisits to 1 and records date + timing
  const checkinRes = await fetch(`${BASE}/api/visits/${bookBody.booking.id}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Cookie: cookieHeader },
    body: JSON.stringify({ action: 'checkin' }),
  });
  assert.equal(checkinRes.status, 200);
  const checkinBody = await checkinRes.json();
  assert.equal(checkinBody.client.visitStats.totalVisits, 1);
  assert.equal(checkinBody.client.visitStats.lastVisitDate, targetDate);
  assert.equal(checkinBody.client.visitStats.lastVisitTiming, '08:00 PM – 09:30 PM');

  // Verify cloud-vault file on disk is encrypted (no plaintext PII leaked)
  const vaultFiles = await fs.readdir(path.join(tmpDir, 'cloud-vault'));
  const clientFile = vaultFiles.find((f) => f.startsWith(`client-${regBody.client.userId}`));
  assert.ok(clientFile);
  const rawVault = await fs.readFile(path.join(tmpDir, 'cloud-vault', clientFile), 'utf8');
  assert.ok(!rawVault.includes('Kabir Sen'));
  assert.ok(!rawVault.includes('kabir.sen@example.com'));
  assert.ok(rawVault.includes('"algorithm": "aes-256-gcm"'));

  // Sign out clears session cookie
  const logoutRes = await fetch(`${BASE}/api/auth/logout`, {
    method: 'POST',
    headers: { Cookie: cookieHeader },
  });
  assert.equal(logoutRes.status, 200);
  const clearCookie = logoutRes.headers.get('set-cookie');
  assert.ok(clearCookie.includes('Max-Age=0'));
});

test('Owner booking email formatter builds full reservation alert and skips cleanly when unconfigured', async () => {
  const email = buildBookingEmailContent({
    booking: {
      id: 'res-test-1',
      date: '2026-12-30',
      arrivalTime: '08:00 PM',
      departureTime: '09:30 PM',
      zoneName: 'Private Sanctum Suites',
      tableCode: 'S1',
      partySize: 4,
      discretionMode: true,
      notes: 'Quiet corner table',
      recordedAt: '2026-12-25T16:00:00.000Z',
    },
    guest: {
      fullName: 'Kabir Sen',
      email: 'kabir@example.com',
      phone: '+91 98111 22334',
    },
  });
  assert.ok(email.subject.includes('S1'));
  assert.ok(email.text.includes('Kabir Sen'));
  assert.ok(email.html.includes('Private Sanctum Suites'));

  const result = await notifyOwnerOfBooking({
    booking: {
      id: 'res-test-1',
      date: '2026-12-30',
      arrivalTime: '08:00 PM',
      departureTime: '09:30 PM',
      zoneName: 'Private Sanctum Suites',
      tableCode: 'S1',
      partySize: 4,
      discretionMode: true,
      notes: '',
      recordedAt: '2026-12-25T16:00:00.000Z',
    },
    guest: { fullName: 'Kabir Sen', email: 'kabir@example.com' },
  });
  assert.equal(result.sent, false);
});

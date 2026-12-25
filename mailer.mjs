import net from 'node:net';
import tls from 'node:tls';
import { CONFIG } from './config.mjs';

function escapeHtml(value = '') {
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sanitizeHeaderValue(value = '') {
  return String(value).replace(/[\r\n]+/g, ' ').trim();
}

/**
 * Build a clean plain-text + HTML email summary for the restaurant owner when a guest books.
 */
export function buildBookingEmailContent({ booking, guest }) {
  const guestName = guest?.fullName || 'Guest';
  const guestEmail = guest?.email || 'Not provided';
  const guestPhone = guest?.phone || 'Not provided';
  const discretion = booking.discretionMode ? 'Enabled (Discretion Token)' : 'Standard';

  const subject = `New Reservation: ${booking.tableCode} on ${booking.date} at ${booking.arrivalTime} — Peaceful Place`;

  const text = [
    'Peaceful Place — New Table Reservation',
    '======================================',
    `Reservation ID : ${booking.id}`,
    `Date           : ${booking.date}`,
    `Time Slot      : ${booking.arrivalTime} - ${booking.departureTime}`,
    `Wing           : ${booking.zoneName}`,
    `Table          : ${booking.tableCode}`,
    `Party Size     : ${booking.partySize} Guest(s)`,
    `Discretion     : ${discretion}`,
    '',
    'Guest Details:',
    `Name           : ${guestName}`,
    `Email          : ${guestEmail}`,
    `Phone          : ${guestPhone}`,
    `Notes          : ${booking.notes || 'None'}`,
    '',
    `Recorded At    : ${booking.recordedAt}`,
  ].join('\n');

  const html = `
    <div style="font-family: Georgia, serif; background:#f4efe7; padding:24px; color:#171412;">
      <div style="max-width:560px; margin:0 auto; background:#fcf9f4; border:1px solid #d7c39a; border-radius:12px; overflow:hidden;">
        <div style="background:#181412; color:#f4efe7; padding:18px 24px;">
          <div style="font-size:11px; letter-spacing:0.14em; text-transform:uppercase; color:#c59b4e;">Peaceful Place · Reservation Alert</div>
          <h2 style="margin:6px 0 0; font-size:22px; font-weight:600;">New Booking Confirmed (${escapeHtml(booking.tableCode)})</h2>
        </div>
        <div style="padding:20px 24px; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; font-size:14px; line-height:1.6;">
          <p style="margin:0 0 14px;">A guest has reserved a table through your website:</p>
          <table style="width:100%; border-collapse:collapse;">
            <tr><td style="padding:6px 0; color:#5a5149;"><strong>Date &amp; Slot</strong></td><td style="padding:6px 0;">${escapeHtml(booking.date)} · ${escapeHtml(booking.arrivalTime)} – ${escapeHtml(booking.departureTime)}</td></tr>
            <tr><td style="padding:6px 0; color:#5a5149;"><strong>Dining Wing</strong></td><td style="padding:6px 0;">${escapeHtml(booking.zoneName)} (Table ${escapeHtml(booking.tableCode)})</td></tr>
            <tr><td style="padding:6px 0; color:#5a5149;"><strong>Guests</strong></td><td style="padding:6px 0;">${escapeHtml(booking.partySize)}</td></tr>
            <tr><td style="padding:6px 0; color:#5a5149;"><strong>Guest Name</strong></td><td style="padding:6px 0;">${escapeHtml(guestName)}</td></tr>
            <tr><td style="padding:6px 0; color:#5a5149;"><strong>Email</strong></td><td style="padding:6px 0;">${escapeHtml(guestEmail)}</td></tr>
            <tr><td style="padding:6px 0; color:#5a5149;"><strong>Phone</strong></td><td style="padding:6px 0;">${escapeHtml(guestPhone)}</td></tr>
            <tr><td style="padding:6px 0; color:#5a5149;"><strong>Discretion</strong></td><td style="padding:6px 0;">${escapeHtml(discretion)}</td></tr>
            <tr><td style="padding:6px 0; color:#5a5149;"><strong>Notes</strong></td><td style="padding:6px 0;">${escapeHtml(booking.notes || 'None')}</td></tr>
          </table>
        </div>
      </div>
    </div>
  `.trim();

  return { subject, text, html };
}

function readSmtpResponse(socket) {
  return new Promise((resolve, reject) => {
    let buffer = '';
    const onData = (chunk) => {
      buffer += chunk.toString('utf8');
      const lines = buffer.split(/\r?\n/).filter(Boolean);
      const last = lines[lines.length - 1];
      if (last && /^\d{3} /.test(last)) {
        cleanup();
        resolve({ code: Number(last.slice(0, 3)), text: buffer });
      }
    };
    const onError = (err) => {
      cleanup();
      reject(err);
    };
    const onClose = () => {
      cleanup();
      reject(new Error('SMTP connection closed unexpectedly.'));
    };
    const cleanup = () => {
      socket.off('data', onData);
      socket.off('error', onError);
      socket.off('close', onClose);
    };
    socket.on('data', onData);
    socket.on('error', onError);
    socket.on('close', onClose);
  });
}

async function sendSmtpCommand(socket, command, expectedCodes) {
  if (command !== null) {
    socket.write(`${command}\r\n`);
  }
  const res = await readSmtpResponse(socket);
  if (!expectedCodes.includes(res.code)) {
    throw new Error(`SMTP error (${res.code}): ${res.text.trim()}`);
  }
  return res;
}

/**
 * Minimal zero-dependency SMTP client supporting implicit TLS (port 465) and STARTTLS (port 587).
 */
async function sendViaSmtp({ host, port, user, pass, from, to, subject, text, html }) {
  const useImplicitTls = Number(port) === 465;
  let socket = useImplicitTls
    ? tls.connect({ host, port: Number(port), servername: host })
    : net.connect({ host, port: Number(port) });

  socket.setTimeout(12_000, () => {
    socket.destroy(new Error('SMTP connection timed out.'));
  });

  await new Promise((resolve, reject) => {
    socket.once(useImplicitTls ? 'secureConnect' : 'connect', resolve);
    socket.once('error', reject);
  });

  await sendSmtpCommand(socket, null, [220]);
  await sendSmtpCommand(socket, 'EHLO peacefulplace.local', [250]);

  if (!useImplicitTls) {
    await sendSmtpCommand(socket, 'STARTTLS', [220]);
    socket = await new Promise((resolve, reject) => {
      const tlsSock = tls.connect({ socket, servername: host }, () => resolve(tlsSock));
      tlsSock.once('error', reject);
    });
    await sendSmtpCommand(socket, 'EHLO peacefulplace.local', [250]);
  }

  if (user && pass) {
    await sendSmtpCommand(socket, 'AUTH LOGIN', [334]);
    await sendSmtpCommand(socket, Buffer.from(user, 'utf8').toString('base64'), [334]);
    await sendSmtpCommand(socket, Buffer.from(pass, 'utf8').toString('base64'), [235]);
  }

  const cleanFrom = sanitizeHeaderValue(from);
  const cleanTo = sanitizeHeaderValue(to);
  const cleanSubject = sanitizeHeaderValue(subject);
  const boundary = `----peaceful_${Date.now().toString(16)}`;

  await sendSmtpCommand(socket, `MAIL FROM:<${cleanFrom}>`, [250]);
  await sendSmtpCommand(socket, `RCPT TO:<${cleanTo}>`, [250, 251]);
  await sendSmtpCommand(socket, 'DATA', [354]);

  const mimeMessage = [
    `From: Peaceful Place <${cleanFrom}>`,
    `To: <${cleanTo}>`,
    `Subject: ${cleanSubject}`,
    'MIME-Version: 1.0',
    `Content-Type: multipart/alternative; boundary="${boundary}"`,
    '',
    `--${boundary}`,
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    text,
    '',
    `--${boundary}`,
    'Content-Type: text/html; charset=utf-8',
    'Content-Transfer-Encoding: 8bit',
    '',
    html,
    '',
    `--${boundary}--`,
    '.',
  ].join('\r\n');

  await sendSmtpCommand(socket, mimeMessage, [250]);
  try {
    await sendSmtpCommand(socket, 'QUIT', [221]);
  } catch {
    // Ignore errors on QUIT after message acceptance
  }
  socket.end();
}

async function sendViaResend({ apiKey, from, to, subject, text, html }) {
  const cleanFrom = sanitizeHeaderValue(from);
  const formattedFrom = cleanFrom.includes('<') ? cleanFrom : `Peaceful Place <${cleanFrom}>`;
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: formattedFrom,
      to: [sanitizeHeaderValue(to)],
      subject: sanitizeHeaderValue(subject),
      text,
      html,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Resend API error (${res.status}): ${errText}`);
  }
}

/**
 * Notify the restaurant owner via configured email provider (Resend API or SMTP) or webhook.
 * Never throws or blocks guest reservation confirmation if mail credentials are missing.
 */
export async function notifyOwnerOfBooking({ booking, guest }) {
  const cfg = CONFIG.notifications;
  const content = buildBookingEmailContent({ booking, guest });
  const results = [];

  if (cfg.notifyEmail && cfg.resendApiKey) {
    await sendViaResend({
      apiKey: cfg.resendApiKey,
      from: cfg.fromEmail,
      to: cfg.notifyEmail,
      ...content,
    });
    results.push('resend');
  } else if (cfg.notifyEmail && cfg.smtpHost && cfg.smtpUser && cfg.smtpPass) {
    await sendViaSmtp({
      host: cfg.smtpHost,
      port: cfg.smtpPort,
      user: cfg.smtpUser,
      pass: cfg.smtpPass,
      from: cfg.fromEmail,
      to: cfg.notifyEmail,
      ...content,
    });
    results.push('smtp');
  }

  if (cfg.webhookUrl) {
    const res = await fetch(cfg.webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        event: 'booking.created',
        restaurant: 'Peaceful Place',
        booking,
        guest: {
          fullName: guest?.fullName || 'Guest',
          email: guest?.email || '',
          phone: guest?.phone || '',
        },
      }),
    });
    if (!res.ok) {
      throw new Error(`Webhook notification failed (${res.status})`);
    }
    results.push('webhook');
  }

  if (results.length === 0) {
    return { sent: false, reason: 'not_configured' };
  }
  return { sent: true, channels: results };
}

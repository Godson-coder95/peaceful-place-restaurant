import crypto from 'node:crypto';
import { cloudStorage } from './cloudStorage.mjs';
import { hashPassword, maskEmail, maskPhone, verifyPassword } from './security.mjs';

export const RESTAURANT_ZONES = [
  {
    id: 'courtyard',
    name: 'The Heritage Courtyard',
    tagline: 'Carved teak arches beneath an acoustic sky-glass canopy',
    traditionalElements: 'Hand-carved teakwood pillars, Jaipur sandstone arches, tranquil lotus reflection pool',
    modernElements: 'Retractable double-glazed acoustic roof, micro-climate misting, warm linear brass LEDs',
    privacyLevel: 'Semi-Private Open',
    image: '/assets/zone-courtyard.jpg',
    tables: [
      { code: 'C1', label: 'Archway Table C1', seats: 4, feature: 'Poolside carved colonnade' },
      { code: 'C2', label: 'Archway Table C2', seats: 4, feature: 'Courtyard banyan view' },
      { code: 'C3', label: 'Heritage Alcove C3', seats: 6, feature: 'Corner sandstone arch' },
      { code: 'C4', label: 'Lantern Duo C4', seats: 2, feature: 'Intimate water-edge table' },
    ],
  },
  {
    id: 'pavilion',
    name: 'The Glass Pavilion (Atelier)',
    tagline: 'Cantilevered structural glass overlooking the heritage garden',
    traditionalElements: 'Reclaimed rosewood wall reliefs, hand-honed travertine stone tables',
    modernElements: 'Floor-to-ceiling low-iron glass, smart solar louvers, whisper-quiet acoustic ceiling',
    privacyLevel: 'Open Architectural',
    image: '/assets/zone-pavilion.jpg',
    tables: [
      { code: 'P1', label: 'Glass Edge P1', seats: 2, feature: 'Garden panorama glass' },
      { code: 'P2', label: 'Atelier Table P2', seats: 4, feature: 'Center pavilion view' },
      { code: 'P3', label: 'Atelier Table P3', seats: 4, feature: 'Rosewood relief alcove' },
      { code: 'P4', label: 'Pavilion Long P4', seats: 6, feature: 'Cantilevered corner glass' },
    ],
  },
  {
    id: 'sanctum',
    name: 'Private Sanctum Suites',
    tagline: 'Jali timber latticework with sound-isolated client privacy',
    traditionalElements: 'Intricate hand-turned wooden jali screens, warm walnut & brass inlays',
    modernElements: 'Acoustic wool wall paneling, private circadian lighting, zero-visibility discretion entry',
    privacyLevel: 'Maximum Privacy (Vaulted)',
    image: '/assets/zone-sanctum.jpg',
    tables: [
      { code: 'S1', label: 'Suite Noor (S1)', seats: 4, feature: 'Private jali screen & acoustic door' },
      { code: 'S2', label: 'Suite Zayra (S2)', seats: 6, feature: 'Dedicated server bell & dimmable alabaster' },
      { code: 'S3', label: 'Royal Vault (S3)', seats: 8, feature: 'Full acoustic suite with private veranda' },
    ],
  },
  {
    id: 'veranda',
    name: 'Brass & Stone Veranda',
    tagline: 'Evening sandstone terrace with minimalist architectural canopy',
    traditionalElements: 'Chiseled sandstone balustrades, hand-hammered copper accents',
    modernElements: 'Sleek brushed-brass pergola, radiant warmth zones, subtle perimeter lighting',
    privacyLevel: 'Breezy Discreet',
    image: '/assets/hero-infrastructure.jpg',
    tables: [
      { code: 'V1', label: 'Terrace Duo V1', seats: 2, feature: 'Evening skyline angle' },
      { code: 'V2', label: 'Veranda Table V2', seats: 4, feature: 'Brass pergola centerpiece' },
      { code: 'V3', label: 'Veranda Table V3', seats: 4, feature: 'Corner sandstone balustrade' },
    ],
  },
];

export const TIME_SLOTS = [
  '12:30 PM',
  '02:00 PM',
  '06:30 PM',
  '08:00 PM',
  '09:30 PM',
];

export const ALL_TABLES = RESTAURANT_ZONES.flatMap((z) =>
  z.tables.map((t) => ({ ...t, zoneId: z.id, zoneName: z.name, privacyLevel: z.privacyLevel }))
);

function todayIsoDate() {
  return new Date().toISOString().slice(0, 10);
}

function daysAgoIso(days) {
  const d = new Date(Date.now() - days * 86400_000);
  return d.toISOString().slice(0, 10);
}

function daysAheadIso(days) {
  const d = new Date(Date.now() + days * 86400_000);
  return d.toISOString().slice(0, 10);
}

/**
 * Compute aggregate visit metrics cleanly from the client's visit history.
 */
export function computeVisitStats(visits = []) {
  const completed = visits
    .filter((v) => v.status === 'Completed')
    .sort((a, b) => `${b.date} ${b.arrivalTime}`.localeCompare(`${a.date} ${a.arrivalTime}`));
  const upcoming = visits.filter((v) => v.status === 'Upcoming');

  const zoneCounts = {};
  let totalMinutes = 0;
  for (const v of completed) {
    zoneCounts[v.zoneName] = (zoneCounts[v.zoneName] || 0) + 1;
    totalMinutes += Number(v.durationMinutes || 90);
  }

  let favoriteZone = 'Not yet established';
  let topCount = 0;
  for (const [zone, count] of Object.entries(zoneCounts)) {
    if (count > topCount) {
      topCount = count;
      favoriteZone = zone;
    }
  }

  const latest = completed[0] || null;
  return {
    totalVisits: completed.length,
    upcomingBookings: upcoming.length,
    lastVisitDate: latest ? latest.date : null,
    lastVisitTiming: latest ? `${latest.arrivalTime} – ${latest.departureTime}` : null,
    favoriteZone,
    totalHoursDined: Number((totalMinutes / 60).toFixed(1)),
  };
}

class DataStore {
  constructor() {
    this.initialized = false;
  }

  async init() {
    if (this.initialized) return;
    await cloudStorage.init();

    let index = null;
    try {
      index = await cloudStorage.getEncryptedObject('users-index');
    } catch (err) {
      console.warn('Vault key mismatch on startup; reinitializing clean vault:', err.message);
      await cloudStorage.resetLocalVault();
      index = null;
    }
    if (!index) {
      index = { usersByEmail: {}, usersById: {} };
      await cloudStorage.putEncryptedObject('users-index', index, 'users-index');
    }

    let bookingsLedger = null;
    try {
      bookingsLedger = await cloudStorage.getEncryptedObject('bookings-ledger');
    } catch (err) {
      console.warn('Bookings ledger key mismatch on startup; reinitializing ledger:', err.message);
      bookingsLedger = null;
    }
    if (!bookingsLedger) {
      const today = todayIsoDate();
      bookingsLedger = {
        reservations: [
          {
            id: 'res-seed-1',
            userId: 'anonymous-patron-1',
            date: today,
            timeSlot: '08:00 PM',
            tableCode: 'C1',
            zoneId: 'courtyard',
            partySize: 4,
            status: 'Upcoming',
          },
          {
            id: 'res-seed-2',
            userId: 'anonymous-patron-2',
            date: today,
            timeSlot: '08:00 PM',
            tableCode: 'P2',
            zoneId: 'pavilion',
            partySize: 4,
            status: 'Upcoming',
          },
          {
            id: 'res-seed-3',
            userId: 'anonymous-patron-3',
            date: today,
            timeSlot: '06:30 PM',
            tableCode: 'S1',
            zoneId: 'sanctum',
            partySize: 4,
            status: 'Upcoming',
          },
        ],
      };
      await cloudStorage.putEncryptedObject('bookings-ledger', bookingsLedger, 'bookings-ledger');
    }

    // Seed a rich Demo Guest account so reviewers can test immediately OR register fresh
    const demoEmail = 'aria.mehta@aangan-guest.com';
    if (!index.usersByEmail[demoEmail]) {
      await this.createSeedDemoUser(demoEmail);
    }

    this.initialized = true;
  }

  async createSeedDemoUser(demoEmail) {
    const userId = 'demo-guest-aria';
    const passwordHash = hashPassword('SanctumGuest#2026');
    const index = await cloudStorage.getEncryptedObject('users-index');
    index.usersByEmail[demoEmail] = { userId, passwordHash };
    index.usersById[userId] = { email: demoEmail };
    await cloudStorage.putEncryptedObject('users-index', index, 'users-index');

    const upcomingDate = daysAheadIso(2);
    const clientRecord = {
      userId,
      profile: {
        fullName: 'Aria Mehta',
        email: demoEmail,
        phone: '+91 98204 55190',
        preferredZone: 'sanctum',
        dietaryNotes: 'Vegetarian tasting menu, warm chamomile infusion on arrival',
        discretionMode: true,
        privacyConsent: true,
        loyaltyTier: 'Heritage Patron',
        memberSince: '2025-04-14',
      },
      visits: [
        {
          id: 'vis-101',
          date: daysAgoIso(42),
          arrivalTime: '07:30 PM',
          departureTime: '09:15 PM',
          durationMinutes: 105,
          zoneId: 'courtyard',
          zoneName: 'The Heritage Courtyard',
          tableCode: 'C2',
          partySize: 2,
          status: 'Completed',
          discretionMode: true,
          notes: 'Evening courtyard dining under open sky-glass canopy',
          recordedAt: new Date(Date.now() - 42 * 86400_000).toISOString(),
        },
        {
          id: 'vis-102',
          date: daysAgoIso(27),
          arrivalTime: '08:00 PM',
          departureTime: '10:00 PM',
          durationMinutes: 120,
          zoneId: 'sanctum',
          zoneName: 'Private Sanctum Suites',
          tableCode: 'S1',
          partySize: 4,
          status: 'Completed',
          discretionMode: true,
          notes: 'Private family celebration in Suite Noor',
          recordedAt: new Date(Date.now() - 27 * 86400_000).toISOString(),
        },
        {
          id: 'vis-103',
          date: daysAgoIso(14),
          arrivalTime: '01:00 PM',
          departureTime: '02:30 PM',
          durationMinutes: 90,
          zoneId: 'pavilion',
          zoneName: 'The Glass Pavilion (Atelier)',
          tableCode: 'P2',
          partySize: 3,
          status: 'Completed',
          discretionMode: false,
          notes: 'Afternoon sunlit glass pavilion business lunch',
          recordedAt: new Date(Date.now() - 14 * 86400_000).toISOString(),
        },
        {
          id: 'vis-104',
          date: daysAgoIso(5),
          arrivalTime: '08:15 PM',
          departureTime: '09:55 PM',
          durationMinutes: 100,
          zoneId: 'sanctum',
          zoneName: 'Private Sanctum Suites',
          tableCode: 'S2',
          partySize: 4,
          status: 'Completed',
          discretionMode: true,
          notes: 'Quiet acoustic suite dinner',
          recordedAt: new Date(Date.now() - 5 * 86400_000).toISOString(),
        },
        {
          id: 'res-demo-upcoming',
          date: upcomingDate,
          arrivalTime: '08:00 PM',
          departureTime: '09:30 PM',
          durationMinutes: 90,
          zoneId: 'sanctum',
          zoneName: 'Private Sanctum Suites',
          tableCode: 'S1',
          partySize: 4,
          status: 'Upcoming',
          discretionMode: true,
          notes: 'Prebooked private jali suite',
          recordedAt: new Date().toISOString(),
        },
      ],
      messages: [
        {
          id: 'msg-1',
          sender: 'client',
          topic: 'Private Seating & Acoustic Discretion',
          text: 'Could you please ensure Suite Noor has warm dimmed alabaster lighting for our arrival at 8 PM?',
          timestamp: new Date(Date.now() - 86400_000).toISOString(),
        },
        {
          id: 'msg-2',
          sender: 'concierge',
          topic: 'Private Seating & Acoustic Discretion',
          text: 'Warmest regards, Aria. Suite Noor (S1) is reserved under your encrypted Discretion Token with alabaster lighting set to 30% and acoustic privacy seals verified.',
          timestamp: new Date(Date.now() - 82800_000).toISOString(),
        },
      ],
    };

    await cloudStorage.putEncryptedObject(`client-${userId}`, clientRecord, `client-${userId}`);

    const ledger = await cloudStorage.getEncryptedObject('bookings-ledger');
    ledger.reservations.push({
      id: 'res-demo-upcoming',
      userId,
      date: upcomingDate,
      timeSlot: '08:00 PM',
      tableCode: 'S1',
      zoneId: 'sanctum',
      partySize: 4,
      status: 'Upcoming',
    });
    await cloudStorage.putEncryptedObject('bookings-ledger', ledger, 'bookings-ledger');
  }

  async registerUser({ fullName, email, phone, password, preferredZone = 'courtyard', discretionMode = true }) {
    await this.init();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    if (!normalizedEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalizedEmail)) {
      throw new Error('Please provide a valid email address.');
    }
    if (!fullName || String(fullName).trim().length < 2) {
      throw new Error('Please provide your full name.');
    }

    const index = await cloudStorage.getEncryptedObject('users-index');
    if (index.usersByEmail[normalizedEmail]) {
      const err = new Error('An account with this email already exists.');
      err.statusCode = 409;
      throw err;
    }

    const userId = `usr-${crypto.randomUUID()}`;
    const passwordHash = hashPassword(password);

    index.usersByEmail[normalizedEmail] = { userId, passwordHash };
    index.usersById[userId] = { email: normalizedEmail };
    await cloudStorage.putEncryptedObject('users-index', index, 'users-index');

    const clientRecord = {
      userId,
      profile: {
        fullName: String(fullName).trim(),
        email: normalizedEmail,
        phone: String(phone || '').trim(),
        preferredZone: RESTAURANT_ZONES.some((z) => z.id === preferredZone) ? preferredZone : 'courtyard',
        dietaryNotes: '',
        discretionMode: Boolean(discretionMode),
        privacyConsent: true,
        loyaltyTier: 'Atelier Member',
        memberSince: todayIsoDate(),
      },
      visits: [],
      messages: [
        {
          id: `msg-${crypto.randomUUID()}`,
          sender: 'concierge',
          topic: 'Welcome to Peaceful Place',
          text: `Welcome, ${String(fullName).trim()}. Your private profile and visit history are protected with AES-256-GCM encryption in our cloud vault. Reach out here anytime for seating, culinary, or privacy requests.`,
          timestamp: new Date().toISOString(),
        },
      ],
    };

    const syncInfo = await cloudStorage.putEncryptedObject(`client-${userId}`, clientRecord, `client-${userId}`);
    return { userId, clientRecord, syncInfo };
  }

  async authenticateUser(email, password) {
    await this.init();
    const normalizedEmail = String(email || '').trim().toLowerCase();
    const index = await cloudStorage.getEncryptedObject('users-index');
    const entry = index.usersByEmail[normalizedEmail];
    if (!entry || !verifyPassword(password, entry.passwordHash)) {
      return null;
    }
    const clientRecord = await cloudStorage.getEncryptedObject(`client-${entry.userId}`);
    return clientRecord;
  }

  async getClientRecord(userId) {
    await this.init();
    if (!userId) return null;
    return cloudStorage.getEncryptedObject(`client-${userId}`);
  }

  async saveClientRecord(userId, record) {
    await this.init();
    return cloudStorage.putEncryptedObject(`client-${userId}`, record, `client-${userId}`);
  }

  async getSanitizedClientView(userId, { revealSensitive = false } = {}) {
    const record = await this.getClientRecord(userId);
    if (!record) return null;
    const vaultMeta = await cloudStorage.getVaultMetadata(`client-${userId}`);
    const visitStats = computeVisitStats(record.visits);
    const p = record.profile;

    return {
      userId: record.userId,
      profile: {
        fullName: p.fullName,
        email: revealSensitive ? p.email : maskEmail(p.email),
        rawEmailHint: maskEmail(p.email),
        phone: revealSensitive ? p.phone : (p.phone ? maskPhone(p.phone) : 'Not added'),
        preferredZone: p.preferredZone,
        dietaryNotes: p.dietaryNotes,
        discretionMode: Boolean(p.discretionMode),
        privacyConsent: Boolean(p.privacyConsent),
        loyaltyTier: p.loyaltyTier,
        memberSince: p.memberSince,
        masked: !revealSensitive,
      },
      visitStats,
      visits: [...record.visits].sort((a, b) =>
        `${b.date} ${b.arrivalTime}`.localeCompare(`${a.date} ${a.arrivalTime}`)
      ),
      messages: record.messages || [],
      cloudVault: vaultMeta,
    };
  }

  async updateProfile(userId, updates) {
    const record = await this.getClientRecord(userId);
    if (!record) return null;

    const p = record.profile;
    if (typeof updates.fullName === 'string' && updates.fullName.trim().length >= 2) {
      p.fullName = updates.fullName.trim().slice(0, 100);
    }
    if (typeof updates.phone === 'string') {
      p.phone = updates.phone.trim().slice(0, 30);
    }
    if (typeof updates.preferredZone === 'string' && RESTAURANT_ZONES.some((z) => z.id === updates.preferredZone)) {
      p.preferredZone = updates.preferredZone;
    }
    if (typeof updates.dietaryNotes === 'string') {
      p.dietaryNotes = updates.dietaryNotes.trim().slice(0, 400);
    }
    if (typeof updates.discretionMode === 'boolean') {
      p.discretionMode = updates.discretionMode;
    }
    if (typeof updates.privacyConsent === 'boolean') {
      p.privacyConsent = updates.privacyConsent;
    }

    const syncInfo = await this.saveClientRecord(userId, record);
    return { record, syncInfo };
  }

  async getSeatAvailability(date, timeSlot) {
    await this.init();
    const targetDate = date || todayIsoDate();
    const targetSlot = TIME_SLOTS.includes(timeSlot) ? timeSlot : '08:00 PM';
    const ledger = await cloudStorage.getEncryptedObject('bookings-ledger');

    const bookedCodes = new Set(
      (ledger?.reservations || [])
        .filter((r) => r.date === targetDate && r.timeSlot === targetSlot && r.status !== 'Cancelled')
        .map((r) => r.tableCode)
    );

    const zones = RESTAURANT_ZONES.map((zone) => {
      const tables = zone.tables.map((tbl) => ({
        ...tbl,
        zoneId: zone.id,
        zoneName: zone.name,
        available: !bookedCodes.has(tbl.code),
      }));
      const availableTables = tables.filter((t) => t.available).length;
      const availableSeats = tables.filter((t) => t.available).reduce((acc, t) => acc + t.seats, 0);
      const totalSeats = tables.reduce((acc, t) => acc + t.seats, 0);
      return {
        id: zone.id,
        name: zone.name,
        tagline: zone.tagline,
        privacyLevel: zone.privacyLevel,
        availableTables,
        totalTables: tables.length,
        availableSeats,
        totalSeats,
        tables,
      };
    });

    const totalAvailableSeats = zones.reduce((acc, z) => acc + z.availableSeats, 0);
    const totalSeats = zones.reduce((acc, z) => acc + z.totalSeats, 0);

    return {
      date: targetDate,
      timeSlot: targetSlot,
      totalAvailableSeats,
      totalSeats,
      zones,
    };
  }

  async createPrebooking(userId, { date, timeSlot, tableCode, partySize, notes = '', discretionMode }) {
    await this.init();
    const record = await this.getClientRecord(userId);
    if (!record) {
      const err = new Error('Authenticated client account not found.');
      err.statusCode = 401;
      throw err;
    }

    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      throw new Error('Invalid booking date format (YYYY-MM-DD required).');
    }
    if (!TIME_SLOTS.includes(timeSlot)) {
      throw new Error('Please choose a valid dining time slot.');
    }

    const table = ALL_TABLES.find((t) => t.code === tableCode);
    if (!table) {
      throw new Error('Selected table does not exist.');
    }

    const guests = Number(partySize);
    if (!Number.isInteger(guests) || guests < 1 || guests > table.seats) {
      throw new Error(`Party size must be between 1 and ${table.seats} guests for ${table.label}.`);
    }

    const ledger = await cloudStorage.getEncryptedObject('bookings-ledger');
    const conflict = ledger.reservations.find(
      (r) => r.date === date && r.timeSlot === timeSlot && r.tableCode === tableCode && r.status !== 'Cancelled'
    );
    if (conflict) {
      const err = new Error(`${table.label} is already reserved for ${date} at ${timeSlot}.`);
      err.statusCode = 409;
      throw err;
    }

    const bookingId = `res-${crypto.randomUUID().slice(0, 8)}`;
    const endTimeMap = {
      '12:30 PM': '02:00 PM',
      '02:00 PM': '03:30 PM',
      '06:30 PM': '08:00 PM',
      '08:00 PM': '09:30 PM',
      '09:30 PM': '11:00 PM',
    };

    const useDiscretion =
      typeof discretionMode === 'boolean' ? discretionMode : Boolean(record.profile.discretionMode);

    ledger.reservations.push({
      id: bookingId,
      userId,
      date,
      timeSlot,
      tableCode,
      zoneId: table.zoneId,
      partySize: guests,
      status: 'Upcoming',
    });
    await cloudStorage.putEncryptedObject('bookings-ledger', ledger, 'bookings-ledger');

    const visitEntry = {
      id: bookingId,
      date,
      arrivalTime: timeSlot,
      departureTime: endTimeMap[timeSlot] || '11:00 PM',
      durationMinutes: 90,
      zoneId: table.zoneId,
      zoneName: table.zoneName,
      tableCode: table.code,
      partySize: guests,
      status: 'Upcoming',
      discretionMode: useDiscretion,
      notes: String(notes || '').trim().slice(0, 300),
      recordedAt: new Date().toISOString(),
    };

    record.visits.push(visitEntry);
    const syncInfo = await this.saveClientRecord(userId, record);

    return { booking: visitEntry, syncInfo };
  }

  async updateVisitStatus(userId, visitId, action) {
    await this.init();
    const record = await this.getClientRecord(userId);
    if (!record) return null;

    const visit = record.visits.find((v) => v.id === visitId);
    if (!visit) {
      const err = new Error('Visit or reservation record not found.');
      err.statusCode = 404;
      throw err;
    }

    if (action === 'checkin') {
      visit.status = 'Completed';
      visit.recordedAt = new Date().toISOString();
    } else if (action === 'cancel') {
      visit.status = 'Cancelled';
    } else {
      throw new Error('Unsupported visit status action.');
    }

    const ledger = await cloudStorage.getEncryptedObject('bookings-ledger');
    const ledgerEntry = ledger.reservations.find((r) => r.id === visitId && r.userId === userId);
    if (ledgerEntry) {
      ledgerEntry.status = visit.status;
      await cloudStorage.putEncryptedObject('bookings-ledger', ledger, 'bookings-ledger');
    }

    const syncInfo = await this.saveClientRecord(userId, record);
    return { visit, syncInfo };
  }

  async addConciergeMessage(userId, { topic, text }) {
    await this.init();
    const cleanText = String(text || '').trim();
    if (!cleanText || cleanText.length > 1000) {
      throw new Error('Message must be between 1 and 1000 characters.');
    }
    const cleanTopic = String(topic || 'General Guest Inquiry').trim().slice(0, 80);

    const clientMsg = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      sender: 'client',
      topic: cleanTopic,
      text: cleanText,
      timestamp: new Date().toISOString(),
    };

    const replyText = buildConciergeAutoReply(cleanTopic, cleanText);
    const conciergeReply = {
      id: `msg-${crypto.randomUUID().slice(0, 8)}`,
      sender: 'concierge',
      topic: cleanTopic,
      text: replyText,
      timestamp: new Date(Date.now() + 250).toISOString(),
    };

    if (!userId) {
      // Guest inquiry before signing in — still store encrypted in public-inquiries cloud vault
      const publicVault = (await cloudStorage.getEncryptedObject('public-inquiries')) || { messages: [] };
      publicVault.messages.push({ ...clientMsg, anonymous: true });
      await cloudStorage.putEncryptedObject('public-inquiries', publicVault, 'public-inquiries');
      return {
        persistedToAccount: false,
        messages: [clientMsg, conciergeReply],
      };
    }

    const record = await this.getClientRecord(userId);
    if (!record) return null;
    record.messages = record.messages || [];
    record.messages.push(clientMsg, conciergeReply);
    const syncInfo = await this.saveClientRecord(userId, record);

    return {
      persistedToAccount: true,
      messages: [clientMsg, conciergeReply],
      syncInfo,
    };
  }

  async clearMessages(userId) {
    const record = await this.getClientRecord(userId);
    if (!record) return null;
    record.messages = [];
    const syncInfo = await this.saveClientRecord(userId, record);
    return { syncInfo };
  }
}

function buildConciergeAutoReply(topic, text) {
  const lower = `${topic} ${text}`.toLowerCase();
  if (lower.includes('private') || lower.includes('privacy') || lower.includes('sanctum') || lower.includes('suite')) {
    return 'Our Maître D’ has received your privacy inquiry. Our Private Sanctum Suites feature carved jali lattices and acoustic isolation, and your reservation can be held under an encrypted Discretion Token without displaying your name publicly.';
  }
  if (lower.includes('allergy') || lower.includes('diet') || lower.includes('vegan') || lower.includes('gluten') || lower.includes('jain')) {
    return 'Thank you for letting our culinary team know. Chef’s kitchen prepares dedicated allergen-isolated workstations for dietary requests, and we have attached your preference note safely in your encrypted guest vault.';
  }
  if (lower.includes('book') || lower.includes('seat') || lower.includes('table') || lower.includes('availab')) {
    return 'You can view real-time seat availability across all four heritage-modern zones anytime by opening the ☰ menu in the top-right corner and selecting Prebooking.';
  }
  return 'Thank you for reaching out to Peaceful Place. Our floor concierge has logged your note safely in our encrypted cloud vault and will have everything prepared for your arrival.';
}

export const dataStore = new DataStore();

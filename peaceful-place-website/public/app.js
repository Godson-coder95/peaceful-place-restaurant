const state = {
  zones: [],
  timeSlots: [],
  client: null,
  revealSensitive: false,
  selectedDate: new Date().toISOString().slice(0, 10),
  selectedSlot: '08:00 PM',
  availability: null,
  selectedTable: null,
  activePanel: null,
};

const els = {
  menuToggleBtn: document.getElementById('menuToggleBtn'),
  closeDrawerBtn: document.getElementById('closeDrawerBtn'),
  drawerBackdrop: document.getElementById('drawerBackdrop'),
  navDrawer: document.getElementById('navDrawer'),
  drawerGreeting: document.getElementById('drawerGreeting'),
  drawerSubStatus: document.getElementById('drawerSubStatus'),
  drawerAvailBadge: document.getElementById('drawerAvailBadge'),
  drawerVisitsBadge: document.getElementById('drawerVisitsBadge'),
  drawerSignOutBtn: document.getElementById('drawerSignOutBtn'),
  signOutSubtext: document.getElementById('signOutSubtext'),
  drawerCloudState: document.getElementById('drawerCloudState'),

  zonesGrid: document.getElementById('zonesGrid'),
  liveClockMetric: document.getElementById('liveClockMetric'),
  liveSeatsMetric: document.getElementById('liveSeatsMetric'),

  quickTopicButtons: document.getElementById('quickTopicButtons'),
  chatMessages: document.getElementById('chatMessages'),
  chatAuthHint: document.getElementById('chatAuthHint'),
  clearChatBtn: document.getElementById('clearChatBtn'),
  conciergeForm: document.getElementById('conciergeForm'),
  chatTopicInput: document.getElementById('chatTopicInput'),
  chatTextInput: document.getElementById('chatTextInput'),

  workspaceModal: document.getElementById('workspaceModal'),
  closeWorkspaceBtn: document.getElementById('closeWorkspaceBtn'),
  wsTabs: Array.from(document.querySelectorAll('.ws-tab')),
  wsPanels: Array.from(document.querySelectorAll('.ws-panel')),

  bookingDateInput: document.getElementById('bookingDateInput'),
  timeSlotsContainer: document.getElementById('timeSlotsContainer'),
  availabilityGrid: document.getElementById('availabilityGrid'),
  availSummaryPill: document.getElementById('availSummaryPill'),
  bookingForm: document.getElementById('bookingForm'),
  selectedTableLabel: document.getElementById('selectedTableLabel'),
  selectedTableMeta: document.getElementById('selectedTableMeta'),
  bookingPartySize: document.getElementById('bookingPartySize'),
  bookingNotes: document.getElementById('bookingNotes'),
  bookingDiscretion: document.getElementById('bookingDiscretion'),
  confirmBookingBtn: document.getElementById('confirmBookingBtn'),
  bookingAuthNotice: document.getElementById('bookingAuthNotice'),

  accountSignedOutView: document.getElementById('accountSignedOutView'),
  accountSignedInView: document.getElementById('accountSignedInView'),
  demoLoginBtn: document.getElementById('demoLoginBtn'),
  loginForm: document.getElementById('loginForm'),
  loginEmail: document.getElementById('loginEmail'),
  loginPassword: document.getElementById('loginPassword'),
  registerForm: document.getElementById('registerForm'),
  regName: document.getElementById('regName'),
  regEmail: document.getElementById('regEmail'),
  regPhone: document.getElementById('regPhone'),
  regPassword: document.getElementById('regPassword'),
  regDiscretion: document.getElementById('regDiscretion'),
  acctWelcomeName: document.getElementById('acctWelcomeName'),
  acctTierLine: document.getElementById('acctTierLine'),
  vaultTelemetryGrid: document.getElementById('vaultTelemetryGrid'),
  exportDataBtn: document.getElementById('exportDataBtn'),
  acctSignOutBtn: document.getElementById('acctSignOutBtn'),

  profileAuthGate: document.getElementById('profileAuthGate'),
  profileContent: document.getElementById('profileContent'),
  toggleRevealBtn: document.getElementById('toggleRevealBtn'),
  profileForm: document.getElementById('profileForm'),
  profFullName: document.getElementById('profFullName'),
  profEmail: document.getElementById('profEmail'),
  profPhone: document.getElementById('profPhone'),
  profZone: document.getElementById('profZone'),
  profDietary: document.getElementById('profDietary'),
  profDiscretion: document.getElementById('profDiscretion'),
  profConsent: document.getElementById('profConsent'),
  profMemberMeta: document.getElementById('profMemberMeta'),

  historyAuthGate: document.getElementById('historyAuthGate'),
  historyContent: document.getElementById('historyContent'),
  visitStatsRow: document.getElementById('visitStatsRow'),
  visitHistoryList: document.getElementById('visitHistoryList'),

  toastBanner: document.getElementById('toastBanner'),
};

let toastTimer = null;
function showToast(message) {
  els.toastBanner.textContent = message;
  els.toastBanner.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toastBanner.classList.add('hidden');
  }, 3600);
}

async function apiFetch(url, options = {}) {
  const res = await fetch(url, {
    credentials: 'same-origin',
    headers: {
      'Content-Type': 'application/json',
      ...(options.headers || {}),
    },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `Request failed (${res.status})`);
  }
  return data;
}

function el(tag, className, textContent) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (textContent !== undefined && textContent !== null) node.textContent = String(textContent);
  return node;
}

/* Drawer Open / Close */
function openDrawer() {
  els.navDrawer.classList.add('open');
  els.navDrawer.setAttribute('aria-hidden', 'false');
  els.drawerBackdrop.classList.remove('hidden');
  els.menuToggleBtn.setAttribute('aria-expanded', 'true');
}

function closeDrawer() {
  els.navDrawer.classList.remove('open');
  els.navDrawer.setAttribute('aria-hidden', 'true');
  els.drawerBackdrop.classList.add('hidden');
  els.menuToggleBtn.setAttribute('aria-expanded', 'false');
}

function openWorkspacePanel(panelName) {
  closeDrawer();
  state.activePanel = panelName;
  els.workspaceModal.classList.remove('hidden');

  els.wsTabs.forEach((tab) => {
    const active = tab.dataset.panelTab === panelName;
    tab.classList.toggle('active', active);
    tab.setAttribute('aria-selected', active ? 'true' : 'false');
  });

  els.wsPanels.forEach((panel) => {
    panel.classList.toggle('hidden', panel.id !== `panel-${panelName}`);
  });

  if (panelName === 'prebooking') {
    refreshAvailability();
  } else if (panelName === 'profile') {
    renderProfilePanel();
  } else if (panelName === 'history') {
    renderHistoryPanel();
  } else if (panelName === 'account') {
    renderAccountPanel();
  }
}

function closeWorkspaceModal() {
  els.workspaceModal.classList.add('hidden');
  state.activePanel = null;
}

/* Render Restaurant Infrastructure */
function renderInfrastructure() {
  if (state.availability && els.liveSeatsMetric) {
    els.liveSeatsMetric.textContent = '';
    els.liveSeatsMetric.appendChild(el('span', 'live-dot'));
    els.liveSeatsMetric.appendChild(
      document.createTextNode(
        `${state.availability.totalAvailableSeats} / ${state.availability.totalSeats} Seats Open (${state.selectedSlot})`
      )
    );
  }
  els.zonesGrid.textContent = '';
  for (const zone of state.zones) {
    const availZone = state.availability?.zones?.find((z) => z.id === zone.id);
    const totalSeats = zone.tables.reduce((acc, t) => acc + t.seats, 0);
    const openSeats = availZone ? availZone.availableSeats : totalSeats;

    const card = el('article', 'zone-card reveal-3d');
    const sheen = el('div', 'card-sheen');
    sheen.setAttribute('aria-hidden', 'true');

    const imgWrap = el('div', 'zone-img-wrap');
    const img = document.createElement('img');
    img.src = zone.image;
    img.alt = `${zone.name} blending traditional and modernised dining architecture`;
    img.loading = 'lazy';
    imgWrap.appendChild(img);
    imgWrap.appendChild(el('span', 'zone-priv-tag', zone.privacyLevel));

    const body = el('div', 'zone-body');
    body.appendChild(el('h3', '', zone.name));
    body.appendChild(el('p', 'zone-tagline', zone.tagline));

    const blend = el('div', 'zone-blend');
    const tradRow = el('div', 'trad-label');
    tradRow.appendChild(el('strong', '', 'Traditional: '));
    tradRow.appendChild(document.createTextNode(zone.traditionalElements));

    const modRow = el('div', 'modern-label');
    modRow.appendChild(el('strong', '', 'Modernised: '));
    modRow.appendChild(document.createTextNode(zone.modernElements));

    blend.append(tradRow, modRow);

    const footer = el('div', 'zone-card-footer');
    footer.appendChild(el('span', '', `${openSeats} / ${totalSeats} seats open (${state.selectedSlot})`));

    const bookBtn = el('button', 'btn btn-outline btn-sm', 'Check Seats');
    bookBtn.type = 'button';
    bookBtn.addEventListener('click', () => openWorkspacePanel('prebooking'));
    footer.appendChild(bookBtn);

    body.append(blend, footer);
    card.append(sheen, imgWrap, body);
    attach3DTilt(card);
    els.zonesGrid.appendChild(card);
  }
  observeRevealTargets();
}

/* Prebooking & Seat Availability */
function renderTimeSlots() {
  els.timeSlotsContainer.textContent = '';
  for (const slot of state.timeSlots) {
    const btn = el('button', `slot-btn${slot === state.selectedSlot ? ' active' : ''}`, slot);
    btn.type = 'button';
    btn.addEventListener('click', () => {
      state.selectedSlot = slot;
      state.selectedTable = null;
      renderTimeSlots();
      refreshAvailability();
    });
    els.timeSlotsContainer.appendChild(btn);
  }
}

function renderAvailability() {
  const avail = state.availability;
  if (!avail) return;

  els.availSummaryPill.textContent = `${avail.totalAvailableSeats} of ${avail.totalSeats} seats open · ${avail.date} · ${avail.timeSlot}`;
  els.drawerAvailBadge.textContent = `${avail.totalAvailableSeats} seats`;

  els.availabilityGrid.textContent = '';
  for (const zone of avail.zones) {
    const box = el('div', 'avail-zone-box');
    const head = el('div', 'avail-zone-head');
    head.appendChild(el('strong', '', zone.name));
    head.appendChild(el('span', '', `${zone.availableSeats}/${zone.totalSeats} seats`));

    const chips = el('div', 'table-chips');
    for (const tbl of zone.tables) {
      const isSelected = state.selectedTable?.code === tbl.code;
      const btn = el(
        'button',
        `table-btn${!tbl.available ? ' reserved' : ''}${isSelected ? ' selected' : ''}`
      );
      btn.type = 'button';
      btn.disabled = !tbl.available;

      const left = el('div');
      left.appendChild(el('strong', '', tbl.label));
      left.appendChild(el('small', '', `${tbl.seats} seats · ${tbl.feature}`));

      const badge = el(
        'span',
        'seat-badge',
        tbl.available ? (isSelected ? 'Selected' : 'Available') : 'Reserved'
      );

      btn.append(left, badge);
      if (tbl.available) {
        btn.addEventListener('click', () => selectTableForBooking(tbl));
      }
      chips.appendChild(btn);
    }

    box.append(head, chips);
    els.availabilityGrid.appendChild(box);
  }

  updateBookingSelectionUI();
}

function selectTableForBooking(tbl) {
  state.selectedTable = tbl;
  renderAvailability();
}

function updateBookingSelectionUI() {
  const tbl = state.selectedTable;
  if (!tbl) {
    els.selectedTableLabel.textContent = 'Select an available table above to prebook';
    els.selectedTableMeta.textContent = 'Reservations are confirmed immediately and kept strictly private.';
    els.confirmBookingBtn.disabled = true;
    els.bookingAuthNotice.classList.toggle('hidden', Boolean(state.client));
    return;
  }

  els.selectedTableLabel.textContent = `Selected: ${tbl.label} (${tbl.zoneName})`;
  els.selectedTableMeta.textContent = `${state.selectedDate} at ${state.selectedSlot} · Up to ${tbl.seats} seats · ${tbl.feature}`;

  const currentVal = Number(els.bookingPartySize.value || 2);
  els.bookingPartySize.textContent = '';
  for (let i = 1; i <= tbl.seats; i += 1) {
    const opt = el('option', '', `${i} ${i === 1 ? 'Guest' : 'Guests'}`);
    opt.value = String(i);
    if (i === Math.min(currentVal, tbl.seats)) opt.selected = true;
    els.bookingPartySize.appendChild(opt);
  }

  els.confirmBookingBtn.disabled = false;
  els.bookingAuthNotice.classList.toggle('hidden', Boolean(state.client));
}

async function refreshAvailability() {
  const query = new URLSearchParams({
    date: state.selectedDate,
    timeSlot: state.selectedSlot,
  });
  state.availability = await apiFetch(`/api/availability?${query.toString()}`);
  if (state.selectedTable) {
    const allTables = state.availability.zones.flatMap((z) => z.tables);
    const matched = allTables.find((t) => t.code === state.selectedTable.code && t.available);
    state.selectedTable = matched || null;
  }
  renderAvailability();
  renderInfrastructure();
}

/* Client State Sync Across Drawer, Account, Profile, History, Concierge */
function syncClientUI() {
  const c = state.client;
  if (!c) {
    els.drawerGreeting.textContent = 'Welcome, Guest';
    els.drawerSubStatus.textContent = 'Sign in or explore live seat availability';
    els.drawerVisitsBadge.classList.add('hidden');
    els.signOutSubtext.textContent = 'No active session';
    els.drawerCloudState.textContent = 'Active & Tracker-Free';
    els.chatAuthHint.textContent = 'Private direct line · Sign in to save in your history';
    els.clearChatBtn.classList.add('hidden');
  } else {
    els.drawerGreeting.textContent = c.profile.fullName;
    els.drawerSubStatus.textContent = `${c.profile.loyaltyTier} · ${c.visitStats.totalVisits} visits logged`;
    els.drawerVisitsBadge.textContent = `${c.visitStats.totalVisits} visits`;
    els.drawerVisitsBadge.classList.remove('hidden');
    els.signOutSubtext.textContent = `Signed in as ${c.profile.rawEmailHint}`;
    els.drawerCloudState.textContent = 'Private Session Active';
    els.chatAuthHint.textContent = `Private concierge thread for ${c.profile.fullName}`;
    els.clearChatBtn.classList.remove('hidden');
  }

  renderChatMessages();
  renderAccountPanel();
  renderProfilePanel();
  renderHistoryPanel();
  updateBookingSelectionUI();
}

function renderAccountPanel() {
  const c = state.client;
  els.accountSignedOutView.classList.toggle('hidden', Boolean(c));
  els.accountSignedInView.classList.toggle('hidden', !c);
  if (!c) return;

  els.acctWelcomeName.textContent = c.profile.fullName;
  els.acctTierLine.textContent = `${c.profile.loyaltyTier} · Member since ${c.profile.memberSince} · ${c.visitStats.totalVisits} completed visits`;

  const s = c.visitStats || {};
  const zoneLabelMap = {
    courtyard: 'The Heritage Courtyard',
    pavilion: 'The Glass Pavilion (Atelier)',
    sanctum: 'Private Sanctum Suites',
    veranda: 'Brass & Stone Veranda',
  };
  const summaryCards = [
    { label: 'Membership Tier', value: c.profile.loyaltyTier || 'Atelier Member' },
    { label: 'Member Since', value: c.profile.memberSince || 'Today' },
    { label: 'Completed Visits', value: `${s.totalVisits || 0} Visits` },
    { label: 'Upcoming Bookings', value: `${s.upcomingBookings || 0} Active` },
    { label: 'Preferred Wing', value: zoneLabelMap[c.profile.preferredZone] || 'The Heritage Courtyard' },
    { label: 'Discretion Mode', value: c.profile.discretionMode ? 'Enabled (Private)' : 'Standard' },
  ];

  els.vaultTelemetryGrid.textContent = '';
  for (const item of summaryCards) {
    const card = el('div', 'tel-card');
    card.appendChild(el('span', '', item.label));
    card.appendChild(el('strong', '', item.value));
    els.vaultTelemetryGrid.appendChild(card);
  }
}

function renderProfilePanel() {
  const c = state.client;
  els.profileAuthGate.classList.toggle('hidden', Boolean(c));
  els.profileContent.classList.toggle('hidden', !c);
  if (!c) return;

  const p = c.profile;
  els.profFullName.value = p.fullName || '';
  els.profEmail.value = p.email || '';
  els.profPhone.value = p.masked ? '' : (p.phone || '');
  els.profPhone.placeholder = p.masked ? `Masked (${p.phone}) — click Reveal to edit` : '+91 ...';
  els.profZone.value = p.preferredZone || 'courtyard';
  els.profDietary.value = p.dietaryNotes || '';
  els.profDiscretion.checked = Boolean(p.discretionMode);
  els.profConsent.checked = Boolean(p.privacyConsent);
  els.profMemberMeta.textContent = `${p.loyaltyTier} · ${c.visitStats.totalVisits} Visits`;
  els.toggleRevealBtn.textContent = p.masked ? '👁️ Reveal Masked Contact' : '🙈 Mask Contact Details';
}

function renderHistoryPanel() {
  const c = state.client;
  els.historyAuthGate.classList.toggle('hidden', Boolean(c));
  els.historyContent.classList.toggle('hidden', !c);
  if (!c) return;

  const s = c.visitStats;
  const cards = [
    { label: 'Total Visits (How Many Times)', value: String(s.totalVisits) },
    { label: 'Last Visited (When)', value: s.lastVisitDate || 'No completed visits yet' },
    { label: 'Last Visit Timing', value: s.lastVisitTiming || '—' },
    { label: 'Favorite Wing · Hours Dined', value: `${s.favoriteZone} (${s.totalHoursDined}h)` },
  ];

  els.visitStatsRow.textContent = '';
  for (const card of cards) {
    const box = el('div', 'stat-card');
    box.appendChild(el('span', '', card.label));
    box.appendChild(el('strong', '', card.value));
    els.visitStatsRow.appendChild(box);
  }

  els.visitHistoryList.textContent = '';
  if (!c.visits.length) {
    els.visitHistoryList.appendChild(
      el('p', 'panel-sub', 'No visits or prebookings yet. Reserve your first table in Prebooking!')
    );
    return;
  }

  for (const v of c.visits) {
    const row = el('div', 'history-item');
    const main = el('div', 'history-main');
    main.appendChild(
      el('strong', '', `${v.date} · ${v.arrivalTime} – ${v.departureTime} (${v.durationMinutes} min)`)
    );
    main.appendChild(
      el(
        'div',
        'history-meta',
        `${v.zoneName} · Table ${v.tableCode} · ${v.partySize} Guests${v.discretionMode ? ' · Discretion Token' : ''}`
      )
    );
    if (v.notes) {
      main.appendChild(el('div', 'history-meta', `Note: ${v.notes}`));
    }

    const actions = el('div', 'history-actions');
    actions.appendChild(el('span', `status-badge status-${v.status}`, v.status));

    if (v.status === 'Upcoming') {
      const checkInBtn = el('button', 'btn btn-outline btn-sm', 'Mark Visited');
      checkInBtn.type = 'button';
      checkInBtn.addEventListener('click', async () => {
        try {
          const data = await apiFetch(`/api/visits/${encodeURIComponent(v.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ action: 'checkin' }),
          });
          state.client = data.client;
          syncClientUI();
          showToast('Visit marked as completed in your history.');
        } catch (err) {
          showToast(err.message);
        }
      });

      const cancelBtn = el('button', 'btn btn-danger-outline btn-sm', 'Cancel');
      cancelBtn.type = 'button';
      cancelBtn.addEventListener('click', async () => {
        try {
          const data = await apiFetch(`/api/visits/${encodeURIComponent(v.id)}`, {
            method: 'PATCH',
            body: JSON.stringify({ action: 'cancel' }),
          });
          state.client = data.client;
          await refreshAvailability();
          syncClientUI();
          showToast('Reservation cancelled and seat released.');
        } catch (err) {
          showToast(err.message);
        }
      });

      actions.append(checkInBtn, cancelBtn);
    }

    row.append(main, actions);
    els.visitHistoryList.appendChild(row);
  }
}

function renderChatMessages() {
  const messages = state.client?.messages;
  if (!messages || !messages.length) return;

  els.chatMessages.textContent = '';
  for (const m of messages) {
    const bubble = el('div', `msg ${m.sender === 'client' ? 'msg-client' : 'msg-concierge'}`);
    const timeStr = m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    bubble.appendChild(
      el('div', 'msg-meta', `${m.sender === 'client' ? 'You' : 'Concierge'} · ${m.topic} · ${timeStr}`)
    );
    bubble.appendChild(el('p', '', m.text));
    els.chatMessages.appendChild(bubble);
  }
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

function appendLocalMessages(msgs) {
  for (const m of msgs) {
    const bubble = el('div', `msg ${m.sender === 'client' ? 'msg-client' : 'msg-concierge'}`);
    const timeStr = m.timestamp ? new Date(m.timestamp).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : '';
    bubble.appendChild(
      el('div', 'msg-meta', `${m.sender === 'client' ? 'You' : 'Concierge'} · ${m.topic} · ${timeStr}`)
    );
    bubble.appendChild(el('p', '', m.text));
    els.chatMessages.appendChild(bubble);
  }
  els.chatMessages.scrollTop = els.chatMessages.scrollHeight;
}

/* Event Bindings */
function bindEvents() {
  els.menuToggleBtn.addEventListener('click', openDrawer);
  els.closeDrawerBtn.addEventListener('click', closeDrawer);
  els.drawerBackdrop.addEventListener('click', closeDrawer);
  els.closeWorkspaceBtn.addEventListener('click', closeWorkspaceModal);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeDrawer();
      closeWorkspaceModal();
    }
  });

  document.addEventListener('click', (e) => {
    const openTrigger = e.target.closest('[data-open-panel]');
    if (openTrigger) {
      openWorkspacePanel(openTrigger.dataset.openPanel);
      return;
    }
    const tabTrigger = e.target.closest('[data-panel-tab]');
    if (tabTrigger) {
      openWorkspacePanel(tabTrigger.dataset.panelTab);
    }
  });

  els.bookingDateInput.value = state.selectedDate;
  els.bookingDateInput.addEventListener('change', () => {
    state.selectedDate = els.bookingDateInput.value || new Date().toISOString().slice(0, 10);
    state.selectedTable = null;
    refreshAvailability();
  });

  els.bookingForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    if (!state.client) {
      showToast('Please sign in first to confirm your reservation.');
      openWorkspacePanel('account');
      return;
    }
    if (!state.selectedTable) {
      showToast('Please select an available table first.');
      return;
    }
    try {
      const data = await apiFetch('/api/bookings', {
        method: 'POST',
        body: JSON.stringify({
          date: state.selectedDate,
          timeSlot: state.selectedSlot,
          tableCode: state.selectedTable.code,
          partySize: Number(els.bookingPartySize.value),
          notes: els.bookingNotes.value,
          discretionMode: els.bookingDiscretion.checked,
        }),
      });
      state.client = data.client;
      state.availability = data.availability;
      state.selectedTable = null;
      els.bookingNotes.value = '';
      renderAvailability();
      renderInfrastructure();
      syncClientUI();
      showToast(`Confirmed ${data.booking.tableCode} on ${data.booking.date} (${data.booking.arrivalTime}).`);
    } catch (err) {
      showToast(err.message);
    }
  });

  els.demoLoginBtn.addEventListener('click', async () => {
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: 'aria.mehta@aangan-guest.com',
          password: 'SanctumGuest#2026',
        }),
      });
      state.client = data.client;
      state.revealSensitive = false;
      syncClientUI();
      showToast('Signed in as Demo Guest Aria Mehta (4 visits).');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.loginForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await apiFetch('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({
          email: els.loginEmail.value,
          password: els.loginPassword.value,
        }),
      });
      state.client = data.client;
      state.revealSensitive = false;
      els.loginPassword.value = '';
      syncClientUI();
      showToast(`Welcome back, ${data.client.profile.fullName}.`);
    } catch (err) {
      showToast(err.message);
    }
  });

  els.registerForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const data = await apiFetch('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify({
          fullName: els.regName.value,
          email: els.regEmail.value,
          phone: els.regPhone.value,
          password: els.regPassword.value,
          discretionMode: els.regDiscretion.checked,
        }),
      });
      state.client = data.client;
      state.revealSensitive = false;
      els.registerForm.reset();
      syncClientUI();
      showToast('Private account created successfully.');
    } catch (err) {
      showToast(err.message);
    }
  });

  async function handleSignOut() {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST', body: '{}' });
      state.client = null;
      state.revealSensitive = false;
      closeDrawer();
      syncClientUI();
      showToast('Signed out securely. Session cleared.');
    } catch (err) {
      showToast(err.message);
    }
  }

  els.drawerSignOutBtn.addEventListener('click', handleSignOut);
  els.acctSignOutBtn.addEventListener('click', handleSignOut);

  els.toggleRevealBtn.addEventListener('click', async () => {
    try {
      state.revealSensitive = !state.revealSensitive;
      const data = await apiFetch(`/api/profile?reveal=${state.revealSensitive ? '1' : '0'}`);
      state.client = data.client;
      renderProfilePanel();
    } catch (err) {
      showToast(err.message);
    }
  });

  els.profileForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    try {
      const payload = {
        fullName: els.profFullName.value,
        preferredZone: els.profZone.value,
        dietaryNotes: els.profDietary.value,
        discretionMode: els.profDiscretion.checked,
        privacyConsent: els.profConsent.checked,
        reveal: state.revealSensitive,
      };
      if (els.profPhone.value.trim()) {
        payload.phone = els.profPhone.value.trim();
      }
      const data = await apiFetch('/api/profile', {
        method: 'PATCH',
        body: JSON.stringify(payload),
      });
      state.client = data.client;
      syncClientUI();
      showToast('Customer profile updated.');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.exportDataBtn.addEventListener('click', async () => {
    try {
      const exported = await apiFetch('/api/account/export');
      const blob = new Blob([JSON.stringify(exported, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `peaceful-place-export-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      showToast('Personal account data exported.');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.quickTopicButtons.addEventListener('click', (e) => {
    const chip = e.target.closest('.topic-chip');
    if (!chip) return;
    els.chatTopicInput.value = chip.dataset.topic || 'Guest Inquiry';
    els.chatTextInput.value = chip.dataset.preset || '';
    els.chatTextInput.focus();
  });

  els.conciergeForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const text = els.chatTextInput.value.trim();
    if (!text) return;
    try {
      const data = await apiFetch('/api/concierge/messages', {
        method: 'POST',
        body: JSON.stringify({
          topic: els.chatTopicInput.value.trim() || 'General Guest Inquiry',
          text,
        }),
      });
      els.chatTextInput.value = '';
      if (data.client) {
        state.client = data.client;
        syncClientUI();
      } else {
        appendLocalMessages(data.messages || []);
      }
      showToast('Message delivered to concierge.');
    } catch (err) {
      showToast(err.message);
    }
  });

  els.clearChatBtn.addEventListener('click', async () => {
    if (!state.client) return;
    try {
      const data = await apiFetch('/api/concierge/messages', { method: 'DELETE' });
      state.client = data.client;
      els.chatMessages.textContent = '';
      appendLocalMessages([
        {
          sender: 'concierge',
          topic: 'Privacy Cleared',
          text: 'Your message thread has been cleared.',
          timestamp: new Date().toISOString(),
        },
      ]);
      showToast('Concierge thread cleared for privacy.');
    } catch (err) {
      showToast(err.message);
    }
  });
}

const prefersReducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
let revealObserver = null;

function observeRevealTargets() {
  const targets = document.querySelectorAll('.reveal-3d:not(.is-visible)');
  if (!targets.length) return;
  if (prefersReducedMotion || typeof IntersectionObserver === 'undefined') {
    targets.forEach((node) => node.classList.add('is-visible'));
    return;
  }
  if (!revealObserver) {
    revealObserver = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            entry.target.classList.add('is-visible');
            revealObserver.unobserve(entry.target);
          }
        }
      },
      { threshold: 0.12, rootMargin: '0px 0px -30px 0px' }
    );
  }
  targets.forEach((node) => revealObserver.observe(node));
}

/* Realistic 3D Card Depth Tilt & Specular Sheen */
function attach3DTilt(card) {
  if (prefersReducedMotion) return;
  let targetRx = 0;
  let targetRy = 0;
  let currentRx = 0;
  let currentRy = 0;
  let rafId = null;

  function step() {
    currentRx += (targetRx - currentRx) * 0.14;
    currentRy += (targetRy - currentRy) * 0.14;
    card.style.setProperty('--rx', `${currentRx.toFixed(2)}deg`);
    card.style.setProperty('--ry', `${currentRy.toFixed(2)}deg`);

    if (Math.abs(targetRx - currentRx) > 0.03 || Math.abs(targetRy - currentRy) > 0.03) {
      rafId = requestAnimationFrame(step);
    } else {
      rafId = null;
    }
  }

  card.addEventListener('pointermove', (e) => {
    if (e.pointerType === 'touch') return;
    const rect = card.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    targetRx = (0.5 - py) * 9;
    targetRy = (px - 0.5) * 11;
    card.style.setProperty('--mx', `${(px * 100).toFixed(1)}%`);
    card.style.setProperty('--my', `${(py * 100).toFixed(1)}%`);
    card.style.setProperty('--lift', '-4px');
    card.classList.add('is-tilting');
    if (!rafId) rafId = requestAnimationFrame(step);
  });

  card.addEventListener('pointerleave', () => {
    targetRx = 0;
    targetRy = 0;
    card.style.setProperty('--lift', '0px');
    card.classList.remove('is-tilting');
    if (!rafId) rafId = requestAnimationFrame(step);
  });
}

/* 3D Hero Ambient Depth Particles & Subtle Pointer Parallax */
function initHeroAmbientDepth() {
  if (prefersReducedMotion) return;
  const heroCard = document.getElementById('heroCard');
  const heroSection = document.querySelector('.hero-section');
  const canvas = document.getElementById('heroDepthCanvas');

  if (heroSection && heroCard) {
    heroSection.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const rect = heroSection.getBoundingClientRect();
      const nx = (e.clientX - rect.left) / rect.width - 0.5;
      const ny = (e.clientY - rect.top) / rect.height - 0.5;
      heroCard.style.transform = `perspective(1400px) rotateX(${(-ny * 3.2).toFixed(2)}deg) rotateY(${(nx * 4.2).toFixed(2)}deg) translate3d(${(nx * 8).toFixed(1)}px, ${(ny * 6).toFixed(1)}px, 0)`;
    });
    heroSection.addEventListener('pointerleave', () => {
      heroCard.style.transform = 'perspective(1400px) rotateX(0deg) rotateY(0deg) translate3d(0, 0, 0)';
    });
  }

  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  let width = 0;
  let height = 0;
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const motes = Array.from({ length: 34 }, () => ({
    x: Math.random(),
    y: Math.random(),
    z: 0.2 + Math.random() * 0.8, // 3D depth plane
    vx: (Math.random() - 0.5) * 0.00018,
    vy: -0.00012 - Math.random() * 0.00022,
    phase: Math.random() * Math.PI * 2,
  }));

  function resize() {
    const rect = canvas.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    canvas.width = Math.max(1, Math.floor(width * dpr));
    canvas.height = Math.max(1, Math.floor(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);

  function renderParticles(time) {
    if (!document.hidden && width > 0 && height > 0) {
      ctx.clearRect(0, 0, width, height);
      for (const m of motes) {
        m.x += m.vx * (0.6 + m.z);
        m.y += m.vy * (0.6 + m.z);
        if (m.y < -0.05) { m.y = 1.05; m.x = Math.random(); }
        if (m.x < -0.05) m.x = 1.05;
        if (m.x > 1.05) m.x = -0.05;

        const px = m.x * width;
        const py = m.y * height;
        const radius = (1.1 + m.z * 2.4);
        const pulse = 0.55 + 0.45 * Math.sin(time * 0.0014 + m.phase);
        const alpha = (0.09 + m.z * 0.16) * pulse;

        const grad = ctx.createRadialGradient(px, py, 0, px, py, radius * 3.2);
        grad.addColorStop(0, `rgba(242, 209, 143, ${alpha.toFixed(3)})`);
        grad.addColorStop(1, 'rgba(242, 209, 143, 0)');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(px, py, radius * 3.2, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    requestAnimationFrame(renderParticles);
  }
  requestAnimationFrame(renderParticles);
}

/* Interactive 3D Architectural Floor Plan */
function initBlueprint3D() {
  const stage = document.getElementById('blueprint3DStage');
  const svg = document.getElementById('floorSvg3D');
  const hint = document.getElementById('blueprintHoverHint');
  if (!stage || !svg) return;

  if (!prefersReducedMotion) {
    stage.addEventListener('pointermove', (e) => {
      if (e.pointerType === 'touch') return;
      const rect = stage.getBoundingClientRect();
      const px = (e.clientX - rect.left) / rect.width - 0.5;
      const py = (e.clientY - rect.top) / rect.height - 0.5;
      svg.style.setProperty('--bprx', `${(9 - py * 12).toFixed(2)}deg`);
      svg.style.setProperty('--bpry', `${(px * 14).toFixed(2)}deg`);
    });
    stage.addEventListener('pointerleave', () => {
      svg.style.setProperty('--bprx', '11deg');
      svg.style.setProperty('--bpry', '-5deg');
    });
  }

  const wings = svg.querySelectorAll('.svg-wing');
  wings.forEach((wing) => {
    const zoneId = wing.dataset.zoneId;
    const inspect = () => {
      wings.forEach((w) => w.classList.remove('active'));
      wing.classList.add('active');
      const zone = state.zones.find((z) => z.id === zoneId);
      const availZone = state.availability?.zones?.find((z) => z.id === zoneId);
      if (hint && zone) {
        const seats = availZone ? `${availZone.availableSeats} of ${availZone.totalSeats} seats open (${state.selectedSlot})` : zone.privacyLevel;
        hint.textContent = `${zone.name} · ${seats} — Click to reserve a table.`;
      }
    };
    const open = () => openWorkspacePanel('prebooking');
    wing.addEventListener('mouseenter', inspect);
    wing.addEventListener('focus', inspect);
    wing.addEventListener('click', open);
    wing.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

function updateLiveClock() {
  if (!els.liveClockMetric) return;
  const now = new Date();
  els.liveClockMetric.textContent = now.toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
  });
}

async function init() {
  bindEvents();
  observeRevealTargets();
  initHeroAmbientDepth();
  initBlueprint3D();
  updateLiveClock();
  setInterval(updateLiveClock, 1000);
  try {
    const [infra, session, avail] = await Promise.all([
      apiFetch('/api/infrastructure'),
      apiFetch('/api/auth/session'),
      apiFetch(`/api/availability?date=${encodeURIComponent(state.selectedDate)}&timeSlot=${encodeURIComponent(state.selectedSlot)}`),
    ]);

    state.zones = infra.zones || [];
    state.timeSlots = infra.timeSlots || [];
    state.client = session.client || null;
    state.availability = avail;

    renderTimeSlots();
    renderAvailability();
    renderInfrastructure();
    syncClientUI();

    setInterval(() => {
      if (!document.hidden) {
        refreshAvailability().catch(() => {});
      }
    }, 10_000);
  } catch (err) {
    showToast(`Initialization error: ${err.message}`);
  }
}

init();

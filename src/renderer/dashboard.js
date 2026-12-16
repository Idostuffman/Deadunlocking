const api = window.deadlockAchievements;

let sfxCtx = null;
let lastTypeTickMs = 0;

function getSfxContext() {
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return null;
    if (!sfxCtx || sfxCtx.state === 'closed') {
      sfxCtx = new AudioCtx();
    }
    if (sfxCtx.state === 'suspended') {
      sfxCtx.resume().catch(() => {});
    }
    return sfxCtx;
  } catch {
    return null;
  }
}

function getSfxVolume() {
  if (currentState?.settings && currentState.settings.soundEnabled === false) return 0;
  const vol = typeof currentState?.settings?.soundVolume === 'number' ? currentState.settings.soundVolume : 0.8;
  return Math.max(0, Math.min(1, vol));
}

function playMechanicalClick(pitch = 1900, duration = 0.022, level = 0.25) {
  const vol = getSfxVolume();
  if (vol <= 0) return;
  const ctx = getSfxContext();
  if (!ctx) return;

  try {
    const now = ctx.currentTime;
    const sampleCount = Math.max(64, Math.floor(ctx.sampleRate * duration));
    const buffer = ctx.createBuffer(1, sampleCount, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < sampleCount; i++) {
      data[i] = (Math.random() * 2 - 1) * Math.exp((-i / sampleCount) * 6);
    }

    const noise = ctx.createBufferSource();
    noise.buffer = buffer;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(pitch, now);
    filter.Q.setValueAtTime(2.2, now);

    const gain = ctx.createGain();
    gain.gain.setValueAtTime(Math.max(0.001, level * vol), now);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + duration);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(ctx.destination);
    noise.start(now);

    const thump = ctx.createOscillator();
    const thumpGain = ctx.createGain();
    thump.type = 'triangle';
    thump.frequency.setValueAtTime(135, now);
    thump.frequency.exponentialRampToValueAtTime(55, now + 0.018);
    thumpGain.gain.setValueAtTime(Math.max(0.001, level * 0.45 * vol), now);
    thumpGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.02);
    thump.connect(thumpGain);
    thumpGain.connect(ctx.destination);
    thump.start(now);
    thump.stop(now + 0.022);
  } catch {
  }
}

function playRelayClunk() {
  playMechanicalClick(1450, 0.028, 0.3);
  setTimeout(() => playMechanicalClick(2200, 0.016, 0.16), 24);
}

function playTypeTick() {
  const nowMs = performance.now();
  if (nowMs - lastTypeTickMs < 45) return;
  lastTypeTickMs = nowMs;
  playMechanicalClick(2400, 0.012, 0.12);
}

let currentState = null;
let currentFilter = 'all';
let currentCategory = 'all';
let currentHero = 'all';
let currentSort = 'default';
let currentSearch = '';
let pendingAccount = null;
let isSwitchingAccount = false;

const elements = {
  updateBanner: document.getElementById('updateBanner'),
  updateText: document.getElementById('updateText'),
  openUpdateBtn: document.getElementById('openUpdateBtn'),
  unlockedCount: document.getElementById('unlockedCount'),
  overallPercent: document.getElementById('overallPercent'),
  steamInput: document.getElementById('steamInput'),
  searchBtn: document.getElementById('searchBtn'),
  saveIdBtn: document.getElementById('saveIdBtn'),
  searchResults: document.getElementById('searchResults'),
  loginScreen: document.getElementById('loginScreen'),
  loginFeedback: document.getElementById('loginFeedback'),
  cancelLoginBtn: document.getElementById('cancelLoginBtn'),
  switchAccountBtn: document.getElementById('switchAccountBtn'),
  activePlayerLabel: document.getElementById('activePlayerLabel'),
  deadlockStatusLabel: document.getElementById('deadlockStatusLabel'),
  cornerSelect: document.getElementById('cornerSelect'),
  soundToggle: document.getElementById('soundToggle'),
  autostartDeadlockToggle: document.getElementById('autostartDeadlockToggle'),
  hotkeySelect: document.getElementById('hotkeySelect'),
  volumeSelect: document.getElementById('volumeSelect'),
  durationSelect: document.getElementById('durationSelect'),
  pickSoundBtn: document.getElementById('pickSoundBtn'),
  clearSoundBtn: document.getElementById('clearSoundBtn'),
  soundFileLabel: document.getElementById('soundFileLabel'),
  exportBtn: document.getElementById('exportBtn'),
  importBtn: document.getElementById('importBtn'),
  copySummaryBtn: document.getElementById('copySummaryBtn'),
  resetBtn: document.getElementById('resetBtn'),
  scanStatusLine: document.getElementById('scanStatusLine'),
  feedbackBanner: document.getElementById('feedbackBanner'),
  showingCount: document.getElementById('showingCount'),
  categoryFilter: document.getElementById('categoryFilter'),
  heroFilter: document.getElementById('heroFilter'),
  sortSelect: document.getElementById('sortSelect'),
  filterInput: document.getElementById('filterInput'),
  clearFiltersBtn: document.getElementById('clearFiltersBtn'),
  achievementGrid: document.getElementById('achievementGrid'),
  historyModal: document.getElementById('historyModal'),
  historyModalAccount: document.getElementById('historyModalAccount'),
  approveOldDataBtn: document.getElementById('approveOldDataBtn'),
  declineOldDataBtn: document.getElementById('declineOldDataBtn'),
  cancelOldDataBtn: document.getElementById('cancelOldDataBtn'),
  resetModal: document.getElementById('resetModal'),
  confirmResetBtn: document.getElementById('confirmResetBtn'),
  cancelResetBtn: document.getElementById('cancelResetBtn')
};

function showFeedback(message) {
  elements.feedbackBanner.textContent = `> ${message}`;
  elements.feedbackBanner.classList.remove('hidden');
  if (elements.loginFeedback && !elements.loginScreen.classList.contains('hidden')) {
    elements.loginFeedback.textContent = `> ${message}`;
    elements.loginFeedback.classList.remove('hidden');
  }
}

function updateScreenVisibility(accountId) {
  const showLogin = !accountId || isSwitchingAccount;
  elements.loginScreen.classList.toggle('hidden', !showLogin);
  elements.cancelLoginBtn.classList.toggle('hidden', !Boolean(accountId && isSwitchingAccount));
  if (showLogin) {
    elements.steamInput.focus();
  }
}

function openHistoryApprovalModal(accountId, playerName) {
  pendingAccount = { accountId, playerName: playerName || '' };
  elements.historyModalAccount.textContent = playerName
    ? `ACCOUNT: ${playerName} (${accountId})`
    : `ACCOUNT: ${accountId}`;
  elements.historyModal.classList.remove('hidden');
}

function closeHistoryApprovalModal() {
  pendingAccount = null;
  elements.historyModal.classList.add('hidden');
}

async function confirmPendingAccount(includeOldMatches) {
  if (!pendingAccount) return;
  const { accountId, playerName } = pendingAccount;
  closeHistoryApprovalModal();

  const res = await api.saveSettings({
    accountId,
    playerName,
    includeOldMatches
  });
  if (!res.ok) {
    showFeedback(res.error || 'Could not save Steam ID.');
    return;
  }

  isSwitchingAccount = false;
  elements.loginFeedback.classList.add('hidden');
  updateScreenVisibility(accountId);

  const label = playerName || accountId;
  showFeedback(
    includeOldMatches
      ? `Connected to ${label}. Scanning past match history...`
      : `Connected to ${label}. Starting fresh — only new matches from now on will count.`
  );
}

function formatDate(isoString) {
  if (!isoString) return '';
  try {
    return new Date(isoString).toLocaleString();
  } catch {
    return isoString;
  }
}

function makeAsciiBar(current, target, width = 12) {
  const safeTarget = Math.max(1, Number(target || 1));
  const ratio = Math.max(0, Math.min(1, Number(current || 0) / safeTarget));
  const filled = Math.round(ratio * width);
  return `[${'#'.repeat(filled)}${'-'.repeat(width - filled)}]`;
}

function renderState(state) {
  currentState = state;
  const { settings, achievements, progressMap, matchCount, scanStatus, updateInfo, deadlockRunning } = state;

  if (updateInfo && updateInfo.version) {
    elements.updateText.textContent = `UPDATE AVAILABLE: ${updateInfo.version}`;
    elements.updateBanner.classList.remove('hidden');
  } else {
    elements.updateBanner.classList.add('hidden');
  }

  if (scanStatus) {
    elements.scanStatusLine.textContent = `> ${scanStatus}`;
    elements.scanStatusLine.classList.remove('hidden');
  } else {
    elements.scanStatusLine.classList.add('hidden');
  }

  let unlockedTotal = 0;

  for (const ach of achievements) {
    const p = progressMap[ach.id];
    if (p && p.unlocked) {
      unlockedTotal += 1;
    }
  }

  const totalCount = achievements.length;
  const percent = totalCount > 0 ? Math.round((unlockedTotal / totalCount) * 100) : 0;

  elements.unlockedCount.textContent = `${unlockedTotal}/${totalCount}`;
  elements.overallPercent.textContent = `${makeAsciiBar(unlockedTotal, totalCount, 10)} ${percent}%`;

  if (settings.accountId) {
    elements.activePlayerLabel.textContent = settings.playerName
      ? `${settings.playerName} (${settings.accountId})`
      : `SteamID3 ${settings.accountId}`;
  } else {
    elements.activePlayerLabel.textContent = 'Not connected';
  }

  updateScreenVisibility(settings.accountId);

  if (deadlockRunning) {
    elements.deadlockStatusLabel.textContent = 'RUNNING';
    elements.deadlockStatusLabel.classList.add('status-running');
  } else {
    elements.deadlockStatusLabel.textContent = 'IDLE';
    elements.deadlockStatusLabel.classList.remove('status-running');
  }

  elements.cornerSelect.value = settings.overlayCorner || 'bottom-right';
  elements.soundToggle.checked = Boolean(settings.soundEnabled);
  elements.autostartDeadlockToggle.checked = Boolean(settings.startWithDeadlock);
  elements.hotkeySelect.value = settings.toggleHotkey ?? 'CommandOrControl+Shift+A';
  elements.volumeSelect.value = String(typeof settings.soundVolume === 'number' ? settings.soundVolume : 0.8);
  elements.durationSelect.value = String(Number(settings.toastDurationMs || 4200));
  const soundPath = String(settings.customSoundPath || '').trim();
  elements.soundFileLabel.textContent = soundPath ? soundPath.split(/[\\/]/).pop() : 'default';

  populateFilterOptions(achievements);
  renderAchievementsGrid();
}

function populateFilterOptions(achievements) {
  const categories = Array.from(
    new Set(achievements.map((a) => a.category || 'General'))
  ).sort((a, b) => a.localeCompare(b));

  const heroes = Array.from(
    new Set(
      achievements.flatMap((a) => (Array.isArray(a.rule?.heroNames) ? a.rule.heroNames : []))
    )
  ).sort((a, b) => a.localeCompare(b));

  const prevCat = currentCategory;
  elements.categoryFilter.innerHTML = '<option value="all">all</option>';
  for (const cat of categories) {
    const opt = document.createElement('option');
    opt.value = cat;
    opt.textContent = cat.toLowerCase();
    elements.categoryFilter.appendChild(opt);
  }
  currentCategory = categories.includes(prevCat) ? prevCat : 'all';
  elements.categoryFilter.value = currentCategory;

  const prevHero = currentHero;
  elements.heroFilter.innerHTML = '<option value="all">all</option><option value="any-hero">any-hero</option>';
  for (const hero of heroes) {
    const opt = document.createElement('option');
    opt.value = hero;
    opt.textContent = hero.toLowerCase();
    elements.heroFilter.appendChild(opt);
  }
  currentHero = prevHero === 'any-hero' || heroes.includes(prevHero) ? prevHero : 'all';
  elements.heroFilter.value = currentHero;
}

function renderHeroOverview() {
  const { achievements, progressMap } = currentState;
  const heroStats = new Map();

  for (const ach of achievements) {
    if (!ach.heroIcon) continue;
    const entry = heroStats.get(ach.heroIcon) || {
      name: ach.heroIcon,
      total: 0,
      unlocked: 0,
      iconUrl: ach.resolvedIconUrl || ''
    };
    entry.total += 1;
    if (progressMap[ach.id]?.unlocked) {
      entry.unlocked += 1;
    }
    if (!entry.iconUrl && ach.resolvedIconUrl) {
      entry.iconUrl = ach.resolvedIconUrl;
    }
    heroStats.set(ach.heroIcon, entry);
  }

  const query = currentSearch.trim().toLowerCase();
  const heroes = Array.from(heroStats.values())
    .filter((h) => !query || h.name.toLowerCase().includes(query))
    .sort((a, b) => a.name.localeCompare(b.name));

  elements.showingCount.textContent = `SHOWING ${heroes.length} HEROES`;
  elements.achievementGrid.innerHTML = '';

  if (heroes.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = 'No heroes match this filter.';
    elements.achievementGrid.appendChild(empty);
    return;
  }

  const list = document.createElement('div');
  list.className = 'hero-overview-list';

  for (const hero of heroes) {
    const row = document.createElement('button');
    row.type = 'button';
    row.className = 'hero-overview-row';

    if (hero.iconUrl) {
      const img = document.createElement('img');
      img.className = 'hero-overview-icon';
      img.src = hero.iconUrl;
      img.alt = '';
      row.appendChild(img);
    }

    const nameEl = document.createElement('span');
    nameEl.className = 'hero-overview-name';
    nameEl.textContent = hero.name;
    row.appendChild(nameEl);

    const countEl = document.createElement('span');
    countEl.textContent = `${hero.unlocked}/${hero.total}`;
    row.appendChild(countEl);

    const barEl = document.createElement('span');
    barEl.className = 'hero-overview-bar';
    const pct = hero.total > 0 ? Math.round((hero.unlocked / hero.total) * 100) : 0;
    barEl.textContent = `${makeAsciiBar(hero.unlocked, hero.total, 14)} ${pct}%`;
    row.appendChild(barEl);

    row.addEventListener('click', () => {
      currentFilter = 'all';
      currentHero = hero.name;
      elements.heroFilter.value = hero.name;
      for (const t of document.querySelectorAll('.tab')) {
        t.classList.toggle('active', t.dataset.filter === 'all');
      }
      renderAchievementsGrid();
    });

    list.appendChild(row);
  }

  elements.achievementGrid.appendChild(list);
}

async function togglePinAchievement(achId) {
  if (!currentState) return;
  const currentPins = Array.isArray(currentState.settings?.pinnedIds) ? currentState.settings.pinnedIds : [];
  const nextPins = currentPins.includes(achId)
    ? currentPins.filter((id) => id !== achId)
    : [...currentPins, achId];
  await api.saveSettings({ pinnedIds: nextPins });
}

function renderAchievementsGrid() {
  if (!currentState) return;
  if (currentFilter === 'heroes') {
    renderHeroOverview();
    return;
  }
  const { achievements, progressMap, settings } = currentState;
  const pinnedSet = new Set(Array.isArray(settings?.pinnedIds) ? settings.pinnedIds : []);
  const query = currentSearch.trim().toLowerCase();

  const filtered = achievements.filter((ach) => {
    const unlocked = Boolean(progressMap[ach.id]?.unlocked);
    if (currentFilter === 'unlocked' && !unlocked) return false;
    if (currentFilter === 'locked' && unlocked) return false;
    if (currentFilter === 'pinned' && !pinnedSet.has(ach.id)) return false;

    const category = ach.category || 'General';
    if (currentCategory !== 'all' && category !== currentCategory) return false;

    const heroNames = Array.isArray(ach.rule?.heroNames) ? ach.rule.heroNames : [];
    if (currentHero === 'any-hero' && heroNames.length > 0) return false;
    if (currentHero !== 'all' && currentHero !== 'any-hero' && !heroNames.includes(currentHero)) {
      return false;
    }

    if (query) {
      const isHiddenLocked = Boolean(ach.hidden && !unlocked);
      const haystack = isHiddenLocked
        ? 'secret hidden'
        : [ach.title, ach.description, category, ...heroNames].join(' ').toLowerCase();
      if (!haystack.includes(query)) return false;
    }

    return true;
  });

  if (currentSort === 'default') {
    filtered.sort((a, b) => {
      const pa = pinnedSet.has(a.id) ? 0 : 1;
      const pb = pinnedSet.has(b.id) ? 0 : 1;
      return pa - pb;
    });
  } else if (currentSort === 'closest') {
    filtered.sort((a, b) => {
      const pa = progressMap[a.id] || { current: 0, target: 1, unlocked: false };
      const pb = progressMap[b.id] || { current: 0, target: 1, unlocked: false };
      if (pa.unlocked !== pb.unlocked) return pa.unlocked ? 1 : -1;
      const hiddenA = Boolean(a.hidden && !pa.unlocked);
      const hiddenB = Boolean(b.hidden && !pb.unlocked);
      if (hiddenA !== hiddenB) return hiddenA ? 1 : -1;
      const ratioA = pa.target > 0 ? pa.current / pa.target : 0;
      const ratioB = pb.target > 0 ? pb.current / pb.target : 0;
      if (ratioB !== ratioA) return ratioB - ratioA;
      return b.current - a.current;
    });
  } else if (currentSort === 'unlocked') {
    filtered.sort((a, b) => {
      const pa = progressMap[a.id] || { unlocked: false, unlockInfo: null };
      const pb = progressMap[b.id] || { unlocked: false, unlockInfo: null };
      if (pa.unlocked !== pb.unlocked) return pa.unlocked ? -1 : 1;
      const ta = pa.unlockInfo?.unlockedAt ? Date.parse(pa.unlockInfo.unlockedAt) : 0;
      const tb = pb.unlockInfo?.unlockedAt ? Date.parse(pb.unlockInfo.unlockedAt) : 0;
      return tb - ta;
    });
  } else if (currentSort === 'az') {
    filtered.sort((a, b) => {
      const hiddenA = Boolean(a.hidden && !progressMap[a.id]?.unlocked);
      const hiddenB = Boolean(b.hidden && !progressMap[b.id]?.unlocked);
      if (hiddenA !== hiddenB) return hiddenA ? 1 : -1;
      return String(a.title).localeCompare(String(b.title));
    });
  }

  elements.showingCount.textContent = `SHOWING ${filtered.length}/${achievements.length}`;
  elements.achievementGrid.innerHTML = '';

  if (filtered.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'muted';
    empty.textContent = 'No achievements in this filter.';
    elements.achievementGrid.appendChild(empty);
    return;
  }

  for (const ach of filtered) {
    const prog = progressMap[ach.id] || { current: 0, target: 1, unlocked: false, unlockInfo: null };
    const isHiddenLocked = Boolean(ach.hidden && !prog.unlocked);
    const mark = prog.unlocked ? '[X]' : '[ ]';
    const bar = makeAsciiBar(prog.current, prog.target, 12);
    const unlockText =
      prog.unlocked && prog.unlockInfo ? ` | UNLOCKED: ${formatDate(prog.unlockInfo.unlockedAt)}` : '';

    const entry = document.createElement('div');
    entry.className = `ach-entry ${prog.unlocked ? 'unlocked' : 'locked'}`;

    const iconBox = document.createElement('div');
    iconBox.className = 'ach-icon-box';
    if (isHiddenLocked) {
      iconBox.textContent = '?';
    } else if (ach.resolvedIconUrl) {
      const img = document.createElement('img');
      img.className = 'ach-pixel-icon';
      img.src = ach.resolvedIconUrl;
      img.alt = '';
      iconBox.appendChild(img);
    } else {
      iconBox.textContent = ach.icon || 'DL';
    }

    const content = document.createElement('div');
    content.className = 'ach-content';

    const heroNames = Array.isArray(ach.rule?.heroNames) ? ach.rule.heroNames : [];
    const label =
      (ach.category === 'Hero' || ach.category === 'Secret') && heroNames.length > 0
        ? heroNames.join(' / ')
        : ach.category || 'General';

    const headRow = document.createElement('div');
    headRow.className = 'ach-head-row';

    const head = document.createElement('div');
    head.className = 'ach-head';
    head.textContent = isHiddenLocked
      ? '[ ] ??? (Secret)'
      : `${mark} ${ach.title} (${label})`;

    const isPinned = pinnedSet.has(ach.id);
    const pinBtn = document.createElement('button');
    pinBtn.type = 'button';
    pinBtn.className = `txt-btn pin-btn${isPinned ? ' pinned' : ''}`;
    pinBtn.textContent = isPinned ? '[PINNED]' : '[PIN]';
    pinBtn.addEventListener('click', () => togglePinAchievement(ach.id));

    headRow.appendChild(head);
    headRow.appendChild(pinBtn);

    const desc = document.createElement('div');
    desc.className = 'ach-desc';
    desc.textContent = isHiddenLocked
      ? 'Hidden achievement — unlock to reveal.'
      : ach.description;

    const meta = document.createElement('div');
    meta.className = 'ach-meta';
    meta.textContent = isHiddenLocked
      ? '[------------] ???'
      : `${bar} ${prog.current}/${prog.target}${unlockText}`;

    content.appendChild(headRow);
    content.appendChild(desc);
    content.appendChild(meta);
    entry.appendChild(iconBox);
    entry.appendChild(content);
    elements.achievementGrid.appendChild(entry);
  }
}

async function handleSearch() {
  const query = elements.steamInput.value.trim();
  if (!query) return;

  elements.searchResults.classList.remove('hidden');
  elements.searchResults.innerHTML = '<div class="search-item">Searching Steam profiles...</div>';

  const res = await api.searchPlayers(query);
  if (!res.ok || !res.profiles.length) {
    elements.searchResults.innerHTML = `<div class="search-item">${res.error || 'No profiles found. Paste SteamID3 or SteamID64 and click [USE ID].'}</div>`;
    return;
  }

  elements.searchResults.innerHTML = '';
  for (const profile of res.profiles) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'search-item';

    const avatarUrl = profile.avatar || profile.avatarmedium || '';
    if (avatarUrl) {
      const img = document.createElement('img');
      img.className = 'search-avatar';
      img.src = avatarUrl;
      img.alt = '';
      btn.appendChild(img);
    }

    const label = document.createElement('span');
    label.textContent = `${profile.personaname || 'Unknown Player'} (${profile.account_id})`;
    btn.appendChild(label);

    btn.addEventListener('click', () => {
      elements.searchResults.classList.add('hidden');
      elements.steamInput.value = String(profile.account_id);
      openHistoryApprovalModal(profile.account_id, profile.personaname || '');
    });
    elements.searchResults.appendChild(btn);
  }
}

elements.searchBtn.addEventListener('click', handleSearch);

elements.steamInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') handleSearch();
});

document.addEventListener('click', (e) => {
  if (!e.target.closest('.search-group')) {
    elements.searchResults.classList.add('hidden');
  }
});

elements.saveIdBtn.addEventListener('click', () => {
  const raw = elements.steamInput.value.trim();
  if (!raw) {
    showFeedback('Enter a SteamID3, [U:1:...], or SteamID64 first.');
    return;
  }
  openHistoryApprovalModal(raw, '');
});

elements.approveOldDataBtn.addEventListener('click', () => {
  confirmPendingAccount(true);
});

elements.declineOldDataBtn.addEventListener('click', () => {
  confirmPendingAccount(false);
});

elements.cancelOldDataBtn.addEventListener('click', () => {
  closeHistoryApprovalModal();
});

document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (!elements.historyModal.classList.contains('hidden')) {
      closeHistoryApprovalModal();
    }
    if (!elements.resetModal.classList.contains('hidden')) {
      elements.resetModal.classList.add('hidden');
    }
  }
});

elements.openUpdateBtn.addEventListener('click', () => {
  if (currentState?.updateInfo?.url) {
    api.openExternal(currentState.updateInfo.url);
  }
});

elements.cornerSelect.addEventListener('change', async () => {
  await api.saveSettings({ overlayCorner: elements.cornerSelect.value });
  showFeedback(`Overlay moved to ${elements.cornerSelect.value}.`);
});

elements.soundToggle.addEventListener('change', async () => {
  await api.saveSettings({ soundEnabled: elements.soundToggle.checked });
});

elements.autostartDeadlockToggle.addEventListener('change', async () => {
  await api.saveSettings({ startWithDeadlock: elements.autostartDeadlockToggle.checked });
  showFeedback(
    elements.autostartDeadlockToggle.checked
      ? 'App will watch in tray and open automatically when Deadlock starts.'
      : 'Deadlock autostart disabled.'
  );
});

elements.hotkeySelect.addEventListener('change', async () => {
  const res = await api.saveSettings({ toggleHotkey: elements.hotkeySelect.value });
  if (!res.ok) {
    showFeedback(res.error || 'Could not register hotkey.');
    return;
  }
  showFeedback(
    elements.hotkeySelect.value
      ? `Global toggle hotkey set to ${elements.hotkeySelect.options[elements.hotkeySelect.selectedIndex].text}.`
      : 'Global toggle hotkey disabled.'
  );
});

elements.volumeSelect.addEventListener('change', async () => {
  await api.saveSettings({ soundVolume: Number(elements.volumeSelect.value) });
});

elements.durationSelect.addEventListener('change', async () => {
  await api.saveSettings({ toastDurationMs: Number(elements.durationSelect.value) });
});

elements.pickSoundBtn.addEventListener('click', async () => {
  const res = await api.pickSoundFile();
  if (res.ok && res.filePath) {
    showFeedback(`Unlock sound set to ${res.filePath.split(/[\\/]/).pop()}.`);
  }
});

elements.clearSoundBtn.addEventListener('click', async () => {
  await api.saveSettings({ customSoundPath: '' });
  showFeedback('Unlock sound reset to default chime.');
});

elements.exportBtn.addEventListener('click', async () => {
  const res = await api.exportProgress();
  if (res.ok) {
    showFeedback(`Backup exported to ${res.filePath}`);
  }
});

elements.importBtn.addEventListener('click', async () => {
  const res = await api.importProgress();
  if (res.ok) {
    showFeedback(`Imported ${res.count} unlocked achievements.`);
  } else if (!res.canceled) {
    showFeedback(res.error || 'Import failed.');
  }
});

elements.copySummaryBtn.addEventListener('click', async () => {
  if (!currentState) return;
  const { settings, achievements, progressMap } = currentState;
  const unlocked = achievements.filter((a) => progressMap[a.id]?.unlocked);
  const pct = achievements.length > 0 ? Math.round((unlocked.length / achievements.length) * 100) : 0;
  const player = settings.playerName || settings.accountId || 'Player';
  const recent = unlocked.slice(-5).map((a) => `- ${a.title}`).join('\n');
  const text = `Deadlock Achievements (${player}): ${unlocked.length}/${achievements.length} (${pct}%)${recent ? `\n${recent}` : ''}`;
  try {
    await navigator.clipboard.writeText(text);
    showFeedback('Copied achievement summary to clipboard.');
  } catch {
    showFeedback('Could not access clipboard.');
  }
});

elements.resetBtn.addEventListener('click', () => {
  elements.resetModal.classList.remove('hidden');
});

elements.cancelResetBtn.addEventListener('click', () => {
  elements.resetModal.classList.add('hidden');
});

elements.confirmResetBtn.addEventListener('click', async () => {
  elements.resetModal.classList.add('hidden');
  await api.resetProgress();
  showFeedback('All progress reset. Only new matches from now on will count.');
});

for (const tab of document.querySelectorAll('.tab')) {
  tab.addEventListener('click', () => {
    for (const t of document.querySelectorAll('.tab')) t.classList.remove('active');
    tab.classList.add('active');
    currentFilter = tab.dataset.filter;
    renderAchievementsGrid();
  });
}

elements.categoryFilter.addEventListener('change', () => {
  currentCategory = elements.categoryFilter.value;
  renderAchievementsGrid();
});

elements.heroFilter.addEventListener('change', () => {
  currentHero = elements.heroFilter.value;
  renderAchievementsGrid();
});

elements.sortSelect.addEventListener('change', () => {
  currentSort = elements.sortSelect.value;
  renderAchievementsGrid();
});

elements.filterInput.addEventListener('input', () => {
  currentSearch = elements.filterInput.value;
  renderAchievementsGrid();
});

elements.clearFiltersBtn.addEventListener('click', () => {
  currentFilter = 'all';
  currentCategory = 'all';
  currentHero = 'all';
  currentSort = 'default';
  currentSearch = '';

  for (const t of document.querySelectorAll('.tab')) {
    t.classList.toggle('active', t.dataset.filter === 'all');
  }
  elements.categoryFilter.value = 'all';
  elements.heroFilter.value = 'all';
  elements.sortSelect.value = 'default';
  elements.filterInput.value = '';
  renderAchievementsGrid();
});

function runStartupAnimation() {
  const splash = document.getElementById('startupSplash');
  const spinner = document.getElementById('asciiSpinner');
  const bootLog = document.getElementById('splashBootLog');
  if (!splash || !spinner) return;

  const DEADLOCK_SPRITE = [
    '0000000000000000000000000000246666576200000000000000000000000000',
    '0000000000000000000000022467888888888875310000000000000000000000',
    '0000000000000000000014788888888888888888886310000000000000000000',
    '0000000000000000002589888888888899888888888886420000000000000000',
    '0000000000000000058988888888864344567889888888986200000000000000',
    '0000000000000003798888887532100000000124689888888850000000000000',
    '0000000000000068888897520000000000000000014798888897200000000000',
    '0000000000002798889740000000000000000000000037988889700000000000',
    '0000000000028888974000000000233003422000000000479888820000000000',
    '0000000000028887400000003568897005988753100000005788820000000000',
    '0000000000002840000001478988886005888889552000000057200210000000',
    '0000000023200000000048988888886004888888788500000000005960000000',
    '0000000588950000002798888888886003888888888973000000049894000000',
    '0000004988840000048888888888885003888888888888620000038887000000',
    '0000028888500000398888888888885002888888888888670000006889300000',
    '0000068888200000048888888888894001888888888883010000004988700000',
    '0000288886000030003888888888894000788888888883000310000688810000',
    '0000788882000493000388888888883000788888888860001841000188852000',
    '0004988850003888200027888888883000688888898300007896000049898100',
    '0007888820007888820001698888892000698888862000079889300007889500',
    '0049889500049888882000058898761000478988700000688888800003988800',
    '0078888200188888888100004852000000001454100005728888950000788830',
    '0388886000498888888700000000000000000000000049878888881000498860',
    '0588883000788888888960000000000000000000000488888888894000188870',
    '0788870003888888888895000000000000000000002988888888887000068882',
    '2888940005888888888851000000025676520000000388888888888200049884',
    '3888820008888888888300000000588788985000000017988888889400028885',
    '3888810028688888961000000007988998889600000000598888888600028886',
    '6888810046078888500000000069887446888940000000038988888700028887',
    '8888700059789983000000000388861000588881000000002479988810018888',
    '8988600046544300000000000588700000028894000000000024556620007888',
    '7989400000000000000000000788500000005796000000000000000000006888',
    '7989400000000000000000000788400000004696000000000000000000006888',
    '5888600033322100000000000689400000006985000000000013344520006888',
    '4888700049888851000000000588820000028894000000000588899920006888',
    '2888810049888888200000000188871000278883000000027988888820006888',
    '0788820048888888830001300069887545888950000000388888888940007888',
    '0688940038888888884000300017988888889600000005888888888810028887',
    '0588850018888888888750000000589888985000000279888888888500049887',
    '0388870007888888888893000000025766420000003888888888888300068897',
    '0288882004988888888882000000000000000000002898888888887000088862',
    '0078884001888888888830000000000000000000000168888888886000388820',
    '0058887000598888888300002450000000000152000007888888893000598830',
    '0038888300188888884000028986420000346898500003888888870000688940',
    '0007888600049888940000388888980001898888940000498888820003888820',
    '0004988830006889500004888888881001888888895000059889500018888600',
    '0000788870001896000059888888882001888888889500006988100069888200',
    '0000398894000470001698888888883001888888888962000584000288886000',
    '0000069888100000027888888888894001888888888888610010000498881000',
    '0000018888720000488888888888885001888888888888950000000788830000',
    '0000003888940000598888888888886001888888888888882000004988400000',
    '0000000059710000048884688888886003888888888889720000006786000000',
    '0000000004103730002798888888886004888888888885000001000010000000',
    '0000000000007985000058988888886003888888889730000048720000000000',
    '0000000000007889600001478888887003888889874000001588882000000000',
    '0000000000005988872000002578897004988875200000048888882000000000',
    '0000000000000698888510000001344003543100000003798888950000000000',
    '0000000000000048888885200000000000000000001478888889500000000000',
    '0000000000000002688889864100000000000000367788888863000000000000',
    '0000000000000000048988899864310000023455478588886200000000000000',
    '0000000000000000000478778889887666888998368888630000000000000000',
    '0000000000000000000003039888888888888888888863000000000000000000',
    '0000000000000000000000007988888888888888885200000000000000000000',
    '0000000000000000000000001245688988887555300000000000000000000000'
  ];

  const srcSize = DEADLOCK_SPRITE.length;
  const srcCenter = (srcSize - 1) / 2;
  const width = 54;
  const height = 27;
  const chars = ' .:-=+*#%@';
  const durationMs = 2200;
  const frameStepMs = 100;
  const startTime = performance.now();
  let lastStep = -1;
  let rafId = null;
  let done = false;

  const getPixel = (x, y) => {
    if (x < 0 || x >= srcSize || y < 0 || y >= srcSize) return 0;
    const r = Math.hypot(x - srcCenter, y - srcCenter);
    const sx = r > 22 && x >= 32 ? srcSize - 1 - x : x;
    return Number(DEADLOCK_SPRITE[y][sx]);
  };

  const sampleSprite = (fx, fy) => {
    const x0 = Math.floor(fx);
    const y0 = Math.floor(fy);
    const tx = fx - x0;
    const ty = fy - y0;
    const v00 = getPixel(x0, y0);
    const v10 = getPixel(x0 + 1, y0);
    const v01 = getPixel(x0, y0 + 1);
    const v11 = getPixel(x0 + 1, y0 + 1);
    const top = v00 * (1 - tx) + v10 * tx;
    const bottom = v01 * (1 - tx) + v11 * tx;
    return Math.round(top * (1 - ty) + bottom * ty);
  };

  const finish = () => {
    if (done) return;
    done = true;
    if (rafId !== null) cancelAnimationFrame(rafId);
    splash.removeEventListener('click', finish);
    window.removeEventListener('keydown', finish);
    splash.classList.add('hidden');
  };

  splash.addEventListener('click', finish);
  window.addEventListener('keydown', finish);

  const renderFrame = (now) => {
    if (done) return;
    const elapsed = now - startTime;
    if (elapsed >= durationMs) {
      finish();
      return;
    }

    const step = Math.floor(elapsed / frameStepMs);
    if (step !== lastStep) {
      lastStep = step;
      const quantizedElapsed = step * frameStepMs;
      const angle = (quantizedElapsed / durationMs) * Math.PI * 2;
      const cosA = Math.cos(angle);
      const sinA = Math.sin(angle);
      const lines = [];

      for (let y = 0; y < height; y++) {
        let row = '';
        const dy = ((y - (height - 1) / 2) / ((height - 2) / 2)) * srcCenter;
        for (let x = 0; x < width; x++) {
          const dx = ((x - (width - 1) / 2) / ((width - 4) / 2)) * srcCenter;
          const fx = srcCenter + dx * cosA + dy * sinA;
          const fy = srcCenter - dx * sinA + dy * cosA;
          const level = sampleSprite(fx, fy);
          row += level > 0 ? chars[level] : ' ';
        }
        lines.push(row);
      }

      spinner.textContent = lines.join('\n');
      if (bootLog) {
        if (elapsed < 750) {
          bootLog.textContent = '> MOUNTING TELETYPE...';
        } else if (elapsed < 1500) {
          bootLog.textContent = '> INDEXING ARCHIVE...';
        } else {
          bootLog.textContent = '> LINK READY.';
        }
      }
    }

    rafId = requestAnimationFrame(renderFrame);
  };

  rafId = requestAnimationFrame(renderFrame);
}

document.addEventListener('click', (event) => {
  if (event.target.closest('.txt-btn') || event.target.closest('.hero-overview-row') || event.target.closest('.search-item')) {
    playRelayClunk();
  }
});

document.addEventListener('change', (event) => {
  if (event.target.matches('select, input[type="checkbox"]')) {
    playRelayClunk();
  }
});

elements.switchAccountBtn.addEventListener('click', () => {
  isSwitchingAccount = true;
  elements.loginFeedback.classList.add('hidden');
  elements.searchResults.classList.add('hidden');
  updateScreenVisibility(currentState?.settings?.accountId);
});

elements.cancelLoginBtn.addEventListener('click', () => {
  isSwitchingAccount = false;
  elements.searchResults.classList.add('hidden');
  updateScreenVisibility(currentState?.settings?.accountId);
});

elements.steamInput.addEventListener('keydown', () => playTypeTick());
elements.filterInput.addEventListener('keydown', () => playTypeTick());

runStartupAnimation();
api.onStateUpdated((state) => renderState(state));
api.getState().then((state) => renderState(state));

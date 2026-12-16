const api = window.deadlockAchievements;
const sfx = window.deadlockSfx;
const splash = window.deadlockSplash;

let currentState = null;

sfx.setVolumeGetter(() => 0.8);
let currentFilter = 'all';
let currentCategory = 'all';
let currentHero = 'all';
let currentSort = 'default';
let currentSearch = '';
let pendingAccount = null;
let isSwitchingAccount = false;
let lastGridSignature = '';
let gridScrollObserver = null;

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
  lastSyncLabel: document.getElementById('lastSyncLabel'),
  cornerSelect: document.getElementById('cornerSelect'),
  autostartDeadlockToggle: document.getElementById('autostartDeadlockToggle'),
  hotkeySelect: document.getElementById('hotkeySelect'),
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
  elements.cancelLoginBtn.classList.toggle('hidden', !(accountId && isSwitchingAccount));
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

function formatSyncTime(isoString) {
  if (!isoString) return '--:--';
  try {
    return new Date(isoString).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '--:--';
  }
}

function buildGridSignature(state) {
  const pins = Array.isArray(state.settings?.pinnedIds) ? state.settings.pinnedIds.join(',') : '';
  let progressHash = 0;
  for (const ach of state.achievements) {
    const p = state.progressMap[ach.id];
    if (p) {
      progressHash += (p.unlocked ? 1000003 : 0) + Number(p.current || 0);
    }
  }
  return [
    state.achievements.length,
    progressHash,
    pins,
    currentFilter,
    currentCategory,
    currentHero,
    currentSort,
    currentSearch
  ].join('|');
}

function renderState(state) {
  currentState = state;
  const { settings, achievements, progressMap, scanStatus, updateInfo, deadlockRunning, lastSyncedAt } =
    state;

  if (updateInfo?.version) {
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
    if (p?.unlocked) {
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

  elements.lastSyncLabel.textContent = formatSyncTime(lastSyncedAt);
  elements.cornerSelect.value = settings.overlayCorner || 'bottom-right';
  elements.autostartDeadlockToggle.checked = Boolean(settings.startWithDeadlock);
  elements.hotkeySelect.value = settings.toggleHotkey ?? 'CommandOrControl+Shift+A';
  const soundPath = String(settings.customSoundPath || '').trim();
  elements.soundFileLabel.textContent = soundPath ? soundPath.split(/[\\/]/).pop() : 'default';

  populateFilterOptions(achievements);
  const nextSig = buildGridSignature(state);
  if (nextSig !== lastGridSignature) {
    renderAchievementsGrid();
  }
}

function populateFilterOptions(achievements) {
  const categories = Array.from(new Set(achievements.map((a) => a.category || 'General'))).sort((a, b) =>
    a.localeCompare(b)
  );

  const heroes = Array.from(
    new Set(achievements.flatMap((a) => (Array.isArray(a.rule?.heroNames) ? a.rule.heroNames : [])))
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
  elements.heroFilter.innerHTML =
    '<option value="all">all</option><option value="any-hero">any-hero</option>';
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

  elements.showingCount.textContent = '';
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
      img.loading = 'lazy';
      img.decoding = 'async';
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

function disconnectGridObserver() {
  if (gridScrollObserver) {
    gridScrollObserver.disconnect();
    gridScrollObserver = null;
  }
}

function createAchievementElement(ach, progressMap, pinnedSet) {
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
    img.loading = 'lazy';
    img.decoding = 'async';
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
  head.textContent = isHiddenLocked ? '[ ] ??? (Secret)' : `${mark} ${ach.title} (${label})`;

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
  desc.textContent = isHiddenLocked ? 'Hidden achievement — unlock to reveal.' : ach.description;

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
  return entry;
}

function renderAchievementsGrid() {
  if (!currentState) return;
  disconnectGridObserver();
  lastGridSignature = buildGridSignature(currentState);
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

  const batchSize = 60;
  let renderedCount = 0;

  const appendBatch = () => {
    const frag = document.createDocumentFragment();
    const end = Math.min(renderedCount + batchSize, filtered.length);
    for (let i = renderedCount; i < end; i++) {
      frag.appendChild(createAchievementElement(filtered[i], progressMap, pinnedSet));
    }
    renderedCount = end;
    elements.achievementGrid.appendChild(frag);
  };

  appendBatch();

  if (renderedCount < filtered.length) {
    const sentinel = document.createElement('div');
    sentinel.className = 'muted';
    sentinel.textContent = '...';
    elements.achievementGrid.appendChild(sentinel);

    gridScrollObserver = new IntersectionObserver(
      (entries) => {
        if (!entries.some((e) => e.isIntersecting)) return;
        sentinel.remove();
        appendBatch();
        if (renderedCount < filtered.length) {
          elements.achievementGrid.appendChild(sentinel);
        } else {
          disconnectGridObserver();
        }
      },
      { rootMargin: '250px' }
    );
    gridScrollObserver.observe(sentinel);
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
  const recent = unlocked
    .slice(-5)
    .map((a) => `- ${a.title}`)
    .join('\n');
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

document.addEventListener('click', (event) => {
  if (
    event.target.closest('.txt-btn') ||
    event.target.closest('.hero-overview-row') ||
    event.target.closest('.search-item')
  ) {
    sfx.playRelayClunk();
  }
});

document.addEventListener('change', (event) => {
  if (event.target.matches('select, input[type="checkbox"]')) {
    sfx.playRelayClunk();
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

elements.steamInput.addEventListener('keydown', () => sfx.playTypeTick());
elements.filterInput.addEventListener('keydown', () => sfx.playTypeTick());

splash.runStartupAnimation();
api.onStateUpdated((state) => renderState(state));
api.getState().then((state) => renderState(state));

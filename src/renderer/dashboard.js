const api = window.deadlockAchievements;

let currentState = null;
let currentFilter = 'all';
let currentCategory = 'all';
let currentHero = 'all';
let currentSearch = '';
let pendingAccount = null;

const elements = {
  unlockedCount: document.getElementById('unlockedCount'),
  overallPercent: document.getElementById('overallPercent'),
  steamInput: document.getElementById('steamInput'),
  searchBtn: document.getElementById('searchBtn'),
  saveIdBtn: document.getElementById('saveIdBtn'),
  searchResults: document.getElementById('searchResults'),
  activePlayerLabel: document.getElementById('activePlayerLabel'),
  cornerSelect: document.getElementById('cornerSelect'),
  soundToggle: document.getElementById('soundToggle'),
  toggleTestToolsBtn: document.getElementById('toggleTestToolsBtn'),
  testToolsRow: document.getElementById('testToolsRow'),
  testToastBtn: document.getElementById('testToastBtn'),
  unlockTestBtn: document.getElementById('unlockTestBtn'),
  simulateMatchBtn: document.getElementById('simulateMatchBtn'),
  resetProgressBtn: document.getElementById('resetProgressBtn'),
  feedbackBanner: document.getElementById('feedbackBanner'),
  showingCount: document.getElementById('showingCount'),
  matchCountLabel: document.getElementById('matchCountLabel'),
  categoryFilter: document.getElementById('categoryFilter'),
  heroFilter: document.getElementById('heroFilter'),
  filterInput: document.getElementById('filterInput'),
  clearFiltersBtn: document.getElementById('clearFiltersBtn'),
  achievementGrid: document.getElementById('achievementGrid'),
  historyModal: document.getElementById('historyModal'),
  historyModalAccount: document.getElementById('historyModalAccount'),
  approveOldDataBtn: document.getElementById('approveOldDataBtn'),
  declineOldDataBtn: document.getElementById('declineOldDataBtn'),
  cancelOldDataBtn: document.getElementById('cancelOldDataBtn')
};

function showFeedback(message) {
  elements.feedbackBanner.textContent = `> ${message}`;
  elements.feedbackBanner.classList.remove('hidden');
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
  const { settings, achievements, progressMap, matchCount } = state;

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

  elements.cornerSelect.value = settings.overlayCorner || 'bottom-right';
  elements.soundToggle.checked = Boolean(settings.soundEnabled);
  elements.matchCountLabel.textContent = `${matchCount || 0} new matches tracked`;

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

function renderAchievementsGrid() {
  if (!currentState) return;
  const { achievements, progressMap } = currentState;
  const query = currentSearch.trim().toLowerCase();

  const filtered = achievements.filter((ach) => {
    const unlocked = Boolean(progressMap[ach.id]?.unlocked);
    if (currentFilter === 'unlocked' && !unlocked) return false;
    if (currentFilter === 'locked' && unlocked) return false;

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

    const heroNames = Array.isArray(ach.rule?.heroNames) ? ach.rule.heroNames : [];
    const label =
      (ach.category === 'Hero' || ach.category === 'Secret') && heroNames.length > 0
        ? heroNames.join(' / ')
        : ach.category || 'General';

    const head = document.createElement('div');
    head.className = 'ach-head';
    head.textContent = isHiddenLocked
      ? '[ ] ??? (Secret)'
      : `${mark} ${ach.title} (${label})`;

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

    entry.appendChild(head);
    entry.appendChild(desc);
    entry.appendChild(meta);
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
  if (e.key === 'Escape' && !elements.historyModal.classList.contains('hidden')) {
    closeHistoryApprovalModal();
  }
});

elements.cornerSelect.addEventListener('change', async () => {
  await api.saveSettings({ overlayCorner: elements.cornerSelect.value });
  showFeedback(`Overlay moved to ${elements.cornerSelect.value}.`);
});

elements.soundToggle.addEventListener('change', async () => {
  await api.saveSettings({ soundEnabled: elements.soundToggle.checked });
});

elements.toggleTestToolsBtn.addEventListener('click', () => {
  const isHidden = elements.testToolsRow.classList.toggle('hidden');
  elements.toggleTestToolsBtn.textContent = isHidden ? '[TEST TOOLS]' : '[HIDE TEST TOOLS]';
});

elements.testToastBtn.addEventListener('click', async () => {
  await api.triggerTestToast('test_first_unlock');
  showFeedback('Sent test popup to overlay.');
});

elements.unlockTestBtn.addEventListener('click', async () => {
  const res = await api.unlockTestAchievement();
  showFeedback(
    res.alreadyUnlocked
      ? 'System Check already unlocked — replayed overlay popup.'
      : 'Unlocked "System Check" and triggered overlay popup.'
  );
});

elements.simulateMatchBtn.addEventListener('click', async () => {
  const res = await api.simulateMatch();
  if (res.newlyUnlocked && res.newlyUnlocked.length > 0) {
    showFeedback(`Simulated Mina match unlocked: ${res.newlyUnlocked.join(', ')}`);
  } else {
    showFeedback('Simulated Mina match added to cumulative progress.');
  }
});

elements.resetProgressBtn.addEventListener('click', async () => {
  await api.resetProgress();
  showFeedback('Progress reset. Only new matches from now on will count.');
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

elements.filterInput.addEventListener('input', () => {
  currentSearch = elements.filterInput.value;
  renderAchievementsGrid();
});

elements.clearFiltersBtn.addEventListener('click', () => {
  currentFilter = 'all';
  currentCategory = 'all';
  currentHero = 'all';
  currentSearch = '';

  for (const t of document.querySelectorAll('.tab')) {
    t.classList.toggle('active', t.dataset.filter === 'all');
  }
  elements.categoryFilter.value = 'all';
  elements.heroFilter.value = 'all';
  elements.filterInput.value = '';
  renderAchievementsGrid();
});

api.onStateUpdated((state) => renderState(state));
api.getState().then((state) => renderState(state));

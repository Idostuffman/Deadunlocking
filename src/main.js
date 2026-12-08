const { app, BrowserWindow, ipcMain, screen, Menu, Tray, nativeImage } = require('electron');
const fs = require('fs');
const path = require('path');

const { fetchHeroes, fetchMatchHistory, fetchMatchMetadata, fetchReplayEvents, normalizeSteamId, searchSteamPlayers } = require('./engine/api');
const { evaluateAchievements, matchesHeroFilter } = require('./engine/evaluator');
const { loadState, saveState, loadCache, saveCache, nowEpochSeconds } = require('./engine/storage');

const OVERLAY_WIDTH = 360;
const OVERLAY_HEIGHT = 110;
const OVERLAY_MARGIN = 16;

let dashboardWindow = null;
let overlayWindow = null;
let tray = null;
let pollTimer = null;
let isQuitting = false;

let heroesData = { byId: {}, byName: {} };
let achievementsList = [];
let appState = null;
let cachedMatches = [];
let metadataByMatchId = {};
let replayEventsByMatchId = {};
let replayQueriedMatches = new Set();
let lastProgressMap = {};
let isChecking = false;
let replayQueueRunning = false;

function getStateFilePath() {
  return path.join(app.getPath('userData'), 'deadlock-achievements-state.json');
}

function getCacheFilePath() {
  return path.join(app.getPath('userData'), 'deadlock-achievements-cache.json');
}

function trimMatchMetadata(meta) {
  if (!meta || !Array.isArray(meta.players)) return null;
  return {
    players: meta.players.map((p) => ({
      account_id: p.account_id,
      player_slot: p.player_slot,
      team: p.team,
      hero_id: p.hero_id,
      assists: p.assists,
      deaths: p.deaths,
      death_details: Array.isArray(p.death_details) ? p.death_details : [],
      items: (p.items || []).map((i) => ({ game_time_s: i.game_time_s })),
      stats: (p.stats || []).map((s) => ({
        net_worth: s.net_worth,
        boss_damage: s.boss_damage,
        player_healing: s.player_healing,
        headshot_kills: s.headshot_kills,
        ability_kills: s.ability_kills,
        melee_kills: s.melee_kills
      }))
    })),
    damage_matrix: meta.damage_matrix || null
  };
}

function persistCache() {
  const cutoff = Number(appState?.trackingStartedAt || 0);
  saveCache(getCacheFilePath(), {
    matches: cachedMatches.filter((m) => Number(m.start_time || 0) >= cutoff),
    metadataByMatchId,
    replayEventsByMatchId,
    replayQueriedMatches: Array.from(replayQueriedMatches)
  });
}

function clearRuntimeCache() {
  cachedMatches = [];
  metadataByMatchId = {};
  replayEventsByMatchId = {};
  replayQueriedMatches = new Set();
  persistCache();
}

function loadAchievementsDefinitions() {
  const filePath = path.join(__dirname, '..', 'data', 'achievements.json');
  const raw = fs.readFileSync(filePath, 'utf8');
  const list = JSON.parse(raw);
  return list.map((item) => {
    const heroEntry = item.heroIcon ? heroesData.byName[item.heroIcon.toLowerCase()] : null;
    return {
      ...item,
      resolvedIconUrl: heroEntry?.icon || ''
    };
  });
}

function getOverlayPosition(corner) {
  const { workArea } = screen.getPrimaryDisplay();
  const rightX = workArea.x + workArea.width - OVERLAY_WIDTH - OVERLAY_MARGIN;
  const leftX = workArea.x + OVERLAY_MARGIN;
  const bottomY = workArea.y + workArea.height - OVERLAY_HEIGHT - OVERLAY_MARGIN;
  const topY = workArea.y + OVERLAY_MARGIN;

  switch (corner) {
    case 'top-right':
      return { x: rightX, y: topY };
    case 'top-left':
      return { x: leftX, y: topY };
    case 'bottom-left':
      return { x: leftX, y: bottomY };
    case 'bottom-right':
    default:
      return { x: rightX, y: bottomY };
  }
}

function positionOverlayWindow() {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  const { x, y } = getOverlayPosition(appState.settings.overlayCorner);
  overlayWindow.setBounds({ x, y, width: OVERLAY_WIDTH, height: OVERLAY_HEIGHT });
}

function createOverlayWindow() {
  const { x, y } = getOverlayPosition(appState.settings.overlayCorner);
  overlayWindow = new BrowserWindow({
    x,
    y,
    width: OVERLAY_WIDTH,
    height: OVERLAY_HEIGHT,
    show: false,
    title: '',
    transparent: true,
    frame: false,
    thickFrame: false,
    alwaysOnTop: true,
    skipTaskbar: true,
    focusable: false,
    minimizable: false,
    maximizable: false,
    resizable: false,
    hasShadow: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });
  overlayWindow.loadFile(path.join(__dirname, 'renderer', 'overlay.html'));
}

function showDashboardWindow() {
  if (!dashboardWindow || dashboardWindow.isDestroyed()) {
    createDashboardWindow();
    return;
  }
  if (dashboardWindow.isMinimized()) {
    dashboardWindow.restore();
  }
  dashboardWindow.show();
  dashboardWindow.focus();
}

function createTrayIcon() {
  const size = 16;
  const buf = Buffer.alloc(size * size * 4);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const idx = (y * size + x) * 4;
      const isBorder = x === 0 || y === 0 || x === size - 1 || y === size - 1;
      const dx = Math.abs(x - 7.5);
      const dy = Math.abs(y - 7.5);
      const isDiamond = Math.abs(dx + dy - 4.5) <= 0.7;
      if (isBorder || isDiamond) {
        buf[idx] = 255;
        buf[idx + 1] = 255;
        buf[idx + 2] = 255;
        buf[idx + 3] = 255;
      } else {
        buf[idx] = 0;
        buf[idx + 1] = 0;
        buf[idx + 2] = 0;
        buf[idx + 3] = 255;
      }
    }
  }
  return nativeImage.createFromBitmap(buf, { width: size, height: size });
}

function createTray() {
  tray = new Tray(createTrayIcon());
  tray.setToolTip('Deadlock Achievements');

  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Open',
      click: () => showDashboardWindow()
    },
    {
      label: 'Test Overlay Popup',
      click: () => {
        const target =
          achievementsList.find((a) => a.id === 'test_first_unlock') || achievementsList[0];
        if (target) sendToastToOverlay(target);
      }
    },
    { type: 'separator' },
    {
      label: 'Quit',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setContextMenu(contextMenu);
  tray.on('click', () => showDashboardWindow());
}

function createDashboardWindow() {
  dashboardWindow = new BrowserWindow({
    width: 1080,
    height: 760,
    minWidth: 860,
    minHeight: 600,
    backgroundColor: '#000000',
    title: 'DEADLOCK ACHIEVEMENTS',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    }
  });

  dashboardWindow.setMenuBarVisibility(false);
  dashboardWindow.loadFile(path.join(__dirname, 'renderer', 'dashboard.html'));

  dashboardWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      dashboardWindow.hide();
    }
  });

  dashboardWindow.on('closed', () => {
    dashboardWindow = null;
  });
}

function buildPublicState() {
  return {
    settings: appState.settings,
    achievements: achievementsList,
    progressMap: lastProgressMap,
    unlocks: appState.unlocks,
    heroesCount: Object.keys(heroesData.byId).length,
    trackingStartedAt: appState.trackingStartedAt,
    matchCount: appState.matchCount,
    isChecking
  };
}

function broadcastState() {
  if (dashboardWindow && !dashboardWindow.isDestroyed()) {
    dashboardWindow.webContents.send('app:stateUpdated', buildPublicState());
  }
}

function sendToastToOverlay(achievement) {
  if (!overlayWindow || overlayWindow.isDestroyed()) return;
  positionOverlayWindow();
  overlayWindow.showInactive();
  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.webContents.send('overlay:showToast', {
    achievement,
    soundEnabled: Boolean(appState.settings.soundEnabled)
  });
}

function dispatchUnlockToasts(newlyUnlocked) {
  if (!newlyUnlocked.length) return;
  for (const ach of newlyUnlocked) {
    sendToastToOverlay(ach);
  }
}

const METADATA_RULE_TYPES = new Set([
  'ability_hit_all_enemies',
  'kill_hero',
  'killed_by_hero',
  'mutual_kill_hero',
  'with_ally_hero',
  'kill_distinct_heroes',
  'most_team_stat',
  'cumulative_meta_stat',
  'single_match_meta_stat',
  'repeat_kill_window',
  'comeback_souls',
  'multikill_window',
  'lowest_team_deaths',
  'repeat_death_by_same_enemy',
  'no_items_bought',
  'kill_hero_single_match',
  'kill_all_heroes_single_match'
]);

const REPLAY_RULE_TYPES = new Set([
  'replay_ability_kill',
  'replay_kill_after_ability',
  'replay_ability_multi_hit'
]);

function recomputeProgress(matches = cachedMatches) {
  const result = evaluateAchievements({
    achievements: achievementsList,
    matches,
    heroesByName: heroesData.byName,
    previousUnlocks: appState.unlocks,
    minStartTime: appState.trackingStartedAt,
    metadataByMatchId,
    replayEventsByMatchId
  });
  appState.unlocks = result.unlocks;
  lastProgressMap = result.progressMap;
  return result;
}

function getMetadataNeededMatches(matches, { limit = 20 } = {}) {
  const metadataRules = achievementsList
    .filter((a) => METADATA_RULE_TYPES.has(a.rule?.type) && !appState.unlocks[a.id])
    .map((a) => a.rule);

  if (metadataRules.length === 0) return [];

  const list = matches
    .filter((m) => {
      if (Number(m.start_time || 0) < appState.trackingStartedAt) return false;
      if (metadataByMatchId[m.match_id]) return false;
      return metadataRules.some((rule) => matchesHeroFilter(m, rule, heroesData.byName));
    })
    .sort((a, b) => Number(b.start_time || 0) - Number(a.start_time || 0));

  return Number.isFinite(limit) ? list.slice(0, limit) : list;
}

async function fetchMetadataBatched(neededMatches, batchSize = 5) {
  for (let i = 0; i < neededMatches.length; i += batchSize) {
    if (isQuitting) break;
    const batch = neededMatches.slice(i, i + batchSize);
    await Promise.all(
      batch.map(async (match) => {
        const meta = await fetchMatchMetadata(match.match_id);
        if (meta) {
          const trimmed = trimMatchMetadata(meta);
          if (trimmed) {
            metadataByMatchId[match.match_id] = trimmed;
          }
        }
      })
    );
    if (i + batchSize < neededMatches.length) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }
}

function getReplayNeededMatches(matches) {
  const replayRules = achievementsList
    .filter((a) => REPLAY_RULE_TYPES.has(a.rule?.type) && !appState.unlocks[a.id])
    .map((a) => a.rule);

  if (replayRules.length === 0) return [];

  const sorted = [...matches].sort((a, b) => Number(b.start_time || 0) - Number(a.start_time || 0));
  const needed = [];
  for (const match of sorted) {
    if (Number(match.start_time || 0) < appState.trackingStartedAt) continue;
    if (replayQueriedMatches.has(match.match_id)) continue;

    const matchingRules = replayRules.filter((rule) => matchesHeroFilter(match, rule, heroesData.byName));
    if (matchingRules.length === 0) continue;

    const abilityIds = Array.from(
      new Set(matchingRules.map((r) => Number(r.abilityId)).filter((id) => Number.isFinite(id) && id > 0))
    );
    needed.push({ match, abilityIds });
    if (needed.length >= 5) break;
  }
  return needed;
}

async function runReplayQueriesInBackground(matches, { suppressToasts = false } = {}) {
  if (replayQueueRunning) return;
  const replayNeeded = getReplayNeededMatches(matches);
  if (replayNeeded.length === 0) return;

  replayQueueRunning = true;
  try {
    for (const { match, abilityIds } of replayNeeded) {
      if (isQuitting) break;
      replayQueriedMatches.add(match.match_id);
      const events = await fetchReplayEvents(match.match_id, match.hero_id, abilityIds);
      if (events) {
        replayEventsByMatchId[match.match_id] = events;
      }
      persistCache();

      if (!suppressToasts) {
        const result = recomputeProgress(cachedMatches);
        if (result.newlyUnlocked.length > 0) {
          saveState(getStateFilePath(), appState);
          broadcastState();
          dispatchUnlockToasts(result.newlyUnlocked);
        }
      }
    }
  } catch {
  } finally {
    replayQueueRunning = false;
  }
}

async function checkForNewMatches() {
  if (!appState.settings.accountId || isChecking) {
    return;
  }

  isChecking = true;
  broadcastState();

  try {
    const isBackfill = Boolean(appState.settings.includeOldMatches && !appState.historicalBackfillComplete);
    const matches = await fetchMatchHistory(appState.settings.accountId);
    cachedMatches = matches;

    const needed = getMetadataNeededMatches(matches, { limit: isBackfill ? Infinity : 20 });
    await fetchMetadataBatched(needed);

    if (isBackfill) {
      await runReplayQueriesInBackground(matches, { suppressToasts: true });
      const result = recomputeProgress(matches);
      appState.matchCount = result.trackedMatchCount;
      appState.lastSyncedAt = new Date().toISOString();
      appState.historicalBackfillComplete = true;
      saveState(getStateFilePath(), appState);
      persistCache();

      if (result.newlyUnlocked.length === 1) {
        sendToastToOverlay(result.newlyUnlocked[0]);
      } else if (result.newlyUnlocked.length > 1) {
        sendToastToOverlay({
          id: 'history_summary',
          title: `${result.newlyUnlocked.length} Achievements Unlocked`,
          description: 'Scan complete — unlocked from your past match history.',
          icon: 'DL',
          resolvedIconUrl: ''
        });
      }
    } else {
      const result = recomputeProgress(matches);
      appState.matchCount = result.trackedMatchCount;
      appState.lastSyncedAt = new Date().toISOString();
      saveState(getStateFilePath(), appState);
      persistCache();

      dispatchUnlockToasts(result.newlyUnlocked);
      runReplayQueriesInBackground(matches, { suppressToasts: false });
    }
  } catch {
  } finally {
    isChecking = false;
    broadcastState();
  }
}

function restartPollTimer() {
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  const sec = Math.max(30, Number(appState.settings.pollIntervalSec || 60));
  if (appState.settings.accountId) {
    pollTimer = setInterval(() => {
      checkForNewMatches();
    }, sec * 1000);
  }
}

function registerIpcHandlers() {
  ipcMain.on('overlay:idle', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.hide();
    }
  });

  ipcMain.handle('app:getState', () => buildPublicState());

  ipcMain.handle('app:saveSettings', async (_event, incoming) => {
    const prevAccountId = appState.settings.accountId;
    const prevIncludeOld = Boolean(appState.settings.includeOldMatches);
    const prevCorner = appState.settings.overlayCorner;

    let nextAccountId = incoming.accountId !== undefined ? incoming.accountId : prevAccountId;
    if (nextAccountId !== null && nextAccountId !== undefined && nextAccountId !== '') {
      const normalized = normalizeSteamId(nextAccountId);
      if (!normalized) {
        return { ok: false, error: 'Invalid Steam ID. Enter a SteamID3, [U:1:...], or 17-digit SteamID64.' };
      }
      nextAccountId = normalized;
    } else {
      nextAccountId = null;
    }

    appState.settings = {
      ...appState.settings,
      ...incoming,
      accountId: nextAccountId
    };

    const nextIncludeOld = Boolean(appState.settings.includeOldMatches);
    const trackingModeChanged =
      prevAccountId !== nextAccountId ||
      (typeof incoming.includeOldMatches === 'boolean' && nextIncludeOld !== prevIncludeOld);

    if (trackingModeChanged) {
      appState.unlocks = {};
      appState.lastSyncedAt = null;
      appState.matchCount = 0;
      appState.trackingStartedAt = nextIncludeOld ? 0 : nowEpochSeconds();
      appState.historicalBackfillComplete = !nextIncludeOld;
      clearRuntimeCache();
      recomputeProgress([]);
    }

    saveState(getStateFilePath(), appState);

    if (prevCorner !== appState.settings.overlayCorner) {
      positionOverlayWindow();
    }

    restartPollTimer();
    broadcastState();

    if (trackingModeChanged && nextAccountId && nextIncludeOld) {
      checkForNewMatches();
    }

    return { ok: true, state: buildPublicState() };
  });

  ipcMain.handle('app:searchPlayers', async (_event, query) => {
    try {
      const profiles = await searchSteamPlayers(query);
      return { ok: true, profiles };
    } catch (err) {
      return { ok: false, error: err.message || 'Steam search failed.', profiles: [] };
    }
  });

  ipcMain.handle('app:triggerTestToast', (_event, achievementId) => {
    const target =
      achievementsList.find((a) => a.id === achievementId) ||
      achievementsList.find((a) => a.id === 'test_first_unlock') ||
      achievementsList[0];

    if (target) {
      sendToastToOverlay(target);
    }
    return { ok: true };
  });

  ipcMain.handle('app:unlockTestAchievement', () => {
    const target = achievementsList.find((a) => a.id === 'test_first_unlock') || achievementsList[0];
    if (!target) return { ok: false };

    const alreadyUnlocked = Boolean(appState.unlocks[target.id]);
    if (!alreadyUnlocked) {
      appState.unlocks[target.id] = {
        unlockedAt: new Date().toISOString(),
        matchId: 'test-unlock',
        source: 'manual-test'
      };
      recomputeProgress();
      saveState(getStateFilePath(), appState);
      broadcastState();
    }
    sendToastToOverlay(target);
    return { ok: true, alreadyUnlocked };
  });

  ipcMain.handle('app:simulateMatch', () => {
    const mina = heroesData.byName['mina'];
    const minaId = mina ? mina.id : 63;

    const syntheticMatch = {
      match_id: Date.now(),
      hero_id: minaId,
      player_kills: 4,
      player_assists: 3,
      player_deaths: 1,
      denies: 5,
      last_hits: 64,
      net_worth: 22400,
      player_match_outcome: 1,
      start_time: nowEpochSeconds()
    };

    cachedMatches = [...cachedMatches, syntheticMatch];
    const result = recomputeProgress(cachedMatches);
    appState.matchCount = result.trackedMatchCount;
    saveState(getStateFilePath(), appState);
    persistCache();
    broadcastState();

    dispatchUnlockToasts(result.newlyUnlocked);
    return { ok: true, newlyUnlocked: result.newlyUnlocked.map((a) => a.title) };
  });

  ipcMain.handle('app:resetProgress', () => {
    appState.unlocks = {};
    appState.lastSyncedAt = null;
    appState.matchCount = 0;
    appState.trackingStartedAt = nowEpochSeconds();
    appState.historicalBackfillComplete = true;
    clearRuntimeCache();
    recomputeProgress([]);
    saveState(getStateFilePath(), appState);
    broadcastState();
    return { ok: true };
  });
}

app.whenReady().then(async () => {
  appState = loadState(getStateFilePath());
  const cache = loadCache(getCacheFilePath());
  cachedMatches = cache.matches;
  metadataByMatchId = cache.metadataByMatchId;
  replayEventsByMatchId = cache.replayEventsByMatchId;
  replayQueriedMatches = new Set(cache.replayQueriedMatches);

  heroesData = await fetchHeroes();
  achievementsList = loadAchievementsDefinitions();
  recomputeProgress(cachedMatches);

  registerIpcHandlers();
  createOverlayWindow();
  createDashboardWindow();
  createTray();
  restartPollTimer();

  if (appState.settings.accountId) {
    checkForNewMatches();
  }
});

app.on('before-quit', () => {
  isQuitting = true;
  if (pollTimer) {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.close();
    overlayWindow = null;
  }
  if (tray) {
    tray.destroy();
    tray = null;
  }
});

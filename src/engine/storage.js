const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  accountId: null,
  playerName: '',
  pollIntervalSec: 60,
  overlayCorner: 'bottom-right',
  soundEnabled: true,
  includeOldMatches: false,
  startWithDeadlock: false,
  pinnedIds: [],
  toggleHotkey: 'CommandOrControl+Shift+A',
  soundVolume: 0.8,
  toastDurationMs: 4200,
  customSoundPath: ''
};

function nowEpochSeconds() {
  return Math.floor(Date.now() / 1000);
}

function createDefaultState() {
  return {
    settings: { ...DEFAULT_SETTINGS },
    unlocks: {},
    trackingStartedAt: nowEpochSeconds(),
    historicalBackfillComplete: true,
    lastSyncedAt: null,
    matchCount: 0
  };
}

function createDefaultCache() {
  return {
    matches: [],
    metadataByMatchId: {},
    replayEventsByMatchId: {},
    replayQueriedMatches: []
  };
}

function loadState(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      return createDefaultState();
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(parsed.settings || {}),
        pinnedIds: Array.isArray(parsed.settings?.pinnedIds) ? parsed.settings.pinnedIds : []
      },
      unlocks: parsed.unlocks && typeof parsed.unlocks === 'object' ? parsed.unlocks : {},
      trackingStartedAt:
        typeof parsed.trackingStartedAt === 'number' && parsed.trackingStartedAt >= 0
          ? parsed.trackingStartedAt
          : nowEpochSeconds(),
      historicalBackfillComplete:
        typeof parsed.historicalBackfillComplete === 'boolean'
          ? parsed.historicalBackfillComplete
          : true,
      lastSyncedAt: parsed.lastSyncedAt || null,
      matchCount: Number(parsed.matchCount || 0)
    };
  } catch {
    return createDefaultState();
  }
}

function saveState(filePath, state) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify(
    {
      settings: {
        ...DEFAULT_SETTINGS,
        ...(state.settings || {}),
        pinnedIds: Array.isArray(state.settings?.pinnedIds) ? state.settings.pinnedIds : []
      },
      unlocks: state.unlocks || {},
      trackingStartedAt:
        typeof state.trackingStartedAt === 'number' && state.trackingStartedAt >= 0
          ? state.trackingStartedAt
          : nowEpochSeconds(),
      historicalBackfillComplete:
        typeof state.historicalBackfillComplete === 'boolean'
          ? state.historicalBackfillComplete
          : true,
      lastSyncedAt: state.lastSyncedAt || null,
      matchCount: Number(state.matchCount || 0)
    },
    null,
    2
  );
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, payload, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function loadCache(filePath) {
  try {
    if (!fs.existsSync(filePath)) {
      return createDefaultCache();
    }
    const raw = fs.readFileSync(filePath, 'utf8');
    const parsed = JSON.parse(raw);
    return {
      matches: Array.isArray(parsed.matches) ? parsed.matches : [],
      metadataByMatchId:
        parsed.metadataByMatchId && typeof parsed.metadataByMatchId === 'object'
          ? parsed.metadataByMatchId
          : {},
      replayEventsByMatchId:
        parsed.replayEventsByMatchId && typeof parsed.replayEventsByMatchId === 'object'
          ? parsed.replayEventsByMatchId
          : {},
      replayQueriedMatches: Array.isArray(parsed.replayQueriedMatches)
        ? parsed.replayQueriedMatches
        : []
    };
  } catch {
    return createDefaultCache();
  }
}

function saveCache(filePath, cache) {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const payload = JSON.stringify({
    matches: Array.isArray(cache.matches) ? cache.matches : [],
    metadataByMatchId: cache.metadataByMatchId || {},
    replayEventsByMatchId: cache.replayEventsByMatchId || {},
    replayQueriedMatches: Array.isArray(cache.replayQueriedMatches) ? cache.replayQueriedMatches : []
  });
  const tmpPath = `${filePath}.tmp`;
  fs.writeFileSync(tmpPath, payload, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

module.exports = {
  DEFAULT_SETTINGS,
  nowEpochSeconds,
  createDefaultState,
  createDefaultCache,
  loadState,
  saveState,
  loadCache,
  saveCache
};

const fs = require('fs');
const path = require('path');

const DEFAULT_SETTINGS = {
  accountId: null,
  playerName: '',
  pollIntervalSec: 60,
  overlayCorner: 'bottom-right',
  soundEnabled: true
};

function nowEpochSeconds() {
  return Math.floor(Date.now() / 1000);
}

function createDefaultState() {
  return {
    settings: { ...DEFAULT_SETTINGS },
    unlocks: {},
    trackingStartedAt: nowEpochSeconds(),
    lastSyncedAt: null,
    matchCount: 0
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
      settings: { ...DEFAULT_SETTINGS, ...(parsed.settings || {}) },
      unlocks: parsed.unlocks && typeof parsed.unlocks === 'object' ? parsed.unlocks : {},
      trackingStartedAt:
        typeof parsed.trackingStartedAt === 'number' && parsed.trackingStartedAt > 0
          ? parsed.trackingStartedAt
          : nowEpochSeconds(),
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
      settings: { ...DEFAULT_SETTINGS, ...(state.settings || {}) },
      unlocks: state.unlocks || {},
      trackingStartedAt:
        typeof state.trackingStartedAt === 'number' && state.trackingStartedAt > 0
          ? state.trackingStartedAt
          : nowEpochSeconds(),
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

module.exports = {
  DEFAULT_SETTINGS,
  nowEpochSeconds,
  createDefaultState,
  loadState,
  saveState
};

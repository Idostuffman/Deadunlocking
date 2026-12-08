const API_BASE = 'https://api.deadlock-api.com/v1';
const STEAM_ID64_BASE = 76561197960265728n;

const FALLBACK_HEROES = [
  { id: 2, name: 'Seven', icon: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/gigawatt_card.png' },
  { id: 6, name: 'Abrams', icon: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/bull_card.png' },
  { id: 13, name: 'Haze', icon: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/haze_card.png' },
  { id: 50, name: 'Pocket', icon: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/synth_card.png' },
  { id: 63, name: 'Mina', icon: 'https://assets-bucket.deadlock-api.com/assets-api-res/images/heroes/vampirebat_card.png' }
];

function normalizeSteamId(input) {
  if (input === null || input === undefined) return null;
  const raw = String(input).trim();
  if (!raw) return null;

  const steam3BracketMatch = raw.match(/^\[U:1:(\d+)\]$/i);
  if (steam3BracketMatch) {
    const id = Number(steam3BracketMatch[1]);
    return Number.isSafeInteger(id) && id > 0 && id <= 4294967295 ? id : null;
  }

  if (!/^\d+$/.test(raw)) return null;

  if (raw.length >= 16) {
    try {
      const id64 = BigInt(raw);
      if (id64 > STEAM_ID64_BASE) {
        const diff = id64 - STEAM_ID64_BASE;
        if (diff > 0n && diff <= 4294967295n) {
          return Number(diff);
        }
      }
      return null;
    } catch {
      return null;
    }
  }

  const id = Number(raw);
  return Number.isSafeInteger(id) && id > 0 && id <= 4294967295 ? id : null;
}

function buildHeroMaps(heroList) {
  const byId = {};
  const byName = {};
  for (const hero of heroList) {
    if (!hero || typeof hero.id !== 'number' || !hero.name) continue;
    const entry = {
      id: hero.id,
      name: hero.name,
      icon: hero.images?.icon_hero_card || hero.icon || ''
    };
    byId[entry.id] = entry;
    byName[entry.name.toLowerCase()] = entry;
  }
  return { byId, byName };
}

async function fetchHeroes() {
  try {
    const res = await fetch(`${API_BASE}/assets/heroes`, {
      headers: { Accept: 'application/json' },
      signal: AbortSignal.timeout(10000)
    });
    if (!res.ok) {
      throw new Error(`Hero fetch failed with HTTP ${res.status}`);
    }
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error('Unexpected hero payload');
    }
    return buildHeroMaps(data);
  } catch {
    return buildHeroMaps(FALLBACK_HEROES);
  }
}

async function searchSteamPlayers(query) {
  const trimmed = String(query || '').trim();
  if (!trimmed) return [];

  const url = `${API_BASE}/players/steam-search?search_query=${encodeURIComponent(trimmed)}&limit=8&min_matches_played_last_30d=0`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(10000)
  });

  if (res.status === 404) return [];
  if (!res.ok) {
    throw new Error(`Steam search failed with HTTP ${res.status}`);
  }

  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

async function fetchMatchHistory(accountId) {
  const normalized = normalizeSteamId(accountId);
  if (!normalized) {
    throw new Error('Invalid Steam Account ID.');
  }

  const url = `${API_BASE}/players/${normalized}/match-history`;
  const res = await fetch(url, {
    headers: { Accept: 'application/json' },
    signal: AbortSignal.timeout(15000)
  });

  if (res.status === 429) {
    try {
      const fallbackData = await res.json();
      if (Array.isArray(fallbackData)) {
        return fallbackData;
      }
    } catch {
    }
    throw new Error('Deadlock API rate limit reached. Please wait a moment and try again.');
  }

  if (!res.ok) {
    throw new Error(`Match history request failed with HTTP ${res.status}`);
  }

  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

module.exports = {
  API_BASE,
  FALLBACK_HEROES,
  normalizeSteamId,
  buildHeroMaps,
  fetchHeroes,
  searchSteamPlayers,
  fetchMatchHistory
};

const { decompress } = require('fzstd');

const API_BASE = 'https://api.deadlock-api.com/v1';
const STEAM_ID64_BASE = 76561197960265728n;

async function fetchWithRetry(url, options = {}, { retries = 2, timeoutMs = 15000 } = {}) {
  let lastError = null;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, {
        ...options,
        signal: AbortSignal.timeout(timeoutMs)
      });
      if ((res.status === 429 || res.status >= 500) && attempt < retries) {
        const retryAfter = Number(res.headers?.get('retry-after') || 0);
        const delayMs = retryAfter > 0 ? Math.min(retryAfter * 1000, 5000) : 500 * 3 ** attempt;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        continue;
      }
      return res;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        await new Promise((resolve) => setTimeout(resolve, 500 * 3 ** attempt));
      }
    }
  }
  throw lastError || new Error('Request failed');
}

const FALLBACK_HEROES = [
  { id: 1, name: 'Infernus', icon: '' },
  { id: 2, name: 'Seven', icon: '' },
  { id: 3, name: 'Vindicta', icon: '' },
  { id: 4, name: 'Lady Geist', icon: '' },
  { id: 6, name: 'Abrams', icon: '' },
  { id: 7, name: 'Wraith', icon: '' },
  { id: 8, name: 'McGinnis', icon: '' },
  { id: 10, name: 'Paradox', icon: '' },
  { id: 11, name: 'Dynamo', icon: '' },
  { id: 12, name: 'Kelvin', icon: '' },
  { id: 13, name: 'Haze', icon: '' },
  { id: 14, name: 'Holliday', icon: '' },
  { id: 15, name: 'Bebop', icon: '' },
  { id: 16, name: 'Calico', icon: '' },
  { id: 17, name: 'Grey Talon', icon: '' },
  { id: 18, name: 'Mo & Krill', icon: '' },
  { id: 19, name: 'Shiv', icon: '' },
  { id: 20, name: 'Ivy', icon: '' },
  { id: 25, name: 'Warden', icon: '' },
  { id: 27, name: 'Yamato', icon: '' },
  { id: 31, name: 'Lash', icon: '' },
  { id: 35, name: 'Viscous', icon: '' },
  { id: 50, name: 'Pocket', icon: '' },
  { id: 52, name: 'Mirage', icon: '' },
  { id: 58, name: 'Vyper', icon: '' },
  { id: 60, name: 'Sinclair', icon: '' },
  { id: 63, name: 'Mina', icon: '' },
  { id: 64, name: 'Drifter', icon: '' },
  { id: 65, name: 'Venator', icon: '' },
  { id: 66, name: 'Victor', icon: '' },
  { id: 67, name: 'Paige', icon: '' },
  { id: 69, name: 'The Doorman', icon: '' },
  { id: 72, name: 'Billy', icon: '' },
  { id: 76, name: 'Graves', icon: '' },
  { id: 77, name: 'Apollo', icon: '' },
  { id: 78, name: 'Deadman Danny', icon: '' },
  { id: 79, name: 'Rem', icon: '' },
  { id: 80, name: 'Silver', icon: '' },
  { id: 81, name: 'Celeste', icon: '' },
  { id: 84, name: 'Rat King', icon: '' },
  { id: 85, name: 'Solomon', icon: '' },
  { id: 86, name: 'Violet', icon: '' },
  { id: 87, name: 'Nurse Harrow', icon: '' },
  { id: 88, name: 'Baba', icon: '' }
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
    const res = await fetchWithRetry(
      `${API_BASE}/assets/heroes`,
      { headers: { Accept: 'application/json' } },
      { retries: 1, timeoutMs: 10000 }
    );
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
  const res = await fetchWithRetry(
    url,
    { headers: { Accept: 'application/json' } },
    { retries: 2, timeoutMs: 15000 }
  );

  if (res.status === 429) {
    try {
      const fallbackData = await res.json();
      if (Array.isArray(fallbackData)) {
        return fallbackData;
      }
    } catch {}
    throw new Error('Deadlock API rate limit reached. Please wait a moment and try again.');
  }

  if (!res.ok) {
    throw new Error(`Match history request failed with HTTP ${res.status}`);
  }

  const data = await res.json();
  return Array.isArray(data) ? data : [];
}

async function fetchMatchMetadata(matchId) {
  if (!matchId) return null;
  try {
    const url = `${API_BASE}/matches/${matchId}/metadata`;
    const res = await fetchWithRetry(
      url,
      { headers: { Accept: 'application/json' } },
      { retries: 2, timeoutMs: 15000 }
    );
    if (!res.ok) return null;
    const data = await res.json();
    return data?.match_info || null;
  } catch {
    return null;
  }
}

function buildHeroReplayQuery(heroId, abilityIds) {
  const safeHeroId = Number(heroId);
  const safeAbilityIds = (abilityIds || [])
    .map((id) => Number(id))
    .filter((id) => Number.isFinite(id) && id > 0);
  const abilityList = safeAbilityIds.length > 0 ? safeAbilityIds.join(', ') : '0';

  return `
WITH hero_pawns AS (
  SELECT DISTINCT entity_index
  FROM CCitadelPlayerPawn
  WHERE m_nHeroID = ${safeHeroId}
)
SELECT
  'kill' AS event_type,
  k.tick AS tick,
  k.entindex_victim AS victim_ent,
  k.killer_ability_id AS ability_id,
  0 AS damage
FROM HeroKilledEvent k
JOIN hero_pawns hp ON k.entindex_attacker = hp.entity_index
UNION ALL
SELECT
  'damage' AS event_type,
  d.tick AS tick,
  d.entindex_victim AS victim_ent,
  d.ability_id AS ability_id,
  d.damage AS damage
FROM DamageEvent d
JOIN hero_pawns hp ON d.entindex_attacker = hp.entity_index
WHERE d.ability_id IN (${abilityList})
  AND d.damage > 0
ORDER BY tick ASC
`.trim();
}

function isZstdBuffer(bytes) {
  return (
    bytes.length >= 4 && bytes[0] === 0x28 && bytes[1] === 0xb5 && bytes[2] === 0x2f && bytes[3] === 0xfd
  );
}

async function fetchReplayEvents(
  matchId,
  heroId,
  abilityIds,
  { pollIntervalMs = 4000, maxAttempts = 25 } = {}
) {
  if (!matchId || !heroId) return null;
  const query = buildHeroReplayQuery(heroId, abilityIds);

  try {
    const submitRes = await fetchWithRetry(
      `${API_BASE}/matches/demo/query`,
      {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json'
        },
        body: JSON.stringify({
          match_id: Number(matchId),
          query,
          format: 'ndjson'
        })
      },
      { retries: 2, timeoutMs: 15000 }
    );

    if (submitRes.status !== 200 && submitRes.status !== 202) {
      return null;
    }

    const job = await submitRes.json();
    if (!job?.job_id) return null;

    let resultUrl = job.result_url || null;
    let status = job.status;

    for (let attempt = 0; attempt < maxAttempts && status !== 'done'; attempt++) {
      if (status === 'failed') return null;
      await new Promise((resolve) => setTimeout(resolve, pollIntervalMs));

      const pollRes = await fetch(`${API_BASE}/matches/demo/query/${encodeURIComponent(job.job_id)}`, {
        headers: { Accept: 'application/json' },
        signal: AbortSignal.timeout(15000)
      });
      if (!pollRes.ok) return null;

      const pollData = await pollRes.json();
      status = pollData.status;
      resultUrl = pollData.result_url || null;
    }

    if (status !== 'done' || !resultUrl) {
      return null;
    }

    const artifactRes = await fetch(resultUrl, { signal: AbortSignal.timeout(30000) });
    if (!artifactRes.ok) return null;

    const rawBytes = new Uint8Array(await artifactRes.arrayBuffer());
    const textBytes = resultUrl.endsWith('.zst') || isZstdBuffer(rawBytes) ? decompress(rawBytes) : rawBytes;
    const text = new TextDecoder('utf-8').decode(textBytes);

    const events = [];
    for (const line of text.split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      events.push(JSON.parse(trimmed));
    }
    return events;
  } catch {
    return null;
  }
}

module.exports = {
  API_BASE,
  FALLBACK_HEROES,
  normalizeSteamId,
  buildHeroMaps,
  fetchHeroes,
  searchSteamPlayers,
  fetchMatchHistory,
  fetchMatchMetadata,
  buildHeroReplayQuery,
  fetchReplayEvents
};

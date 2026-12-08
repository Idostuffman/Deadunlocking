function isWin(match) {
  return match && match.player_match_outcome === 1;
}

function resolveAllowedHeroIds(rule, heroesByName) {
  const ids = new Set();
  if (Array.isArray(rule.heroIds)) {
    for (const id of rule.heroIds) {
      if (typeof id === 'number') ids.add(id);
    }
  }
  if (Array.isArray(rule.heroNames)) {
    for (const name of rule.heroNames) {
      const hero = heroesByName?.[String(name).toLowerCase()];
      if (hero && typeof hero.id === 'number') {
        ids.add(hero.id);
      }
    }
  }
  return ids;
}

function matchesHeroFilter(match, rule, heroesByName) {
  const hasHeroIds = Array.isArray(rule.heroIds) && rule.heroIds.length > 0;
  const hasHeroNames = Array.isArray(rule.heroNames) && rule.heroNames.length > 0;
  if (!hasHeroIds && !hasHeroNames) return true;

  const allowedIds = resolveAllowedHeroIds(rule, heroesByName);
  return allowedIds.has(match.hero_id);
}

function getCumulativeStatValue(match, stat) {
  switch (stat) {
    case 'kills':
      return Number(match.player_kills || 0);
    case 'assists':
      return Number(match.player_assists || 0);
    case 'kills_plus_assists':
      return Number(match.player_kills || 0) + Number(match.player_assists || 0);
    case 'denies':
      return Number(match.denies || 0);
    case 'last_hits':
      return Number(match.last_hits || 0);
    case 'wins':
      return isWin(match) ? 1 : 0;
    case 'matches':
    default:
      return 1;
  }
}

function getSingleMatchPrimaryMetric(match, rule) {
  const kills = Number(match.player_kills || 0);
  const assists = Number(match.player_assists || 0);
  const ka = kills + assists;

  if (typeof rule.minKillsPlusAssists === 'number') {
    return { value: ka, target: rule.minKillsPlusAssists };
  }
  if (typeof rule.minKills === 'number') {
    return { value: kills, target: rule.minKills };
  }
  if (typeof rule.minAssists === 'number') {
    return { value: assists, target: rule.minAssists };
  }
  if (typeof rule.minDenies === 'number') {
    return { value: Number(match.denies || 0), target: rule.minDenies };
  }
  if (typeof rule.minLastHits === 'number') {
    return { value: Number(match.last_hits || 0), target: rule.minLastHits };
  }
  if (typeof rule.minNetWorth === 'number') {
    return { value: Number(match.net_worth || 0), target: rule.minNetWorth };
  }
  return { value: 1, target: 1 };
}

function matchPassesSingleMatchRule(match, rule, heroesByName) {
  if (!matchesHeroFilter(match, rule, heroesByName)) return false;
  if (rule.winOnly && !isWin(match)) return false;

  const kills = Number(match.player_kills || 0);
  const assists = Number(match.player_assists || 0);
  const deaths = Number(match.player_deaths || 0);
  const denies = Number(match.denies || 0);
  const lastHits = Number(match.last_hits || 0);
  const netWorth = Number(match.net_worth || 0);

  if (typeof rule.minKills === 'number' && kills < rule.minKills) return false;
  if (typeof rule.minAssists === 'number' && assists < rule.minAssists) return false;
  if (typeof rule.minKillsPlusAssists === 'number' && kills + assists < rule.minKillsPlusAssists) return false;
  if (typeof rule.maxDeaths === 'number' && deaths > rule.maxDeaths) return false;
  if (typeof rule.minDenies === 'number' && denies < rule.minDenies) return false;
  if (typeof rule.minLastHits === 'number' && lastHits < rule.minLastHits) return false;
  if (typeof rule.minNetWorth === 'number' && netWorth < rule.minNetWorth) return false;

  return true;
}

function evaluateAchievements({ achievements = [], matches = [], heroesByName = {}, previousUnlocks = {}, minStartTime = 0 }) {
  const cutoff = Number(minStartTime || 0);
  const eligibleMatches = matches.filter((m) => Number(m.start_time || 0) >= cutoff);
  const sortedMatches = [...eligibleMatches].sort((a, b) => Number(a.start_time || 0) - Number(b.start_time || 0));
  const unlocks = { ...previousUnlocks };
  const progressMap = {};
  const newlyUnlocked = [];

  for (const achievement of achievements) {
    const rule = achievement.rule || {};
    const wasUnlocked = Boolean(unlocks[achievement.id]);

    let current = 0;
    let target = 1;
    let qualifyingMatchId = null;

    if (rule.type === 'single_match') {
      const primary = getSingleMatchPrimaryMetric({}, rule);
      target = primary.target;

      for (const match of sortedMatches) {
        if (!matchesHeroFilter(match, rule, heroesByName)) continue;
        if (rule.winOnly && !isWin(match)) continue;

        const metric = getSingleMatchPrimaryMetric(match, rule);
        if (metric.value > current) {
          current = metric.value;
        }

        if (qualifyingMatchId === null && matchPassesSingleMatchRule(match, rule, heroesByName)) {
          qualifyingMatchId = match.match_id;
          current = Math.max(current, target);
        }
      }
    } else if (rule.type === 'cumulative') {
      target = Math.max(1, Number(rule.target || 1));

      for (const match of sortedMatches) {
        if (!matchesHeroFilter(match, rule, heroesByName)) continue;
        if (rule.winOnly && !isWin(match)) continue;

        current += getCumulativeStatValue(match, rule.stat);
        if (qualifyingMatchId === null && current >= target) {
          qualifyingMatchId = match.match_id;
        }
      }
    }

    const earnedNow = qualifyingMatchId !== null;
    if (!wasUnlocked && earnedNow) {
      unlocks[achievement.id] = {
        unlockedAt: new Date().toISOString(),
        matchId: qualifyingMatchId,
        source: 'match'
      };
      newlyUnlocked.push(achievement);
    }

    const isUnlocked = Boolean(unlocks[achievement.id]);
    const clampedCurrent = isUnlocked ? Math.max(current, target) : Math.min(current, target);

    progressMap[achievement.id] = {
      current: clampedCurrent,
      target,
      unlocked: isUnlocked,
      unlockInfo: unlocks[achievement.id] || null
    };
  }

  return {
    unlocks,
    progressMap,
    newlyUnlocked,
    trackedMatchCount: eligibleMatches.length
  };
}

module.exports = {
  isWin,
  matchesHeroFilter,
  evaluateAchievements
};

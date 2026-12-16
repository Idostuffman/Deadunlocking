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
    case 'net_worth':
      return Number(match.net_worth || 0);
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

  if (typeof rule.minKills === 'number' && typeof rule.minAssists === 'number') {
    return {
      value: Math.min(kills, rule.minKills) + Math.min(assists, rule.minAssists),
      target: rule.minKills + rule.minAssists
    };
  }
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
  if (typeof rule.minDurationSec === 'number') {
    return { value: Number(match.match_duration_s || 0), target: rule.minDurationSec };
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
  if (typeof rule.minDurationSec === 'number' && Number(match.match_duration_s || 0) < rule.minDurationSec) {
    return false;
  }

  return true;
}

function findMatchPlayer(matchInfo, match) {
  if (!matchInfo || !Array.isArray(matchInfo.players)) return null;
  return (
    matchInfo.players.find((p) => p.account_id === match.account_id) ||
    matchInfo.players.find((p) => p.hero_id === match.hero_id) ||
    null
  );
}

function resolveHeroNameSet(names, heroesByName) {
  const ids = new Set();
  if (!Array.isArray(names)) return ids;
  for (const name of names) {
    const hero = heroesByName?.[String(name).toLowerCase()];
    if (hero && typeof hero.id === 'number') {
      ids.add(hero.id);
    }
  }
  return ids;
}

function evaluateKillHero(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const targetHeroIds = resolveHeroNameSet(rule.targetHeroNames, heroesByName);
  const target = Math.max(1, Number(rule.target || 1));
  let current = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    for (const p of matchInfo.players) {
      if (p.team === player.team || !targetHeroIds.has(p.hero_id)) continue;
      for (const d of p.death_details || []) {
        if (d.killer_player_slot === player.player_slot) {
          current += 1;
          if (qualifyingMatchId === null && current >= target) {
            qualifyingMatchId = match.match_id;
          }
        }
      }
    }
  }

  return { current, target, qualifyingMatchId };
}

function evaluateKilledByHero(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const killerHeroIds = resolveHeroNameSet(rule.killerHeroNames, heroesByName);
  const target = Math.max(1, Number(rule.target || 1));
  let current = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const slotToPlayer = new Map(matchInfo.players.map((p) => [p.player_slot, p]));
    for (const d of player.death_details || []) {
      const killer = slotToPlayer.get(d.killer_player_slot);
      if (killer && killer.team !== player.team && killerHeroIds.has(killer.hero_id)) {
        current += 1;
        if (qualifyingMatchId === null && current >= target) {
          qualifyingMatchId = match.match_id;
        }
      }
    }
  }

  return { current, target, qualifyingMatchId };
}

function evaluateMutualKillHero(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const targetHeroIds = resolveHeroNameSet(rule.targetHeroNames, heroesByName);
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const slotToPlayer = new Map(matchInfo.players.map((p) => [p.player_slot, p]));
    let killedTarget = false;
    let killedByTarget = false;

    for (const p of matchInfo.players) {
      if (p.team === player.team || !targetHeroIds.has(p.hero_id)) continue;
      for (const d of p.death_details || []) {
        if (d.killer_player_slot === player.player_slot) {
          killedTarget = true;
        }
      }
    }

    for (const d of player.death_details || []) {
      const killer = slotToPlayer.get(d.killer_player_slot);
      if (killer && killer.team !== player.team && targetHeroIds.has(killer.hero_id)) {
        killedByTarget = true;
      }
    }

    const score = (killedTarget ? 1 : 0) + (killedByTarget ? 1 : 0);
    if (score > best) best = score;
    if (qualifyingMatchId === null && killedTarget && killedByTarget) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target: 2, qualifyingMatchId };
}

function evaluateWithAllyHero(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const allyHeroIds = resolveHeroNameSet(rule.allyHeroNames, heroesByName);
  const minAssists = Math.max(0, Number(rule.minAssists || 0));
  const target = Math.max(1, minAssists);
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const hasAlly = matchInfo.players.some(
      (p) => p.team === player.team && p.player_slot !== player.player_slot && allyHeroIds.has(p.hero_id)
    );
    if (!hasAlly) continue;

    const assists = Number(player.assists ?? match.player_assists ?? 0);
    if (assists > best) best = assists;
    if (qualifyingMatchId === null && assists >= minAssists) {
      qualifyingMatchId = match.match_id;
    }
  }

  if (minAssists === 0 && qualifyingMatchId !== null) {
    return { current: 1, target: 1, qualifyingMatchId };
  }
  return { current: best, target, qualifyingMatchId };
}

function getFinalPlayerStat(player, statName) {
  if (!player || !Array.isArray(player.stats) || player.stats.length === 0) return 0;
  return Number(player.stats[player.stats.length - 1]?.[statName] || 0);
}

function evaluateMostTeamStat(sortedMatches, rule, heroesByName, metadataByMatchId) {
  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const playerVal = getFinalPlayerStat(player, rule.stat);
    if (playerVal <= 0) continue;

    const teammates = matchInfo.players.filter(
      (p) => p.team === player.team && p.player_slot !== player.player_slot
    );
    const isHighest = teammates.every((t) => playerVal > getFinalPlayerStat(t, rule.stat));
    if (isHighest) {
      return { current: 1, target: 1, qualifyingMatchId: match.match_id };
    }
  }
  return { current: 0, target: 1, qualifyingMatchId: null };
}

function evaluateCumulativeMetaStat(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 1));
  let current = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    current += getFinalPlayerStat(player, rule.stat);
    if (qualifyingMatchId === null && current >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current, target, qualifyingMatchId };
}

function evaluateSingleMatchMetaStat(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 1));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const assists = Number(match.player_assists ?? player.assists ?? 0);
    const deaths = Number(match.player_deaths ?? player.deaths ?? 0);
    if (typeof rule.minAssists === 'number' && assists < rule.minAssists) continue;
    if (typeof rule.maxDeaths === 'number' && deaths > rule.maxDeaths) continue;

    const val = getFinalPlayerStat(player, rule.stat);
    if (val > best) best = val;
    if (qualifyingMatchId === null && val >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateRepeatKillWindow(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 2));
  const hasWindow = typeof rule.windowSec === 'number';
  const windowSec = hasWindow ? Math.max(1, Number(rule.windowSec)) : 0;

  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    for (const enemy of matchInfo.players) {
      if (enemy.team === player.team) continue;
      const times = (enemy.death_details || [])
        .filter((d) => d.killer_player_slot === player.player_slot)
        .map((d) => Number(d.game_time_s || 0))
        .sort((a, b) => a - b);

      if (times.length === 0) continue;

      let maxCount = times.length;
      if (hasWindow) {
        maxCount = 0;
        let left = 0;
        for (let right = 0; right < times.length; right++) {
          while (times[right] - times[left] > windowSec) {
            left += 1;
          }
          const count = right - left + 1;
          if (count > maxCount) maxCount = count;
        }
      }

      if (maxCount > best) best = maxCount;
      if (qualifyingMatchId === null && maxCount >= target) {
        qualifyingMatchId = match.match_id;
      }
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateComebackSouls(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const deficit = Math.max(1, Number(rule.deficit || 10000));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player || !Array.isArray(player.stats) || player.stats.length === 0) continue;

    for (let i = 0; i < player.stats.length; i++) {
      let allySouls = 0;
      let enemySouls = 0;
      for (const p of matchInfo.players) {
        const nw = Number(p.stats?.[i]?.net_worth || 0);
        if (p.team === player.team) {
          allySouls += nw;
        } else {
          enemySouls += nw;
        }
      }
      const diff = enemySouls - allySouls;
      if (diff > best) best = diff;
      if (qualifyingMatchId === null && diff >= deficit) {
        qualifyingMatchId = match.match_id;
      }
    }
  }

  return { current: best, target: deficit, qualifyingMatchId };
}

function evaluateWinStreak(sortedMatches, rule, heroesByName) {
  const target = Math.max(1, Number(rule.target || 1));
  let streak = 0;
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (isWin(match)) {
      streak += 1;
      if (streak > best) best = streak;
      if (qualifyingMatchId === null && streak >= target) {
        qualifyingMatchId = match.match_id;
      }
    } else {
      streak = 0;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateMoreAssistsThanKills(sortedMatches, rule, heroesByName) {
  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;
    if (Number(match.player_assists || 0) > Number(match.player_kills || 0)) {
      return { current: 1, target: 1, qualifyingMatchId: match.match_id };
    }
  }
  return { current: 0, target: 1, qualifyingMatchId: null };
}

function evaluateMultikillWindow(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 2));
  const windowSec = Math.max(1, Number(rule.windowSec || 5));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const killTimes = [];
    for (const enemy of matchInfo.players) {
      if (enemy.team === player.team) continue;
      for (const d of enemy.death_details || []) {
        if (d.killer_player_slot === player.player_slot) {
          killTimes.push(Number(d.game_time_s || 0));
        }
      }
    }
    killTimes.sort((a, b) => a - b);

    let left = 0;
    for (let right = 0; right < killTimes.length; right++) {
      while (killTimes[right] - killTimes[left] > windowSec) {
        left += 1;
      }
      const count = right - left + 1;
      if (count > best) best = count;
      if (qualifyingMatchId === null && count >= target) {
        qualifyingMatchId = match.match_id;
      }
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateLowestTeamDeaths(sortedMatches, rule, heroesByName, metadataByMatchId) {
  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const teammates = matchInfo.players.filter(
      (p) => p.team === player.team && p.player_slot !== player.player_slot
    );
    const playerDeaths = Number(player.deaths || 0);
    if (teammates.every((t) => playerDeaths <= Number(t.deaths || 0))) {
      return { current: 1, target: 1, qualifyingMatchId: match.match_id };
    }
  }
  return { current: 0, target: 1, qualifyingMatchId: null };
}

function evaluateRepeatDeathBySameEnemy(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 5));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const slotToPlayer = new Map(matchInfo.players.map((p) => [p.player_slot, p]));
    const counts = new Map();

    for (const d of player.death_details || []) {
      const killer = slotToPlayer.get(d.killer_player_slot);
      if (!killer || killer.team === player.team) continue;
      const next = (counts.get(killer.player_slot) || 0) + 1;
      counts.set(killer.player_slot, next);
      if (next > best) best = next;
      if (qualifyingMatchId === null && next >= target) {
        qualifyingMatchId = match.match_id;
      }
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateNoItemsBought(sortedMatches, rule, heroesByName, metadataByMatchId) {
  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const bought = (player.items || []).filter((i) => Number(i.game_time_s || 0) > 0);
    if (bought.length === 0) {
      return { current: 1, target: 1, qualifyingMatchId: match.match_id };
    }
  }
  return { current: 0, target: 1, qualifyingMatchId: null };
}

function evaluateKillHeroSingleMatch(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const targetHeroIds = resolveHeroNameSet(rule.targetHeroNames, heroesByName);
  const target = Math.max(1, Number(rule.target || 1));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;
    if (typeof rule.maxDeaths === 'number' && Number(match.player_deaths || 0) > rule.maxDeaths) {
      continue;
    }

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    let count = 0;
    for (const p of matchInfo.players) {
      if (p.team === player.team || !targetHeroIds.has(p.hero_id)) continue;
      for (const d of p.death_details || []) {
        if (d.killer_player_slot === player.player_slot) {
          count += 1;
        }
      }
    }

    if (count > best) best = count;
    if (qualifyingMatchId === null && count >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateKillAllHeroesSingleMatch(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const targetHeroIds = resolveHeroNameSet(rule.targetHeroNames, heroesByName);
  const target = Math.max(1, targetHeroIds.size);
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const killedIds = new Set();
    for (const p of matchInfo.players) {
      if (p.team === player.team || !targetHeroIds.has(p.hero_id)) continue;
      const killed = (p.death_details || []).some((d) => d.killer_player_slot === player.player_slot);
      if (killed) killedIds.add(p.hero_id);
    }

    if (killedIds.size > best) best = killedIds.size;
    if (qualifyingMatchId === null && killedIds.size >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateKillDistinctHeroes(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 5));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const killedHeroIds = new Set();
    for (const p of matchInfo.players) {
      if (p.team === player.team) continue;
      const killedByPlayer = (p.death_details || []).some(
        (d) => d.killer_player_slot === player.player_slot
      );
      if (killedByPlayer) {
        killedHeroIds.add(p.hero_id);
      }
    }

    if (killedHeroIds.size > best) best = killedHeroIds.size;
    if (qualifyingMatchId === null && killedHeroIds.size >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function getMatchingDamageMatrixIndices(damageMatrix, abilityClassName, allowedStatTypes) {
  const sourceNames = damageMatrix?.source_details?.source_name || [];
  const statTypes = damageMatrix?.source_details?.stat_type;
  const hasStatTypes = Array.isArray(statTypes) && statTypes.length === sourceNames.length;
  const matchingIndices = new Set();

  sourceNames.forEach((name, idx) => {
    if (name === abilityClassName && (!hasStatTypes || allowedStatTypes.has(statTypes[idx]))) {
      matchingIndices.add(idx);
    }
  });

  return matchingIndices;
}

function countAbilityHitEnemies(matchInfo, player, abilityClassName) {
  if (!matchInfo || !Array.isArray(matchInfo.players) || !matchInfo.damage_matrix) return 0;

  const enemySlots = new Set(
    matchInfo.players.filter((p) => p.team !== player.team).map((p) => p.player_slot)
  );
  if (enemySlots.size === 0) return 0;

  const matchingIndices = getMatchingDamageMatrixIndices(
    matchInfo.damage_matrix,
    abilityClassName,
    new Set([0])
  );
  const dealer = (matchInfo.damage_matrix.damage_dealers || []).find(
    (d) => d.dealer_player_slot === player.player_slot
  );
  if (!dealer || !Array.isArray(dealer.damage_sources)) return 0;

  const hitEnemies = new Set();
  for (const src of dealer.damage_sources) {
    if (!matchingIndices.has(src.source_details_index)) continue;
    for (const tp of src.damage_to_players || []) {
      if (!enemySlots.has(tp.target_player_slot)) continue;
      if (Array.isArray(tp.damage) && tp.damage.some((d) => Number(d) > 0)) {
        hitEnemies.add(tp.target_player_slot);
      }
    }
  }

  return hitEnemies.size;
}

function sumDamageMatrixForSlots(matchInfo, player, abilityClassName, allowedStatTypes, targetSlots) {
  if (!matchInfo?.damage_matrix || targetSlots.size === 0) return 0;

  const matchingIndices = getMatchingDamageMatrixIndices(
    matchInfo.damage_matrix,
    abilityClassName,
    allowedStatTypes
  );
  if (matchingIndices.size === 0) return 0;

  const dealer = (matchInfo.damage_matrix.damage_dealers || []).find(
    (d) => d.dealer_player_slot === player.player_slot
  );
  if (!dealer || !Array.isArray(dealer.damage_sources)) return 0;

  let total = 0;
  for (const src of dealer.damage_sources) {
    if (!matchingIndices.has(src.source_details_index)) continue;
    for (const tp of src.damage_to_players || []) {
      if (!targetSlots.has(tp.target_player_slot)) continue;
      if (Array.isArray(tp.damage) && tp.damage.length > 0) {
        total += Number(tp.damage[tp.damage.length - 1] || 0);
      }
    }
  }

  return total;
}

function evaluateAbilityHitAllEnemies(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const hasMinTargets = typeof rule.minTargets === 'number';
  let current = 0;
  let target = hasMinTargets ? Math.max(1, Number(rule.minTargets)) : 6;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player || !matchInfo?.damage_matrix) continue;

    const enemyCount = matchInfo.players.filter((p) => p.team !== player.team).length;
    if (enemyCount === 0) continue;

    const required = hasMinTargets ? Math.min(enemyCount, Math.max(1, Number(rule.minTargets))) : enemyCount;
    if (!hasMinTargets) target = enemyCount;

    const hitCount = countAbilityHitEnemies(matchInfo, player, rule.abilityClassName);
    if (hitCount > current) {
      current = hitCount;
    }
    if (qualifyingMatchId === null && hitCount >= required) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current, target, qualifyingMatchId };
}

function evaluateAbilityDamageSingleMatch(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 1000));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const kills = Number(match.player_kills || 0);
    const assists = Number(match.player_assists || 0);
    const deaths = Number(match.player_deaths || 0);
    if (typeof rule.minKills === 'number' && kills < rule.minKills) continue;
    if (typeof rule.minAssists === 'number' && assists < rule.minAssists) continue;
    if (typeof rule.maxDeaths === 'number' && deaths > rule.maxDeaths) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const enemySlots = new Set(
      matchInfo.players.filter((p) => p.team !== player.team).map((p) => p.player_slot)
    );
    const total = sumDamageMatrixForSlots(
      matchInfo,
      player,
      rule.abilityClassName,
      new Set([0]),
      enemySlots
    );

    if (total > best) best = total;
    if (qualifyingMatchId === null && total >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateAbilityHealSingleMatch(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 500));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const targetSlots =
      rule.healTarget === 'self'
        ? new Set([player.player_slot])
        : new Set(
            matchInfo.players
              .filter((p) => p.team === player.team && p.player_slot !== player.player_slot)
              .map((p) => p.player_slot)
          );

    const total = sumDamageMatrixForSlots(
      matchInfo,
      player,
      rule.abilityClassName,
      new Set([1, 5]),
      targetSlots
    );

    if (total > best) best = total;
    if (qualifyingMatchId === null && total >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateRevengeAfterDeath(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const targetHeroIds = resolveHeroNameSet(rule.targetHeroNames, heroesByName);
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const slotToPlayer = new Map(matchInfo.players.map((p) => [p.player_slot, p]));
    let earliestDeathTime = null;
    for (const d of player.death_details || []) {
      const killer = slotToPlayer.get(d.killer_player_slot);
      if (killer && killer.team !== player.team && targetHeroIds.has(killer.hero_id)) {
        const t = Number(d.game_time_s || 0);
        if (earliestDeathTime === null || t < earliestDeathTime) {
          earliestDeathTime = t;
        }
      }
    }

    if (earliestDeathTime === null) continue;
    if (best < 1) best = 1;

    let revenged = false;
    for (const enemy of matchInfo.players) {
      if (enemy.team === player.team || !targetHeroIds.has(enemy.hero_id)) continue;
      for (const d of enemy.death_details || []) {
        if (d.killer_player_slot === player.player_slot && Number(d.game_time_s || 0) > earliestDeathTime) {
          revenged = true;
          break;
        }
      }
      if (revenged) break;
    }

    if (revenged) {
      best = 2;
      if (qualifyingMatchId === null) {
        qualifyingMatchId = match.match_id;
      }
    }
  }

  return { current: best, target: 2, qualifyingMatchId };
}

function evaluateRevengeAllyKills(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 3));
  const windowSec = Math.max(1, Number(rule.windowSec || 60));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const allyDeathTimes = [];
    for (const ally of matchInfo.players) {
      if (ally.team !== player.team || ally.player_slot === player.player_slot) continue;
      for (const d of ally.death_details || []) {
        allyDeathTimes.push(Number(d.game_time_s || 0));
      }
    }
    if (allyDeathTimes.length === 0) continue;

    let revengeCount = 0;
    for (const enemy of matchInfo.players) {
      if (enemy.team === player.team) continue;
      for (const d of enemy.death_details || []) {
        if (d.killer_player_slot !== player.player_slot) continue;
        const killTime = Number(d.game_time_s || 0);
        const isRevenge = allyDeathTimes.some(
          (deathTime) => killTime >= deathTime && killTime - deathTime <= windowSec
        );
        if (isRevenge) revengeCount += 1;
      }
    }

    if (revengeCount > best) best = revengeCount;
    if (qualifyingMatchId === null && revengeCount >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateKillStreakSingleMatch(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 3));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const events = [];
    for (const enemy of matchInfo.players) {
      if (enemy.team === player.team) continue;
      for (const d of enemy.death_details || []) {
        if (d.killer_player_slot === player.player_slot) {
          events.push({ time: Number(d.game_time_s || 0), isKill: true });
        }
      }
    }
    for (const d of player.death_details || []) {
      events.push({ time: Number(d.game_time_s || 0), isKill: false });
    }
    events.sort((a, b) => (a.time !== b.time ? a.time - b.time : (a.isKill ? 1 : -1)));

    let streak = 0;
    let maxStreak = 0;
    for (const ev of events) {
      if (ev.isKill) {
        streak += 1;
        if (streak > maxStreak) maxStreak = streak;
      } else {
        streak = 0;
      }
    }

    if (maxStreak > best) best = maxStreak;
    if (qualifyingMatchId === null && maxStreak >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target, qualifyingMatchId };
}

function evaluateStreetBrawlWins(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const target = Math.max(1, Number(rule.target || 5));
  let current = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (!isWin(match)) continue;
    const isStreetBrawl =
      match.brawl_score_team0 != null ||
      match.game_mode === 4 ||
      Boolean(metadataByMatchId?.[match.match_id]?.is_street_brawl);
    if (!isStreetBrawl) continue;

    current += 1;
    if (qualifyingMatchId === null && current >= target) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current, target, qualifyingMatchId };
}

function evaluateReplayAbilityKill(
  sortedMatches,
  rule,
  heroesByName,
  replayEventsByMatchId,
  metadataByMatchId
) {
  const targetAbilityId = Number(rule.abilityId);
  const minKills = Math.max(1, Number(rule.minKills || 1));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;
    if (typeof rule.minAssists === 'number' && Number(match.player_assists || 0) < rule.minAssists) {
      continue;
    }

    if (rule.requireAbilityHitClassName) {
      const matchInfo = metadataByMatchId?.[match.match_id];
      const player = findMatchPlayer(matchInfo, match);
      if (!player) continue;
      const minTargets = Math.max(1, Number(rule.requireAbilityHitMinTargets || 3));
      if (countAbilityHitEnemies(matchInfo, player, rule.requireAbilityHitClassName) < minTargets) {
        continue;
      }
    }

    const events = replayEventsByMatchId?.[match.match_id];
    if (!Array.isArray(events)) continue;

    const killCount = events.filter(
      (ev) => ev.event_type === 'kill' && Number(ev.ability_id) === targetAbilityId
    ).length;

    if (killCount > best) best = killCount;
    if (qualifyingMatchId === null && killCount >= minKills) {
      qualifyingMatchId = match.match_id;
    }
  }

  return { current: best, target: minKills, qualifyingMatchId };
}

function evaluateReplayKillAfterAbility(sortedMatches, rule, heroesByName, replayEventsByMatchId) {
  const targetAbilityId = Number(rule.abilityId);
  const windowTicks = Math.max(1, Number(rule.windowTicks || 640));

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;
    const events = replayEventsByMatchId?.[match.match_id];
    if (!Array.isArray(events)) continue;

    const kills = events.filter((ev) => ev.event_type === 'kill');
    const abilityHits = events.filter(
      (ev) => ev.event_type === 'damage' && Number(ev.ability_id) === targetAbilityId && Number(ev.damage) > 0
    );

    for (const kill of kills) {
      const killTick = Number(kill.tick);
      const hitBeforeKill = abilityHits.some(
        (hit) =>
          hit.victim_ent === kill.victim_ent &&
          killTick >= Number(hit.tick) &&
          killTick - Number(hit.tick) <= windowTicks
      );
      if (hitBeforeKill) {
        return { current: 1, target: 1, qualifyingMatchId: match.match_id };
      }
    }
  }
  return { current: 0, target: 1, qualifyingMatchId: null };
}

function evaluateComebackKills(sortedMatches, rule, heroesByName, metadataByMatchId) {
  const deficit = Math.max(1, Number(rule.deficit || 3));
  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;

    const matchInfo = metadataByMatchId?.[match.match_id];
    const player = findMatchPlayer(matchInfo, match);
    if (!player) continue;

    const events = [];
    for (const p of matchInfo.players) {
      const isEnemy = p.team !== player.team;
      for (const d of p.death_details || []) {
        events.push({ time: Number(d.game_time_s || 0), allyKill: isEnemy });
      }
    }
    events.sort((a, b) => a.time - b.time);

    let allyKills = 0;
    let enemyKills = 0;
    for (const ev of events) {
      if (ev.allyKill) {
        allyKills += 1;
      } else {
        enemyKills += 1;
      }
      const diff = enemyKills - allyKills;
      if (diff > best) best = diff;
      if (qualifyingMatchId === null && diff >= deficit) {
        qualifyingMatchId = match.match_id;
      }
    }
  }

  return { current: best, target: deficit, qualifyingMatchId };
}

function evaluateReplayAbilityMultiKill(sortedMatches, rule, heroesByName, replayEventsByMatchId) {
  const targetAbilityId = Number(rule.abilityId);
  const minKills = Math.max(1, Number(rule.minKills || 2));
  const windowTicks = Math.max(1, Number(rule.windowTicks || 384));

  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;
    const events = replayEventsByMatchId?.[match.match_id];
    if (!Array.isArray(events)) continue;

    const kills = events
      .filter((ev) => ev.event_type === 'kill' && Number(ev.ability_id) === targetAbilityId)
      .sort((a, b) => Number(a.tick) - Number(b.tick));

    let left = 0;
    for (let right = 0; right < kills.length; right++) {
      while (Number(kills[right].tick) - Number(kills[left].tick) > windowTicks) {
        left += 1;
      }
      const count = right - left + 1;
      if (count > best) best = count;
      if (qualifyingMatchId === null && count >= minKills) {
        qualifyingMatchId = match.match_id;
      }
    }
  }

  return { current: best, target: minKills, qualifyingMatchId };
}

function evaluateReplayAbilityMultiHit(sortedMatches, rule, heroesByName, replayEventsByMatchId) {
  const targetAbilityId = Number(rule.abilityId);
  const minTargets = Math.max(1, Number(rule.minTargets || 4));
  const windowTicks = Math.max(1, Number(rule.windowTicks || 512));

  let best = 0;
  let qualifyingMatchId = null;

  for (const match of sortedMatches) {
    if (!matchesHeroFilter(match, rule, heroesByName)) continue;
    if (rule.winOnly && !isWin(match)) continue;
    const events = replayEventsByMatchId?.[match.match_id];
    if (!Array.isArray(events)) continue;

    const hits = events
      .filter((ev) => ev.event_type === 'damage' && Number(ev.ability_id) === targetAbilityId && Number(ev.damage) > 0)
      .sort((a, b) => Number(a.tick) - Number(b.tick));

    let left = 0;
    const counts = new Map();

    for (let right = 0; right < hits.length; right++) {
      const victim = hits[right].victim_ent;
      counts.set(victim, (counts.get(victim) || 0) + 1);

      while (Number(hits[right].tick) - Number(hits[left].tick) > windowTicks) {
        const leftVictim = hits[left].victim_ent;
        const nextCount = (counts.get(leftVictim) || 0) - 1;
        if (nextCount <= 0) {
          counts.delete(leftVictim);
        } else {
          counts.set(leftVictim, nextCount);
        }
        left += 1;
      }

      if (counts.size > best) {
        best = counts.size;
      }
      if (qualifyingMatchId === null && counts.size >= minTargets) {
        qualifyingMatchId = match.match_id;
      }
    }
  }

  return { current: best, target: minTargets, qualifyingMatchId };
}

function evaluateAchievements({
  achievements = [],
  matches = [],
  heroesByName = {},
  previousUnlocks = {},
  minStartTime = 0,
  metadataByMatchId = {},
  replayEventsByMatchId = {}
}) {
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
    } else if (rule.type === 'kill_hero') {
      const res = evaluateKillHero(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'killed_by_hero') {
      const res = evaluateKilledByHero(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'mutual_kill_hero') {
      const res = evaluateMutualKillHero(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'with_ally_hero') {
      const res = evaluateWithAllyHero(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'kill_distinct_heroes') {
      const res = evaluateKillDistinctHeroes(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'most_team_stat') {
      const res = evaluateMostTeamStat(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'cumulative_meta_stat') {
      const res = evaluateCumulativeMetaStat(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'single_match_meta_stat') {
      const res = evaluateSingleMatchMetaStat(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'repeat_kill_window') {
      const res = evaluateRepeatKillWindow(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'comeback_souls') {
      const res = evaluateComebackSouls(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'win_streak') {
      const res = evaluateWinStreak(sortedMatches, rule, heroesByName);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'more_assists_than_kills') {
      const res = evaluateMoreAssistsThanKills(sortedMatches, rule, heroesByName);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'multikill_window') {
      const res = evaluateMultikillWindow(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'lowest_team_deaths') {
      const res = evaluateLowestTeamDeaths(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'repeat_death_by_same_enemy') {
      const res = evaluateRepeatDeathBySameEnemy(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'no_items_bought') {
      const res = evaluateNoItemsBought(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'kill_hero_single_match') {
      const res = evaluateKillHeroSingleMatch(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'kill_all_heroes_single_match') {
      const res = evaluateKillAllHeroesSingleMatch(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'comeback_kills') {
      const res = evaluateComebackKills(sortedMatches, rule, heroesByName, metadataByMatchId);
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'replay_ability_multi_kill') {
      const replayResult = evaluateReplayAbilityMultiKill(
        sortedMatches,
        rule,
        heroesByName,
        replayEventsByMatchId
      );
      current = replayResult.current;
      target = replayResult.target;
      qualifyingMatchId = replayResult.qualifyingMatchId;
    } else if (rule.type === 'ability_hit_all_enemies') {
      const abilityResult = evaluateAbilityHitAllEnemies(
        sortedMatches,
        rule,
        heroesByName,
        metadataByMatchId
      );
      current = abilityResult.current;
      target = abilityResult.target;
      qualifyingMatchId = abilityResult.qualifyingMatchId;
    } else if (rule.type === 'ability_damage_single_match') {
      const res = evaluateAbilityDamageSingleMatch(
        sortedMatches,
        rule,
        heroesByName,
        metadataByMatchId
      );
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'ability_heal_single_match') {
      const res = evaluateAbilityHealSingleMatch(
        sortedMatches,
        rule,
        heroesByName,
        metadataByMatchId
      );
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'revenge_after_death') {
      const res = evaluateRevengeAfterDeath(
        sortedMatches,
        rule,
        heroesByName,
        metadataByMatchId
      );
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'revenge_ally_kills') {
      const res = evaluateRevengeAllyKills(
        sortedMatches,
        rule,
        heroesByName,
        metadataByMatchId
      );
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'kill_streak_single_match') {
      const res = evaluateKillStreakSingleMatch(
        sortedMatches,
        rule,
        heroesByName,
        metadataByMatchId
      );
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'street_brawl_wins') {
      const res = evaluateStreetBrawlWins(
        sortedMatches,
        rule,
        heroesByName,
        metadataByMatchId
      );
      current = res.current;
      target = res.target;
      qualifyingMatchId = res.qualifyingMatchId;
    } else if (rule.type === 'replay_ability_kill') {
      const replayResult = evaluateReplayAbilityKill(
        sortedMatches,
        rule,
        heroesByName,
        replayEventsByMatchId,
        metadataByMatchId
      );
      current = replayResult.current;
      target = replayResult.target;
      qualifyingMatchId = replayResult.qualifyingMatchId;
    } else if (rule.type === 'replay_kill_after_ability') {
      const replayResult = evaluateReplayKillAfterAbility(
        sortedMatches,
        rule,
        heroesByName,
        replayEventsByMatchId
      );
      current = replayResult.current;
      target = replayResult.target;
      qualifyingMatchId = replayResult.qualifyingMatchId;
    } else if (rule.type === 'replay_ability_multi_hit') {
      const replayResult = evaluateReplayAbilityMultiHit(
        sortedMatches,
        rule,
        heroesByName,
        replayEventsByMatchId
      );
      current = replayResult.current;
      target = replayResult.target;
      qualifyingMatchId = replayResult.qualifyingMatchId;
    } else if (rule.type === 'replay_only') {
      target = 1;
      current = 0;
      qualifyingMatchId = null;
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

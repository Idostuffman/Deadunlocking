function trimDamageMatrix(matrix, trackedPlayerSlot) {
  if (!matrix || !Array.isArray(matrix.damage_dealers)) return null;
  const srcNames = matrix.source_details?.source_name || [];
  const srcTypes = matrix.source_details?.stat_type;
  const hasTypes = Array.isArray(srcTypes) && srcTypes.length === srcNames.length;
  const ignoredCategories = new Set(['Ability', 'Bullet', 'Melee', 'Misc']);
  const allowedTypes = new Set([0, 1, 5]);

  const dealers =
    typeof trackedPlayerSlot === 'number'
      ? matrix.damage_dealers.filter((d) => d.dealer_player_slot === trackedPlayerSlot)
      : matrix.damage_dealers;

  const newNames = [];
  const newTypes = [];
  const oldToNewIdx = new Map();
  const compactDealers = [];

  for (const dealer of dealers) {
    const compactSources = [];
    for (const src of dealer.damage_sources || []) {
      const oldIdx = src.source_details_index;
      const name = srcNames[oldIdx];
      if (!name || ignoredCategories.has(name)) continue;
      const statType = hasTypes ? srcTypes[oldIdx] : 0;
      if (hasTypes && !allowedTypes.has(statType)) continue;

      const compactTargets = [];
      for (const tp of src.damage_to_players || []) {
        if (!Array.isArray(tp.damage) || tp.damage.length === 0) continue;
        const lastVal = Number(tp.damage[tp.damage.length - 1] || 0);
        if (lastVal > 0) {
          compactTargets.push({ target_player_slot: tp.target_player_slot, damage: [lastVal] });
        }
      }
      if (compactTargets.length === 0) continue;

      let mappedIdx = oldToNewIdx.get(oldIdx);
      if (mappedIdx === undefined) {
        mappedIdx = newNames.length;
        oldToNewIdx.set(oldIdx, mappedIdx);
        newNames.push(name);
        newTypes.push(statType);
      }
      compactSources.push({ source_details_index: mappedIdx, damage_to_players: compactTargets });
    }
    if (compactSources.length > 0) {
      compactDealers.push({ dealer_player_slot: dealer.dealer_player_slot, damage_sources: compactSources });
    }
  }

  return {
    source_details: {
      source_name: newNames,
      stat_type: newTypes
    },
    damage_dealers: compactDealers
  };
}

function trimMatchMetadata(meta, trackedAccountId = null) {
  if (!meta || !Array.isArray(meta.players)) return null;
  const trackedPlayer =
    trackedAccountId != null ? meta.players.find((p) => p.account_id === trackedAccountId) : null;
  return {
    players: meta.players.map((p) => {
      const rawStats = Array.isArray(p.stats) ? p.stats : [];
      const lastIdx = rawStats.length - 1;
      const hasBoughtItem = (p.items || []).some((i) => Number(i.game_time_s || 0) > 0);
      return {
        account_id: p.account_id,
        player_slot: p.player_slot,
        team: p.team,
        hero_id: p.hero_id,
        assists: p.assists,
        deaths: p.deaths,
        death_details: Array.isArray(p.death_details)
          ? p.death_details.map((d) => ({
              killer_player_slot: d.killer_player_slot,
              game_time_s: d.game_time_s
            }))
          : [],
        items: hasBoughtItem ? [{ game_time_s: 1 }] : [],
        stats: rawStats.map((s, idx) =>
          idx === lastIdx
            ? {
                net_worth: s.net_worth,
                boss_damage: s.boss_damage,
                player_damage: s.player_damage,
                player_healing: s.player_healing,
                headshot_kills: s.headshot_kills,
                ability_kills: s.ability_kills,
                melee_kills: s.melee_kills
              }
            : { net_worth: s.net_worth }
        )
      };
    }),
    damage_matrix: trimDamageMatrix(meta.damage_matrix, trackedPlayer?.player_slot),
    is_street_brawl: Boolean(
      meta.is_street_brawl ||
        meta.game_mode === 4 ||
        (Array.isArray(meta.street_brawl_rounds) && meta.street_brawl_rounds.length > 0)
    )
  };
}

module.exports = {
  trimDamageMatrix,
  trimMatchMetadata
};

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { normalizeSteamId, buildHeroMaps, FALLBACK_HEROES } = require('../src/engine/api');
const { evaluateAchievements } = require('../src/engine/evaluator');
const { loadState, saveState } = require('../src/engine/storage');

const achievements = JSON.parse(
  fs.readFileSync(path.join(__dirname, '..', 'data', 'achievements.json'), 'utf8')
);
const { byName: heroesByName } = buildHeroMaps(FALLBACK_HEROES);

test('normalizeSteamId parses SteamID3, bracketed SteamID3, SteamID64, and rejects invalid', () => {
  assert.equal(normalizeSteamId('123456789'), 123456789);
  assert.equal(normalizeSteamId('[U:1:123456789]'), 123456789);
  assert.equal(normalizeSteamId('76561198083722517'), 123456789);
  assert.equal(normalizeSteamId('not-an-id'), null);
  assert.equal(normalizeSteamId('0'), null);
  assert.equal(normalizeSteamId(''), null);
});

test('mina_pocket_5ka unlocks for Mina (2K/3A) and Pocket (5K/0A) but not Abrams or Mina (2K/2A)', () => {
  const minaFail = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 1, hero_id: 63, player_kills: 2, player_assists: 2, start_time: 100 }]
  });
  assert.equal(minaFail.progressMap.mina_pocket_5ka.unlocked, false);
  assert.equal(minaFail.progressMap.mina_pocket_5ka.current, 4);

  const abramsFail = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 2, hero_id: 6, player_kills: 10, player_assists: 5, start_time: 200 }]
  });
  assert.equal(abramsFail.progressMap.mina_pocket_5ka.unlocked, false);

  const minaPass = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 3, hero_id: 63, player_kills: 2, player_assists: 3, start_time: 300 }]
  });
  assert.equal(minaPass.progressMap.mina_pocket_5ka.unlocked, true);

  const pocketPass = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 4, hero_id: 50, player_kills: 5, player_assists: 0, start_time: 400 }]
  });
  assert.equal(pocketPass.progressMap.mina_pocket_5ka.unlocked, true);
});

test('cumulative kills across multiple Mina matches unlock mina_25_kills', () => {
  const matches = [
    { match_id: 10, hero_id: 63, player_kills: 12, player_assists: 1, start_time: 100 },
    { match_id: 11, hero_id: 50, player_kills: 15, player_assists: 2, start_time: 200 },
    { match_id: 12, hero_id: 63, player_kills: 13, player_assists: 4, start_time: 300 }
  ];

  const res = evaluateAchievements({ achievements, heroesByName, matches });
  assert.equal(res.progressMap.mina_25_kills.unlocked, true);
  assert.equal(res.progressMap.mina_25_kills.current, 25);
  assert.equal(res.unlocks.mina_25_kills.matchId, 12);
});

test('re-evaluating the same matches is idempotent and does not re-emit newlyUnlocked', () => {
  const matches = [
    { match_id: 20, hero_id: 63, player_kills: 4, player_assists: 3, player_match_outcome: 1, start_time: 500 }
  ];

  const first = evaluateAchievements({ achievements, heroesByName, matches });
  assert.ok(first.newlyUnlocked.length > 0);

  const second = evaluateAchievements({
    achievements,
    heroesByName,
    matches,
    previousUnlocks: first.unlocks
  });
  assert.equal(second.newlyUnlocked.length, 0);
  assert.equal(second.progressMap.mina_pocket_5ka.unlocked, true);
});

test('matches before minStartTime are ignored and cannot unlock achievements', () => {
  const cutoff = 1000;
  const oldMatches = [
    { match_id: 30, hero_id: 63, player_kills: 30, player_assists: 10, player_match_outcome: 1, start_time: 999 }
  ];

  const oldOnly = evaluateAchievements({
    achievements,
    heroesByName,
    matches: oldMatches,
    minStartTime: cutoff
  });
  assert.equal(oldOnly.trackedMatchCount, 0);
  assert.equal(oldOnly.progressMap.first_victory.unlocked, false);
  assert.equal(oldOnly.progressMap.mina_pocket_5ka.unlocked, false);
  assert.equal(oldOnly.progressMap.mina_25_kills.unlocked, false);
  assert.equal(oldOnly.progressMap.mina_25_kills.current, 0);

  const withNewMatch = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      ...oldMatches,
      { match_id: 31, hero_id: 63, player_kills: 4, player_assists: 2, player_match_outcome: 1, start_time: 1000 }
    ],
    minStartTime: cutoff
  });
  assert.equal(withNewMatch.trackedMatchCount, 1);
  assert.equal(withNewMatch.progressMap.first_victory.unlocked, true);
  assert.equal(withNewMatch.progressMap.mina_pocket_5ka.unlocked, true);
  assert.equal(withNewMatch.progressMap.mina_25_kills.unlocked, false);
  assert.equal(withNewMatch.progressMap.mina_25_kills.current, 4);
});

test('mina_blood_money, mina_acquired_taste, and mina_born_to_rule evaluate accurately', () => {
  const partial = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 40, hero_id: 63, player_kills: 3, player_assists: 4, player_match_outcome: 1, start_time: 100 }]
  });
  assert.equal(partial.progressMap.mina_blood_money.unlocked, false);
  assert.equal(partial.progressMap.mina_blood_money.current, 3);
  assert.equal(partial.progressMap.mina_acquired_taste.unlocked, false);
  assert.equal(partial.progressMap.mina_acquired_taste.current, 7);
  assert.equal(partial.progressMap.mina_born_to_rule.unlocked, false);
  assert.equal(partial.progressMap.mina_born_to_rule.current, 1);

  const passBoth = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 41, hero_id: 63, player_kills: 5, player_assists: 5, player_match_outcome: 1, start_time: 200 }]
  });
  assert.equal(passBoth.progressMap.mina_blood_money.unlocked, true);
  assert.equal(passBoth.progressMap.mina_acquired_taste.unlocked, true);
});

test('mina_love_hurts unlocks only when Love Bites hits all 6 enemy slots in metadata', () => {
  const buildMetadata = (hitCount) => ({
    players: [
      { account_id: 1, player_slot: 0, team: 0, hero_id: 63 },
      { account_id: 2, player_slot: 6, team: 1, hero_id: 1 },
      { account_id: 3, player_slot: 7, team: 1, hero_id: 2 },
      { account_id: 4, player_slot: 8, team: 1, hero_id: 6 },
      { account_id: 5, player_slot: 9, team: 1, hero_id: 13 },
      { account_id: 6, player_slot: 10, team: 1, hero_id: 50 },
      { account_id: 7, player_slot: 11, team: 1, hero_id: 14 }
    ],
    damage_matrix: {
      source_details: {
        source_name: ['citadel_weapon_vampirebat_set', 'ability_vampirebat_lovebites']
      },
      damage_dealers: [
        {
          dealer_player_slot: 0,
          damage_sources: [
            {
              source_details_index: 1,
              damage_to_players: [6, 7, 8, 9, 10, 11].slice(0, hitCount).map((slot) => ({
                target_player_slot: slot,
                damage: [120]
              }))
            }
          ]
        }
      ]
    }
  });

  const fiveHit = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 50, account_id: 1, hero_id: 63, player_kills: 1, player_assists: 1, start_time: 100 }],
    metadataByMatchId: { 50: buildMetadata(5) }
  });
  assert.equal(fiveHit.progressMap.mina_love_hurts.unlocked, false);
  assert.equal(fiveHit.progressMap.mina_love_hurts.current, 5);
  assert.equal(fiveHit.progressMap.mina_love_hurts.target, 6);

  const sixHit = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 51, account_id: 1, hero_id: 63, player_kills: 1, player_assists: 1, start_time: 200 }],
    metadataByMatchId: { 51: buildMetadata(6) }
  });
  assert.equal(sixHit.progressMap.mina_love_hurts.unlocked, true);
  assert.equal(sixHit.progressMap.mina_love_hurts.current, 6);
});

test('mina_future_viscount unlocks on Rake kill event in replay', () => {
  const miss = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 60, hero_id: 63, start_time: 100 }],
    replayEventsByMatchId: {
      60: [{ event_type: 'kill', tick: 1000, victim_ent: 5, ability_id: 999, damage: 0 }]
    }
  });
  assert.equal(miss.progressMap.mina_future_viscount.unlocked, false);

  const hit = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 61, hero_id: 63, start_time: 200 }],
    replayEventsByMatchId: {
      61: [{ event_type: 'kill', tick: 1200, victim_ent: 5, ability_id: 193508101, damage: 0 }]
    }
  });
  assert.equal(hit.progressMap.mina_future_viscount.unlocked, true);
});

test('mina_bite_me unlocks only when kill follows Love Bites on same victim within windowTicks', () => {
  const tooLate = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 70, hero_id: 63, start_time: 100 }],
    replayEventsByMatchId: {
      70: [
        { event_type: 'damage', tick: 1000, victim_ent: 8, ability_id: 1233782561, damage: 150 },
        { event_type: 'kill', tick: 1700, victim_ent: 8, ability_id: 193508101, damage: 0 }
      ]
    }
  });
  assert.equal(tooLate.progressMap.mina_bite_me.unlocked, false);

  const wrongVictim = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 71, hero_id: 63, start_time: 200 }],
    replayEventsByMatchId: {
      71: [
        { event_type: 'damage', tick: 1000, victim_ent: 8, ability_id: 1233782561, damage: 150 },
        { event_type: 'kill', tick: 1200, victim_ent: 9, ability_id: 193508101, damage: 0 }
      ]
    }
  });
  assert.equal(wrongVictim.progressMap.mina_bite_me.unlocked, false);

  const valid = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 72, hero_id: 63, start_time: 300 }],
    replayEventsByMatchId: {
      72: [
        { event_type: 'damage', tick: 1000, victim_ent: 8, ability_id: 1233782561, damage: 150 },
        { event_type: 'kill', tick: 1500, victim_ent: 8, ability_id: 0, damage: 0 }
      ]
    }
  });
  assert.equal(valid.progressMap.mina_bite_me.unlocked, true);
});

test('mina_nox_nostra_4 unlocks when 4 distinct victims are hit within windowTicks', () => {
  const threeVictims = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 80, hero_id: 63, start_time: 100 }],
    replayEventsByMatchId: {
      80: [
        { event_type: 'damage', tick: 2000, victim_ent: 1, ability_id: 3379486147, damage: 40 },
        { event_type: 'damage', tick: 2050, victim_ent: 2, ability_id: 3379486147, damage: 40 },
        { event_type: 'damage', tick: 2100, victim_ent: 3, ability_id: 3379486147, damage: 40 }
      ]
    }
  });
  assert.equal(threeVictims.progressMap.mina_nox_nostra_4.unlocked, false);
  assert.equal(threeVictims.progressMap.mina_nox_nostra_4.current, 3);

  const spreadOut = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 81, hero_id: 63, start_time: 200 }],
    replayEventsByMatchId: {
      81: [
        { event_type: 'damage', tick: 2000, victim_ent: 1, ability_id: 3379486147, damage: 40 },
        { event_type: 'damage', tick: 2050, victim_ent: 2, ability_id: 3379486147, damage: 40 },
        { event_type: 'damage', tick: 2100, victim_ent: 3, ability_id: 3379486147, damage: 40 },
        { event_type: 'damage', tick: 2700, victim_ent: 4, ability_id: 3379486147, damage: 40 }
      ]
    }
  });
  assert.equal(spreadOut.progressMap.mina_nox_nostra_4.unlocked, false);
  assert.equal(spreadOut.progressMap.mina_nox_nostra_4.current, 3);

  const fourInWindow = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 82, hero_id: 63, start_time: 300 }],
    replayEventsByMatchId: {
      82: [
        { event_type: 'damage', tick: 2000, victim_ent: 1, ability_id: 3379486147, damage: 40 },
        { event_type: 'damage', tick: 2100, victim_ent: 2, ability_id: 3379486147, damage: 40 },
        { event_type: 'damage', tick: 2200, victim_ent: 3, ability_id: 3379486147, damage: 40 },
        { event_type: 'damage', tick: 2450, victim_ent: 4, ability_id: 3379486147, damage: 40 }
      ]
    }
  });
  assert.equal(fourInWindow.progressMap.mina_nox_nostra_4.unlocked, true);
  assert.equal(fourInWindow.progressMap.mina_nox_nostra_4.current, 4);
});

test('mina_royal_treatment and mina_trust_fund_baby evaluate win/no-death and net_worth', () => {
  const lossNoDeath = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 90, hero_id: 63, player_deaths: 0, player_match_outcome: 2, net_worth: 40000, start_time: 100 }]
  });
  assert.equal(lossNoDeath.progressMap.mina_royal_treatment.unlocked, false);
  assert.equal(lossNoDeath.progressMap.mina_trust_fund_baby.current, 40000);

  const winWithDeath = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 91, hero_id: 63, player_deaths: 1, player_match_outcome: 1, net_worth: 65000, start_time: 200 }]
  });
  assert.equal(winWithDeath.progressMap.mina_royal_treatment.unlocked, false);

  const winClean = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      { match_id: 90, hero_id: 63, player_deaths: 0, player_match_outcome: 2, net_worth: 40000, start_time: 100 },
      { match_id: 92, hero_id: 63, player_deaths: 0, player_match_outcome: 1, net_worth: 65000, start_time: 300 }
    ]
  });
  assert.equal(winClean.progressMap.mina_royal_treatment.unlocked, true);
  assert.equal(winClean.progressMap.mina_trust_fund_baby.unlocked, true);
});

test('metadata-based Mina lore, ally, and distinct-hero achievements evaluate accurately', () => {
  const meta1 = {
    players: [
      {
        account_id: 1,
        player_slot: 0,
        team: 0,
        hero_id: 63,
        assists: 10,
        death_details: [
          { killer_player_slot: 6 },
          { killer_player_slot: 6 },
          { killer_player_slot: 7 }
        ]
      },
      { account_id: 2, player_slot: 1, team: 0, hero_id: 4, assists: 4, death_details: [] },
      {
        account_id: 10,
        player_slot: 6,
        team: 1,
        hero_id: 50,
        death_details: [{ killer_player_slot: 0 }, { killer_player_slot: 0 }, { killer_player_slot: 0 }]
      },
      { account_id: 11, player_slot: 7, team: 1, hero_id: 1, death_details: [{ killer_player_slot: 0 }] },
      { account_id: 12, player_slot: 8, team: 1, hero_id: 2, death_details: [{ killer_player_slot: 0 }] },
      { account_id: 13, player_slot: 9, team: 1, hero_id: 6, death_details: [{ killer_player_slot: 0 }] },
      { account_id: 14, player_slot: 10, team: 1, hero_id: 13, death_details: [{ killer_player_slot: 0 }] }
    ]
  };

  const meta2 = {
    players: [
      {
        account_id: 1,
        player_slot: 0,
        team: 0,
        hero_id: 63,
        assists: 12,
        death_details: [{ killer_player_slot: 6 }, { killer_player_slot: 6 }, { killer_player_slot: 6 }]
      },
      { account_id: 2, player_slot: 1, team: 0, hero_id: 2, assists: 2, death_details: [] },
      {
        account_id: 10,
        player_slot: 6,
        team: 1,
        hero_id: 50,
        death_details: [{ killer_player_slot: 0 }, { killer_player_slot: 0 }]
      }
    ]
  };

  const res = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      { match_id: 100, account_id: 1, hero_id: 63, player_assists: 10, start_time: 100 },
      { match_id: 101, account_id: 1, hero_id: 63, player_assists: 12, start_time: 200 }
    ],
    metadataByMatchId: { 100: meta1, 101: meta2 }
  });

  assert.equal(res.progressMap.mina_ex_factor.unlocked, true);
  assert.equal(res.progressMap.mina_ex_factor.current, 5);
  assert.equal(res.progressMap.mina_till_death.unlocked, true);
  assert.equal(res.progressMap.mina_not_old_enough.unlocked, true);
  assert.equal(res.progressMap.mina_happy_16th.unlocked, true);
  assert.equal(res.progressMap.mina_met_gala.unlocked, true);
  assert.equal(res.progressMap.mina_vampire_socialite.unlocked, true);
  assert.equal(res.progressMap.mina_expensive_mistake.unlocked, true);
});

test('non-Mina/Graves/Ivy metadata achievements evaluate accurately', () => {
  const mcginnisMeta = {
    players: [
      { account_id: 1, player_slot: 0, team: 0, hero_id: 8, stats: [{ boss_damage: 18000 }] },
      { account_id: 2, player_slot: 1, team: 0, hero_id: 2, stats: [{ boss_damage: 12000 }] }
    ]
  };
  const mcginnisRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 200, account_id: 1, hero_id: 8, player_match_outcome: 1, start_time: 100 }],
    metadataByMatchId: { 200: mcginnisMeta }
  });
  assert.equal(mcginnisRes.progressMap.mcginnis_built_different.unlocked, true);

  const harrowRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      { match_id: 201, account_id: 1, hero_id: 87, start_time: 100 },
      { match_id: 202, account_id: 1, hero_id: 87, start_time: 200 }
    ],
    metadataByMatchId: {
      201: { players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 87, stats: [{ player_healing: 6000 }] }] },
      202: { players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 87, stats: [{ player_healing: 4500 }] }] }
    }
  });
  assert.equal(harrowRes.progressMap.harrow_doctors_orders.unlocked, true);

  const vindictaRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 203, account_id: 1, hero_id: 3, start_time: 100 }],
    metadataByMatchId: {
      203: { players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 3, stats: [{ headshot_kills: 5 }] }] }
    }
  });
  assert.equal(vindictaRes.progressMap.vindicta_deadeye.unlocked, true);

  const repeatRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      { match_id: 204, account_id: 1, hero_id: 10, start_time: 100 },
      { match_id: 205, account_id: 1, hero_id: 2, start_time: 200 },
      { match_id: 206, account_id: 1, hero_id: 27, start_time: 300 }
    ],
    metadataByMatchId: {
      204: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 10 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 6, death_details: [{ killer_player_slot: 0, game_time_s: 300 }, { killer_player_slot: 0, game_time_s: 355 }] }
        ]
      },
      205: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 2 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 6, death_details: [{ killer_player_slot: 0, game_time_s: 400 }, { killer_player_slot: 0, game_time_s: 445 }] }
        ]
      },
      206: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 27 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 6, death_details: [{ killer_player_slot: 0, game_time_s: 100 }, { killer_player_slot: 0, game_time_s: 500 }, { killer_player_slot: 0, game_time_s: 900 }] }
        ]
      }
    }
  });
  assert.equal(repeatRes.progressMap.paradox_deja_vu.unlocked, true);
  assert.equal(repeatRes.progressMap.seven_lightning_twice.unlocked, false);
  assert.equal(repeatRes.progressMap.yamato_one_last_duel.unlocked, true);

  const solomonRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 207, account_id: 1, hero_id: 85, player_match_outcome: 1, start_time: 100 }],
    metadataByMatchId: {
      207: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 85, stats: [{ net_worth: 5000 }, { net_worth: 22000 }] },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 6, stats: [{ net_worth: 16000 }, { net_worth: 19000 }] }
        ]
      }
    }
  });
  assert.equal(solomonRes.progressMap.solomon_kings_gambit.unlocked, true);

  const hollidayRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 208, account_id: 1, hero_id: 14, player_match_outcome: 1, start_time: 100 }],
    metadataByMatchId: {
      208: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 14, assists: 2 },
          { account_id: 2, player_slot: 1, team: 0, hero_id: 17, assists: 4 }
        ]
      }
    }
  });
  assert.equal(hollidayRes.progressMap.holliday_family_name.unlocked, true);
  assert.equal(hollidayRes.progressMap.holliday_family_name.current, 1);
});

test('all achievement IDs in achievements.json are unique', () => {
  const ids = achievements.map((a) => a.id);
  const uniqueIds = new Set(ids);
  assert.equal(uniqueIds.size, ids.length);
});

test('new general, Graves, Ivy, and secret rules evaluate accurately', () => {
  const streakMatches = Array.from({ length: 10 }, (_, idx) => ({
    match_id: 300 + idx,
    account_id: 1,
    hero_id: 20,
    player_kills: 2,
    player_assists: 12,
    player_match_outcome: 1,
    match_duration_s: idx === 0 ? 4850 : 1800,
    start_time: 1000 + idx * 100
  }));

  const streakRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: streakMatches
  });
  assert.equal(streakRes.progressMap.gen_final_ritual.unlocked, true);
  assert.equal(streakRes.progressMap.ivy_arroyo_way.unlocked, true);
  assert.equal(streakRes.progressMap.gen_touch_grass.unlocked, true);

  const metaMatch = {
    players: [
      {
        account_id: 1,
        player_slot: 0,
        team: 0,
        hero_id: 76,
        deaths: 0,
        items: [{ item_id: 1, game_time_s: 0 }],
        death_details: Array.from({ length: 5 }, () => ({ killer_player_slot: 6 }))
      },
      { account_id: 2, player_slot: 1, team: 0, hero_id: 2, deaths: 3, death_details: [] },
      {
        account_id: 10,
        player_slot: 6,
        team: 1,
        hero_id: 77,
        death_details: [
          { killer_player_slot: 0, game_time_s: 200 },
          { killer_player_slot: 0, game_time_s: 203 }
        ]
      },
      {
        account_id: 11,
        player_slot: 7,
        team: 1,
        hero_id: 63,
        death_details: [{ killer_player_slot: 0, game_time_s: 300 }]
      },
      {
        account_id: 12,
        player_slot: 8,
        team: 1,
        hero_id: 50,
        death_details: [{ killer_player_slot: 0, game_time_s: 400 }]
      }
    ]
  };

  const metaRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      {
        match_id: 350,
        account_id: 1,
        hero_id: 76,
        player_deaths: 0,
        player_match_outcome: 1,
        start_time: 500
      }
    ],
    metadataByMatchId: { 350: metaMatch }
  });

  assert.equal(metaRes.progressMap.gen_double_trouble.unlocked, true);
  assert.equal(metaRes.progressMap.gen_new_yorks_finest.unlocked, true);
  assert.equal(metaRes.progressMap.gen_respect_elders.unlocked, true);
  assert.equal(metaRes.progressMap.gen_cheapskate.unlocked, true);
  assert.equal(metaRes.progressMap.graves_blackmore_bully.unlocked, true);
  assert.equal(metaRes.progressMap.graves_golden_boy_down.unlocked, true);

  const badBloodRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 351, account_id: 1, hero_id: 63, player_deaths: 0, start_time: 600 }],
    metadataByMatchId: {
      351: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 63, deaths: 0 },
          {
            account_id: 10,
            player_slot: 6,
            team: 1,
            hero_id: 50,
            death_details: Array.from({ length: 5 }, (_, i) => ({ killer_player_slot: 0, game_time_s: 100 + i * 60 }))
          }
        ]
      }
    }
  });
  assert.equal(badBloodRes.progressMap.cross_bad_blood.unlocked, true);
});

test('storage preserves trackingStartedAt: 0 when includeOldMatches is enabled', () => {
  const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'dl-ach-'));
  const filePath = path.join(tmpDir, 'state.json');

  saveState(filePath, {
    settings: { accountId: 123, includeOldMatches: true },
    unlocks: {},
    trackingStartedAt: 0,
    lastSyncedAt: null,
    matchCount: 0
  });

  const loaded = loadState(filePath);
  assert.equal(loaded.trackingStartedAt, 0);
  assert.equal(loaded.settings.includeOldMatches, true);

  fs.rmSync(tmpDir, { recursive: true, force: true });
});

test('every hero has at least 3 achievements and Abrams UNBIND YOUR PARRY BUTTON works', () => {
  const counts = {};
  for (const ach of achievements) {
    if (ach.heroIcon) {
      counts[ach.heroIcon] = (counts[ach.heroIcon] || 0) + 1;
    }
  }
  for (const [hero, count] of Object.entries(counts)) {
    assert.ok(count >= 3, `${hero} only has ${count} achievements`);
  }

  const nineMelee = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 400, account_id: 1, hero_id: 6, start_time: 100 }],
    metadataByMatchId: {
      400: { players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 6, stats: [{ melee_kills: 9 }] }] }
    }
  });
  assert.equal(nineMelee.progressMap.abrams_unbind_parry.unlocked, false);
  assert.equal(nineMelee.progressMap.abrams_unbind_parry.current, 9);

  const tenMelee = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 401, account_id: 1, hero_id: 6, start_time: 200 }],
    metadataByMatchId: {
      401: { players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 6, stats: [{ melee_kills: 10 }] }] }
    }
  });
  assert.equal(tenMelee.progressMap.abrams_unbind_parry.unlocked, true);
  assert.equal(tenMelee.progressMap.abrams_unbind_parry.current, 10);
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { normalizeSteamId, buildHeroMaps, FALLBACK_HEROES } = require('../src/engine/api');
const { evaluateAchievements } = require('../src/engine/evaluator');
const { trimMatchMetadata } = require('../src/engine/metadata');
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
    {
      match_id: 20,
      hero_id: 63,
      player_kills: 4,
      player_assists: 3,
      player_match_outcome: 1,
      start_time: 500
    }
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
    {
      match_id: 30,
      hero_id: 63,
      player_kills: 30,
      player_assists: 10,
      player_match_outcome: 1,
      start_time: 999
    }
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
      {
        match_id: 31,
        hero_id: 63,
        player_kills: 4,
        player_assists: 2,
        player_match_outcome: 1,
        start_time: 1000
      }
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
    matches: [
      {
        match_id: 40,
        hero_id: 63,
        player_kills: 3,
        player_assists: 4,
        player_match_outcome: 1,
        start_time: 100
      }
    ]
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
    matches: [
      {
        match_id: 41,
        hero_id: 63,
        player_kills: 5,
        player_assists: 5,
        player_match_outcome: 1,
        start_time: 200
      }
    ]
  });
  assert.equal(passBoth.progressMap.mina_blood_money.unlocked, true);
  assert.equal(passBoth.progressMap.mina_acquired_taste.unlocked, true);
});

test('mina_love_hurts and haze_bullet_hell evaluate assists and ability_hit_all_enemies', () => {
  const buildMetadata = (hitCount) => ({
    players: [
      { account_id: 1, player_slot: 0, team: 0, hero_id: 13 },
      { account_id: 2, player_slot: 6, team: 1, hero_id: 1 },
      { account_id: 3, player_slot: 7, team: 1, hero_id: 2 },
      { account_id: 4, player_slot: 8, team: 1, hero_id: 6 },
      { account_id: 5, player_slot: 9, team: 1, hero_id: 63 },
      { account_id: 6, player_slot: 10, team: 1, hero_id: 50 },
      { account_id: 7, player_slot: 11, team: 1, hero_id: 14 }
    ],
    damage_matrix: {
      source_details: {
        source_name: ['citadel_weapon_haze_set', 'ability_bullet_flurry'],
        stat_type: [0, 0]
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
    matches: [
      { match_id: 50, account_id: 1, hero_id: 13, player_kills: 1, player_assists: 1, start_time: 100 }
    ],
    metadataByMatchId: { 50: buildMetadata(5) }
  });
  assert.equal(fiveHit.progressMap.haze_bullet_hell.unlocked, false);
  assert.equal(fiveHit.progressMap.haze_bullet_hell.current, 5);
  assert.equal(fiveHit.progressMap.haze_bullet_hell.target, 6);

  const sixHit = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      { match_id: 51, account_id: 1, hero_id: 13, player_kills: 1, player_assists: 1, start_time: 200 },
      { match_id: 52, account_id: 1, hero_id: 63, player_kills: 2, player_assists: 10, start_time: 300 }
    ],
    metadataByMatchId: { 51: buildMetadata(6) }
  });
  assert.equal(sixHit.progressMap.haze_bullet_hell.unlocked, true);
  assert.equal(sixHit.progressMap.haze_bullet_hell.current, 6);
  assert.equal(sixHit.progressMap.mina_love_hurts.unlocked, true);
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

test('mina_bite_me unlocks at 4000 player_damage in one match', () => {
  const below = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 70, account_id: 1, hero_id: 63, start_time: 100 }],
    metadataByMatchId: {
      70: {
        players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 63, stats: [{ player_damage: 3500 }] }]
      }
    }
  });
  assert.equal(below.progressMap.mina_bite_me.unlocked, false);
  assert.equal(below.progressMap.mina_bite_me.current, 3500);

  const valid = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 72, account_id: 1, hero_id: 63, start_time: 300 }],
    metadataByMatchId: {
      72: {
        players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 63, stats: [{ player_damage: 4200 }] }]
      }
    }
  });
  assert.equal(valid.progressMap.mina_bite_me.unlocked, true);
});

test('mina_nox_nostra_4 unlocks at 1500 Nox Nostra damage in one match', () => {
  const below = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 80, account_id: 1, hero_id: 63, start_time: 100 }],
    metadataByMatchId: {
      80: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 63 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 1 }
        ],
        damage_matrix: {
          source_details: { source_name: ['ability_vampirebat_batswarm'], stat_type: [0] },
          damage_dealers: [
            {
              dealer_player_slot: 0,
              damage_sources: [
                {
                  source_details_index: 0,
                  damage_to_players: [{ target_player_slot: 6, damage: [400, 1200] }]
                }
              ]
            }
          ]
        }
      }
    }
  });
  assert.equal(below.progressMap.mina_nox_nostra_4.unlocked, false);
  assert.equal(below.progressMap.mina_nox_nostra_4.current, 1200);

  const valid = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 82, account_id: 1, hero_id: 63, start_time: 300 }],
    metadataByMatchId: {
      82: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 63 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 1 },
          { account_id: 3, player_slot: 7, team: 1, hero_id: 2 }
        ],
        damage_matrix: {
          source_details: { source_name: ['ability_vampirebat_batswarm'], stat_type: [0] },
          damage_dealers: [
            {
              dealer_player_slot: 0,
              damage_sources: [
                {
                  source_details_index: 0,
                  damage_to_players: [
                    { target_player_slot: 6, damage: [500, 900] },
                    { target_player_slot: 7, damage: [300, 700] }
                  ]
                }
              ]
            }
          ]
        }
      }
    }
  });
  assert.equal(valid.progressMap.mina_nox_nostra_4.unlocked, true);
  assert.equal(valid.progressMap.mina_nox_nostra_4.current, 1600);
});

test('mina_royal_treatment and mina_trust_fund_baby evaluate Rake win+assists and net_worth', () => {
  const lossRake = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      {
        match_id: 90,
        hero_id: 63,
        player_assists: 6,
        player_match_outcome: 2,
        net_worth: 40000,
        start_time: 100
      }
    ],
    replayEventsByMatchId: {
      90: [{ event_type: 'kill', tick: 1200, victim_ent: 5, ability_id: 193508101, damage: 0 }]
    }
  });
  assert.equal(lossRake.progressMap.mina_royal_treatment.unlocked, false);
  assert.equal(lossRake.progressMap.mina_trust_fund_baby.current, 40000);

  const winLowAssists = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      {
        match_id: 91,
        hero_id: 63,
        player_assists: 3,
        player_match_outcome: 1,
        net_worth: 65000,
        start_time: 200
      }
    ],
    replayEventsByMatchId: {
      91: [{ event_type: 'kill', tick: 1200, victim_ent: 5, ability_id: 193508101, damage: 0 }]
    }
  });
  assert.equal(winLowAssists.progressMap.mina_royal_treatment.unlocked, false);

  const winClean = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      {
        match_id: 90,
        hero_id: 63,
        player_assists: 6,
        player_match_outcome: 2,
        net_worth: 40000,
        start_time: 100
      },
      {
        match_id: 92,
        hero_id: 63,
        player_assists: 5,
        player_match_outcome: 1,
        net_worth: 65000,
        start_time: 300
      }
    ],
    replayEventsByMatchId: {
      92: [{ event_type: 'kill', tick: 1200, victim_ent: 5, ability_id: 193508101, damage: 0 }]
    }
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
          { killer_player_slot: 6, game_time_s: 100 },
          { killer_player_slot: 6, game_time_s: 150 },
          { killer_player_slot: 7, game_time_s: 200 }
        ]
      },
      { account_id: 2, player_slot: 1, team: 0, hero_id: 4, assists: 4, death_details: [] },
      {
        account_id: 10,
        player_slot: 6,
        team: 1,
        hero_id: 50,
        death_details: [
          { killer_player_slot: 0, game_time_s: 120 },
          { killer_player_slot: 0, game_time_s: 220 },
          { killer_player_slot: 0, game_time_s: 320 }
        ]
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
      201: {
        players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 87, stats: [{ player_healing: 6000 }] }]
      },
      202: {
        players: [{ account_id: 1, player_slot: 0, team: 0, hero_id: 87, stats: [{ player_healing: 4500 }] }]
      }
    }
  });
  assert.equal(harrowRes.progressMap.harrow_doctors_orders.unlocked, true);

  const vindictaRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 203, account_id: 1, hero_id: 3, start_time: 100 }],
    replayEventsByMatchId: {
      203: Array.from({ length: 5 }, (_, i) => ({
        event_type: 'kill',
        tick: 1000 + i * 100,
        victim_ent: 6 + i,
        ability_id: 775377419,
        damage: 0
      }))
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
          {
            account_id: 2,
            player_slot: 6,
            team: 1,
            hero_id: 6,
            death_details: [
              { killer_player_slot: 0, game_time_s: 300 },
              { killer_player_slot: 0, game_time_s: 355 }
            ]
          }
        ]
      },
      205: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 2 },
          {
            account_id: 2,
            player_slot: 6,
            team: 1,
            hero_id: 6,
            death_details: [
              { killer_player_slot: 0, game_time_s: 400 },
              { killer_player_slot: 0, game_time_s: 445 }
            ]
          }
        ]
      },
      206: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 27 },
          {
            account_id: 2,
            player_slot: 6,
            team: 1,
            hero_id: 6,
            death_details: [
              { killer_player_slot: 0, game_time_s: 100 },
              { killer_player_slot: 0, game_time_s: 500 },
              { killer_player_slot: 0, game_time_s: 900 }
            ]
          }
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
          { account_id: 1, player_slot: 0, team: 0, hero_id: 85 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 1 }
        ],
        damage_matrix: {
          source_details: { source_name: ['ability_chessmaster_queen'], stat_type: [0] },
          damage_dealers: [
            {
              dealer_player_slot: 0,
              damage_sources: [
                { source_details_index: 0, damage_to_players: [{ target_player_slot: 6, damage: [1600] }] }
              ]
            }
          ]
        }
      }
    }
  });
  assert.equal(solomonRes.progressMap.solomon_kings_gambit.unlocked, true);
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

  const metaMatch = {
    players: [
      {
        account_id: 1,
        player_slot: 0,
        team: 0,
        hero_id: 76,
        assists: 5,
        deaths: 0,
        stats: [{ boss_damage: 1200 }],
        items: [{ item_id: 1, game_time_s: 0 }],
        death_details: Array.from({ length: 5 }, () => ({ killer_player_slot: 6 }))
      },
      {
        account_id: 2,
        player_slot: 1,
        team: 0,
        hero_id: 2,
        deaths: 3,
        death_details: [{ game_time_s: 190 }, { game_time_s: 280 }, { game_time_s: 370 }]
      },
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
  assert.equal(metaRes.progressMap.gen_shop_savvy_survivor.unlocked, true);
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
            death_details: Array.from({ length: 5 }, (_, i) => ({
              killer_player_slot: 0,
              game_time_s: 100 + i * 60
            }))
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
    settings: {
      accountId: 123,
      includeOldMatches: true,
      startWithDeadlock: true,
      pinnedIds: ['mina_pocket_5ka', 'gen_streetwise'],
      toggleHotkey: 'F9',
      customSoundPath: 'C:/sounds/unlock.wav'
    },
    unlocks: {},
    trackingStartedAt: 0,
    lastSyncedAt: null,
    matchCount: 0
  });

  const loaded = loadState(filePath);
  assert.equal(loaded.trackingStartedAt, 0);
  assert.equal(loaded.settings.includeOldMatches, true);
  assert.equal(loaded.settings.startWithDeadlock, true);
  assert.deepEqual(loaded.settings.pinnedIds, ['mina_pocket_5ka', 'gen_streetwise']);
  assert.equal(loaded.settings.toggleHotkey, 'F9');
  assert.equal(loaded.settings.customSoundPath, 'C:/sounds/unlock.wav');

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

test('gen_comeback_kid and celeste_grand_finale evaluate accurately', () => {
  const comebackRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 500, account_id: 1, hero_id: 6, player_match_outcome: 1, start_time: 100 }],
    metadataByMatchId: {
      500: {
        players: [
          {
            account_id: 1,
            player_slot: 0,
            team: 0,
            hero_id: 6,
            death_details: [{ game_time_s: 100 }, { game_time_s: 150 }, { game_time_s: 200 }]
          },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 1, death_details: [{ game_time_s: 300 }] }
        ]
      }
    }
  });
  assert.equal(comebackRes.progressMap.gen_comeback_kid.unlocked, true);

  const finaleRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 501, account_id: 1, hero_id: 81, start_time: 200 }],
    metadataByMatchId: {
      501: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 81 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 1 }
        ],
        damage_matrix: {
          source_details: { source_name: ['ability_unicorn_dazzlingorb'], stat_type: [0] },
          damage_dealers: [
            {
              dealer_player_slot: 0,
              damage_sources: [
                { source_details_index: 0, damage_to_players: [{ target_player_slot: 6, damage: [1550] }] }
              ]
            }
          ]
        }
      }
    }
  });
  assert.equal(finaleRes.progressMap.celeste_grand_finale.unlocked, true);
});

test('new ability_heal_single_match, minTargets, kill_streak_single_match, street_brawl_wins, and catalogue integrity', () => {
  assert.equal(achievements.length, 329);
  assert.equal(
    achievements.some((a) => a.id === 'holliday_family_name'),
    false
  );
  assert.equal(
    achievements.some((a) => a.rule?.type === 'replay_only'),
    false
  );

  const healRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [
      { match_id: 600, account_id: 1, hero_id: 6, start_time: 100 },
      { match_id: 601, account_id: 1, hero_id: 11, start_time: 200 }
    ],
    metadataByMatchId: {
      600: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 6 },
          { account_id: 2, player_slot: 1, team: 0, hero_id: 1 }
        ],
        damage_matrix: {
          source_details: { source_name: ['citadel_ability_bull_heal'], stat_type: [1] },
          damage_dealers: [
            {
              dealer_player_slot: 0,
              damage_sources: [
                { source_details_index: 0, damage_to_players: [{ target_player_slot: 0, damage: [620] }] }
              ]
            }
          ]
        }
      },
      601: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 11 },
          { account_id: 2, player_slot: 1, team: 0, hero_id: 1 }
        ],
        damage_matrix: {
          source_details: { source_name: ['citadel_ability_nikuman'], stat_type: [1] },
          damage_dealers: [
            {
              dealer_player_slot: 0,
              damage_sources: [
                { source_details_index: 0, damage_to_players: [{ target_player_slot: 1, damage: [1100] }] }
              ]
            }
          ]
        }
      }
    }
  });
  assert.equal(healRes.progressMap.abrams_bookworm.unlocked, true);
  assert.equal(healRes.progressMap.dynamo_star_of_columbia.unlocked, true);

  const billyRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 602, account_id: 1, hero_id: 72, player_match_outcome: 1, start_time: 100 }],
    metadataByMatchId: {
      602: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 72 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 1 },
          { account_id: 3, player_slot: 7, team: 1, hero_id: 2 },
          { account_id: 4, player_slot: 8, team: 1, hero_id: 3 },
          { account_id: 5, player_slot: 9, team: 1, hero_id: 4 }
        ],
        damage_matrix: {
          source_details: { source_name: ['ability_punkgoat_tether'], stat_type: [0] },
          damage_dealers: [
            {
              dealer_player_slot: 0,
              damage_sources: [
                {
                  source_details_index: 0,
                  damage_to_players: [
                    { target_player_slot: 6, damage: [50] },
                    { target_player_slot: 7, damage: [50] },
                    { target_player_slot: 8, damage: [50] }
                  ]
                }
              ]
            }
          ]
        }
      }
    }
  });
  assert.equal(billyRes.progressMap.billy_no_strings.unlocked, true);

  const streakRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 603, account_id: 1, hero_id: 1, start_time: 100 }],
    metadataByMatchId: {
      603: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 1, death_details: [{ game_time_s: 50 }] },
          {
            account_id: 2,
            player_slot: 6,
            team: 1,
            hero_id: 2,
            death_details: [
              { killer_player_slot: 0, game_time_s: 100 },
              { killer_player_slot: 0, game_time_s: 200 },
              { killer_player_slot: 0, game_time_s: 300 }
            ]
          }
        ]
      }
    }
  });
  assert.equal(streakRes.progressMap.infernus_hot_streak.unlocked, true);

  const brawlMatches = Array.from({ length: 5 }, (_, i) => ({
    match_id: 700 + i,
    account_id: 1,
    hero_id: 6,
    player_match_outcome: 1,
    brawl_score_team0: 3,
    start_time: 100 + i * 10
  }));
  const brawlRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: brawlMatches
  });
  assert.equal(brawlRes.progressMap.gen_streetwise.unlocked, true);

  const yamatoRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [{ match_id: 800, account_id: 1, hero_id: 27, player_match_outcome: 1, start_time: 100 }],
    metadataByMatchId: {
      800: {
        players: [
          { account_id: 1, player_slot: 0, team: 0, hero_id: 27 },
          { account_id: 2, player_slot: 6, team: 1, hero_id: 1 },
          { account_id: 3, player_slot: 7, team: 1, hero_id: 2 },
          { account_id: 4, player_slot: 8, team: 1, hero_id: 3 }
        ],
        damage_matrix: {
          source_details: { source_name: ['citadel_ability_healing_slash'], stat_type: [0] },
          damage_dealers: [
            {
              dealer_player_slot: 0,
              damage_sources: [
                {
                  source_details_index: 0,
                  damage_to_players: [
                    { target_player_slot: 6, damage: [100] },
                    { target_player_slot: 7, damage: [100] },
                    { target_player_slot: 8, damage: [100] }
                  ]
                }
              ]
            }
          ]
        }
      }
    },
    replayEventsByMatchId: {
      800: [{ event_type: 'kill', tick: 1500, victim_ent: 6, ability_id: 3255651252, damage: 0 }]
    }
  });
  assert.equal(yamatoRes.progressMap.yamato_unbreakable_resolve.unlocked, true);
});

test('all assets, rule types, hero names, and metadata stats pass repo guardrails', () => {
  const rootDir = path.join(__dirname, '..');
  assert.equal(fs.existsSync(path.join(rootDir, 'assets', 'icons', 'app_icon.png')), true);
  assert.equal(fs.existsSync(path.join(rootDir, 'assets', 'sounds', 'default_chime.mp3')), true);

  const evalSrc = fs.readFileSync(path.join(rootDir, 'src', 'engine', 'evaluator.js'), 'utf8');
  const mainSrc = fs.readFileSync(path.join(rootDir, 'src', 'main.js'), 'utf8');
  const metaSrc = fs.readFileSync(path.join(rootDir, 'src', 'engine', 'metadata.js'), 'utf8');

  const handledTypes = new Set(
    (evalSrc.match(/rule\.type === '([^']+)'/g) || []).map((m) => m.match(/'([^']+)'/)[1])
  );
  const metaMatch = mainSrc.match(/const METADATA_RULE_TYPES = new Set\(\[([\s\S]*?)\]\);/);
  const metaTypes = new Set((metaMatch[1].match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1)));
  const replayMatch = mainSrc.match(/const REPLAY_RULE_TYPES = new Set\(\[([\s\S]*?)\]\);/);
  const replayTypes = new Set((replayMatch[1].match(/'([^']+)'/g) || []).map((s) => s.slice(1, -1)));
  const trimMatch = metaSrc.match(/idx === lastIdx\s*\?\s*\{([\s\S]*?)\}/);
  const trimmedStats = new Set((trimMatch[1].match(/([a-z_]+):/g) || []).map((s) => s.slice(0, -1)));
  const nonMetaTypes = new Set([
    'single_match',
    'cumulative',
    'win_streak',
    'more_assists_than_kills',
    'replay_only'
  ]);

  for (const ach of achievements) {
    const rule = ach.rule || {};
    assert.ok(handledTypes.has(rule.type), `Unhandled rule type ${rule.type} on ${ach.id}`);
    assert.ok(
      metaTypes.has(rule.type) || replayTypes.has(rule.type) || nonMetaTypes.has(rule.type),
      `Rule type ${rule.type} not registered in main.js`
    );

    for (const field of ['heroNames', 'targetHeroNames', 'killerHeroNames', 'allyHeroNames']) {
      if (Array.isArray(rule[field])) {
        for (const name of rule[field]) {
          assert.ok(heroesByName[name.toLowerCase()], `Unknown hero ${name} on ${ach.id}`);
        }
      }
    }

    if (ach.heroIcon) {
      const slug = ach.heroIcon
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '_')
        .replace(/^_|_$/g, '');
      assert.equal(
        fs.existsSync(path.join(rootDir, 'assets', 'heroes', `${slug}.png`)),
        true,
        `Missing icon assets/heroes/${slug}.png`
      );
    }

    if (['single_match_meta_stat', 'cumulative_meta_stat', 'most_team_stat'].includes(rule.type)) {
      assert.ok(trimmedStats.has(rule.stat), `Stat ${rule.stat} missing in trimMatchMetadata`);
    }
  }
});

test('trimMatchMetadata compacts damage_matrix and stats while preserving evaluation results', () => {
  const rawMeta = {
    game_mode: 4,
    players: [
      {
        account_id: 1,
        player_slot: 0,
        team: 0,
        hero_id: 6,
        assists: 8,
        deaths: 1,
        items: [
          { item_id: 1, game_time_s: 0 },
          { item_id: 2, game_time_s: 120 }
        ],
        death_details: [{ killer_player_slot: 6, game_time_s: 100, death_pos: { x: 1, y: 2, z: 3 } }],
        stats: [
          { net_worth: 2000, boss_damage: 0, player_damage: 500, melee_kills: 1 },
          { net_worth: 15000, boss_damage: 1800, player_damage: 9000, melee_kills: 10 }
        ]
      },
      {
        account_id: 2,
        player_slot: 6,
        team: 1,
        hero_id: 1,
        assists: 2,
        deaths: 4,
        items: [],
        death_details: [],
        stats: [
          { net_worth: 14000, boss_damage: 0 },
          { net_worth: 12000, boss_damage: 0 }
        ]
      }
    ],
    damage_matrix: {
      source_details: {
        source_name: ['Ability', 'citadel_ability_bull_heal', 'citadel_ability_bull_charge', 'Bullet'],
        stat_type: [0, 1, 0, 3]
      },
      damage_dealers: [
        {
          dealer_player_slot: 0,
          damage_sources: [
            { source_details_index: 0, damage_to_players: [{ target_player_slot: 6, damage: [100, 900] }] },
            { source_details_index: 1, damage_to_players: [{ target_player_slot: 0, damage: [100, 620] }] },
            { source_details_index: 2, damage_to_players: [{ target_player_slot: 6, damage: [200, 1600] }] },
            { source_details_index: 3, damage_to_players: [{ target_player_slot: 6, damage: [50, 500] }] }
          ]
        },
        {
          dealer_player_slot: 6,
          damage_sources: [
            { source_details_index: 2, damage_to_players: [{ target_player_slot: 0, damage: [100, 900] }] }
          ]
        }
      ]
    }
  };

  const trimmed = trimMatchMetadata(rawMeta, 1);
  assert.equal(trimmed.damage_matrix.damage_dealers.length, 1);
  assert.equal(trimmed.damage_matrix.source_details.source_name.length, 2);
  assert.equal(trimmed.players[0].death_details[0].death_pos, undefined);
  assert.equal(trimmed.is_street_brawl, true);

  const match = { match_id: 901, account_id: 1, hero_id: 6, player_match_outcome: 1, start_time: 100 };
  const rawRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [match],
    metadataByMatchId: { 901: rawMeta }
  });
  const trimmedRes = evaluateAchievements({
    achievements,
    heroesByName,
    matches: [match],
    metadataByMatchId: { 901: trimmed }
  });

  assert.equal(trimmedRes.progressMap.abrams_bookworm.unlocked, rawRes.progressMap.abrams_bookworm.unlocked);
  assert.equal(trimmedRes.progressMap.abrams_bookworm.unlocked, true);
  assert.equal(trimmedRes.progressMap.abrams_wallop.unlocked, rawRes.progressMap.abrams_wallop.unlocked);
  assert.equal(trimmedRes.progressMap.abrams_wallop.unlocked, true);
  assert.equal(trimmedRes.progressMap.abrams_unbind_parry.unlocked, true);
  assert.equal(trimmedRes.progressMap.gen_patron_master.unlocked, true);
});

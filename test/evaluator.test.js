const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { normalizeSteamId, buildHeroMaps, FALLBACK_HEROES } = require('../src/engine/api');
const { evaluateAchievements } = require('../src/engine/evaluator');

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
  assert.equal(oldOnly.progressMap.test_first_unlock.unlocked, false);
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
  assert.equal(withNewMatch.progressMap.test_first_unlock.unlocked, true);
  assert.equal(withNewMatch.progressMap.mina_pocket_5ka.unlocked, true);
  assert.equal(withNewMatch.progressMap.mina_25_kills.unlocked, false);
  assert.equal(withNewMatch.progressMap.mina_25_kills.current, 4);
});

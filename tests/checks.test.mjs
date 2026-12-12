import assert from 'node:assert/strict';
import { test } from 'node:test';

import { normalizeSummary } from '../docs/js/shared/espn-normalize.js';
import { gameProblems } from '../scripts/lib/checks.mjs';
import { fixture } from './helpers.mjs';

const fresh = () => normalizeSummary(fixture('espn-summary-401937112.json'));

test('a real, complete box score has no problems', () => {
  assert.deepEqual(gameProblems(fresh()), { errors: [], warnings: [] });
});

test('a game that is not final yet is refused', () => {
  const d = fresh();
  d.status.completed = false;
  assert.match(gameProblems(d).errors.join('\n'), /does not report the game as final/);
});

test('a box score that does not add up to the final score is refused', () => {
  const d = fresh();
  d.teams.tor.players.find((p) => p.played).pts += 2;
  const { errors } = gameProblems(d);
  assert.ok(errors.some((e) => /players scored 132, the final score is 130/.test(e)), errors.join('\n'));

  const e = fresh();
  e.teams.opp.linescores[3] -= 1;
  assert.match(gameProblems(e).errors.join('\n'), /MIL: the periods add up to 118, the final score is 119/);
});

test('someone else’s game, an empty box score and a missing score are refused', () => {
  const other = fresh();
  other.teams.tor.team.id = '2';
  assert.match(gameProblems(other).errors.join('\n'), /Raptors are not in this box score/);

  const empty = fresh();
  empty.teams.tor.players = [];
  assert.match(gameProblems(empty).errors.join('\n'), /TOR: the box score has 0 players who played/);

  const scoreless = fresh();
  scoreless.teams.tor.score = 0;
  assert.match(gameProblems(scoreless).errors.join('\n'), /final score is missing/);

  assert.deepEqual(gameProblems({}).errors, ['the teams are missing']);
});

test('oddities that are ESPN’s to explain are warnings, not refusals', () => {
  const d = fresh();
  d.teams.tor.players.find((p) => p.starter).starter = false;
  d.teams.tor.totals.ast += 1;
  const { errors, warnings } = gameProblems(d);
  assert.deepEqual(errors, []);
  assert.ok(warnings.some((w) => /TOR: 4 starters/.test(w)));
  assert.ok(warnings.some((w) => /TOR: the players add up to 34 ast, the team total is 35/.test(w)));
});

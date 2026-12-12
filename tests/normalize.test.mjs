import assert from 'node:assert/strict';
import { test } from 'node:test';

import { clockToSeconds, elapsedSeconds, gameScore, localDateKey, normalizeSummary, parseBoxLine, pct, round1 } from '../docs/js/shared/espn-normalize.js';
import { fixture } from './helpers.mjs';

// A real ESPN summary: Raptors 130, Bucks 119 in Milwaukee, 10 December 2026 (local date).
const summary = fixture('espn-summary-401937112.json');
const detail = normalizeSummary(summary);
const sum = (list, key) => list.reduce((total, item) => total + item[key], 0);

test('final score, sides and status', () => {
  assert.equal(detail.id, '401937112');
  assert.equal(detail.teams.tor.team.abbr, 'TOR');
  assert.equal(detail.teams.opp.team.abbr, 'MIL');
  assert.equal(detail.teams.tor.score, 130);
  assert.equal(detail.teams.opp.score, 119);
  assert.equal(detail.teams.tor.winner, true);
  assert.equal(detail.teams.opp.winner, false);
  assert.equal(detail.home, 'opp');
  assert.equal(detail.teams.tor.homeAway, 'away');
  assert.deepEqual(detail.status, { state: 'post', detail: 'Final', completed: true, period: 4, clock: '0.0' });
  assert.equal(detail.venue.name, 'Fiserv Forum');
  assert.equal(detail.attendance, 13297);
});

test('line scores add up to the final score', () => {
  assert.deepEqual(detail.teams.tor.linescores, [31, 28, 40, 31]);
  assert.deepEqual(detail.teams.opp.linescores, [24, 29, 37, 29]);
});

test('every player line is parsed by column name', () => {
  const barnes = detail.teams.tor.players.find((p) => p.name === 'Scottie Barnes');
  assert.ok(barnes, 'Scottie Barnes is in the box score');
  assert.deepEqual(
    { min: barnes.min, pts: barnes.pts, reb: barnes.reb, ast: barnes.ast, stl: barnes.stl, blk: barnes.blk, fgm: barnes.fgm, fga: barnes.fga, tpm: barnes.tpm, tpa: barnes.tpa, ftm: barnes.ftm, fta: barnes.fta },
    { min: 38, pts: 27, reb: 6, ast: 11, stl: 2, blk: 3, fgm: 12, fga: 25, tpm: 0, tpa: 2, ftm: 3, fta: 5 },
  );
  assert.equal(barnes.starter, true);
  assert.equal(barnes.played, true);
  assert.equal(barnes.id, '4433134');
  assert.match(barnes.headshot, /^https:\/\/a\.espncdn\.com\/.*4433134\.png$/);
});

test('player lines add up to the team totals, for both teams', () => {
  for (const side of ['tor', 'opp']) {
    const team = detail.teams[side];
    const played = team.players.filter((p) => p.played);
    for (const key of ['pts', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'ast', 'stl', 'blk']) {
      assert.equal(sum(played, key), team.totals[key], `${side} ${key}`);
    }
    assert.equal(team.totals.pts, team.score);
    for (const p of played) assert.equal(p.pts, 2 * p.fgm + p.tpm + p.ftm, `${p.name} points`);
    assert.equal(team.players.filter((p) => p.starter).length, 5);
  }
});

test('players who sat out are listed with the reason and no stats', () => {
  const sat = detail.teams.tor.players.filter((p) => !p.played);
  assert.ok(sat.length >= 1);
  for (const p of sat) {
    assert.equal(p.min, 0);
    assert.equal(p.pts, 0);
    assert.equal(typeof p.dnpReason, 'string');
  }
});

test('shots are located on the court and match the box score', () => {
  const tor = detail.shots.filter((s) => s.t === 'tor');
  assert.equal(tor.length, detail.teams.tor.totals.fga);
  assert.equal(tor.filter((s) => s.m === 1).length, detail.teams.tor.totals.fgm);
  assert.equal(tor.filter((s) => s.m === 1 && s.v === 3).length, detail.teams.tor.totals.tpm);
  for (const s of detail.shots) {
    assert.ok(s.x >= 0 && s.x <= 50, `x ${s.x}`);
    assert.ok(s.y >= -5 && s.y <= 90, `y ${s.y}`);
    assert.ok(s.v === 2 || s.v === 3);
  }
});

test('score flow: lead changes, biggest leads and the final point', () => {
  const { flow } = detail;
  assert.deepEqual(flow.points[0], [0, 0, 0]);
  const last = flow.points.at(-1);
  assert.deepEqual(last.slice(1), [130, 119]);
  assert.ok(last[0] > 2700 && last[0] <= 2880, 'the last basket falls late in the fourth quarter');
  assert.deepEqual(flow.largestLead, { tor: 14, opp: 6 });
  assert.equal(flow.leadChanges, 4);
  assert.equal(flow.ties, 3);
  assert.deepEqual(flow.periodEnds, [720, 1440, 2160, 2880]);
  assert.ok(Math.abs(flow.timeLedPct.tor + flow.timeLedPct.opp - 100) <= 10, 'the rest of the time the game was tied');
  for (let i = 1; i < flow.points.length; i++) {
    assert.ok(flow.points[i][0] >= flow.points[i - 1][0], 'time never runs backwards');
    assert.ok(flow.points[i][1] >= flow.points[i - 1][1] && flow.points[i][2] >= flow.points[i - 1][2], 'scores never go down');
  }
});

test('play-by-play, leaders and recap', () => {
  assert.ok(detail.plays.length > 400);
  assert.deepEqual(detail.plays.at(-1).s, [130, 119]);
  assert.equal(detail.leaders.tor.pts.name, 'Scottie Barnes');
  assert.equal(detail.leaders.tor.pts.value, 27);
  assert.equal(detail.leaders.tor.ast.value, 11);
  assert.match(detail.recap.headline, /Raptors beat Bucks 130-119/);
  assert.ok(detail.recap.description.length < 400, 'a summary, not the article');
  assert.match(detail.links.espn, /^https:\/\/www\.espn\.com\//);
});

test('normalising twice gives the same result apart from the timestamp', () => {
  const again = normalizeSummary(summary);
  assert.deepEqual({ ...again, scrapedAt: null }, { ...detail, scrapedAt: null });
});

test('an empty or half-loaded summary still gives a complete, empty shape (the live page relies on it)', () => {
  const empty = normalizeSummary({});
  assert.equal(empty.status.completed, false);
  assert.equal(empty.status.state, 'pre');
  assert.deepEqual(empty.teams.tor.players, []);
  assert.deepEqual(empty.shots, []);
  assert.deepEqual(empty.plays, []);
  assert.deepEqual(empty.flow.points, [[0, 0, 0]]);
  assert.equal(normalizeSummary(null).teams.opp.score, 0);
});

test('clock helpers', () => {
  assert.equal(clockToSeconds('11:39'), 699);
  assert.equal(clockToSeconds('42.8'), 42.8);
  assert.equal(clockToSeconds(undefined), 0);
  assert.equal(elapsedSeconds(1, '12:00'), 0);
  assert.equal(elapsedSeconds(2, '6:00'), 1080);
  assert.equal(elapsedSeconds(4, '0.0'), 2880);
  assert.equal(elapsedSeconds(5, '5:00'), 2880);
  assert.equal(elapsedSeconds(6, '0.0'), 3480);
});

test('box line parsing follows the column keys, whatever their order', () => {
  const keys = ['points', 'minutes', 'fieldGoalsMade-fieldGoalsAttempted', 'threePointFieldGoalsMade-threePointFieldGoalsAttempted', 'freeThrowsMade-freeThrowsAttempted', 'rebounds', 'assists', 'plusMinus'];
  const line = parseBoxLine(keys, ['27', '38', '12-25', '0-2', '3-5', '6', '11', '+5']);
  assert.equal(line.pts, 27);
  assert.equal(line.min, 38);
  assert.deepEqual([line.fgm, line.fga, line.tpm, line.tpa, line.ftm, line.fta], [12, 25, 0, 2, 3, 5]);
  assert.equal(line.reb, 6);
  assert.equal(line.ast, 11);
  assert.equal(line.plusMinus, 5);
  assert.equal(parseBoxLine(keys, ['--', '', '0-0', '', '', '', '', '-3']).plusMinus, -3);
});

test('small maths', () => {
  assert.equal(pct(12, 25), 48);
  assert.equal(pct(1, 3), 33.3);
  assert.equal(pct(0, 0), null);
  assert.equal(round1(29.04), 29);
  assert.equal(round1(29.05 + 1e-9), 29.1);
  assert.equal(gameScore({ pts: 27, fgm: 12, fga: 25, fta: 5, ftm: 3, oreb: 1, dreb: 5, stl: 2, ast: 11, blk: 3, pf: 2, tov: 2 }), 24.7);
  // a 7:30 pm Eastern tip-off is the next day in UTC but still "tonight" in Toronto
  assert.equal(localDateKey('2026-12-11T00:30Z'), '2026-12-10');
  assert.equal(localDateKey('2026-12-11T00:30Z', 'UTC'), '2026-12-11');
  assert.equal(localDateKey('nonsense'), '');
});

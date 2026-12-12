import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';

import { buildPlayers, buildShots, buildTeam, seasonGames, shotZone } from '../scripts/lib/aggregate.mjs';
import { DATA, readJson } from './helpers.mjs';

// The stored season is the fixture: every aggregate must be reproducible from the box scores alone.
const details = readdirSync(`${DATA}/games`)
  .filter((name) => name.endsWith('.json'))
  .map((name) => readJson(`docs/data/games/${name}`));
const stored = { players: readJson('docs/data/players.json'), team: readJson('docs/data/team.json'), shots: readJson('docs/data/shots.json'), standings: readJson('docs/data/standings.json') };
const { regular, playoffs } = seasonGames(details);
const identity = ({ stats, playoffs: post, ...rest }) => rest;
const roster = stored.players.players.filter((p) => p.onRoster).map(identity);
const players = buildPlayers({ regular, playoffs, roster, previous: stored.players.players });
const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);

test('season games are the counted ones, oldest first', () => {
  assert.equal(regular.length, stored.players.teamGames);
  assert.ok(regular.every((d) => d.seasonType === 2 && d.status.completed));
  assert.ok(regular.every((d, i) => i === 0 || new Date(regular[i - 1].date) <= new Date(d.date)));
  assert.ok(details.length > regular.length, 'the preseason is stored but not counted');
});

test('player stats rebuilt from the box scores equal the published ones', () => {
  assert.deepEqual(
    players.map((p) => p.id),
    stored.players.players.map((p) => p.id),
    'same players in the same order (points per game)',
  );
  for (const p of players) {
    const published = stored.players.players.find((x) => x.id === p.id);
    assert.deepEqual(p.stats, published.stats, `${p.name} season stats`);
    assert.deepEqual(p.playoffs, published.playoffs, `${p.name} playoff stats`);
  }
});

test('every average is the total divided by games played', () => {
  for (const p of players.filter((x) => x.stats)) {
    const s = p.stats;
    const played = s.log.filter((l) => l.played);
    assert.equal(s.gp, played.length, p.name);
    assert.equal(s.totals.pts, sum(played, (l) => l.pts), p.name);
    assert.equal(s.avg.pts, Math.round((s.totals.pts / s.gp) * 10) / 10, p.name);
    assert.equal(s.highs.pts?.value ?? 0, Math.max(...played.map((l) => l.pts)), `${p.name} season high (none while he has not scored)`);
    assert.ok(s.log.every((l, i) => i === 0 || new Date(s.log[i - 1].date) <= new Date(l.date)), `${p.name} log order`);
  }
});

test('the scoring leader is first and players without a game are last', () => {
  const withStats = players.filter((p) => p.stats);
  const ppg = withStats.map((p) => p.stats.totals.pts / p.stats.gp);
  assert.deepEqual(ppg, [...ppg].sort((a, b) => b - a));
  assert.equal(withStats[0].stats.teamRank.pts, 1);
  const firstWithout = players.findIndex((p) => !p.stats);
  assert.ok(firstWithout === -1 || players.slice(firstWithout).every((p) => !p.stats));
});

test('team numbers rebuilt from the box scores equal the published ones', () => {
  const team = buildTeam({ regular, players, standings: stored.standings });
  const { generatedAt, schema, ...published } = stored.team;
  assert.deepEqual(team, published);
  assert.equal(team.gp, regular.length);
  assert.equal(team.splits.home.w + team.splits.road.w, team.form.filter((f) => f.win).length);
  assert.equal(team.avg.pts, Math.round((sum(team.form, (f) => f.tor) / team.gp) * 10) / 10);
  assert.equal(sum(team.splits.byMonth, (m) => m.w + m.l), team.gp);
});

test('the shot file holds every located Raptors attempt of the counted games', () => {
  const shots = buildShots(regular);
  const { generatedAt, schema, ...published } = stored.shots;
  assert.deepEqual(shots, published);
  const attempts = sum(regular, (d) => d.shots.filter((s) => s.t === 'tor' && s.p).length);
  assert.equal(sum(Object.values(shots.players), (list) => list.length), attempts);
});

test('shot zones', () => {
  assert.equal(shotZone(25, 2, 2), 'ra', 'a layup');
  assert.equal(shotZone(25, 10, 2), 'paint', 'a floater in the lane');
  assert.equal(shotZone(25, 20, 2), 'mid', 'the top of the key');
  assert.equal(shotZone(10, 5, 2), 'mid', 'the baseline');
  assert.equal(shotZone(2, 2, 3), 'corner3');
  assert.equal(shotZone(48, 6, 3), 'corner3');
  assert.equal(shotZone(25, 26, 3), 'above3');
  assert.equal(shotZone(5, 20, 3), 'above3', 'the wing');
});

test('a player shows the number from his latest box score, not a stale roster entry', () => {
  const last = regular.at(-1).teams.tor.players[0];
  const stale = roster.map((p) => (p.id === last.id ? { ...p, jersey: '99' } : p));
  const rebuilt = buildPlayers({ regular, playoffs, roster: stale, previous: stored.players.players });
  assert.equal(rebuilt.find((p) => p.id === last.id).jersey, last.jersey);
});

test('numbers fixed by hand win over every feed', () => {
  const id = roster[0].id;
  const rebuilt = buildPlayers({ regular, playoffs, roster, previous: stored.players.players, jerseys: { [id]: '00' } });
  assert.equal(rebuilt.find((p) => p.id === id).jersey, '00');
});

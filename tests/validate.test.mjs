import assert from 'node:assert/strict';
import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { validate } from '../scripts/validate-data.mjs';
import { DATA } from './helpers.mjs';

/** A scratch copy of the published data, changed by `mutate(read, write)`, then validated. */
async function validateMutated(t, mutate) {
  const dir = await mkdtemp(path.join(tmpdir(), 'raptors-data-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await cp(DATA, dir, { recursive: true });
  const read = async (name) => JSON.parse(await readFile(path.join(dir, name), 'utf8'));
  const write = (name, value) => writeFile(path.join(dir, name), typeof value === 'string' ? value : JSON.stringify(value));
  await mutate(read, write, dir);
  return validate(dir);
}
const expectError = (result, pattern) => assert.ok(result.errors.some((e) => pattern.test(e)), `expected an error matching ${pattern}, got:\n${result.errors.slice(0, 8).join('\n') || '(none)'}`);

test('the published data is consistent', async () => {
  const { errors, summary } = await validate(DATA);
  assert.deepEqual(errors, []);
  assert.ok(summary.games >= 82, 'a full season is on the schedule');
  assert.ok(summary.players >= 12);
  assert.equal(summary.calendarEvents, summary.games);
});

test('a wrong record is caught', async (t) => {
  const result = await validateMutated(t, async (read, write) => {
    const meta = await read('meta.json');
    meta.record.wins += 1;
    await write('meta.json', meta);
  });
  expectError(result, /meta\.json: record \d+-\d+, the schedule counts \d+-\d+/);
});

test('a box score that no longer adds up is caught', async (t) => {
  const result = await validateMutated(t, async (read, write) => {
    const meta = await read('meta.json');
    const detail = await read(`games/${meta.lastGameId}.json`);
    detail.teams.tor.players.find((p) => p.played).pts += 3;
    await write(`games/${meta.lastGameId}.json`, detail);
  });
  expectError(result, /games\/\d+\.json: TOR: the players scored \d+, the final score is \d+/);
  expectError(result, /players\.json .*: game \d+ pts \d+, box score says \d+/);
});

test('a player average that drifted from his game log is caught', async (t) => {
  const result = await validateMutated(t, async (read, write) => {
    const players = await read('players.json');
    players.players.find((p) => p.stats).stats.avg.pts += 0.5;
    await write('players.json', players);
  });
  expectError(result, /players\.json .*: average pts/);
});

test('a missing box score file is caught', async (t) => {
  const result = await validateMutated(t, async (read, write, dir) => {
    const meta = await read('meta.json');
    await rm(path.join(dir, 'games', `${meta.lastGameId}.json`));
  });
  expectError(result, /hasDetail but games\/\d+\.json is missing/);
});

test('a final score that disagrees with its box score is caught', async (t) => {
  const result = await validateMutated(t, async (read, write) => {
    const schedule = await read('schedule.json');
    const g = schedule.games.findLast((x) => x.result && x.hasDetail);
    g.result.tor += 1;
    g.result.margin += 1;
    await write('schedule.json', schedule);
  });
  expectError(result, /games\/\d+\.json: score \d+-\d+, schedule says \d+-\d+/);
});

test('broken JSON, a truncated calendar and foreign links are caught', async (t) => {
  const result = await validateMutated(t, async (read, write) => {
    await write('team.json', '{"schema": 1, "gp": ');
    const ics = await readFile(path.join(DATA, 'raptors.ics'), 'utf8');
    await write('raptors.ics', ics.slice(0, ics.lastIndexOf('BEGIN:VEVENT')));
    const news = await read('news.json');
    news.articles[0].url = 'http://example.com/story';
    news.articles[1].description = 'x'.repeat(5000);
    await write('news.json', news);
    const highlights = await read('highlights.json');
    highlights.videos[0].id = 'not a video id';
    await write('highlights.json', highlights);
  });
  expectError(result, /team\.json: not valid JSON/);
  expectError(result, /raptors\.ics: does not start and end as a calendar/);
  expectError(result, /raptors\.ics: \d+ events, the schedule has \d+ games/);
  expectError(result, /news\.json .*: link is not an https espn\.com address/);
  expectError(result, /news\.json .*: description is 5000 characters/);
  expectError(result, /highlights\.json: "not a video id" is not a YouTube video id/);
});

test('an empty folder fails loudly instead of passing', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'raptors-empty-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const { errors } = await validate(dir);
  assert.ok(errors.length >= 8);
  expectError({ errors }, /schedule\.json: file is missing/);
});

test('the site address may be a custom domain without HTTPS, but not something else', async (t) => {
  const withSiteUrl = (siteUrl) =>
    validateMutated(t, async (read, write) => {
      const meta = await read('meta.json');
      meta.siteUrl = siteUrl;
      await write('meta.json', meta);
    });
  for (const ok of ['', 'https://someone.github.io/raptors-stats/', 'http://fan.example/raptors-stats/', 'https://fan.example/']) {
    const { errors } = await withSiteUrl(ok);
    assert.deepEqual(errors.filter((e) => /siteUrl/.test(e)), [], `siteUrl ${JSON.stringify(ok)}`);
  }
  for (const bad of ['fan.example/raptors-stats/', 'https://fan.example/raptors-stats', 'ftp://fan.example/', 'https://fan.example/?x=1/']) {
    expectError(await withSiteUrl(bad), /meta\.json: siteUrl .* is not a web address/);
  }
});

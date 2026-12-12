import assert from 'node:assert/strict';
import { mkdtemp, readFile, readdir, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';

import { createStore, readJson, sameContent, stableStringify } from '../scripts/lib/store.mjs';

test('JSON is written with sorted keys so that diffs stay small', () => {
  assert.equal(stableStringify({ b: 1, a: { d: [3, { z: 1, y: 2 }], c: null } }), '{"a":{"c":null,"d":[3,{"y":2,"z":1}]},"b":1}\n');
  assert.equal(stableStringify({ b: 1, a: 2 }, { pretty: true }), '{\n "a": 2,\n "b": 1\n}\n');
});

test('two documents that differ only in their timestamps have the same content', () => {
  const a = { schema: 1, generatedAt: '2026-12-12T09:00:00Z', games: [{ id: '1', score: 130 }] };
  assert.equal(sameContent(a, { games: [{ score: 130, id: '1' }], generatedAt: '2026-12-12T09:20:00Z', schema: 1 }), true);
  assert.equal(sameContent(a, { ...a, games: [{ id: '1', score: 131 }] }), false);
  assert.equal(sameContent(a, null), false);
  assert.equal(sameContent({ scrapedAt: 'x', n: 1 }, { scrapedAt: 'y', n: 1 }), true);
});

test('a missing or broken file reads as the fallback', async () => {
  assert.equal(await readJson('/nonexistent/nowhere.json'), null);
  assert.deepEqual(await readJson('/nonexistent/nowhere.json', { games: [] }), { games: [] });
});

test('the store only touches the disk when content changed', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'raptors-store-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createStore(dir);

  assert.equal(await store.writeJson('meta.json', { schema: 1, generatedAt: '2026-12-12T09:00:00Z', wins: 10 }), true);
  const first = await readFile(path.join(dir, 'meta.json'), 'utf8');
  assert.equal(JSON.parse(first).wins, 10);

  // same content, newer timestamp: left alone
  assert.equal(await store.writeJson('meta.json', { schema: 1, generatedAt: '2026-12-12T09:20:00Z', wins: 10 }), false);
  assert.equal(await readFile(path.join(dir, 'meta.json'), 'utf8'), first);

  assert.equal(await store.writeJson('games/1.json', { schema: 1, scrapedAt: 'a', score: 130 }, { pretty: false }), true, 'folders are created as needed');
  assert.equal(await store.writeJson('meta.json', { schema: 1, generatedAt: '2026-12-12T09:40:00Z', wins: 11 }), true);
  assert.equal((await store.read('meta.json')).wins, 11);
  assert.deepEqual(store.changed, ['meta.json', 'games/1.json'], 'each changed file is reported once');

  assert.equal(await store.writeText('raptors.ics', 'DTSTAMP:1\r\nBODY\r\n'), true);
  assert.equal(await store.writeText('raptors.ics', 'DTSTAMP:2\r\nBODY\r\n', { normalize: (text) => text.replace(/^DTSTAMP:.*\r\n/gm, '') }), false);
  assert.ok(!(await readdir(dir)).some((name) => name.endsWith('.tmp')), 'no temporary files are left behind');
});

test('a dry run reports what would change and writes nothing', async (t) => {
  const dir = await mkdtemp(path.join(tmpdir(), 'raptors-store-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const store = createStore(dir, { dryRun: true });
  assert.equal(await store.writeJson('meta.json', { schema: 1, wins: 10 }), true);
  assert.deepEqual(store.changed, ['meta.json']);
  assert.deepEqual(await readdir(dir), []);
});

import assert from 'node:assert/strict';
import { test } from 'node:test';

import * as decide from '../scripts/lib/decide.mjs';
import { game } from './helpers.mjs';

const TIP = '2026-12-11T01:00:00Z';
const at = (iso) => new Date(iso);
const minutesAfter = (iso, minutes) => new Date(new Date(iso).getTime() + minutes * 60 * 1000);

test('a game is left alone until ten minutes before tip-off', () => {
  const g = game({ date: TIP });
  assert.deepEqual(decide.gameAction(g, undefined, at('2026-12-10T20:00:00Z')), { type: 'none' });
  assert.deepEqual(decide.gameAction(g, undefined, minutesAfter(TIP, -11)), { type: 'none' });
  assert.deepEqual(decide.gameAction(g, undefined, minutesAfter(TIP, -10)), { type: 'check' });
  assert.deepEqual(decide.gameAction(g, undefined, minutesAfter(TIP, 95)), { type: 'check' });
});

test('a game that never goes final stops being watched after twelve hours', () => {
  const g = game({ date: TIP });
  assert.deepEqual(decide.gameAction(g, undefined, minutesAfter(TIP, 12 * 60)), { type: 'check' });
  assert.deepEqual(decide.gameAction(g, undefined, minutesAfter(TIP, 12 * 60 + 1)), { type: 'none' });
});

test('postponed games and games without a tip-off time are not watched', () => {
  const now = minutesAfter(TIP, 30);
  assert.deepEqual(decide.gameAction(game({ date: TIP, timeTBD: true }), undefined, now), { type: 'none' });
  const postponed = game({ date: TIP });
  postponed.status.postponed = true;
  assert.deepEqual(decide.gameAction(postponed, undefined, now), { type: 'none' });
});

test('the three passes: at the final, 105 minutes later, ten hours later', () => {
  const g = game({ date: TIP, score: [130, 119] });
  const ended = minutesAfter(TIP, 140);

  // pass 1: the first run that sees the game final (no state entry yet)
  assert.deepEqual(decide.gameAction({ ...g, hasDetail: false }, undefined, minutesAfter(ended, 3)), { type: 'fetch', pass: 'final' });
  let entry = decide.afterPass(undefined, ended, minutesAfter(ended, 3));
  assert.equal(entry.passes, 1);
  assert.equal(entry.settled, false);
  assert.equal(entry.done, false);
  assert.equal(entry.endedAt, '2026-12-11T03:20:00Z');

  // between passes nothing is fetched
  const waiting = decide.gameAction(g, entry, minutesAfter(ended, 60));
  assert.deepEqual(waiting, { type: 'wait', pass: 'settle', until: '2026-12-11T05:05:00Z' });

  // pass 2: the settle pass, an hour and three quarters after the buzzer
  assert.deepEqual(decide.gameAction(g, entry, minutesAfter(ended, 104)), { type: 'wait', pass: 'settle', until: '2026-12-11T05:05:00Z' });
  assert.deepEqual(decide.gameAction(g, entry, minutesAfter(ended, 105)), { type: 'fetch', pass: 'settle' });
  entry = decide.afterPass(entry, ended, minutesAfter(ended, 107));
  assert.equal(entry.passes, 2);
  assert.equal(entry.settled, true);
  assert.equal(entry.done, false);
  assert.equal(entry.firstFinalAt, '2026-12-11T03:23:00Z', 'the first pass keeps its timestamp');

  // pass 3: overnight stat corrections
  assert.equal(decide.gameAction(g, entry, minutesAfter(ended, 9 * 60)).type, 'wait');
  assert.deepEqual(decide.gameAction(g, entry, minutesAfter(ended, 10 * 60)), { type: 'fetch', pass: 'final-pass' });
  entry = decide.afterPass(entry, ended, minutesAfter(ended, 10 * 60 + 5));
  assert.equal(entry.passes, 3);
  assert.equal(entry.done, true);

  // and never again
  assert.deepEqual(decide.gameAction(g, entry, minutesAfter(ended, 48 * 60)), { type: 'none' });
});

test('a backfilled old game is settled and done after a single pass', () => {
  const ended = at('2026-10-22T02:00:00Z');
  const entry = decide.afterPass(undefined, ended, at('2026-12-12T09:00:00Z'));
  assert.equal(entry.settled, true);
  assert.equal(entry.done, true);
  assert.equal(entry.passes, 1);
});

test('a summary that keeps failing is retried for twelve hours, then left alone', () => {
  const first = at('2026-12-11T03:30:00Z');
  let entry = decide.afterFailure(undefined, first);
  assert.equal(entry.done, false);
  assert.equal(entry.passes, 0);
  entry = decide.afterFailure(entry, minutesAfter(first, 11 * 60));
  assert.equal(entry.done, false);
  entry = decide.afterFailure(entry, minutesAfter(first, 12 * 60 + 1));
  assert.equal(entry.done, true);
  assert.equal(entry.firstFinalAt, '2026-12-11T03:30:00Z');
});

test('a full refresh is due every six hours, and whenever there is nothing stored', () => {
  const schedule = { games: [game({ date: TIP })] };
  const now = at('2026-12-12T12:00:00Z');
  assert.equal(decide.fullRefreshReason(null, schedule, now), 'no state yet');
  assert.equal(decide.fullRefreshReason({ lastFullRefreshAt: now }, { games: [] }, now), 'no schedule yet');
  assert.equal(decide.fullRefreshReason({}, schedule, now), 'never fully refreshed');
  assert.equal(decide.fullRefreshReason({ lastFullRefreshAt: '2026-12-12T06:00:00Z' }, schedule, now), null);
  assert.match(decide.fullRefreshReason({ lastFullRefreshAt: '2026-12-12T05:59:00Z' }, schedule, now), /6\.0 h ago/);
});

test('the video feeds are read for twelve hours after a game, and for three days while the highlights are missing', () => {
  const g = game({ date: TIP, score: [130, 119] });
  const state = { games: { [g.id]: { endedAt: '2026-12-11T03:20:00Z' } } };
  const hours = (n) => minutesAfter('2026-12-11T03:20:00Z', n * 60);
  assert.equal(decide.highlightsDue(state, { games: [g] }, hours(2)), true);
  assert.equal(decide.highlightsDue(state, { games: [g] }, hours(13)), true, 'still no game highlights');
  assert.equal(decide.highlightsDue(state, { games: [g] }, hours(73)), false);
  const withVideo = { ...g, highlights: [{ id: 'abcdefghijk', kind: 'game' }] };
  assert.equal(decide.highlightsDue(state, { games: [withVideo] }, hours(2)), true, 'interviews keep coming in');
  assert.equal(decide.highlightsDue(state, { games: [withVideo] }, hours(13)), false);
  assert.equal(decide.highlightsDue(state, { games: [game({ date: TIP })] }, hours(2)), false, 'nothing to find before a game is played');
});

test('plan lists only the games that need something', () => {
  const played = game({ id: '1', date: '2026-12-09T00:30:00Z', score: [117, 111] });
  const live = game({ id: '2', date: TIP });
  const later = game({ id: '3', date: '2026-12-13T20:30:00Z' });
  const now = minutesAfter(TIP, 30);
  const state = { lastFullRefreshAt: minutesAfter(TIP, 0).toISOString(), lastHeartbeatAt: now.toISOString(), games: { 1: { done: true, endedAt: '2026-12-09T03:00:00Z', settled: true } } };
  const plan = decide.plan(state, { games: [played, live, later] }, now);
  assert.equal(plan.fullRefresh, null);
  assert.deepEqual(plan.games, [{ id: '2', type: 'check' }]);
  assert.equal(plan.heartbeat, false);
});

test('heartbeat, staleness and season change', () => {
  const now = at('2026-12-12T12:00:00Z');
  assert.equal(decide.heartbeatDue({ lastHeartbeatAt: '2026-12-06T12:00:00Z' }, now), false);
  assert.equal(decide.heartbeatDue({ lastHeartbeatAt: '2026-12-05T11:00:00Z' }, now), true);
  assert.equal(decide.heartbeatDue({}, now), true);
  assert.equal(decide.failureIsFatal({ lastSuccessAt: '2026-12-11T12:00:00Z' }, now), false);
  assert.equal(decide.failureIsFatal({ lastSuccessAt: '2026-12-10T23:00:00Z' }, now), true);
  assert.equal(decide.failureIsFatal(null, now), true);
  assert.equal(decide.seasonChanged({ seasonYear: 2027 }, 2028), true);
  assert.equal(decide.seasonChanged({ seasonYear: 2027 }, 2027), false);
  assert.equal(decide.seasonChanged({ seasonYear: 0 }, 2027), false);
});

test('the schedule the workflow runs on leaves room for the settle pass an hour or two after a game', () => {
  // The site promises stats "an hour or two" after the final buzzer.
  assert.ok(decide.SETTLE_MINUTES >= 60 && decide.SETTLE_MINUTES <= 120);
});

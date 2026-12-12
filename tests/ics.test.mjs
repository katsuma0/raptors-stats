import assert from 'node:assert/strict';
import { test } from 'node:test';

import { buildCalendar, escapeText, eventSummary, foldLine, withoutStamps } from '../scripts/lib/ics.mjs';
import { BUCKS, HORNETS, RAPTORS, game } from './helpers.mjs';

const octets = (text) => new TextEncoder().encode(text).length;
/** Undoes line folding (RFC 5545 §3.1). */
const unfold = (ics) => ics.replace(/\r\n /g, '');

test('text is escaped the iCalendar way', () => {
  assert.equal(escapeText('Fiserv Forum, Milwaukee; WI'), 'Fiserv Forum\\, Milwaukee\\; WI');
  assert.equal(escapeText('line one\nline two'), 'line one\\nline two');
  assert.equal(escapeText('back\\slash'), 'back\\\\slash');
});

test('long lines are folded at 75 octets without splitting a character', () => {
  const line = `DESCRIPTION:${'Raptors é🏀 '.repeat(30)}`;
  const folded = foldLine(line);
  const parts = folded.split('\r\n');
  assert.ok(parts.length > 3);
  assert.ok(parts.every((part) => octets(part) <= 75), 'every physical line fits');
  assert.ok(parts.slice(1).every((part) => part.startsWith(' ')), 'continuation lines start with a space');
  assert.equal(unfold(folded), line, 'unfolding gives the line back');
  assert.equal(foldLine('SHORT:line'), 'SHORT:line');
});

test('event titles', () => {
  assert.equal(eventSummary(game({ opp: BUCKS, home: false }), 'Raptors'), 'Raptors @ Bucks');
  assert.equal(eventSummary(game({ opp: HORNETS, home: true }), 'Raptors'), 'Raptors vs Hornets');
  assert.equal(eventSummary(game({ opp: BUCKS, home: false, score: [130, 119] }), 'Raptors'), 'W 130-119 · Raptors @ Bucks');
  const overtime = game({ opp: HORNETS, home: true, score: [110, 112] });
  overtime.result.ot = 2;
  assert.equal(eventSummary(overtime, 'Raptors'), 'L 110-112 (2OT) · Raptors vs Hornets');
  const postponed = game({ opp: BUCKS });
  postponed.status.postponed = true;
  assert.equal(eventSummary(postponed, 'Raptors'), 'Postponed: Raptors @ Bucks');
});

test('the season calendar is a valid feed with one event per game', () => {
  const games = [
    game({ id: '401937104', date: '2026-12-08T00:30Z', opp: HORNETS, home: true, score: [117, 111], recordAfter: '9-13', venue: { name: 'Scotiabank Arena', city: 'Toronto', state: 'ON' } }),
    game({ id: '401910099', date: '2026-12-13T20:30Z', opp: BUCKS, home: false, broadcasts: ['TSN', 'Sportsnet'] }),
    game({ id: '401910200', date: '2027-04-11T04:00Z', opp: HORNETS, home: true, timeTBD: true }),
  ];
  games[2].status.postponed = false;
  const ics = buildCalendar({ games, team: RAPTORS, season: '2026-27', siteUrl: 'https://someone.github.io/raptors-stats/', now: '2026-12-12T09:00:00Z' });

  assert.ok(ics.startsWith('BEGIN:VCALENDAR\r\nVERSION:2.0\r\n'));
  assert.ok(ics.endsWith('END:VCALENDAR\r\n'));
  assert.ok(!/[^\r]\n/.test(ics), 'CRLF line endings only');
  assert.ok(ics.split('\r\n').every((line) => octets(line) <= 75));
  const text = unfold(ics);
  assert.equal(text.match(/BEGIN:VEVENT/g).length, 3);
  assert.equal(text.match(/END:VEVENT/g).length, 3);
  assert.match(text, /X-WR-CALNAME:Toronto Raptors 2026-27\r\n/);
  assert.match(text, /REFRESH-INTERVAL;VALUE=DURATION:PT6H\r\n/);

  // a played game shows its score, an upcoming one its start and a two-and-a-half-hour slot
  assert.match(text, /UID:nba-401937104@raptors-stats\r\n/);
  assert.match(text, /SUMMARY:W 117-111 · Raptors vs Hornets\r\n/);
  assert.match(text, /DESCRIPTION:Raptors record: 9-13\\nTV: TSN\\nStats and highlights: https:\/\/someone\.github\.io\/raptors-stats\/#\/game\/401937104\\nESPN: /);
  assert.match(text, /DTSTART:20261213T203000Z\r\nDTEND:20261213T230000Z\r\nSUMMARY:Raptors @ Bucks\r\n/);
  assert.match(text, /LOCATION:Fiserv Forum\\, Milwaukee\\, WI\r\n/);
  assert.match(text, /TV: TSN\\, Sportsnet/);
  // no tip-off time yet (ESPN lists such a game at midnight Eastern): an all-day entry on that local date
  assert.match(text, /DTSTART;VALUE=DATE:20270411\r\nDTEND;VALUE=DATE:20270412\r\n/);
  assert.equal(text.match(/DTSTAMP:20261212T090000Z/g).length, 3);
});

test('without a site address events link to ESPN; a postponed game is cancelled', () => {
  const postponed = game({ id: '5', opp: BUCKS });
  postponed.status.postponed = true;
  const text = unfold(buildCalendar({ games: [postponed], team: RAPTORS, season: '2026-27', siteUrl: '', now: '2026-12-12T09:00:00Z' }));
  assert.match(text, /URL:https:\/\/www\.espn\.com\/nba\/game\/_\/gameId\/5\r\n/);
  assert.match(text, /STATUS:CANCELLED\r\n/);
  assert.ok(!text.includes('Stats and highlights'));
});

test('two feeds that differ only in their timestamps are the same feed', () => {
  const input = { games: [game({ id: '7', opp: BUCKS })], team: RAPTORS, season: '2026-27', siteUrl: '' };
  const a = buildCalendar({ ...input, now: '2026-12-12T09:00:00Z' });
  const b = buildCalendar({ ...input, now: '2026-12-12T09:20:00Z' });
  assert.notEqual(a, b);
  assert.equal(withoutStamps(a), withoutStamps(b));
});

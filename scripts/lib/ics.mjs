// The season as an iCalendar feed (RFC 5545) that calendar apps can subscribe to: one event per
// game with a stable UID, so a rescheduled game moves and a played one shows its final score.

import { localDateKey } from '../../docs/js/shared/espn-normalize.js';

/** Length of the calendar entry of a game. */
const GAME_MINUTES = 150;
/** How often subscribed calendars should re-read the feed. */
const REFRESH = 'PT6H';
const MAX_LINE_OCTETS = 75;

const encoder = new TextEncoder();

/** TEXT value escaping: backslash, semicolon, comma and line breaks. */
export const escapeText = (text) => String(text).replace(/\\/g, '\\\\').replace(/;/g, '\\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line to at most 75 octets per physical line without splitting a UTF-8 character. */
export function foldLine(line) {
  const parts = [];
  let current = '';
  let size = 0;
  for (const char of line) {
    const width = encoder.encode(char).length;
    if (size + width > MAX_LINE_OCTETS) {
      parts.push(current);
      current = ' '; // a continuation line starts with one space, which counts towards its 75 octets
      size = 1;
    }
    current += char;
    size += width;
  }
  parts.push(current);
  return parts.join('\r\n');
}

/** 2026-12-11T01:00Z → 20261211T010000Z */
const utcStamp = (value) => new Date(value).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

/** "W 130-119 · Raptors @ Bucks", "Raptors vs Celtics", "Postponed: Raptors @ Heat" */
export function eventSummary(game, teamShort) {
  const matchup = `${teamShort} ${game.home ? 'vs' : '@'} ${game.opp.short}`;
  if (game.status.postponed) return `Postponed: ${matchup}`;
  if (!game.result) return matchup;
  const overtime = game.result.ot ? ` (${game.result.ot > 1 ? game.result.ot : ''}OT)` : '';
  return `${game.result.win ? 'W' : 'L'} ${game.result.tor}-${game.result.opp}${overtime} · ${matchup}`;
}

/** DTSTART/DTEND: UTC instants, or an all-day entry on the local game date while the tip-off time is unknown. */
function eventTimes(game) {
  if (!game.timeTBD) {
    const start = new Date(game.date).getTime();
    return [`DTSTART:${utcStamp(start)}`, `DTEND:${utcStamp(start + GAME_MINUTES * 60 * 1000)}`];
  }
  const [year, month, day] = localDateKey(game.date).split('-').map(Number);
  const compact = (date) => date.toISOString().slice(0, 10).replaceAll('-', '');
  return [`DTSTART;VALUE=DATE:${compact(new Date(Date.UTC(year, month - 1, day)))}`, `DTEND;VALUE=DATE:${compact(new Date(Date.UTC(year, month - 1, day + 1)))}`];
}

function eventLines(game, { teamShort, siteUrl, now }) {
  const gameUrl = siteUrl ? `${siteUrl}#/game/${game.id}` : game.links.espn;
  const description = [
    game.note || (game.seasonType !== 2 ? game.seasonTypeName : ''),
    game.result && game.recordAfter ? `Raptors record: ${game.recordAfter}` : '',
    game.broadcasts.length ? `TV: ${game.broadcasts.join(', ')}` : '',
    siteUrl ? `Stats and highlights: ${gameUrl}` : '',
    `ESPN: ${game.links.espn}`,
  ].filter(Boolean);
  return [
    'BEGIN:VEVENT',
    `UID:nba-${game.id}@raptors-stats`,
    `DTSTAMP:${utcStamp(now)}`,
    ...eventTimes(game),
    `SUMMARY:${escapeText(eventSummary(game, teamShort))}`,
    `LOCATION:${escapeText([game.venue.name, game.venue.city, game.venue.state].filter(Boolean).join(', '))}`,
    `DESCRIPTION:${escapeText(description.join('\n'))}`,
    `URL:${gameUrl}`,
    `STATUS:${game.status.postponed ? 'CANCELLED' : 'CONFIRMED'}`,
    'TRANSP:TRANSPARENT', // a game on the calendar does not make its owner "busy"
    'END:VEVENT',
  ];
}

/**
 * raptors.ics
 * @param {object} input
 * @param {object[]} input.games    ScheduleGame[]
 * @param {object} input.team       TeamRef of the Raptors
 * @param {string} input.season     "2026-27"
 * @param {string} input.siteUrl    "" when unknown
 * @param {Date|string|number} input.now  DTSTAMP of every event
 */
export function buildCalendar({ games, team, season, siteUrl, now }) {
  const name = `${team.name} ${season}`.trim();
  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//raptors-stats//Raptors schedule//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    `NAME:${escapeText(name)}`,
    `X-WR-CALNAME:${escapeText(name)}`,
    `X-WR-CALDESC:${escapeText(`Every ${team.short} game with tip-off times, TV and final scores. Unofficial fan calendar.`)}`,
    `REFRESH-INTERVAL;VALUE=DURATION:${REFRESH}`,
    `X-PUBLISHED-TTL:${REFRESH}`,
    ...games.flatMap((game) => eventLines(game, { teamShort: team.short, siteUrl, now })),
    'END:VCALENDAR',
  ];
  return `${lines.map(foldLine).join('\r\n')}\r\n`;
}

/** The calendar without its DTSTAMP lines – two feeds that differ only in those are the same feed. */
export const withoutStamps = (ics) => ics.replace(/^DTSTAMP:.*\r\n/gm, '');

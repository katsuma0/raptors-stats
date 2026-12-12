// Shared by the tests: file loading and small builders for contract-shaped objects.

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export const ROOT = fileURLToPath(new URL('..', import.meta.url));
export const DATA = fileURLToPath(new URL('../docs/data', import.meta.url));

export const readJson = (relative) => JSON.parse(readFileSync(new URL(`../${relative}`, import.meta.url), 'utf8'));
export const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}`, import.meta.url), 'utf8'));

export const RAPTORS = { id: '28', abbr: 'TOR', name: 'Toronto Raptors', short: 'Raptors', location: 'Toronto' };
export const BUCKS = { id: '15', abbr: 'MIL', name: 'Milwaukee Bucks', short: 'Bucks', location: 'Milwaukee' };
export const HORNETS = { id: '30', abbr: 'CHA', name: 'Charlotte Hornets', short: 'Hornets', location: 'Charlotte' };
export const NETS = { id: '17', abbr: 'BKN', name: 'Brooklyn Nets', short: 'Nets', location: 'Brooklyn' };

let nextId = 1;

/** A ScheduleGame with sensible defaults; `score: [tor, opp]` makes it a completed game. */
export function game({ id = String(900000 + nextId++), date = '2026-12-11T01:00Z', opp = BUCKS, home = false, score = null, ...rest } = {}) {
  const result = score ? { tor: score[0], opp: score[1], win: score[0] > score[1], margin: score[0] - score[1], ot: 0 } : null;
  return {
    id,
    date,
    opp,
    home,
    neutral: false,
    seasonType: 2,
    seasonTypeName: 'Regular Season',
    countsForStats: true,
    note: null,
    timeTBD: false,
    status: { state: score ? 'post' : 'pre', completed: Boolean(score), postponed: false, detail: score ? 'Final' : 'Scheduled' },
    result,
    recordAfter: null,
    hasDetail: Boolean(score),
    settled: Boolean(score),
    leaders: null,
    broadcasts: ['TSN'],
    highlights: [],
    venue: { name: 'Fiserv Forum', city: 'Milwaukee', state: 'WI' },
    links: { espn: `https://www.espn.com/nba/game/_/gameId/${id}`, youtubeSearch: 'https://www.youtube.com/results?search_query=x' },
    ...rest,
  };
}

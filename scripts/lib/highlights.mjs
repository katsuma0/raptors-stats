// YouTube highlights from the official Raptors and NBA channels (embeddable and viewable in Canada,
// unlike ESPN's clips): feed parsing, video → game matching by title and publication time, kinds,
// and the merge that keeps everything ever found.

import { localDateKey } from '../../docs/js/shared/espn-normalize.js';

/** `uploads` are the channels' long-form upload playlists (no Shorts). */
export const CHANNELS = {
  raptors: { name: 'Toronto Raptors', uploads: 'UULFYBFE432C2AmNRDGEXE4uVg', url: 'https://www.youtube.com/channel/UCYBFE432C2AmNRDGEXE4uVg' },
  nba: { name: 'NBA', uploads: 'UULFWJ2lWNubArHWmf3FIHbfcQ', url: 'https://www.youtube.com/channel/UCWJ2lWNubArHWmf3FIHbfcQ' },
};

export const HIGHLIGHTS_CAP = 200;
/** A video without a date in its title belongs to a game that tipped off at most this long before it was published. */
export const MATCH_WINDOW_HOURS = 30;

const HOUR = 60 * 60 * 1000;
const time = (iso) => new Date(iso).getTime();

/* ───────────────────────── feeds ───────────────────────── */

export const feedUrl = (playlistId) => `https://www.youtube.com/feeds/videos.xml?playlist_id=${playlistId}`;

const XML_ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

const decodeXml = (text) =>
  text.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (entity, code) => {
    if (code[0] !== '#') return XML_ENTITIES[code.toLowerCase()] ?? entity;
    return String.fromCodePoint(code[1].toLowerCase() === 'x' ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10));
  });

const isoSeconds = (value) => new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z');

/** Atom feed of a YouTube playlist → [{ id, title, publishedAt }], newest first as in the feed. */
export function parseFeed(xml) {
  const tag = (entry, name) => {
    const match = new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`).exec(entry);
    return match ? decodeXml(match[1].trim()) : '';
  };
  return [...String(xml).matchAll(/<entry>([\s\S]*?)<\/entry>/g)]
    .map(([, entry]) => ({ id: tag(entry, 'yt:videoId'), title: tag(entry, 'title'), published: tag(entry, 'published') }))
    .filter((video) => video.id && video.title && !Number.isNaN(time(video.published)))
    .map(({ id, title, published }) => ({ id, title, publishedAt: isoSeconds(published) }));
}

/** The newest uploads of a channel from its public feed (15 entries, no key needed). */
export async function fetchFeed(client, channel) {
  const xml = await client.getText(feedUrl(channel.uploads), {
    validate: (text) => {
      if (!text.includes('<feed')) throw new Error('not an Atom feed');
    },
  });
  return parseFeed(xml);
}

const PLAYLIST_API = 'https://www.googleapis.com/youtube/v3/playlistItems';
/** 50 videos per page; the NBA channel uploads a few dozen long-form videos a day. */
const MAX_API_PAGES = 80;

/**
 * Every upload of a channel since `since` through the YouTube Data API (needs a key; one quota
 * unit per page). The key travels in a request header, never in the URL.
 * @returns {Promise<{ id: string, title: string, publishedAt: string }[]>} newest first
 */
export async function fetchUploads(client, channel, apiKey, since) {
  const videos = [];
  let pageToken = '';
  for (let page = 0; page < MAX_API_PAGES; page++) {
    const url = `${PLAYLIST_API}?part=snippet&maxResults=50&playlistId=${channel.uploads}${pageToken ? `&pageToken=${pageToken}` : ''}`;
    const body = await client.getJson(url, { headers: { 'X-Goog-Api-Key': apiKey } });
    for (const { snippet } of body.items || []) {
      const id = snippet?.resourceId?.videoId;
      if (id && snippet.title && !Number.isNaN(time(snippet.publishedAt))) videos.push({ id, title: snippet.title, publishedAt: isoSeconds(snippet.publishedAt) });
    }
    pageToken = body.nextPageToken;
    if (!pageToken || !videos.length || time(videos.at(-1).publishedAt) < time(since)) break;
  }
  return videos.filter((video) => time(video.publishedAt) >= time(since));
}

/* ───────────────────────── titles ───────────────────────── */

const MONTHS = ['january', 'february', 'march', 'april', 'may', 'june', 'july', 'august', 'september', 'october', 'november', 'december'];
const DATE_IN_TITLE = new RegExp(`\\b(${MONTHS.map((month) => `${month}|${month.slice(0, 3)}`).join('|')})\\.?\\s+(\\d{1,2})(?:st|nd|rd|th)?,?\\s+(\\d{4})\\b`, 'i');

/** "… | December 10, 2026" → "2026-12-10" (the North-American date of the game), or null. */
export function titleDate(title) {
  const match = DATE_IN_TITLE.exec(title);
  if (!match) return null;
  const month = MONTHS.findIndex((name) => name.startsWith(match[1].toLowerCase().slice(0, 3))) + 1;
  return `${match[3]}-${String(month).padStart(2, '0')}-${match[2].padStart(2, '0')}`;
}

const escapeRegExp = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
/** Whole-word search ("Nets" must not match "Hornets"). */
const hasWord = (text, term, flags = 'i') => new RegExp(`(?<![A-Za-z0-9])${escapeRegExp(term)}(?![A-Za-z0-9])`, flags).test(text);

const NICKNAME_ALIASES = { '76ers': ['Sixers'], 'Trail Blazers': ['Blazers'], Timberwolves: ['Wolves', 'T-Wolves'], Cavaliers: ['Cavs'], Mavericks: ['Mavs'] };
/** ESPN's short abbreviations, as everybody else writes them. */
const ABBR_ALIASES = { NY: 'NYK', GS: 'GSW', SA: 'SAS', NO: 'NOP', UTAH: 'UTA', WSH: 'WAS' };
/** Two teams play in Los Angeles: the city alone names neither. */
const SHARED_LOCATIONS = new Set(['LA', 'Los Angeles']);

/**
 * Does a title name a team – by nickname ("Bucks", "Sixers"), city ("Milwaukee") or abbreviation ("MIL")?
 * Abbreviations must be upper case and at least three letters ("NO", "SA" and "GS" are words too).
 * @param {string} title
 * @param {{ short: string, location: string, abbr: string }} team  TeamRef
 */
export function mentionsTeam(title, team) {
  const names = [team.short, ...(NICKNAME_ALIASES[team.short] || [])];
  if (team.location && !SHARED_LOCATIONS.has(team.location)) names.push(team.location);
  const abbreviations = [team.abbr, ABBR_ALIASES[team.abbr]].filter((abbr) => abbr && abbr.length >= 3);
  return names.some((name) => name && hasWord(title, name)) || abbreviations.some((abbr) => hasWord(title, abbr, ''));
}

const straightQuotes = (text) => text.replace(/[\u2018\u2019]/g, "'");
const namesPlayer = (title, playerNames) => playerNames.some((name) => hasWord(straightQuotes(title), straightQuotes(name)));

/** "54 PTS", "12 assists", "7 threes" */
const STAT_LINE = /\b\d{1,3}[\s-]*(pts|points|reb|rebounds|ast|assists|stl|steals|blk|blocks|threes|3pm)\b/i;

/**
 * 'extended' | 'postgame' | 'game' | 'player' | 'other' from a video title.
 * @param {string[]} [playerNames]  full names of Raptors players
 */
export function videoKind(title, playerNames = []) {
  if (/\bextended\b/i.test(title)) return 'extended';
  if (/\bpost[\s-]?game\b|\bmedia availability\b|\bpress conference\b/i.test(title)) return 'postgame';
  if (/\bgame (highlights|recap)\b/i.test(title)) return 'game';
  if (namesPlayer(title, playerNames) || STAT_LINE.test(title)) return 'player';
  return 'other';
}

/* ───────────────────────── matching ───────────────────────── */

/**
 * The game a video is about, or null.
 *  - When: a date in the title must be the game's local date (America/Toronto); a title without a
 *    date must have been published within MATCH_WINDOW_HOURS after tip-off. Either way nothing
 *    published before tip-off is a highlight.
 *  - What: the title names the opponent – and, on a channel that covers the whole league, the
 *    Raptors too. A dated title that names a Raptors player is enough as well: the NBA channel's
 *    player clips ("… was LOCKED IN With 22 PTS | December 11, 2026") name no teams.
 * @param {{ title: string, publishedAt: string }} video
 * @param {object[]} games  ScheduleGame[]
 * @param {object} context
 * @param {object} context.raptors         TeamRef of the Raptors
 * @param {boolean} context.leagueChannel  the channel is not the Raptors' own
 * @param {string[]} context.playerNames   full names of the current Raptors
 * @returns {string|null} game id
 */
export function matchGame(video, games, { raptors, leagueChannel, playerNames }) {
  const published = time(video.publishedAt);
  const dated = titleDate(video.title);
  const candidates = games.filter((game) => {
    const tip = time(game.date);
    if (game.status?.postponed || !(tip <= published)) return false;
    return dated ? localDateKey(game.date) === dated : published - tip <= MATCH_WINDOW_HOURS * HOUR;
  });
  const about = (game) =>
    (mentionsTeam(video.title, game.opp) && (!leagueChannel || mentionsTeam(video.title, raptors))) || (dated !== null && namesPlayer(video.title, playerNames));
  // Two games inside the window (a back-to-back): the later one is the one just played.
  return candidates.filter(about).sort((a, b) => time(a.date) - time(b.date)).at(-1)?.id ?? null;
}

/**
 * Feed entries of one channel → Highlight[]. Videos that belong to no game are kept only for the
 * Raptors' own channel (kind 'other', gameId null: the "latest from the team" rail).
 * @param {{ id: string, title: string, publishedAt: string }[]} videos
 * @param {'raptors'|'nba'} channelKey
 * @param {{ games: object[], raptors: object, playerNames: string[] }} context
 */
export function toHighlights(videos, channelKey, { games, raptors, playerNames }) {
  const leagueChannel = channelKey !== 'raptors';
  return videos
    .map((video) => {
      const gameId = matchGame(video, games, { raptors, leagueChannel, playerNames });
      return {
        provider: 'youtube',
        id: video.id,
        title: video.title,
        channel: CHANNELS[channelKey].name,
        publishedAt: video.publishedAt,
        kind: gameId ? videoKind(video.title, playerNames) : 'other',
        thumb: `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`,
        url: `https://www.youtube.com/watch?v=${video.id}`,
        gameId,
      };
    })
    .filter((highlight) => highlight.gameId || !leagueChannel);
}

/* ───────────────────────── the collection ───────────────────────── */

/**
 * Union by video id. A fresh version replaces the stored one (titles get edited) unless that
 * would detach the video from its game; nothing is ever dropped.
 */
export function mergeHighlights(stored, fresh) {
  const byId = new Map(stored.map((video) => [video.id, video]));
  for (const video of fresh) {
    const old = byId.get(video.id);
    if (!old || video.gameId || !old.gameId) byId.set(video.id, video);
  }
  return [...byId.values()];
}

const KIND_ORDER = ['game', 'extended', 'player', 'postgame', 'other'];
const ownChannelFirst = (video) => (video.channel === CHANNELS.raptors.name ? 0 : 1);

/** Game id → its videos, best first: the game highlights (the Raptors' cut before the NBA's), then the rest. */
export function highlightsByGame(videos) {
  const games = new Map();
  for (const video of videos) {
    if (!video.gameId) continue;
    if (!games.has(video.gameId)) games.set(video.gameId, []);
    games.get(video.gameId).push(video);
  }
  for (const list of games.values()) {
    list.sort(
      (a, b) =>
        KIND_ORDER.indexOf(a.kind) - KIND_ORDER.indexOf(b.kind) || ownChannelFirst(a) - ownChannelFirst(b) || time(a.publishedAt) - time(b.publishedAt) || a.id.localeCompare(b.id),
    );
  }
  return games;
}

/** highlights.json `videos`: newest first, capped. */
export const latestHighlights = (videos) => [...videos].sort((a, b) => time(b.publishedAt) - time(a.publishedAt) || a.id.localeCompare(b.id)).slice(0, HIGHLIGHTS_CAP);

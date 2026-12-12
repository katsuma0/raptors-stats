// ESPN responses → the contract shapes of schedule.json, standings.json, news.json, meta.json and the
// roster half of players.json. Pure functions: no network, no disk.

import { localDateKey, round1, youtubeSearchUrl } from '../../docs/js/shared/espn-normalize.js';

export const TEAM_ID = '28';
/** ESPN's URL name of the team. */
export const TEAM_SLUG = 'tor';
/** Preseason, regular season, play-in, playoffs – in the order they are requested. */
export const SEASON_TYPES = [1, 2, 5, 3];

const int = (value) => {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : 0;
};
const unique = (list) => [...new Set(list.filter(Boolean))];

/* ───────────────────────── teams ───────────────────────── */

/** `/teams?limit=40` → { [id]: TeamRef } */
export function teamRefs(response) {
  const list = response?.sports?.[0]?.leagues?.[0]?.teams || [];
  return Object.fromEntries(
    list.map(({ team }) => [
      String(team.id),
      {
        id: String(team.id),
        abbr: team.abbreviation,
        name: team.displayName,
        short: team.shortDisplayName || team.name,
        location: team.location,
        logo: team.logos?.[0]?.href || `https://a.espncdn.com/i/teamlogos/nba/500/${String(team.abbreviation).toLowerCase()}.png`,
        color: team.color || '000000',
        altColor: team.alternateColor || 'ffffff',
      },
    ]),
  );
}

/** TeamRef for a schedule competitor that is not in the teams map (e.g. an international preseason opponent). */
function looseTeamRef(team = {}) {
  return {
    id: String(team.id ?? ''),
    abbr: team.abbreviation || '',
    name: team.displayName || '',
    short: team.shortDisplayName || team.name || team.displayName || '',
    location: team.location || '',
    logo: team.logos?.[0]?.href || team.logo || '',
    color: team.color || '000000',
    altColor: team.alternateColor || 'ffffff',
  };
}

/* ───────────────────────── schedule ───────────────────────── */

/**
 * Regular-season games count for stats and the record – except the NBA Cup championship game,
 * which the league keeps out of the standings (ESPN's note for it: "NBA Cup Championship").
 * Semifinals and quarterfinals do count, hence the word boundary in front of "final".
 */
export const countsForStats = (seasonType, note) => seasonType === 2 && !/cup.*\b(championship|final)\b/i.test(note || '');

export const isCupGame = (note) => /\bcup\b/i.test(note || '');

/** `{ year, display, type, typeName }` of the season ESPN currently considers current. */
export function seasonInfo(scheduleResponse) {
  const season = scheduleResponse?.season || {};
  return { year: int(season.year), display: season.displayName || '', type: int(season.type), typeName: season.name || '' };
}

/** One ESPN schedule event → ScheduleGame without detail-file knowledge (hasDetail false, no highlights). */
export function scheduleGame(event, teams) {
  const comp = event.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const tor = competitors.find((c) => String(c.id) === TEAM_ID) || {};
  const opp = competitors.find((c) => c !== tor) || {};
  const type = comp.status?.type || {};
  const seasonType = int(event.seasonType?.type) || 2;
  const note = comp.notes?.[0]?.headline || null;
  const oppRef = teams?.[String(opp.id)] || looseTeamRef(opp.team);
  const torRef = teams?.[TEAM_ID] || looseTeamRef(tor.team);
  const completed = type.completed === true;
  const torPts = tor.score?.value;
  const oppPts = opp.score?.value;
  const leader = (name) => {
    const top = (tor.leaders || []).find((l) => l.name === name)?.leaders?.[0];
    return top?.athlete ? { id: String(top.athlete.id), name: top.athlete.displayName, value: top.value } : null;
  };
  const leaders = { pts: leader('points'), reb: leader('rebounds'), ast: leader('assists') };

  return {
    id: String(event.id),
    date: event.date,
    timeTBD: event.timeValid === false,
    seasonType,
    seasonTypeName: event.seasonType?.name || '',
    countsForStats: countsForStats(seasonType, note),
    home: tor.homeAway === 'home',
    neutral: comp.neutralSite === true,
    opp: oppRef,
    venue: { name: comp.venue?.fullName || '', city: comp.venue?.address?.city ?? null, state: comp.venue?.address?.state ?? null },
    broadcasts: unique((comp.broadcasts || []).map((b) => b.media?.shortName)),
    note,
    status: {
      state: type.state === 'in' || type.state === 'post' ? type.state : 'pre',
      detail: type.detail || type.shortDetail || type.description || '',
      completed,
      postponed: /postpone|cancel/i.test(`${type.name} ${type.description}`),
    },
    result:
      completed && Number.isFinite(torPts) && Number.isFinite(oppPts)
        ? { win: torPts > oppPts, tor: torPts, opp: oppPts, margin: torPts - oppPts, ot: Math.max(0, int(comp.status?.period) - 4) }
        : null,
    recordAfter: completed ? ((tor.record || []).find((r) => r.type === 'total')?.displayValue ?? null) : null,
    leaders: completed && leaders.pts && leaders.reb && leaders.ast ? leaders : null,
    links: {
      espn: (event.links || []).find((l) => l.rel?.includes('summary') && l.rel.includes('desktop'))?.href || `https://www.espn.com/nba/game/_/gameId/${event.id}`,
      youtubeSearch: youtubeSearchUrl(torRef.short, oppRef.short, event.date),
    },
    hasDetail: false,
    settled: false,
    highlights: [],
  };
}

/**
 * What a detail file knows better than ESPN's schedule feed: our own box score is the source of
 * truth for the result, the leaders and the record of a game we have published.
 */
function withDetail(game, detail, settled) {
  const { tor, opp } = detail.teams;
  const leaders = detail.leaders.tor;
  const short = (l) => ({ id: l.id, name: l.name, value: l.value });
  return {
    ...game,
    status: { state: detail.status.state, detail: detail.status.detail, completed: detail.status.completed, postponed: false },
    result: { win: tor.score > opp.score, tor: tor.score, opp: opp.score, margin: tor.score - opp.score, ot: Math.max(0, tor.linescores.length - 4) },
    recordAfter: tor.record ?? game.recordAfter,
    leaders: leaders.pts && leaders.reb && leaders.ast ? { pts: short(leaders.pts), reb: short(leaders.reb), ast: short(leaders.ast) } : game.leaders,
    hasDetail: true,
    settled,
  };
}

/**
 * schedule.json games: every event of the season in chronological order.
 * Nothing is published about a game before it is final (the browser shows live games straight
 * from ESPN), so a game in progress keeps the status it was stored with.
 * @param {object[]} events     raw ESPN events of all season types
 * @param {object} teams        id → TeamRef
 * @param {object} known
 * @param {Map<string, object>} known.details      game id → GameDetail (files on disk)
 * @param {object} known.gameStates                state.games
 * @param {Map<string, object[]>} known.highlights game id → Highlight[]
 * @param {object[]} [known.previous]              games of the stored schedule.json
 */
export function buildSchedule(events, teams, { details, gameStates, highlights, previous = [] }) {
  const before = new Map(previous.map((game) => [game.id, game]));
  const byId = new Map(events.map((event) => [String(event.id), event]));
  const games = [...byId.values()].map((event) => {
    const game = scheduleGame(event, teams);
    const live = game.status.state === 'in' && before.has(game.id);
    return live ? { ...game, status: before.get(game.id).status } : game;
  });
  return refreshSchedule(games, { details, gameStates, highlights }).sort((a, b) => new Date(a.date) - new Date(b.date) || a.id.localeCompare(b.id));
}

/** Brings schedule games in line with the detail files, the pass state and the highlight collection. */
export function refreshSchedule(games, { details, gameStates, highlights }) {
  return games.map((game) => {
    const detail = details.get(game.id);
    const merged = detail?.status.completed ? withDetail(game, detail, gameStates?.[game.id]?.settled ?? detail.settled === true) : game;
    return { ...merged, highlights: highlights.get(game.id) || [] };
  });
}

/** When a finished game really ended: the wall clock of its last play, kept between tip-off and now. */
export function gameEndTime(summary, now) {
  const tip = new Date(summary?.header?.competitions?.[0]?.date).getTime();
  const last = new Date(summary?.meta?.lastPlayWallClock || summary?.plays?.at(-1)?.wallclock).getTime();
  const nowMs = new Date(now).getTime();
  if (!Number.isFinite(last)) return new Date(nowMs).toISOString();
  return new Date(Math.min(Math.max(last, Number.isFinite(tip) ? tip : last), nowMs)).toISOString();
}

/** Scoreboard of one day → { [eventId]: { state, completed } } */
export function scoreboardStatuses(response) {
  return Object.fromEntries(
    (response?.events || []).map((event) => {
      const type = event.status?.type || event.competitions?.[0]?.status?.type || {};
      return [String(event.id), { state: type.state, completed: type.completed === true }];
    }),
  );
}

/** The scoreboard day (YYYYMMDD, North-American date) a game is listed under. */
export const scoreboardDay = (iso) => localDateKey(iso, 'America/New_York').replaceAll('-', '');

/* ───────────────────────── roster ───────────────────────── */

const POSITION_NAMES = { G: 'Guard', F: 'Forward', C: 'Center' };

export const positionName = (abbr) =>
  String(abbr || '')
    .split('-')
    .map((p) => POSITION_NAMES[p] || p)
    .join('-');

export const slugify = (name) =>
  String(name || '')
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '') // combining accents
    .toLowerCase()
    .replace(/['\u2019.]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');

export const playerUrl = (id, slug) => `https://www.espn.com/nba/player/_/id/${id}/${slug}`;

/** "Left knee inflammation" from the injury block of a game summary. */
function injuryText(details) {
  if (!details) return null;
  const side = details.side && !/not specified/i.test(details.side) ? details.side : '';
  const text = [side, details.type, details.detail].filter(Boolean).join(' ').trim();
  return text ? text.charAt(0).toUpperCase() + text.slice(1).toLowerCase() : null;
}

/** Injury descriptions of one team from a game summary: Map(athlete id → text). */
export function injuryDetails(summary, teamId = TEAM_ID) {
  const block = (summary?.injuries || []).find((t) => String(t.team?.id) === teamId);
  return new Map((block?.injuries || []).map((i) => [String(i.athlete?.id), injuryText(i.details)]));
}

/**
 * `/teams/tor/roster` → the identity half of players.json entries plus the head coach.
 * The roster only says that a player is out; what is wrong with him comes from a game summary.
 * @param {object} response
 * @param {object} [known]
 * @param {Map<string, string|null>|null} [known.details]  injury descriptions (see injuryDetails)
 * @param {object[]} [known.previous]  players of the stored players.json: the description stored for
 *   the same injury is kept when `details` has none
 */
export function rosterPlayers(response, { details = null, previous = [] } = {}) {
  const before = new Map(previous.map((p) => [p.id, p]));
  const players = (response?.athletes || []).map((a) => {
    const id = String(a.id);
    const pos = a.position?.abbreviation && a.position.abbreviation !== 'NA' ? a.position.abbreviation : '';
    const born = a.birthPlace || {};
    const hurt = a.injuries?.[0];
    const old = before.get(id)?.injury;
    const years = a.experience?.years;
    return {
      id,
      name: a.displayName || a.fullName,
      first: a.firstName || '',
      last: a.lastName || '',
      short: a.shortName || a.displayName,
      slug: a.slug || slugify(a.displayName),
      jersey: a.jersey ?? null,
      pos,
      posName: a.position?.displayName || positionName(pos),
      headshot: a.headshot?.href ?? null,
      onRoster: true,
      bio: {
        height: a.displayHeight ?? null,
        heightIn: Number.isFinite(a.height) ? a.height : null,
        weight: a.displayWeight ?? null,
        weightLb: Number.isFinite(a.weight) ? a.weight : null,
        age: Number.isFinite(a.age) ? a.age : null,
        dob: a.dateOfBirth ?? null,
        birthPlace: [born.city, born.state].filter(Boolean).join(', ') || null,
        country: born.country ?? null,
        canadian: /canada/i.test(`${born.country} ${a.citizenship}`),
        college: a.college?.name ?? null,
        // ESPN reports 0 for a rookie and otherwise the number of the current season (a second-year
        // player has 2, never 1); the contract wants completed seasons.
        experience: Number.isFinite(years) ? Math.max(0, years - 1) : null,
        debutYear: Number.isFinite(a.debutYear) ? a.debutYear : null,
      },
      injury: hurt
        ? {
            status: hurt.status || 'Out',
            date: hurt.date ?? null,
            detail: details?.get(id) ?? (old && old.status === hurt.status && old.date === (hurt.date ?? null) ? old.detail : null),
          }
        : null,
      links: { espn: (a.links || []).find((l) => l.rel?.includes('playercard'))?.href || playerUrl(id, a.slug || slugify(a.displayName)) },
    };
  });
  const coach = response?.coach?.[0];
  return { players, coach: coach ? `${coach.firstName} ${coach.lastName}`.trim() : null };
}

/* ───────────────────────── standings ───────────────────────── */

function standingRow(entry) {
  const stat = (type) => (entry.stats || []).find((s) => s.type === type);
  const number = (type) => stat(type)?.value ?? 0;
  const text = (type) => stat(type)?.displayValue ?? stat(type)?.summary ?? '';
  const team = entry.team || {};
  return {
    id: String(team.id),
    abbr: team.abbreviation,
    name: team.displayName,
    short: team.shortDisplayName || team.name,
    logo: team.logos?.[0]?.href || '',
    seed: int(number('playoffseed')),
    w: int(number('wins')),
    l: int(number('losses')),
    pct: Math.round(number('winpercent') * 1000) / 1000,
    gb: text('gamesbehind') || '-',
    home: text('home'),
    road: text('road'),
    div: text('vsdiv'),
    conf: text('vsconf'),
    l10: text('lasttengames'),
    streak: text('streak'),
    ppg: round1(number('avgpointsfor')),
    oppg: round1(number('avgpointsagainst')),
    diff: round1(number('differential')),
  };
}

const conferenceId = (group) => (/west/i.test(`${group.abbreviation} ${group.name}`) ? 'west' : 'east');

/**
 * standings.json body from ESPN's conference standings.
 * @param {object} response        `/standings`
 * @param {object|null} byDivision `/standings?level=3` (who plays in which division); when it was
 *   not requested the membership of the stored file is used
 * @param {object|null} previous   stored standings.json
 */
export function buildStandings(response, byDivision, previous = null) {
  const conferences = (response?.children || []).map((group) => ({
    id: conferenceId(group),
    name: group.name,
    teams: (group.standings?.entries || []).map(standingRow).sort((a, b) => a.seed - b.seed || b.pct - a.pct),
  }));
  const rows = new Map(conferences.flatMap((c) => c.teams.map((t) => [t.id, t])));
  const members = byDivision?.children?.length
    ? byDivision.children.flatMap((group) =>
        (group.children || []).map((division) => ({ name: division.name, conference: conferenceId(group), teams: (division.standings?.entries || []).map((e) => String(e.team?.id)) })),
      )
    : previous?.divisions || [];
  // Division order: winning percentage, then the conference seed (which already reflects ESPN's tie-breakers).
  const better = (a, b) => (rows.get(b)?.pct ?? 0) - (rows.get(a)?.pct ?? 0) || (rows.get(a)?.seed ?? 99) - (rows.get(b)?.seed ?? 99);
  const divisions = members.map((division) => ({ ...division, teams: [...division.teams].sort(better) }));
  return {
    conferences,
    divisions,
    raptors: {
      conference: conferences.find((c) => c.teams.some((t) => t.id === TEAM_ID))?.id || 'east',
      division: divisions.find((d) => d.teams.includes(TEAM_ID))?.name || '',
    },
  };
}

/* ───────────────────────── news ───────────────────────── */

export const NEWS_LIMIT = 12;
/** Stories tagged with more NBA teams than this are league-wide round-ups, not Raptors news. */
const MAX_TEAMS_PER_STORY = 4;
/** ESPN's uid of the NBA; team uids of the league start with it. */
const NBA_UID = 's:40~l:46';

function newsImage(images = []) {
  const best = images.find((i) => i.type === 'header') || images.find((i) => i.ratio === '16x9') || images.find((i) => i.type !== 'Media');
  return best?.url ? best.url.replace(/^http:\/\//, 'https://') : null;
}

/**
 * news.json articles: Raptors headlines only, newest first, links out to ESPN.
 * ESPN's team feed mixes in league-wide stories (power rankings, mock drafts) and video clips that
 * do not play outside the US; both are dropped, as are previews of games that have been played.
 * @param {object} response            `/news?team=tor`
 * @param {Set<string>} completedIds   ids of completed games
 * @param {object[]} previous          articles of the stored news.json (kept while they stay in the newest NEWS_LIMIT)
 */
export function buildNews(response, completedIds = new Set(), previous = []) {
  const isRaptors = (c) => c.type === 'team' && (c.uid === `s:40~l:46~t:${TEAM_ID}` || (String(c.teamId) === TEAM_ID && /raptors/i.test(c.description || '')));
  const fresh = (response?.articles || [])
    .filter((a) => {
      if (!a.headline || !a.links?.web?.href || a.type === 'Media') return false;
      const categories = a.categories || [];
      const nbaTeams = new Set(categories.filter((c) => c.type === 'team' && /~l:46~/.test(c.uid || '')).map((c) => c.teamId));
      const named = /raptors|toronto/i.test(a.headline);
      // A story filed under another league (a former Raptors coach hired in the WNBA, a betting
      // round-up across sports) carries the Raptors tag without being Raptors news.
      const leagues = categories.filter((c) => c.type === 'league' && c.uid);
      const filedUnderNba = !leagues.length || leagues.some((c) => c.uid === NBA_UID);
      const otherLeagueTeams = categories.some((c) => c.type === 'team' && c.uid && !c.uid.startsWith(`${NBA_UID}~`));
      return named || (categories.some(isRaptors) && nbaTeams.size <= MAX_TEAMS_PER_STORY && filedUnderNba && !otherLeagueTeams);
    })
    .map((a) => ({
      id: String(a.id ?? a.dataSourceIdentifier),
      type: a.type || 'Story',
      headline: a.headline.replace(/\s+/g, ' ').trim(),
      description: String(a.description || '')
        .replace(/\s+/g, ' ')
        .replace(/^[—–-]+\s*/, '')
        .trim(),
      published: a.published,
      url: a.links.web.href.replace(/^http:\/\//, 'https://'),
      image: newsImage(a.images),
    }));
  const byId = new Map([...previous, ...fresh].map((a) => [a.id, a]));
  const stalePreview = (a) => a.type === 'Preview' && completedIds.has(/gameId=(\d+)/.exec(a.url)?.[1]);
  return [...byId.values()]
    .filter((a) => !stalePreview(a))
    .sort((a, b) => new Date(b.published) - new Date(a.published) || a.id.localeCompare(b.id))
    .slice(0, NEWS_LIMIT);
}

/* ───────────────────────── meta ───────────────────────── */

const ordinal = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : (['th', 'st', 'nd', 'rd'][n % 10] ?? 'th')}`;

/**
 * meta.json `record`. Everything that follows from results is counted from our own schedule, so
 * it always agrees with the games the site shows; only the seed and the games behind are taken
 * from ESPN's standings table.
 */
export function teamRecord(games, standings) {
  const played = games.filter((g) => g.countsForStats && g.result);
  const tally = (list) => `${list.filter((g) => g.result.win).length}-${list.filter((g) => !g.result.win).length}`;
  const wins = played.filter((g) => g.result.win).length;
  const conference = (standings?.conferences || []).find((c) => c.teams.some((t) => t.id === TEAM_ID));
  const division = (standings?.divisions || []).find((d) => d.teams.includes(TEAM_ID));
  const inConference = new Set((conference?.teams || []).map((t) => t.id));
  const row = conference?.teams.find((t) => t.id === TEAM_ID);
  const last = played.at(-1);
  const streak = last ? played.length - 1 - played.findLastIndex((g) => g.result.win !== last.result.win) : 0;
  const perGame = (value) => (played.length ? round1(played.reduce((sum, g) => sum + value(g), 0) / played.length) : 0);
  return {
    wins,
    losses: played.length - wins,
    pct: played.length ? Math.round((wins / played.length) * 1000) / 1000 : 0,
    home: tally(played.filter((g) => g.home)),
    road: tally(played.filter((g) => !g.home)),
    conf: tally(played.filter((g) => inConference.has(g.opp.id))),
    div: tally(played.filter((g) => division?.teams.includes(g.opp.id))),
    l10: tally(played.slice(-10)),
    streak: last ? `${last.result.win ? 'W' : 'L'}${streak}` : '',
    seed: row?.seed || null,
    gb: row?.gb || '-',
    ppg: perGame((g) => g.result.tor),
    oppg: perGame((g) => g.result.opp),
    diff: perGame((g) => g.result.margin),
    standingSummary: division ? `${ordinal(division.teams.indexOf(TEAM_ID) + 1)} in ${division.name} Division` : null,
  };
}

/**
 * meta.json body.
 * @param {object} input
 * @param {object} input.season      seasonInfo()
 * @param {object} input.team        TeamRef of the Raptors
 * @param {string} input.venue       home arena
 * @param {string|null} input.coach
 * @param {object[]} input.games     schedule.json games
 * @param {object} input.standings   standings.json body
 */
export function buildMeta({ siteUrl, season, team, venue, coach, games, standings, highlights, updatePolicy }) {
  const counted = games.filter((g) => g.countsForStats && !g.status.postponed);
  const played = counted.filter((g) => g.status.completed).length;
  return {
    siteUrl,
    season,
    team: { ...team, venue, coach },
    record: teamRecord(games, standings),
    lastGameId: games.findLast((g) => g.status.completed && g.hasDetail)?.id ?? null,
    nextGameId: games.find((g) => !g.status.completed && !g.status.postponed)?.id ?? null,
    counts: { played, remaining: counted.length - played, total: counted.length },
    highlights,
    updatePolicy,
  };
}

/** "https://owner.github.io/repo/" from the environment of a GitHub Actions run, else "". */
export function siteUrlFromEnv(env) {
  // SITE_URL is what GitHub Pages reports for the site (a custom domain, for instance). Anything
  // that is not a plain web address is ignored rather than written into every calendar entry.
  const given = String(env.SITE_URL || '').trim();
  if (/^https?:\/\/[^\s/?#]+(\/[^\s?#]*)?$/i.test(given) && URL.canParse(given)) return given.endsWith('/') ? given : `${given}/`;
  const [owner, repo] = String(env.GITHUB_REPOSITORY || '').split('/');
  if (!owner || !repo) return '';
  const host = `${owner.toLowerCase()}.github.io`;
  return repo.toLowerCase() === host ? `https://${host}/` : `https://${host}/${repo}/`;
}

#!/usr/bin/env node
// Raptors stats scraper: turns ESPN's public JSON and the official YouTube feeds into the static
// files in docs/data (shapes: scripts/DATA_CONTRACT.md).
//
//   node scripts/scrape.mjs [--mode auto|full|game] [--game <id>] [--now <ISO>] [--dry-run]
//                           [--data-dir docs/data] [--verbose]
//
//   auto  (default) what the scheduled job runs every 20 minutes. Does only what is due according
//         to scripts/lib/decide.mjs; most runs finish without a single request.
//   full  refreshes schedule, roster, standings and news now, fetches every completed game that
//         has no detail file yet and, with YOUTUBE_API_KEY, collects the highlights of the whole season.
//   game  fetches one game again (--game <ESPN event id>) together with everything derived from it.
//
// A run goes: schedule → games → roster and standings → highlights → write. Files are only
// rewritten when their content changed, and a failed request never replaces good data.

import { readFileSync } from 'node:fs';
import { appendFile, mkdir, readdir, rename } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { normalizeSummary } from '../docs/js/shared/espn-normalize.js';
import { buildPlayers, buildShots, buildTeam, seasonGames } from './lib/aggregate.mjs';
import { gameProblems } from './lib/checks.mjs';
import * as decide from './lib/decide.mjs';
import { createClient, espnUrl } from './lib/espn.mjs';
import { CHANNELS, fetchFeed, fetchUploads, highlightsByGame, latestHighlights, mergeHighlights, toHighlights } from './lib/highlights.mjs';
import { buildCalendar, withoutStamps } from './lib/ics.mjs';
import * as sources from './lib/sources.mjs';
import { createStore, sameContent } from './lib/store.mjs';

const { TEAM_ID, TEAM_SLUG } = sources;
const DEFAULT_DATA_DIR = fileURLToPath(new URL('../docs/data', import.meta.url));
/** What moves to archive/<year>/ when a new season starts (state.json stays and starts over). */
const SEASON_FILES = ['meta.json', 'schedule.json', 'players.json', 'team.json', 'shots.json', 'standings.json', 'highlights.json', 'news.json', 'raptors.ics', 'games'];
const MIN_ROSTER = 8;
const MAX_COMMIT_MESSAGE = 100;
const DAY = 24 * 60 * 60 * 1000;

const iso = (date) => new Date(date).toISOString().replace(/\.\d{3}Z$/, 'Z');
const emptyState = () => ({ schema: 1, seasonYear: 0, lastFullRefreshAt: null, lastSuccessAt: null, lastHeartbeatAt: null, games: {} });

/* ───────────────────────── command line ───────────────────────── */

const USAGE = 'usage: node scripts/scrape.mjs [--mode auto|full|game] [--game <id>] [--now <ISO>] [--dry-run] [--data-dir docs/data] [--verbose]';

const HELP = `${USAGE}

  --mode auto      what the scheduled job runs: only what is due right now (default)
  --mode full      refresh schedule, roster, standings and news, and fetch every finished game
                   that has no box score yet
  --mode game      fetch one game again; needs --game
  --game <id>      ESPN event id of the game, as in docs/data/schedule.json
  --now <ISO>      pretend it is this moment (to see what would be due then)
  --dry-run        do everything except write files
  --data-dir <dir> where the data lives (default docs/data)
  --verbose        log every request
  -h, --help       show this help

  YOUTUBE_API_KEY  optional environment variable: with --mode full, collects the highlight videos
                   of the whole season instead of only the channels' latest uploads`;

/** A mistake in how the scraper was called (exit code 2), as opposed to a bug or a failed run. */
class UsageError extends Error {}

function parseOptions(argv) {
  let values;
  try {
    ({ values } = parseArgs({
      args: argv,
      options: {
        mode: { type: 'string', default: 'auto' },
        game: { type: 'string' },
        now: { type: 'string' },
        'dry-run': { type: 'boolean', default: false },
        'data-dir': { type: 'string', default: DEFAULT_DATA_DIR },
        verbose: { type: 'boolean', default: false },
        help: { type: 'boolean', short: 'h', default: false },
      },
    }));
  } catch (err) {
    throw new UsageError(err.message);
  }
  if (values.help) return { help: true };
  if (!['auto', 'full', 'game'].includes(values.mode)) throw new UsageError(`unknown mode "${values.mode}"`);
  if (values.mode === 'game' && !values.game) throw new UsageError('--mode game needs --game <ESPN event id>');
  if (values.now && Number.isNaN(new Date(values.now).getTime())) throw new UsageError(`--now "${values.now}" is not a date`);
  return {
    mode: values.mode,
    gameId: values.game ?? null,
    now: values.now ? new Date(values.now) : new Date(),
    dryRun: values['dry-run'],
    dataDir: path.resolve(values['data-dir']),
    verbose: values.verbose,
  };
}

/* ───────────────────────── the run ───────────────────────── */

/** What the stored files say about the world; a full refresh replaces these piece by piece. */
function storedWorld({ schedule, players, standings, highlights, news, meta }) {
  const games = schedule?.games || [];
  const { venue = '', coach = null, ...team } = meta?.team || {};
  return {
    season: meta?.season ?? null,
    teams: Object.fromEntries([...games.map((game) => [game.opp.id, game.opp]), ...(meta?.team ? [[TEAM_ID, team]] : [])]),
    venue,
    coach,
    roster: (players?.players || []).filter((p) => p.onRoster).map(({ stats, playoffs, ...identity }) => identity),
    standings: standings && { conferences: standings.conferences, divisions: standings.divisions, raptors: standings.raptors },
    news: news?.articles || [],
    videos: mergeHighlights(highlights?.videos || [], games.flatMap((game) => game.highlights)),
  };
}

async function createRun(options) {
  const store = createStore(options.dataDir, { dryRun: options.dryRun });
  const files = ['state.json', 'schedule.json', 'players.json', 'standings.json', 'highlights.json', 'news.json', 'meta.json'];
  const [state, schedule, players, standings, highlights, news, meta] = await Promise.all(files.map((file) => store.read(file)));
  const stored = { state, schedule, players, standings, highlights, news, meta };
  return {
    options,
    now: options.now,
    store,
    client: createClient({ log: options.verbose ? (line) => console.log(`  ${line}`) : () => {} }),
    stored,
    state: state ? structuredClone(state) : emptyState(),
    ...storedWorld(stored),
    events: null, // raw ESPN schedule events, after a schedule refresh
    games: [], // ScheduleGame[]
    details: new Map(), // game id → GameDetail
    scraped: new Map(), // game id → pass fetched in this run
    injuries: null, // injury descriptions from the latest summary fetched in this run
    warnings: [],
    failed: false,
  };
}

function warn(run, message) {
  run.warnings.push(message);
  console.log(`::warning::${message}`);
}

/** A step the run exists for did not work: the run counts as failed (see the end of main). */
function fail(run, message) {
  run.failed = true;
  warn(run, message);
}

/** Runs a request the run can live without; a failure becomes a warning and `null`. */
async function optional(run, label, task) {
  try {
    return await task();
  } catch (err) {
    warn(run, `${label}: ${err.message}`);
    return null;
  }
}

async function loadDetails(store) {
  const names = await readdir(store.file('games')).catch(() => []);
  const details = await Promise.all(names.filter((name) => name.endsWith('.json')).map((name) => store.read(`games/${name}`)));
  return new Map(details.filter(Boolean).map((detail) => [detail.id, detail]));
}

/** The schedule as it should be published right now. */
function currentGames(run) {
  const known = { details: run.details, gameStates: run.state.games, highlights: highlightsByGame(run.videos) };
  const previous = run.stored.schedule?.games || [];
  return run.events ? sources.buildSchedule(run.events, run.teams, { ...known, previous }) : sources.refreshSchedule(previous, known);
}

/* ───────────────────────── schedule refresh ───────────────────────── */

/** A new season started: the old one moves to archive/<year>/ and everything starts from scratch. */
async function startNewSeason(run, year) {
  const { store } = run;
  const old = run.state.seasonYear;
  console.log(`new season ${year}: moving the ${old} data to archive/${old}/`);
  if (!store.dryRun) {
    await mkdir(store.file(`archive/${old}`), { recursive: true });
    for (const name of SEASON_FILES) {
      await rename(store.file(name), store.file(`archive/${old}/${name}`)).catch((err) => {
        if (err.code !== 'ENOENT') throw err;
      });
    }
  }
  run.stored = { state: run.stored.state };
  Object.assign(run, storedWorld(run.stored), { state: emptyState(), details: new Map() });
}

/**
 * Fetches the schedule of every season type (and the team list). All or nothing: when a part that
 * matters is missing, the stored schedule stays and the refresh is tried again on the next run.
 */
async function fetchSchedule(run) {
  const { client } = run;
  try {
    const [current, teamList] = await Promise.all([client.getJson(espnUrl.schedule(TEAM_SLUG)), optional(run, 'team list', () => client.getJson(espnUrl.teams()))]);
    const season = sources.seasonInfo(current);
    if (!season.year) throw new Error('ESPN did not say which season is current');
    const teams = teamList ? sources.teamRefs(teamList) : run.teams;
    if (!teams[TEAM_ID]) throw new Error('no team list available');

    const storedTypes = new Set((run.stored.schedule?.games || []).map((game) => game.seasonType));
    const others = sources.SEASON_TYPES.filter((type) => type !== season.type).map(async (type) => {
      try {
        return (await client.getJson(espnUrl.schedule(TEAM_SLUG, season.year, type))).events || [];
      } catch (err) {
        if (storedTypes.has(type)) throw err; // would drop games we already publish
        return []; // a season type ESPN has nothing for yet
      }
    });
    const events = [...(current.events || []), ...(await Promise.all(others)).flat()];
    if (!events.length) throw new Error('ESPN returned an empty schedule');

    if (decide.seasonChanged(run.state, season.year)) await startNewSeason(run, season.year);
    Object.assign(run, { season, teams, events });
    run.state.seasonYear = season.year;
    run.state.lastFullRefreshAt = iso(run.now);
    console.log(`schedule: ${events.length} games of the ${season.display} season`);
    return true;
  } catch (err) {
    fail(run, `schedule refresh failed, keeping the stored schedule: ${err.message}`);
    return false;
  }
}

/* ───────────────────────── games ───────────────────────── */

/** Which of the watched games ESPN's scoreboard reports as final (one request per game day). */
async function findFinals(run, watched) {
  const days = [...new Set(watched.map((game) => sources.scoreboardDay(game.date)))];
  try {
    const boards = await Promise.all(days.map((day) => run.client.getJson(espnUrl.scoreboard(day), { cache: false })));
    const statuses = Object.assign({}, ...boards.map(sources.scoreboardStatuses));
    for (const game of watched) console.log(`watching ${gameLabel(game)}: ${statuses[game.id]?.completed ? 'final' : (statuses[game.id]?.state ?? 'not on the scoreboard')}`);
    return watched.filter((game) => statuses[game.id]?.completed);
  } catch (err) {
    fail(run, `scoreboard check failed: ${err.message}`);
    return [];
  }
}

/**
 * The summaries auto mode has to fetch now: every pass that is due, plus the watched games that
 * turn out to be final.
 * @param {boolean} scheduleIsFresh  the schedule was fetched in this run and already knows what is final
 * @returns {Promise<[object, string][]>} [game, pass] pairs
 */
async function duePasses(run, plan, scheduleIsFresh) {
  const gameOf = (action) => run.games.find((game) => game.id === action.id);
  const due = plan.games.filter((action) => action.type === 'fetch').map((action) => [gameOf(action), action.pass]);
  const watched = plan.games.filter((action) => action.type === 'check').map(gameOf);
  const finals = watched.length && !scheduleIsFresh ? await findFinals(run, watched) : [];
  return [...due, ...finals.map((game) => [game, 'final'])];
}

/** The one game `--mode game` asks for. */
function requestedPass(run) {
  const game = run.games.find((g) => g.id === run.options.gameId);
  if (!game) throw new UsageError(`game ${run.options.gameId} is not in the stored schedule (run a full scrape first)`);
  return [[game, 'manual']];
}

/** Why a normalised summary must not be published as a finished game, or null. */
function finalGameProblem(detail, game) {
  if (detail.id !== game.id) return `ESPN answered with game ${detail.id || '(none)'}`;
  if (detail.teams.opp.team.id !== game.opp.id) return `the opponent is ${detail.teams.opp.team.abbr || 'unknown'}, the schedule says ${game.opp.abbr}`;
  return gameProblems(detail).errors[0] ?? null;
}

/** Fetches, checks and keeps one finished game; `pass` is 'final' | 'settle' | 'final-pass' | 'manual'. */
async function scrapeGame(run, game, pass) {
  const { client, now, state } = run;
  const entry = state.games[game.id];
  try {
    const summary = await client.getJson(espnUrl.summary(game.id));
    const detail = normalizeSummary(summary, { teamId: TEAM_ID, teams: run.teams, now });
    const problem = finalGameProblem(detail, game);
    if (problem) throw new Error(problem);
    state.games[game.id] = decide.afterPass(entry, sources.gameEndTime(summary, now), now);
    run.details.set(game.id, detail);
    run.scraped.set(game.id, pass);
    run.injuries = sources.injuryDetails(summary);
  } catch (err) {
    if (pass !== 'manual') state.games[game.id] = decide.afterFailure(entry, now);
    fail(run, `${gameLabel(game)} (${pass} pass): ${err.message}`);
  }
}

const gameLabel = (game) => `${game.home ? `${game.opp.abbr} @ TOR` : `TOR @ ${game.opp.abbr}`} ${game.date.slice(0, 10)} [${game.id}]`;

/* ───────────────────────── roster, standings, news ───────────────────────── */

/** The roster only flags injuries; their description comes from a game summary (one extra request when none was fetched). */
async function applyRoster(run, response) {
  const previous = run.stored.players?.players || [];
  let roster = sources.rosterPlayers(response, { details: run.injuries, previous });
  if (!run.injuries && roster.players.some((p) => p.injury && !p.injury.detail)) {
    const game = run.games.find((g) => !g.status.completed && !g.status.postponed) || run.games.findLast((g) => g.status.completed);
    const summary = game && (await optional(run, 'injury report', () => run.client.getJson(espnUrl.summary(game.id))));
    if (summary) roster = sources.rosterPlayers(response, { details: sources.injuryDetails(summary), previous });
  }
  if (roster.players.length < MIN_ROSTER) return warn(run, `roster: only ${roster.players.length} players in the response, keeping the stored roster`);
  run.roster = roster.players;
  run.coach = roster.coach ?? run.coach;
}

function applyStandings(run, response, byDivision) {
  const standings = sources.buildStandings(response, byDivision, run.standings);
  const complete = standings.conferences.length === 2 && standings.conferences.every((c) => c.teams.length) && standings.divisions.some((d) => d.teams.includes(TEAM_ID));
  if (complete) run.standings = standings;
  else warn(run, 'standings: unexpected response, keeping the stored table');
}

/** After a game: roster (injuries) and standings. In a full refresh also divisions, news and the home arena. */
async function refreshTeamData(run, full) {
  const get = (label, url) => optional(run, label, () => run.client.getJson(url));
  const [roster, standings, byDivision, news, team] = await Promise.all([
    get('roster', espnUrl.roster(TEAM_SLUG)),
    get('standings', espnUrl.standings()),
    full ? get('divisions', espnUrl.standings(3)) : null,
    full ? get('news', espnUrl.news(TEAM_SLUG)) : null,
    full ? get('team info', espnUrl.team(TEAM_SLUG)) : null,
  ]);
  if (roster) await applyRoster(run, roster);
  if (standings) applyStandings(run, standings, byDivision);
  if (news) run.news = sources.buildNews(news, new Set(run.games.filter((g) => g.status.completed).map((g) => g.id)), run.news);
  run.venue = team?.team?.franchise?.venue?.fullName || run.venue;
}

/* ───────────────────────── highlights ───────────────────────── */

/**
 * Reads both channels and merges what belongs to a game (or to the Raptors' channel) into the
 * collection. A channel that cannot be read is skipped – videos never fail a run.
 * @param {boolean} wholeSeason  use the YouTube Data API (when a key is configured) to go back to the first game
 * @returns {Promise<boolean>} whether any channel could be read
 */
async function refreshHighlights(run, wholeSeason) {
  const { client, games } = run;
  const apiKey = process.env.YOUTUBE_API_KEY || '';
  const context = { games, raptors: run.teams[TEAM_ID], playerNames: run.roster.map((p) => p.name) };
  const since = new Date(new Date(games[0].date).getTime() - DAY);
  let read = false;
  for (const [key, channel] of Object.entries(CHANNELS)) {
    const uploads = wholeSeason && apiKey ? await optional(run, `YouTube API (${channel.name})`, () => fetchUploads(client, channel, apiKey, since)) : null;
    const videos = uploads ?? (await optional(run, `YouTube feed (${channel.name})`, () => fetchFeed(client, channel)));
    if (!videos) continue;
    run.videos = mergeHighlights(run.videos, toHighlights(videos, key, context));
    read = true;
  }
  return read;
}

/* ───────────────────────── writing ───────────────────────── */

/** Derives every file from the run's data and writes those that changed. */
async function publish(run) {
  const { store, now, state } = run;
  if (!run.season || !run.games.length || run.roster.length < MIN_ROSTER || !run.standings) {
    return fail(run, 'nothing published: schedule, roster or standings are not available yet');
  }
  const stamp = { schema: 1, generatedAt: iso(now) };
  const byGame = highlightsByGame(run.videos);

  for (const [id, detail] of run.details) {
    const game = { ...detail, highlights: byGame.get(id) || [], settled: state.games[id]?.settled ?? detail.settled };
    run.details.set(id, game);
    await store.writeJson(`games/${id}.json`, game, { pretty: false });
  }

  const games = currentGames(run);
  const { regular, playoffs } = seasonGames(run.details.values());
  const jerseys = JSON.parse(readFileSync(new URL('./jerseys.json', import.meta.url), 'utf8')).numbers;
  const players = buildPlayers({ regular, playoffs, roster: run.roster, previous: run.stored.players?.players, jerseys });
  const team = run.teams[TEAM_ID];

  await store.writeJson('schedule.json', { ...stamp, games });
  await store.writeJson('players.json', { ...stamp, teamGames: regular.length, players });
  await store.writeJson('team.json', { ...stamp, ...buildTeam({ regular, players, standings: run.standings }) });
  await store.writeJson('shots.json', { ...stamp, ...buildShots(regular) }, { pretty: false });
  await store.writeJson('standings.json', { ...stamp, ...run.standings });
  await store.writeJson('highlights.json', { ...stamp, videos: latestHighlights(run.videos) });
  await store.writeJson('news.json', { ...stamp, articles: run.news });
  const siteUrl = sources.siteUrlFromEnv(process.env) || run.stored.meta?.siteUrl || '';
  await store.writeText('raptors.ics', buildCalendar({ games, team, season: run.season.display, siteUrl, now }), { normalize: withoutStamps });

  const meta = sources.buildMeta({
    siteUrl,
    season: run.season,
    team,
    venue: run.venue,
    coach: run.coach,
    games,
    standings: run.standings,
    highlights: { raptorsUploadsPlaylist: CHANNELS.raptors.uploads, channelUrl: CHANNELS.raptors.url },
    updatePolicy: { settleMinutes: decide.SETTLE_MINUTES, finalPassHours: decide.FINAL_PASS_HOURS },
  });
  // The open page reloads its data when meta.generatedAt moves, so it moves with every change.
  await store.writeJson('meta.json', { ...stamp, ...meta }, { force: store.changed.length > 0 });
  run.games = games;
}

/**
 * state.json is written when the bookkeeping changed (a pass, a full refresh), when anything else
 * was written, or as a weekly sign of life: GitHub switches scheduled workflows off in
 * repositories without activity.
 * @returns {Promise<boolean>} whether this was nothing but a heartbeat
 */
async function saveState(run) {
  const { store, state, now } = run;
  const wrote = store.changed.length > 0;
  const bookkeeping = run.stored.state ? !sameContent(run.stored.state, state, []) : wrote;
  const heartbeat = !wrote && !bookkeeping && decide.heartbeatDue(state, now);
  if (!wrote && !bookkeeping && !heartbeat) return false;
  state.lastHeartbeatAt = iso(now);
  if (!run.failed) state.lastSuccessAt = iso(now);
  await store.writeJson('state.json', state, { ignore: [] });
  return heartbeat;
}

/* ───────────────────────── reporting ───────────────────────── */

const PASS_LABELS = { final: 'final', settle: 'settled', 'final-pass': 'final pass', manual: 'refetched' };

/** One line for the data commit, e.g. "data: TOR 130, MIL 119 (final, settled) + standings + 2 highlights". */
function commitMessage(run, heartbeat) {
  const { store, state } = run;
  const wrote = (file) => store.changed.includes(file);
  const scraped = [...run.scraped].filter(([id]) => wrote(`games/${id}.json`));
  const scores = scraped.map(([id, pass]) => {
    const { tor, opp } = run.details.get(id).teams;
    const label = pass === 'final' && state.games[id]?.settled ? 'final, settled' : PASS_LABELS[pass];
    return `${tor.team.abbr} ${tor.score}, ${opp.team.abbr} ${opp.score} (${label})`;
  });
  const before = new Set((run.stored.highlights?.videos || []).map((video) => video.id));
  const newVideos = run.videos.filter((video) => !before.has(video.id)).length;
  const parts = [
    ...(scores.length > 2 ? [`${scores.length} games`] : scores),
    wrote('schedule.json') && !scraped.length && 'schedule',
    wrote('standings.json') && 'standings',
    wrote('players.json') && !scraped.length && 'roster',
    wrote('news.json') && 'news',
    wrote('highlights.json') && (newVideos ? `${newVideos} highlight${newVideos === 1 ? '' : 's'}` : 'highlights'),
  ].filter(Boolean);
  const message = `data: ${parts.join(' + ') || (heartbeat ? 'heartbeat' : 'bookkeeping')}`;
  return message.length > MAX_COMMIT_MESSAGE ? `${message.slice(0, MAX_COMMIT_MESSAGE - 1)}…` : message;
}

/** What auto mode is waiting for, for the log. */
function outlook(run) {
  const { state, now } = run;
  const lines = [];
  for (const game of run.games) {
    const action = decide.gameAction(game, state.games[game.id], now);
    if (action.type === 'wait') lines.push(`${action.pass} pass for ${gameLabel(game)} due ${action.until}`);
    if (action.type === 'check') lines.push(`${gameLabel(game)} is being watched`);
  }
  const next = run.games.find((game) => !game.status.completed && !game.status.postponed && new Date(game.date) > now);
  if (next) lines.push(`next tip-off ${gameLabel(next)} at ${next.date}`);
  if (state.lastFullRefreshAt) lines.push(`next full refresh after ${iso(new Date(state.lastFullRefreshAt).getTime() + decide.FULL_REFRESH_HOURS * 60 * 60 * 1000)}`);
  return lines;
}

async function report(run, heartbeat, startedAt) {
  const { store, client, options } = run;
  const changed = store.changed.length > 0;
  const message = commitMessage(run, heartbeat);
  const requests = `${client.stats.requests} request${client.stats.requests === 1 ? '' : 's'} (${client.stats.retries} retries, ${client.stats.cacheHits} from the dev cache)`;
  const next = outlook(run);

  if (changed) console.log(`${options.dryRun ? 'would write' : 'wrote'}: ${store.changed.join(', ')}`);
  for (const line of next) console.log(`waiting: ${line}`);
  console.log(`${run.failed ? 'finished with failures' : 'done'} in ${((Date.now() - startedAt) / 1000).toFixed(1)} s · ${requests} · changed=${changed}${changed ? ` · ${message}` : ''}`);

  if (process.env.GITHUB_OUTPUT) await appendFile(process.env.GITHUB_OUTPUT, `changed=${changed}\ncommit_message=${message}\n`);
  if (process.env.GITHUB_STEP_SUMMARY) {
    const summary = [
      `### Raptors stats scrape (${options.mode})`,
      '',
      changed ? `**${message}**` : 'Nothing to update.',
      '',
      `- ${requests}`,
      ...(changed ? [`- files: ${store.changed.map((file) => `\`${file}\``).join(', ')}`] : []),
      ...next.map((line) => `- waiting: ${line}`),
      ...run.warnings.map((warning) => `- warning: ${warning}`),
      '',
    ];
    await appendFile(process.env.GITHUB_STEP_SUMMARY, `${summary.join('\n')}\n`);
  }
}

/* ───────────────────────── main ───────────────────────── */

async function main() {
  const startedAt = Date.now();
  const options = parseOptions(process.argv.slice(2));
  if (options.help) {
    console.log(HELP);
    return;
  }
  const run = await createRun(options);
  const { now, stored } = run;
  console.log(`raptors-stats scraper · mode ${options.mode} · ${iso(now)}${options.dryRun ? ' · dry run' : ''}`);

  // 1. Schedule: a full refresh when it is due or asked for.
  const first = decide.plan(stored.state, stored.schedule, now);
  const refreshReason = options.mode === 'full' ? 'requested' : options.mode === 'auto' ? first.fullRefresh : null;
  if (refreshReason) console.log(`full refresh: ${refreshReason}`);
  const refreshed = refreshReason ? await fetchSchedule(run) : false;
  const busy = refreshed || options.mode === 'game' || first.highlights || first.games.some((action) => action.type !== 'wait');

  if (busy) {
    run.details = await loadDetails(run.store);
    run.videos = mergeHighlights(run.videos, [...run.details.values()].flatMap((detail) => detail.highlights));
    run.games = currentGames(run);
    // A manual full run also retries the games auto mode has given up on.
    if (options.mode === 'full') for (const game of run.games) if (game.status.completed && !game.hasDetail) delete run.state.games[game.id];

    // 2. Games.
    const passes = options.mode === 'game' ? requestedPass(run) : await duePasses(run, decide.plan(run.state, { games: run.games }, now), refreshed);
    if (passes.length) console.log(`fetching ${passes.length} game${passes.length === 1 ? '' : 's'}`);
    await Promise.all(passes.map(([game, pass]) => scrapeGame(run, game, pass)));
    run.games = currentGames(run);

    // 3. Roster and standings move with every game; news and divisions with the full refresh.
    if (refreshed || run.scraped.size) await refreshTeamData(run, refreshed);

    // 4. Highlights: after a refresh or a game, and while a recent game has no highlights yet.
    const wantVideos = refreshed || run.scraped.size > 0 || decide.highlightsDue(run.state, { games: run.games }, now);
    const readVideos = wantVideos && run.games.length > 0 && (await refreshHighlights(run, options.mode === 'full' || !stored.state));

    // 5. Write whatever changed.
    if (refreshed || run.scraped.size || readVideos) await publish(run);
  } else {
    run.games = stored.schedule?.games || [];
    console.log('nothing is due');
  }

  const heartbeat = await saveState(run);
  await report(run, heartbeat, startedAt);
  // A failed run is only an error once the data has been stale for a while (or never existed).
  if (run.failed && decide.failureIsFatal(stored.state, now)) {
    console.log(`::error::The scrape failed and the last successful run was ${stored.state?.lastSuccessAt ?? 'never'}.`);
    process.exitCode = 1;
  }
}

main().catch((err) => {
  if (err instanceof UsageError) console.error(`${err.message}\n${USAGE}`);
  else console.error(err);
  process.exitCode = err instanceof UsageError ? 2 : 1;
});

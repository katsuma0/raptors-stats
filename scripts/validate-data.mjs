#!/usr/bin/env node
// Checks that the files in docs/data agree with each other before they are published: scores add
// up, every player line matches its box score, records are counted right, links point where they
// should. The scheduled job runs it after every scrape and refuses to commit data that fails.
//
//   node scripts/validate-data.mjs [--data-dir docs/data] [--quiet]
//
// Exit code 1 when something is wrong. Warnings (things that fix themselves, like ESPN's standings
// table trailing a final score by a few minutes) are printed but do not fail the run.

import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseArgs } from 'node:util';

import { pct, round1 } from '../docs/js/shared/espn-normalize.js';
import { gameProblems } from './lib/checks.mjs';

const DEFAULT_DATA_DIR = fileURLToPath(new URL('../docs/data', import.meta.url));
const TEAM_ID = '28';
const SEASON_TYPES = new Set([1, 2, 3, 5]);
const VIDEO_KINDS = new Set(['game', 'extended', 'postgame', 'player', 'other']);
const MAX_ICS_LINE_OCTETS = 75;
/** A headline and a sentence or two, never the article itself. */
const MAX_NEWS_DESCRIPTION = 600;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isInt = (v) => Number.isInteger(v);
const isIso = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(v) && !Number.isNaN(Date.parse(v));
const isRecord = (v) => typeof v === 'string' && /^\d+-\d+$/.test(v);
const sum = (list, value) => list.reduce((total, item) => total + value(item), 0);

function httpsUrl(value, hosts) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && (!hosts || hosts.some((host) => url.hostname === host || url.hostname.endsWith(`.${host}`)));
  } catch {
    return false;
  }
}

/**
 * @param {string} dir  the data directory
 * @returns {Promise<{ errors: string[], warnings: string[], summary: object }>}
 */
export async function validate(dir = DEFAULT_DATA_DIR) {
  const errors = [];
  const warnings = [];
  /** Records an error unless the condition holds; returns the condition so checks can be chained. */
  const check = (ok, message) => {
    if (!ok) errors.push(message);
    return Boolean(ok);
  };
  const warn = (ok, message) => {
    if (!ok) warnings.push(message);
  };

  async function json(name, { optional = false } = {}) {
    let text;
    try {
      text = await readFile(path.join(dir, name), 'utf8');
    } catch {
      if (!optional) errors.push(`${name}: file is missing`);
      return null;
    }
    try {
      const value = JSON.parse(text);
      check(isObject(value), `${name}: not a JSON object`);
      return isObject(value) ? value : null;
    } catch (err) {
      errors.push(`${name}: not valid JSON (${err.message})`);
      return null;
    }
  }

  const [meta, schedule, players, team, standings, highlights, news, shots, state] = await Promise.all([
    json('meta.json'),
    json('schedule.json'),
    json('players.json'),
    json('team.json'),
    json('standings.json'),
    json('highlights.json'),
    json('news.json'),
    json('shots.json'),
    json('state.json', { optional: true }),
  ]);
  for (const [name, file] of Object.entries({ meta, schedule, players, team, standings, highlights, news, shots })) {
    if (!file) continue;
    check(file.schema === 1, `${name}.json: schema is ${JSON.stringify(file.schema)}, expected 1`);
    check(isIso(file.generatedAt), `${name}.json: generatedAt is not a timestamp`);
  }

  /* ───────────── schedule ───────────── */
  const games = Array.isArray(schedule?.games) ? schedule.games : [];
  const gamesById = new Map();
  if (schedule) {
    check(games.length > 0, 'schedule.json: no games');
    let previousDate = -Infinity;
    for (const g of games) {
      const at = `schedule.json game ${g?.id}`;
      if (!check(isObject(g) && typeof g.id === 'string' && g.id, `schedule.json: a game has no id`)) continue;
      check(!gamesById.has(g.id), `${at}: listed twice`);
      gamesById.set(g.id, g);
      if (check(isIso(g.date), `${at}: bad date ${JSON.stringify(g.date)}`)) {
        const t = Date.parse(g.date);
        check(t >= previousDate, `${at}: out of date order`);
        previousDate = t;
      }
      check(isObject(g.opp) && g.opp.id && g.opp.abbr && g.opp.short && g.opp.name, `${at}: opponent is incomplete`);
      check(g.opp?.id !== TEAM_ID, `${at}: the Raptors cannot play themselves`);
      check(typeof g.home === 'boolean', `${at}: home is not a boolean`);
      check(SEASON_TYPES.has(g.seasonType), `${at}: unknown season type ${g.seasonType}`);
      check(typeof g.countsForStats === 'boolean', `${at}: countsForStats is not a boolean`);
      check(isObject(g.status) && typeof g.status.completed === 'boolean' && typeof g.status.postponed === 'boolean', `${at}: status is incomplete`);
      check(isObject(g.venue), `${at}: no venue`);
      check(Array.isArray(g.broadcasts) && Array.isArray(g.highlights), `${at}: broadcasts and highlights must be lists`);
      check(httpsUrl(g.links?.espn, ['espn.com']), `${at}: ESPN link is not an https espn.com address`);
      if (g.status?.completed && !g.status?.postponed) {
        const r = g.result;
        if (r == null) {
          warn(false, `${at}: completed without a score`);
        } else if (check(isObject(r) && isInt(r.tor) && isInt(r.opp), `${at}: the result has no score`)) {
          check(r.win === r.tor > r.opp, `${at}: win flag disagrees with ${r.tor}-${r.opp}`);
          check(r.margin === r.tor - r.opp, `${at}: margin ${r.margin} disagrees with ${r.tor}-${r.opp}`);
          warn(r.tor !== r.opp && r.tor >= 50 && r.tor <= 220 && r.opp >= 50 && r.opp <= 220, `${at}: unusual score ${r.tor}-${r.opp}`);
        }
        warn(g.recordAfter == null || isRecord(g.recordAfter), `${at}: recordAfter is ${JSON.stringify(g.recordAfter)}`);
      } else {
        check(g.result == null, `${at}: has a result but is not completed`);
        check(!g.hasDetail, `${at}: has a detail file but is not completed`);
      }
    }
  }
  const counted = games.filter((g) => g.countsForStats && g.status?.completed && g.result);
  const wins = counted.filter((g) => g.result.win).length;
  const losses = counted.length - wins;

  // The record after each counted game is the running count of wins and losses.
  {
    let w = 0;
    let l = 0;
    for (const g of counted) {
      if (g.result.win) w += 1;
      else l += 1;
      warn(g.recordAfter === `${w}-${l}`, `schedule.json game ${g.id}: recordAfter ${g.recordAfter}, counted ${w}-${l}`);
    }
  }

  /* ───────────── game details ───────────── */
  let detailFiles = [];
  try {
    detailFiles = (await readdir(path.join(dir, 'games'))).filter((name) => name.endsWith('.json'));
  } catch {
    check(!games.some((g) => g.hasDetail), 'games/: directory is missing');
  }
  const details = new Map();
  for (const name of detailFiles) {
    const id = name.replace(/\.json$/, '');
    const d = await json(`games/${name}`);
    if (!d) continue;
    details.set(id, d);
    const at = `games/${name}`;
    check(d.schema === 1, `${at}: schema is ${JSON.stringify(d.schema)}`);
    check(d.id === id, `${at}: id inside is ${JSON.stringify(d.id)}`);
    const g = gamesById.get(id);
    if (!check(g, `${at}: not on the schedule`)) continue;
    check(g.hasDetail, `${at}: the schedule says this game has no detail`);
    const tor = d.teams?.tor;
    const opp = d.teams?.opp;
    if (!check(isObject(tor) && isObject(opp), `${at}: teams are missing`)) continue;
    check(tor.team?.id === TEAM_ID, `${at}: teams.tor is ${tor.team?.abbr}, not the Raptors`);
    check(opp.team?.id === g.opp.id, `${at}: opponent ${opp.team?.abbr} is not the scheduled ${g.opp.abbr}`);
    check(d.status?.completed === true, `${at}: stored before the game was final`);
    warn(isIso(d.date) && Date.parse(d.date) === Date.parse(g.date), `${at}: date differs from the schedule`);
    if (g.result) {
      check(tor.score === g.result.tor && opp.score === g.result.opp, `${at}: score ${tor.score}-${opp.score}, schedule says ${g.result.tor}-${g.result.opp}`);
    }
    const problems = gameProblems(d);
    for (const message of problems.errors) errors.push(`${at}: ${message}`);
    for (const message of problems.warnings) warnings.push(`${at}: ${message}`);
    if (check(Array.isArray(d.shots), `${at}: shots is not a list`)) {
      const located = d.shots.filter((s) => s.t === 'tor').length;
      warn(located <= tor.totals?.fga, `${at}: ${located} located Raptors shots, ${tor.totals?.fga} attempts`);
      warn(d.shots.every((s) => (s.t === 'tor' || s.t === 'opp') && s.x >= -1 && s.x <= 51 && s.y >= -6 && s.y <= 95), `${at}: a shot is off the court`);
    }
    warn(Array.isArray(d.plays) && d.plays.length >= 150, `${at}: only ${d.plays?.length ?? 0} plays`);
    warn(Array.isArray(d.flow?.points) && d.flow.points.length >= 20, `${at}: the score flow is nearly empty`);
  }
  for (const g of games) {
    if (g.hasDetail) check(details.has(g.id), `schedule.json game ${g.id}: hasDetail but games/${g.id}.json is missing`);
  }
  warn(
    counted.every((g) => g.hasDetail),
    `counted games without a box score: ${counted
      .filter((g) => !g.hasDetail)
      .map((g) => g.id)
      .join(', ')}`,
  );

  /* ───────────── players ───────────── */
  const playerIds = new Set();
  const countedWithDetail = counted.filter((g) => g.hasDetail);
  if (players) {
    const list = Array.isArray(players.players) ? players.players : [];
    check(list.length >= 8, `players.json: only ${list.length} players`);
    check(players.teamGames === countedWithDetail.length, `players.json: teamGames ${players.teamGames}, ${countedWithDetail.length} counted games have a box score`);
    for (const p of list) {
      const at = `players.json ${p?.name || p?.id}`;
      if (!check(isObject(p) && typeof p.id === 'string' && p.name, 'players.json: a player has no id or name')) continue;
      check(!playerIds.has(p.id), `${at}: listed twice`);
      playerIds.add(p.id);
      check(typeof p.onRoster === 'boolean', `${at}: onRoster is not a boolean`);
      check(p.first != null && p.last && p.short && p.slug, `${at}: name parts are missing`);
      check(p.headshot == null || httpsUrl(p.headshot, ['espncdn.com']), `${at}: headshot is not an https espncdn.com address`);
      check(httpsUrl(p.links?.espn, ['espn.com']), `${at}: ESPN link is not an https espn.com address`);
      const s = p.stats;
      if (s == null) continue;
      if (!check(isObject(s) && Array.isArray(s.log) && isObject(s.totals) && isObject(s.avg), `${at}: stats are incomplete`)) continue;
      const played = s.log.filter((l) => l.played);
      check(s.gp === played.length && s.gp > 0, `${at}: gp ${s.gp}, the log has ${played.length} games played`);
      check(s.gp <= players.teamGames, `${at}: ${s.gp} games played, the team has played ${players.teamGames}`);
      check(s.gs === played.filter((l) => l.starter).length, `${at}: gs ${s.gs}, the log has ${played.filter((l) => l.starter).length} starts`);
      for (const key of ['pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'min']) {
        const total = sum(played, (l) => l[key]);
        check(s.totals[key] === total, `${at}: total ${key} ${s.totals[key]}, the log adds up to ${total}`);
        if (s.gp) check(s.avg[key] === round1(total / s.gp), `${at}: average ${key} ${s.avg[key]}, expected ${round1(total / s.gp)}`);
      }
      check(s.pct?.fg === pct(s.totals.fgm, s.totals.fga), `${at}: FG% ${s.pct?.fg}, expected ${pct(s.totals.fgm, s.totals.fga)}`);
      check(s.pct?.tp === pct(s.totals.tpm, s.totals.tpa), `${at}: 3P% ${s.pct?.tp}, expected ${pct(s.totals.tpm, s.totals.tpa)}`);
      check(s.pct?.ft === pct(s.totals.ftm, s.totals.fta), `${at}: FT% ${s.pct?.ft}, expected ${pct(s.totals.ftm, s.totals.fta)}`);
      let previous = -Infinity;
      for (const l of s.log) {
        const g = gamesById.get(l.gameId);
        if (!check(g && g.countsForStats, `${at}: log has game ${l.gameId}, which is not a counted game`)) continue;
        check(Date.parse(l.date) >= previous, `${at}: log is out of date order at game ${l.gameId}`);
        previous = Date.parse(l.date);
        const line = details.get(l.gameId)?.teams?.tor?.players?.find((x) => x.id === p.id);
        if (!check(line, `${at}: log has game ${l.gameId} but he is not in that box score`)) continue;
        check(Boolean(line.played) === Boolean(l.played), `${at}: game ${l.gameId} played flag differs from the box score`);
        if (l.played) {
          for (const key of ['pts', 'reb', 'ast', 'min', 'fgm', 'fga']) check(line[key] === l[key], `${at}: game ${l.gameId} ${key} ${l[key]}, box score says ${line[key]}`);
        }
      }
    }
    // Nobody who played is missing from players.json.
    for (const g of countedWithDetail) {
      for (const line of details.get(g.id)?.teams?.tor?.players || []) {
        if (line.played) check(playerIds.has(line.id), `players.json: ${line.name} played in game ${g.id} but is not listed`);
      }
    }
  }

  /* ───────────── team ───────────── */
  if (team) {
    check(team.gp === countedWithDetail.length, `team.json: gp ${team.gp}, ${countedWithDetail.length} counted games have a box score`);
    if (check(Array.isArray(team.form) && team.form.length === team.gp, `team.json: form has ${team.form?.length} games, gp is ${team.gp}`)) {
      team.form.forEach((f, i) => {
        const g = countedWithDetail[i];
        if (!check(g && f.gameId === g.id, `team.json: form[${i}] is game ${f.gameId}, expected ${g?.id}`)) return;
        check(f.tor === g.result.tor && f.opp_pts === g.result.opp && f.win === g.result.win && f.margin === g.result.margin, `team.json: form of game ${g.id} disagrees with the schedule`);
      });
      if (team.gp) {
        check(team.avg?.pts === round1(sum(team.form, (f) => f.tor) / team.gp), `team.json: ${team.avg?.pts} points a game, the results average ${round1(sum(team.form, (f) => f.tor) / team.gp)}`);
        check(team.opp?.pts === round1(sum(team.form, (f) => f.opp_pts) / team.gp), `team.json: ${team.opp?.pts} points against a game, the results average ${round1(sum(team.form, (f) => f.opp_pts) / team.gp)}`);
      }
    }
    for (const [category, list] of Object.entries(team.leaders || {})) {
      check(Array.isArray(list) && list.every((entry) => playerIds.has(entry.id)), `team.json: ${category} leaders name a player who is not in players.json`);
    }
    for (const [name, split] of Object.entries(team.splits || {})) {
      if (name === 'byMonth') continue;
      check(isInt(split?.w) && isInt(split?.l), `team.json: split ${name} has no wins and losses`);
    }
    if (isInt(team.splits?.home?.w) && isInt(team.splits?.road?.w)) {
      const hw = countedWithDetail.filter((g) => g.home && g.result.win).length;
      const rw = countedWithDetail.filter((g) => !g.home && g.result.win).length;
      check(team.splits.home.w === hw && team.splits.road.w === rw, `team.json: home/road wins ${team.splits.home.w}/${team.splits.road.w}, the schedule has ${hw}/${rw}`);
    }
  }

  /* ───────────── meta ───────────── */
  if (meta) {
    check(meta.team?.id === TEAM_ID && meta.team?.abbr === 'TOR', 'meta.json: the team is not the Raptors');
    check(isInt(meta.season?.year) && meta.season.year >= 2025 && /^\d{4}-\d{2}$/.test(meta.season?.display || ''), `meta.json: season is ${JSON.stringify(meta.season)}`);
    check(meta.record?.wins === wins && meta.record?.losses === losses, `meta.json: record ${meta.record?.wins}-${meta.record?.losses}, the schedule counts ${wins}-${losses}`);
    check(meta.counts?.played === counted.length, `meta.json: ${meta.counts?.played} games played, the schedule has ${counted.length}`);
    check(meta.counts?.total === games.filter((g) => g.countsForStats).length, `meta.json: ${meta.counts?.total} games in total, the schedule has ${games.filter((g) => g.countsForStats).length}`);
    const last = games.findLast((g) => g.status?.completed && g.hasDetail);
    const next = games.find((g) => !g.status?.completed && !g.status?.postponed);
    check((meta.lastGameId ?? null) === (last?.id ?? null), `meta.json: lastGameId ${meta.lastGameId}, the schedule says ${last?.id ?? null}`);
    check((meta.nextGameId ?? null) === (next?.id ?? null), `meta.json: nextGameId ${meta.nextGameId}, the schedule says ${next?.id ?? null}`);
    // http is allowed here: a custom domain may be served without HTTPS, and GitHub reports it that way
    check(meta.siteUrl === '' || (/^https?:\/\/[^\s/?#]+\/([^\s?#]*\/)?$/.test(meta.siteUrl) && URL.canParse(meta.siteUrl)), `meta.json: siteUrl ${JSON.stringify(meta.siteUrl)} is not a web address ending in /`);
    check(meta.record?.streak == null || /^[WL]\d+$/.test(meta.record.streak), `meta.json: streak is ${JSON.stringify(meta.record?.streak)}`);
  }

  /* ───────────── standings ───────────── */
  if (standings) {
    const conferences = Array.isArray(standings.conferences) ? standings.conferences : [];
    check(conferences.length === 2, `standings.json: ${conferences.length} conferences`);
    const everyone = new Set();
    for (const c of conferences) {
      const teams = Array.isArray(c.teams) ? c.teams : [];
      check(teams.length > 0, `standings.json ${c.id}: no teams`);
      warn(teams.length === 15, `standings.json ${c.id}: ${teams.length} teams`);
      warn(teams.map((t) => t.seed).join() === teams.map((_, i) => i + 1).join(), `standings.json ${c.id}: seeds are not 1 to ${teams.length} in order`);
      for (const t of teams) {
        const at = `standings.json ${t.abbr || t.id}`;
        everyone.add(t.id);
        if (!check(isInt(t.w) && isInt(t.l) && t.w >= 0 && t.l >= 0, `${at}: wins and losses are missing`)) continue;
        warn(t.w + t.l === 0 || Math.abs(t.pct - t.w / (t.w + t.l)) < 0.0015, `${at}: pct ${t.pct} for ${t.w}-${t.l}`);
        check(t.name && t.abbr, `${at}: name or abbreviation is missing`);
        check(t.logo == null || httpsUrl(t.logo, ['espncdn.com']), `${at}: logo is not an https espncdn.com address`);
      }
    }
    warn(everyone.size === 30, `standings.json: ${everyone.size} different teams`);
    const row = conferences.flatMap((c) => c.teams || []).find((t) => t.id === TEAM_ID);
    if (check(row, 'standings.json: the Raptors are not in the table')) {
      check(conferences.find((c) => c.id === standings.raptors?.conference)?.teams.includes(row), 'standings.json: raptors.conference points at the wrong conference');
      warn(row.w === wins && row.l === losses, `standings.json: table has the Raptors at ${row.w}-${row.l}, the schedule counts ${wins}-${losses}`);
      if (meta?.record?.seed != null) check(meta.record.seed === row.seed, `meta.json: seed ${meta.record.seed}, the table says ${row.seed}`);
    }
    check(Array.isArray(standings.divisions) && standings.divisions.some((d) => d.teams?.includes(TEAM_ID)), 'standings.json: the Raptors are in no division');
    warn(standings.divisions?.length === 6 && standings.divisions.every((d) => d.teams?.length === 5), 'standings.json: expected six divisions of five');
  }

  /* ───────────── highlights ───────────── */
  const videoIds = new Set();
  if (highlights) {
    const videos = Array.isArray(highlights.videos) ? highlights.videos : [];
    let previous = Infinity;
    for (const v of videos) {
      const at = `highlights.json ${v?.id}`;
      if (!check(isObject(v) && /^[\w-]{11}$/.test(v.id || ''), `highlights.json: ${JSON.stringify(v?.id)} is not a YouTube video id`)) continue;
      check(!videoIds.has(v.id), `${at}: listed twice`);
      videoIds.add(v.id);
      check(v.provider === 'youtube' && v.url === `https://www.youtube.com/watch?v=${v.id}`, `${at}: url does not match the id`);
      check(httpsUrl(v.thumb, ['ytimg.com']), `${at}: thumbnail is not an https ytimg.com address`);
      check(VIDEO_KINDS.has(v.kind), `${at}: unknown kind ${JSON.stringify(v.kind)}`);
      check(typeof v.title === 'string' && v.title.trim() && typeof v.channel === 'string' && v.channel, `${at}: title or channel is missing`);
      check(v.gameId == null || gamesById.has(v.gameId), `${at}: belongs to game ${v.gameId}, which is not on the schedule`);
      if (check(isIso(v.publishedAt), `${at}: publishedAt is not a timestamp`)) {
        check(Date.parse(v.publishedAt) <= previous, `${at}: not sorted newest first`);
        previous = Date.parse(v.publishedAt);
      }
    }
    for (const g of games) {
      for (const v of g.highlights || []) {
        check(v.gameId === g.id && /^[\w-]{11}$/.test(v.id || ''), `schedule.json game ${g.id}: highlight ${v.id} is filed under game ${v.gameId}`);
      }
    }
    check(typeof meta?.highlights?.channelUrl !== 'string' || httpsUrl(meta.highlights.channelUrl, ['youtube.com']), 'meta.json: highlights.channelUrl is not an https youtube.com address');
  }

  /* ───────────── news ───────────── */
  if (news) {
    const articles = Array.isArray(news.articles) ? news.articles : [];
    check(articles.length <= 12, `news.json: ${articles.length} articles, the limit is 12`);
    const seen = new Set();
    let previous = Infinity;
    for (const a of articles) {
      const at = `news.json ${a?.id}`;
      if (!check(isObject(a) && a.id && typeof a.headline === 'string' && a.headline.trim(), 'news.json: an article has no id or headline')) continue;
      check(!seen.has(a.id), `${at}: listed twice`);
      seen.add(a.id);
      check(httpsUrl(a.url, ['espn.com']), `${at}: link is not an https espn.com address`);
      check(a.image == null || httpsUrl(a.image, ['espncdn.com', 'espn.com']), `${at}: image is not an https ESPN address`);
      check(typeof a.description === 'string' && a.description.length <= MAX_NEWS_DESCRIPTION, `${at}: description is ${a.description?.length} characters; only a short summary may be stored`);
      check(!('body' in a) && !('story' in a) && !('content' in a), `${at}: carries the article text`);
      if (check(isIso(a.published), `${at}: published is not a timestamp`)) {
        check(Date.parse(a.published) <= previous, `${at}: not sorted newest first`);
        previous = Date.parse(a.published);
      }
    }
  }

  /* ───────────── shots ───────────── */
  if (shots) {
    const ids = Array.isArray(shots.games) ? shots.games : [];
    check(ids.join() === countedWithDetail.map((g) => g.id).join(), 'shots.json: games are not the counted games in order');
    for (const [id, list] of Object.entries(shots.players || {})) {
      check(playerIds.has(id), `shots.json: player ${id} is not in players.json`);
      check(
        Array.isArray(list) && list.every((s) => Array.isArray(s) && s.length === 5 && (s[2] === 0 || s[2] === 1) && (s[3] === 2 || s[3] === 3) && isInt(s[4]) && s[4] >= 0 && s[4] < ids.length),
        `shots.json: player ${id} has a malformed shot`,
      );
    }
  }

  /* ───────────── calendar feed ───────────── */
  let events = 0;
  try {
    const ics = await readFile(path.join(dir, 'raptors.ics'), 'utf8');
    check(ics.startsWith('BEGIN:VCALENDAR\r\n') && ics.endsWith('END:VCALENDAR\r\n'), 'raptors.ics: does not start and end as a calendar');
    check(!/[^\r]\n/.test(ics), 'raptors.ics: a line does not end in CRLF');
    const encoder = new TextEncoder();
    const lines = ics.split('\r\n');
    check(
      lines.every((line) => encoder.encode(line).length <= MAX_ICS_LINE_OCTETS),
      `raptors.ics: a line is longer than ${MAX_ICS_LINE_OCTETS} octets`,
    );
    events = lines.filter((line) => line === 'BEGIN:VEVENT').length;
    check(events === lines.filter((line) => line === 'END:VEVENT').length, 'raptors.ics: unbalanced events');
    check(events === games.length, `raptors.ics: ${events} events, the schedule has ${games.length} games`);
    const uids = lines.filter((line) => line.startsWith('UID:'));
    check(new Set(uids).size === uids.length && uids.length === events, 'raptors.ics: event ids are not unique');
    check(
      lines.filter((line) => /^DTSTART[:;]/.test(line)).every((line) => /^DTSTART:\d{8}T\d{6}Z$/.test(line) || /^DTSTART;VALUE=DATE:\d{8}$/.test(line)),
      'raptors.ics: an event start is malformed',
    );
  } catch {
    errors.push('raptors.ics: file is missing');
  }

  /* ───────────── scraper state ───────────── */
  if (state) {
    for (const [id, entry] of Object.entries(state.games || {})) {
      check(gamesById.has(id), `state.json: game ${id} is not on the schedule`);
      check(isObject(entry) && typeof entry.done === 'boolean' && typeof entry.settled === 'boolean', `state.json: entry of game ${id} is incomplete`);
    }
    check(state.lastSuccessAt == null || isIso(state.lastSuccessAt), 'state.json: lastSuccessAt is not a timestamp');
    if (meta?.season?.year && state.seasonYear) check(state.seasonYear === meta.season.year, `state.json: season ${state.seasonYear}, meta.json says ${meta.season.year}`);
  }

  return {
    errors,
    warnings,
    summary: {
      games: games.length,
      played: counted.length,
      record: `${wins}-${losses}`,
      boxScores: details.size,
      players: playerIds.size,
      videos: videoIds.size,
      articles: news?.articles?.length ?? 0,
      calendarEvents: events,
    },
  };
}

/* ───────────── command line ───────────── */

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const { values } = parseArgs({ options: { 'data-dir': { type: 'string' }, quiet: { type: 'boolean', default: false } } });
  const { errors, warnings, summary } = await validate(values['data-dir'] ? path.resolve(values['data-dir']) : DEFAULT_DATA_DIR);
  for (const message of warnings) console.warn(`warning  ${message}`);
  for (const message of errors) console.error(`error    ${message}`);
  if (!values.quiet || errors.length) {
    const s = summary;
    console.log(`${errors.length ? 'FAILED' : 'ok'}  ${s.games} games (${s.played} played, ${s.record}), ${s.boxScores} box scores, ${s.players} players, ${s.videos} videos, ${s.articles} articles, ${s.calendarEvents} calendar events — ${errors.length} errors, ${warnings.length} warnings`);
  }
  if (errors.length) process.exitCode = 1;
}

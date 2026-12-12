// Season aggregates computed from the per-game detail files: the stats half of players.json,
// team.json and shots.json. Pure functions over GameDetail objects (scripts/DATA_CONTRACT.md).

import { STAT_KEYS, emptyStatLine, localDateKey, pct, round1 } from '../../docs/js/shared/espn-normalize.js';
import { TEAM_ID, countsForStats, isCupGame, playerUrl, positionName, slugify } from './sources.mjs';

const round2 = (n) => Math.round(n * 100) / 100;
const total = (list, value) => list.reduce((sum, item) => sum + value(item), 0);
const chronological = (a, b) => new Date(a.date) - new Date(b.date) || a.id.localeCompare(b.id);

/** Completed games that count for the season stats and the playoff games, each oldest first. */
export function seasonGames(details) {
  const completed = [...details].filter((d) => d.status?.completed).sort(chronological);
  return {
    regular: completed.filter((d) => countsForStats(d.seasonType, d.note)),
    playoffs: completed.filter((d) => d.seasonType === 3),
  };
}

/* ───────────────────────── stat lines ───────────────────────── */

function sumLines(lines) {
  const sum = emptyStatLine();
  for (const line of lines) for (const key of STAT_KEYS) sum[key] += line[key];
  return sum;
}

const perGame = (totals, games) => Object.fromEntries(STAT_KEYS.map((key) => [key, games ? round1(totals[key] / games) : 0]));

/** Per-game averages of a few games (a split, a month, the last five). */
function mini(lines) {
  if (!lines.length) return null;
  const t = sumLines(lines);
  const average = (key) => round1(t[key] / lines.length);
  return { gp: lines.length, min: average('min'), pts: average('pts'), reb: average('reb'), ast: average('ast'), fgPct: pct(t.fgm, t.fga), tpPct: pct(t.tpm, t.tpa) };
}

const MONTH_LABELS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Groups by calendar month of the local game date: [{ month: "2026-11", label: "Nov", items }] in order of appearance. */
function byMonth(items) {
  const months = new Map();
  for (const item of items) {
    const month = localDateKey(item.date).slice(0, 7);
    if (!months.has(month)) months.set(month, { month, label: MONTH_LABELS[Number(month.slice(5)) - 1], items: [] });
    months.get(month).items.push(item);
  }
  return [...months.values()];
}

/* ───────────────────────── shot zones ───────────────────────── */

// Court frame of the contract: feet, hoop at (25, 1), baseline at y = -4.25.
const HOOP = { x: 25, y: 1 };
const RESTRICTED_RADIUS = 4;
/** The lane is 16 ft wide; the free-throw line is 19 ft from the baseline. */
const PAINT = { left: 17, right: 33, top: 14.75 };
/** Where the straight corner three-point line (22 ft from the middle) meets the 23.75 ft arc. */
const CORNER_TOP = HOOP.y + Math.sqrt(23.75 ** 2 - 22 ** 2);

/** Floor zone of a shot: 'ra' | 'paint' | 'mid' | 'corner3' | 'above3' */
export function shotZone(x, y, value) {
  if (value === 3) return y < CORNER_TOP ? 'corner3' : 'above3';
  if (Math.hypot(x - HOOP.x, y - HOOP.y) <= RESTRICTED_RADIUS) return 'ra';
  return x >= PAINT.left && x <= PAINT.right && y <= PAINT.top ? 'paint' : 'mid';
}

const emptyZones = () => ({ ra: [0, 0], paint: [0, 0], mid: [0, 0], corner3: [0, 0], above3: [0, 0] });

/* ───────────────────────── players ───────────────────────── */

/** Possessions a box line used up, as in the usual usage-rate estimate. */
const possessionsUsed = (line) => line.fga + 0.44 * line.fta + line.tov;

function gameLine(detail, box) {
  const { tor, opp } = detail.teams;
  return {
    gameId: detail.id,
    date: detail.date,
    opp: opp.team.abbr,
    home: detail.home === 'tor',
    win: tor.score > opp.score,
    score: `${tor.score}-${opp.score}`,
    played: box.played,
    dnpReason: box.dnpReason,
    starter: box.starter,
    ...Object.fromEntries(STAT_KEYS.map((key) => [key, box[key]])),
    gameScore: box.gameScore,
  };
}

/**
 * Everything the Raptors' side of a list of games says about each player.
 * @returns {{ logs: Map<string, object[]>, boxes: Map<string, object>, zones: Map<string, object>, team: Map<string, {min: number, used: number}> }}
 *   logs: player id → GameLine[]; boxes: player id → most recent box line; zones: player id → ShotZones;
 *   team: game id → minutes and possessions used by the whole team (the usage-rate denominator)
 */
function collect(games) {
  const logs = new Map();
  const boxes = new Map();
  const zones = new Map();
  const team = new Map();
  for (const detail of games) {
    const lines = detail.teams.tor.players;
    team.set(detail.id, { min: total(lines, (l) => l.min), used: total(lines, possessionsUsed) });
    for (const box of lines) {
      if (!logs.has(box.id)) logs.set(box.id, []);
      logs.get(box.id).push(gameLine(detail, box));
      boxes.set(box.id, box);
    }
    for (const shot of detail.shots) {
      if (shot.t !== 'tor' || !shot.p) continue;
      if (!zones.has(shot.p)) zones.set(shot.p, emptyZones());
      const cell = zones.get(shot.p)[shotZone(shot.x, shot.y, shot.v)];
      cell[0] += shot.m;
      cell[1] += 1;
    }
  }
  return { logs, boxes, zones, team };
}

/**
 * Usage rate: the share of the team's possessions a player used while on the floor,
 * 100 · (FGA + 0.44·FTA + TOV) · (team minutes / 5) / (minutes · team (FGA + 0.44·FTA + TOV)).
 */
function usageRate(played, teamByGame) {
  const own = total(played, possessionsUsed);
  const minutes = total(played, (l) => l.min);
  const team = total(played, (l) => teamByGame.get(l.gameId).used);
  const teamMinutes = total(played, (l) => teamByGame.get(l.gameId).min);
  return minutes && team ? round1((100 * own * (teamMinutes / 5)) / (minutes * team)) : null;
}

const HIGH_KEYS = ['pts', 'reb', 'ast', 'stl', 'blk', 'tpm', 'min'];

function seasonHighs(played) {
  const high = (key) => {
    let best = null;
    for (const line of played) if (line[key] > 0 && line[key] >= (best?.value ?? 0)) best = { value: line[key], gameId: line.gameId }; // >= : ties go to the most recent game
    return best;
  };
  return Object.fromEntries(HIGH_KEYS.map((key) => [key, high(key)]));
}

/** Number of the five counting categories in double figures (2 = double-double, 3 = triple-double). */
const doubleFigures = (line) => ['pts', 'reb', 'ast', 'stl', 'blk'].filter((key) => line[key] >= 10).length;

/** SeasonStats without teamRank (that needs the other players), or null when the player never played. */
function seasonStats(log, teamByGame, zones) {
  const played = log.filter((line) => line.played);
  const gp = played.length;
  if (!gp) return null;
  const totals = sumLines(played);
  const avg = perGame(totals, gp);
  const last5 = mini(played.slice(-5));
  const per36 = (key) => (totals.min ? round1((totals[key] / totals.min) * 36) : 0);
  const split = (test) => mini(played.filter(test));
  return {
    gp,
    gs: played.filter((l) => l.starter).length,
    totals,
    avg,
    pct: {
      fg: pct(totals.fgm, totals.fga),
      tp: pct(totals.tpm, totals.tpa),
      ft: pct(totals.ftm, totals.fta),
      efg: pct(totals.fgm + 0.5 * totals.tpm, totals.fga),
      ts: pct(totals.pts, 2 * (totals.fga + 0.44 * totals.fta)),
    },
    per36: { pts: per36('pts'), reb: per36('reb'), ast: per36('ast'), stl: per36('stl'), blk: per36('blk'), tov: per36('tov') },
    adv: {
      usg: usageRate(played, teamByGame),
      astTo: totals.tov ? round2(totals.ast / totals.tov) : null,
      gameScore: round1(total(played, (l) => l.gameScore) / gp),
      stocks: round1((totals.stl + totals.blk) / gp),
    },
    highs: seasonHighs(played),
    dd: played.filter((l) => doubleFigures(l) >= 2).length,
    td: played.filter((l) => doubleFigures(l) >= 3).length,
    last5,
    trend: { pts: round1(last5.pts - avg.pts), reb: round1(last5.reb - avg.reb), ast: round1(last5.ast - avg.ast) },
    splits: {
      home: split((l) => l.home),
      away: split((l) => !l.home),
      wins: split((l) => l.win),
      losses: split((l) => !l.win),
      starter: split((l) => l.starter),
      bench: split((l) => !l.starter),
      byMonth: byMonth(played).map(({ month, label, items }) => ({ month, label, line: mini(items) })),
    },
    zones: zones ?? null,
    log,
  };
}

const RANK_KEYS = ['pts', 'reb', 'ast', 'stl', 'blk', 'tpm', 'min'];

/**
 * Adds `teamRank` to every player's `field` stats: 1 + the number of current Raptors with a better
 * per-game average (unrounded). Players who left the team are ranked against the current roster
 * but do not push anyone down.
 */
function withTeamRanks(players, field) {
  const average = (p, key) => p[field].totals[key] / p[field].gp;
  const rated = players.filter((p) => p[field] && p.onRoster);
  return players.map((p) => {
    if (!p[field]) return p;
    const rank = (key) => 1 + rated.filter((other) => other !== p && average(other, key) > average(p, key)).length;
    return { ...p, [field]: { ...p[field], teamRank: Object.fromEntries(RANK_KEYS.map((key) => [key, rank(key)])) } };
  });
}

/** Identity of someone who is in the box scores but no longer on the roster. */
function formerPlayer(previous, box) {
  if (previous) return { ...previous, onRoster: false, injury: null };
  const [first, ...rest] = box.name.split(' ');
  const slug = slugify(box.name);
  return {
    id: box.id,
    name: box.name,
    first,
    last: rest.join(' '),
    short: box.short,
    slug,
    jersey: box.jersey,
    pos: box.pos || '',
    posName: positionName(box.pos),
    headshot: box.headshot,
    onRoster: false,
    bio: { height: null, heightIn: null, weight: null, weightLb: null, age: null, dob: null, birthPlace: null, country: null, canadian: false, college: null, experience: null, debutYear: null },
    injury: null,
    links: { espn: playerUrl(box.id, slug) },
  };
}

/**
 * players.json `players`: the roster plus everyone else who played for the Raptors this season,
 * sorted by points per game with the players without stats last.
 * @param {object} input
 * @param {object[]} input.regular   counted games, oldest first (see seasonGames)
 * @param {object[]} input.playoffs  playoff games, oldest first
 * @param {object[]} input.roster    identity entries of the current roster (sources.rosterPlayers)
 * @param {object[]} [input.previous]  players of the stored players.json (keeps the bio of players who left)
 * @param {object} [input.jerseys]  player id → number, for numbers ESPN gets wrong (scripts/jerseys.json)
 */
export function buildPlayers({ regular, playoffs, roster, previous = [], jerseys = {} }) {
  const season = collect(regular);
  const post = collect(playoffs);
  const statsOf = (source, id) => seasonStats(source.logs.get(id) || [], source.team, source.zones.get(id));
  const played = (source, id) => (source.logs.get(id) || []).some((line) => line.played);

  const onRoster = new Set(roster.map((p) => p.id));
  const before = new Map(previous.map((p) => [p.id, p]));
  const former = [...new Set([...season.logs.keys(), ...post.logs.keys()])]
    .filter((id) => !onRoster.has(id) && (played(season, id) || played(post, id)))
    .map((id) => formerPlayer(before.get(id), season.boxes.get(id) || post.boxes.get(id)));

  // ESPN's roster feed is slow to pick up a number change; the box score of the latest game a
  // player dressed for already shows the number he wears now.
  const latestJersey = (id) => (post.boxes.get(id) || season.boxes.get(id))?.jersey;
  const players = [...roster, ...former].map((p) => ({ ...p, jersey: jerseys[p.id] || latestJersey(p.id) || p.jersey, stats: statsOf(season, p.id), playoffs: statsOf(post, p.id) }));
  const points = (p) => (p.stats ? p.stats.totals.pts / p.stats.gp : -1);
  return withTeamRanks(withTeamRanks(players, 'stats'), 'playoffs').sort((a, b) => points(b) - points(a) || a.name.localeCompare(b.name));
}

/* ───────────────────────── shots ───────────────────────── */

/** shots.json body: every located Raptors field-goal attempt of the counted games. */
export function buildShots(regular) {
  const players = {};
  regular.forEach((detail, gameIndex) => {
    for (const shot of detail.shots) {
      if (shot.t !== 'tor' || !shot.p) continue;
      (players[shot.p] ||= []).push([shot.x, shot.y, shot.m, shot.v, gameIndex]);
    }
  });
  return { games: regular.map((detail) => detail.id), players };
}

/* ───────────────────────── team ───────────────────────── */

function teamAverages(totals) {
  const games = totals.length;
  const sum = sumLines(totals);
  // Hustle numbers are missing from some box scores: average the games that have them.
  const extra = (key) => {
    const known = totals.map((t) => t[key]).filter((value) => value != null);
    return known.length ? round1(total(known, (value) => value) / known.length) : null;
  };
  return {
    ...perGame(sum, games),
    fgPct: pct(sum.fgm, sum.fga) ?? 0,
    tpPct: pct(sum.tpm, sum.tpa) ?? 0,
    ftPct: pct(sum.ftm, sum.fta) ?? 0,
    paintPts: extra('paintPts'),
    fastBreakPts: extra('fastBreakPts'),
    ptsOffTov: extra('ptsOffTov'),
  };
}

const ratio = (a, b) => (b ? a / b : 0);
const percent = (a, b) => round1(ratio(a, b) * 100);

/**
 * Pace, ratings and the four factors from season box-score totals, with the usual possession estimate
 * FGA + 0.4·FTA − 1.07·ORB%·(FGA − FGM) + TOV averaged over both teams. Percentages are 0–100.
 * @param {object} tor      summed Raptors totals
 * @param {object} opp      summed opponent totals
 * @param {number} minutes  team minutes played (240 per game + 25 per overtime)
 */
function advanced(tor, opp, minutes) {
  const estimate = (a, b) => a.fga + 0.4 * a.fta - 1.07 * ratio(a.oreb, a.oreb + b.dreb) * (a.fga - a.fgm) + a.tov;
  const possessions = (estimate(tor, opp) + estimate(opp, tor)) / 2;
  const ortg = round1(ratio(tor.pts, possessions) * 100);
  const drtg = round1(ratio(opp.pts, possessions) * 100);
  const efg = (t) => percent(t.fgm + 0.5 * t.tpm, t.fga);
  const tovPct = (t) => percent(t.tov, t.fga + 0.44 * t.fta + t.tov);
  const ftRate = (t) => percent(t.ftm, t.fga); // made free throws per field-goal attempt
  return {
    pace: round1(ratio(possessions, minutes / 5) * 48),
    ortg,
    drtg,
    netRtg: round1(ortg - drtg),
    efg: efg(tor),
    tovPct: tovPct(tor),
    orbPct: percent(tor.oreb, tor.oreb + opp.dreb),
    ftRate: ftRate(tor),
    oppEfg: efg(opp),
    oppTovPct: tovPct(opp),
    drbPct: percent(tor.dreb, tor.dreb + opp.oreb),
    oppFtRate: ftRate(opp),
    astPct: percent(tor.ast, tor.fgm),
  };
}

/** One row per game with everything the splits and records need. */
function resultRow(detail) {
  const { tor, opp } = detail.teams;
  return {
    gameId: detail.id,
    date: detail.date,
    opp: opp.team.abbr,
    oppId: opp.team.id,
    home: detail.home === 'tor',
    win: tor.score > opp.score,
    tor: tor.score,
    opp_pts: opp.score,
    margin: tor.score - opp.score,
    overtimes: Math.max(0, tor.linescores.length - 4),
    cup: isCupGame(detail.note),
  };
}

const winLoss = (rows) => ({ w: rows.filter((r) => r.win).length, l: rows.filter((r) => !r.win).length });

function streaks(rows) {
  const longest = { true: 0, false: 0 };
  let run = 0;
  rows.forEach((row, i) => {
    run = i > 0 && rows[i - 1].win === row.win ? run + 1 : 1;
    longest[row.win] = Math.max(longest[row.win], run);
  });
  return { current: rows.length ? `${rows.at(-1).win ? 'W' : 'L'}${run}` : '', longestWin: longest.true, longestLoss: longest.false };
}

/** The item with the highest score; ties go to the later one. */
function top(items, score) {
  let best = null;
  for (const item of items) if (!best || score(item) >= score(best)) best = item;
  return best;
}

const gameRef = (row, value) => row && { gameId: row.gameId, date: row.date, opp: row.opp, value, label: `${row.tor}-${row.opp_pts} ${row.home ? 'vs' : '@'} ${row.opp}` };

function records(rows, players) {
  const biggestWin = top(rows.filter((r) => r.win), (r) => r.margin);
  const worstLoss = top(rows.filter((r) => !r.win), (r) => -r.margin);
  const mostPoints = top(rows, (r) => r.tor);
  const fewestAllowed = top(rows, (r) => -r.opp_pts);
  const lines = players.flatMap((p) => (p.stats?.log || []).filter((l) => l.played).map((line) => ({ player: p, line })));
  const star = top(lines, ({ line }) => line.gameScore);
  return {
    biggestWin: gameRef(biggestWin, biggestWin?.margin),
    worstLoss: gameRef(worstLoss, worstLoss?.margin), // negative, like every other margin in the data
    mostPoints: gameRef(mostPoints, mostPoints?.tor),
    fewestAllowed: gameRef(fewestAllowed, fewestAllowed?.opp_pts),
    bestPlayerGame: star && {
      ...gameRef(rows.find((r) => r.gameId === star.line.gameId), star.line.gameScore),
      playerId: star.player.id,
      name: star.player.name,
      line: `${star.line.pts} PTS, ${star.line.reb} REB, ${star.line.ast} AST`,
    },
  };
}

const LEADERS_SHOWN = 8;
/** Percentage leaders must have played this share of the team's games … */
const MIN_GAMES_SHARE = 0.3;
/** … and attempt at least this many shots per game. */
const PCT_LEADERS = { fgPct: ['fg', 'fga', 3], tpPct: ['tp', 'tpa', 1.5], ftPct: ['ft', 'fta', 1] };
const AVG_LEADERS = ['pts', 'reb', 'ast', 'stl', 'blk', 'tpm', 'min', 'plusMinus'];

/** Top players of the current roster per category: { [category]: [{ id, value }] } */
function teamLeaders(players, teamGames) {
  const active = players.filter((p) => p.onRoster && p.stats);
  const leaders = (candidates, sortValue, shownValue) =>
    candidates
      .slice()
      .sort((a, b) => sortValue(b) - sortValue(a) || b.stats.gp - a.stats.gp || a.id.localeCompare(b.id))
      .slice(0, LEADERS_SHOWN)
      .map((p) => ({ id: p.id, value: shownValue(p) }));
  const averages = AVG_LEADERS.map((key) => [key, leaders(active, (p) => p.stats.totals[key] / p.stats.gp, (p) => p.stats.avg[key])]);
  const percentages = Object.entries(PCT_LEADERS).map(([key, [pctKey, attemptsKey, perGameMin]]) => {
    const qualified = active.filter((p) => p.stats.gp >= MIN_GAMES_SHARE * teamGames && p.stats.totals[attemptsKey] / p.stats.gp >= perGameMin && p.stats.pct[pctKey] != null);
    return [key, leaders(qualified, (p) => p.stats.pct[pctKey], (p) => p.stats.pct[pctKey])];
  });
  return Object.fromEntries([...averages, ...percentages]);
}

/** Where the Raptors stand among all teams of the standings table in one column. */
function leagueRank(rows, key, lowIsBest = false) {
  const mine = rows.find((row) => row.id === TEAM_ID);
  if (!mine) return { rank: 0, of: rows.length, value: 0 };
  const better = rows.filter((row) => (lowIsBest ? row[key] < mine[key] : row[key] > mine[key])).length;
  return { rank: better + 1, of: rows.length, value: mine[key] };
}

/**
 * team.json body.
 * @param {object} input
 * @param {object[]} input.regular    counted games, oldest first
 * @param {object[]} input.players    result of buildPlayers (leaders and the best individual game)
 * @param {object|null} input.standings  standings.json body (league ranks, opponents' conferences)
 */
export function buildTeam({ regular, players, standings }) {
  const gp = regular.length;
  const rows = regular.map(resultRow);
  const torTotals = regular.map((d) => d.teams.tor.totals);
  const oppTotals = regular.map((d) => d.teams.opp.totals);
  const teamMinutes = total(rows, (r) => 240 + 25 * r.overtimes);
  const quarter = (side, i) => (gp ? round1(total(regular, (d) => d.teams[side].linescores[i] ?? 0) / gp) : 0);
  const conferenceOf = new Map((standings?.conferences || []).flatMap((c) => c.teams.map((t) => [t.id, c.id])));
  const table = (standings?.conferences || []).flatMap((c) => c.teams);

  return {
    gp,
    avg: teamAverages(torTotals),
    opp: teamAverages(oppTotals),
    adv: advanced(sumLines(torTotals), sumLines(oppTotals), teamMinutes),
    quarters: { tor: [0, 1, 2, 3].map((i) => quarter('tor', i)), opp: [0, 1, 2, 3].map((i) => quarter('opp', i)) },
    splits: {
      home: winLoss(rows.filter((r) => r.home)),
      road: winLoss(rows.filter((r) => !r.home)),
      east: winLoss(rows.filter((r) => conferenceOf.get(r.oppId) === 'east')),
      west: winLoss(rows.filter((r) => conferenceOf.get(r.oppId) === 'west')),
      cup: winLoss(rows.filter((r) => r.cup)),
      close: winLoss(rows.filter((r) => Math.abs(r.margin) <= 5)),
      blowout: winLoss(rows.filter((r) => Math.abs(r.margin) >= 15)),
      overtime: winLoss(rows.filter((r) => r.overtimes > 0)),
      byMonth: byMonth(rows).map(({ month, label, items }) => ({
        month,
        label,
        ...winLoss(items),
        ppg: round1(total(items, (r) => r.tor) / items.length),
        oppg: round1(total(items, (r) => r.opp_pts) / items.length),
      })),
    },
    streaks: streaks(rows),
    form: rows.map(({ gameId, date, opp, home, win, tor, opp_pts, margin }) => ({ gameId, date, opp, home, win, tor, opp_pts, margin })),
    leagueRanks: {
      ppg: leagueRank(table, 'ppg'),
      oppg: leagueRank(table, 'oppg', true),
      diff: leagueRank(table, 'diff'),
      pct: leagueRank(table, 'pct'),
    },
    records: records(rows, players),
    leaders: teamLeaders(players, gp),
  };
}

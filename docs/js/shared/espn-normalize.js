// Turns an ESPN game summary (site.api.espn.com/.../summary?event=<id>) into the GameDetail shape
// documented in scripts/DATA_CONTRACT.md.
//
// Pure and dependency-free on purpose: the scraper runs it in Node to write docs/data/games/<id>.json
// and the browser runs the very same code on a live ESPN response every few seconds, so a game in
// progress looks exactly like a finished one. No DOM, no node: imports, never throws on missing
// fields (a pre-game summary has no plays and no box-score numbers).

export const STAT_KEYS = ['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'pf', 'plusMinus'];

export const REGULATION_PERIODS = 4;
export const PERIOD_SECONDS = 720;
export const OVERTIME_SECONDS = 300;

/** ESPN marks a shot without a location with a huge negative sentinel (-214748340). */
const NO_LOCATION = 1000;

/* ───────────────────────── numbers ───────────────────────── */

export const round1 = (n) => Math.round(n * 10) / 10;

/** Percentage 0–100 with one decimal, `null` when nothing was attempted. */
export const pct = (made, att) => (att > 0 ? round1((made / att) * 100) : null);

export const emptyStatLine = () => Object.fromEntries(STAT_KEYS.map((key) => [key, 0]));

/** "23" → 23, "+6" → 6, "-9" → -9, anything else → 0 */
function int(value) {
  const n = parseInt(value, 10);
  return Number.isFinite(n) ? n : 0;
}

/** "7-13" → [7, 13] */
const madeAttempted = (value) => {
  const [made, att] = String(value ?? '').split('-');
  return [int(made), int(att)];
};

/* ───────────────────────── clock ───────────────────────── */

/** Seconds left on a game clock: "11:39" → 699, "42.8" → 42.8 (ESPN shows tenths in the final minute). */
export function clockToSeconds(clock) {
  const parts = String(clock ?? '').split(':');
  const seconds = parts.length > 1 ? int(parts[0]) * 60 + parseFloat(parts[1]) : parseFloat(parts[0]);
  return Number.isFinite(seconds) ? seconds : 0;
}

export const periodLength = (period) => (period <= REGULATION_PERIODS ? PERIOD_SECONDS : OVERTIME_SECONDS);

export const periodStart = (period) =>
  period <= REGULATION_PERIODS
    ? (Math.max(period, 1) - 1) * PERIOD_SECONDS
    : REGULATION_PERIODS * PERIOD_SECONDS + (period - REGULATION_PERIODS - 1) * OVERTIME_SECONDS;

/** Game seconds played when the clock of `period` (1-based, 5+ = overtime) shows `clock`. */
export function elapsedSeconds(period, clock) {
  if (!(period >= 1)) return 0;
  const length = periodLength(period);
  const left = Math.min(Math.max(clockToSeconds(clock), 0), length);
  return round1(periodStart(period) + length - left);
}

/* ───────────────────────── box score ───────────────────────── */

const BOX_KEYS = {
  minutes: 'min',
  points: 'pts',
  rebounds: 'reb',
  assists: 'ast',
  steals: 'stl',
  blocks: 'blk',
  turnovers: 'tov',
  offensiveRebounds: 'oreb',
  defensiveRebounds: 'dreb',
  fouls: 'pf',
  plusMinus: 'plusMinus',
};
const BOX_PAIR_KEYS = {
  'fieldGoalsMade-fieldGoalsAttempted': ['fgm', 'fga'],
  'threePointFieldGoalsMade-threePointFieldGoalsAttempted': ['tpm', 'tpa'],
  'freeThrowsMade-freeThrowsAttempted': ['ftm', 'fta'],
};

/**
 * One ESPN box-score row → numeric StatLine. Values are matched by key name, never by position
 * (ESPN reorders its columns from time to time).
 * @param {string[]} keys   e.g. ['minutes', 'points', 'fieldGoalsMade-fieldGoalsAttempted', …]
 * @param {string[]} stats  e.g. ['23', '17', '7-13', …]
 */
export function parseBoxLine(keys, stats) {
  const line = emptyStatLine();
  (keys || []).forEach((key, i) => {
    const value = stats?.[i];
    if (BOX_KEYS[key]) line[BOX_KEYS[key]] = int(value);
    else if (BOX_PAIR_KEYS[key]) [line[BOX_PAIR_KEYS[key][0]], line[BOX_PAIR_KEYS[key][1]]] = madeAttempted(value);
  });
  return line;
}

/** Hollinger game score, one decimal. */
export function gameScore(l) {
  return round1(
    l.pts + 0.4 * l.fgm - 0.7 * l.fga - 0.4 * (l.fta - l.ftm) + 0.7 * l.oreb + 0.3 * l.dreb + l.stl + 0.7 * l.ast + 0.7 * l.blk - 0.4 * l.pf - l.tov,
  );
}

/* ───────────────────────── dates & links ───────────────────────── */

const formatters = new Map();
function formatter(timeZone, options) {
  const key = timeZone + JSON.stringify(options);
  if (!formatters.has(key)) formatters.set(key, new Intl.DateTimeFormat('en-US', { timeZone, ...options }));
  return formatters.get(key);
}

/** Calendar date of an instant in a time zone as "YYYY-MM-DD" (the "local game date" is America/Toronto). */
export function localDateKey(iso, timeZone = 'America/Toronto') {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return '';
  const parts = Object.fromEntries(
    formatter(timeZone, { year: 'numeric', month: '2-digit', day: '2-digit' })
      .formatToParts(date)
      .map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}`;
}

/** YouTube search that finds the highlights of one game, e.g. "Raptors vs Bucks game highlights December 10, 2026". */
export function youtubeSearchUrl(teamShort, oppShort, iso) {
  const date = new Date(iso);
  const day = Number.isNaN(date.getTime()) ? '' : formatter('America/Toronto', { year: 'numeric', month: 'long', day: 'numeric' }).format(date);
  const query = `${teamShort} vs ${oppShort} game highlights ${day}`.trim();
  return `https://www.youtube.com/results?search_query=${encodeURIComponent(query)}`;
}

const toIso = (value) => new Date(value ?? Date.now()).toISOString().replace(/\.\d{3}Z$/, 'Z');

/* ───────────────────────── small helpers ───────────────────────── */

const cleanText = (text) =>
  String(text ?? '')
    .replace(/\s+/g, ' ')
    .replace(/ 's\b/g, "'s") // ESPN: "blocks Jordan Clarkson 's 8-foot …"
    .trim();

const unique = (list) => [...new Set(list.filter(Boolean))];

const scoreOf = (competitor) => {
  const score = competitor?.score;
  return int(score && typeof score === 'object' ? (score.value ?? score.displayValue) : score);
};

const https = (url) => String(url || '').replace(/^http:\/\//, 'https://');

/** Leading sentence(s) of a text, at most `max` characters, cut at a word boundary. */
function excerpt(text, max = 280) {
  const clean = cleanText(text).replace(/^[—–-]+\s*/, ''); // AP recaps start with a dateline dash
  if (clean.length <= max) return clean;
  return `${clean.slice(0, clean.lastIndexOf(' ', max - 1)).replace(/[\s,;:]+$/, '')}…`;
}

/* ───────────────────────── teams ───────────────────────── */

/** TeamRef from the optional id → TeamRef map, else from what the summary itself says about the team. */
function teamRef(id, teams, ...sources) {
  const known = teams?.[id] ?? (typeof teams?.get === 'function' ? teams.get(id) : null);
  if (known) return known;
  const pick = (field) => sources.find((s) => s?.[field] != null && s[field] !== '')?.[field];
  const abbr = pick('abbreviation') || '';
  const name = pick('displayName') || '';
  return {
    id,
    abbr,
    name,
    short: pick('shortDisplayName') || pick('name') || name,
    location: pick('location') || '',
    logo: pick('logo') || sources.find((s) => s?.logos?.[0]?.href)?.logos[0].href || (abbr ? `https://a.espncdn.com/i/teamlogos/nba/500/${abbr.toLowerCase()}.png` : ''),
    color: pick('color') || '000000',
    altColor: pick('alternateColor') || 'ffffff',
  };
}

/**
 * Team totals from ESPN's team statistics (matched by name).
 *  - Before tip-off ESPN lists season averages under other names, so everything stays 0 / null.
 *  - `tov` is ESPN's totalTurnovers: the official team number, which includes team turnovers
 *    (shot-clock violations …) and can therefore exceed the sum of the players' turnovers.
 *  - ptsOffTov: ESPN's 'turnoverPoints' is labelled "Points Conceded Off Turnovers" and really is
 *    the points a team GAVE UP after its own turnovers. Checked against the play-by-play of 28
 *    games (points scored on the possession after an opponent turnover): total error 19 points
 *    for this reading against 377 for the opposite one. So the points a team SCORED off turnovers
 *    are the opponent's 'turnoverPoints'.
 */
function teamTotals(statistics, opponentStatistics, score) {
  const own = new Map((statistics || []).map((s) => [s.name, s.displayValue]));
  const other = new Map((opponentStatistics || []).map((s) => [s.name, s.displayValue]));
  const count = (map, name) => (map.has(name) ? int(map.get(name)) : null);
  const [fgm, fga] = madeAttempted(own.get('fieldGoalsMade-fieldGoalsAttempted'));
  const [tpm, tpa] = madeAttempted(own.get('threePointFieldGoalsMade-threePointFieldGoalsAttempted'));
  const [ftm, fta] = madeAttempted(own.get('freeThrowsMade-freeThrowsAttempted'));
  return {
    ...emptyStatLine(),
    pts: score,
    reb: count(own, 'totalRebounds') ?? 0,
    ast: count(own, 'assists') ?? 0,
    stl: count(own, 'steals') ?? 0,
    blk: count(own, 'blocks') ?? 0,
    tov: count(own, 'totalTurnovers') ?? count(own, 'turnovers') ?? 0,
    fgm,
    fga,
    tpm,
    tpa,
    ftm,
    fta,
    oreb: count(own, 'offensiveRebounds') ?? 0,
    dreb: count(own, 'defensiveRebounds') ?? 0,
    pf: count(own, 'fouls') ?? 0,
    fgPct: pct(fgm, fga),
    tpPct: pct(tpm, tpa),
    ftPct: pct(ftm, fta),
    fastBreakPts: count(own, 'fastBreakPoints'),
    paintPts: count(own, 'pointsInPaint'),
    ptsOffTov: count(other, 'turnoverPoints'),
    largestLead: count(own, 'largestLead'),
    techs: count(own, 'totalTechnicalFouls') ?? count(own, 'technicalFouls'),
    flagrants: count(own, 'flagrantFouls'),
  };
}

/** Box lines in ESPN's order: starters, bench, did-not-play. */
function boxLines(playersBlock, live) {
  const group = playersBlock?.statistics?.[0];
  return (group?.athletes || []).map((row) => {
    const athlete = row.athlete || {};
    const dnp = row.didNotPlay === true;
    const line = dnp ? emptyStatLine() : parseBoxLine(group.keys, row.stats);
    const onCourt = live && row.active === true;
    // ESPN also lists players who never left the bench (all zeros, no DNP flag while the game is on).
    const played = !dnp && (onCourt || STAT_KEYS.some((key) => line[key] !== 0));
    const pos = athlete.position?.abbreviation;
    return {
      id: String(athlete.id ?? ''),
      name: athlete.displayName || athlete.fullName || '',
      short: athlete.shortName || athlete.displayName || '',
      jersey: athlete.jersey ?? null,
      pos: pos && pos !== 'NA' ? pos : null,
      headshot: athlete.headshot?.href ?? null,
      starter: row.starter === true,
      played,
      dnpReason: dnp ? cleanText(row.reason) || null : null, // ESPN repeats a reason on everyone
      ejected: row.ejected === true,
      onCourt,
      ...line,
      gameScore: played ? gameScore(line) : 0,
    };
  });
}

function leadersOf(players) {
  const leader = (key) => {
    let best = null;
    for (const p of players) if (p.played && p[key] > 0 && (!best || p[key] > best[key])) best = p;
    return best && { id: best.id, name: best.name, value: best[key], headshot: best.headshot };
  };
  return { pts: leader('pts'), reb: leader('reb'), ast: leader('ast') };
}

/* ───────────────────────── play-by-play ───────────────────────── */

/**
 * One pass over ESPN's plays: compact plays, shots, score flow and win probability.
 * The running score is accumulated from scoreValue – the awayScore/homeScore snapshots on ESPN's
 * plays occasionally lag by a point or two and then jump on an unrelated play.
 */
function walkPlays(rawPlays, winProbability, sideOf, torIsHome) {
  const homeWin = new Map((winProbability || []).map((w) => [w.playId, w.homeWinPercentage]));
  const score = { tor: 0, opp: 0 };
  const plays = [];
  const shots = [];
  const points = [[0, 0, 0]];
  const winProb = [];
  let lastPeriod = 0;
  let lastElapsed = 0;

  for (const p of rawPlays || []) {
    const q = int(p.period?.number);
    const c = String(p.clock?.displayValue ?? '');
    const e = elapsedSeconds(q, c);
    const t = sideOf(p.team?.id);
    const scored = p.scoringPlay === true && t ? int(p.scoreValue) : 0;
    const type = cleanText(p.type?.text);
    const text = cleanText(p.text);
    lastPeriod = Math.max(lastPeriod, q);
    lastElapsed = Math.max(lastElapsed, e);

    if (scored) {
      score[t] += scored;
      points.push([e, score.tor, score.opp]);
    }
    plays.push({ q, c, e, t, text, s: [score.tor, score.opp], sc: p.scoringPlay === true ? 1 : 0, v: scored, type });

    const { x, y } = p.coordinate || {};
    const value = p.pointsAttempted;
    const made = p.scoringPlay === true;
    // A missed end-of-period heave is not charged to the shooter (NBA rule since 2025-26), so it is
    // not a shot here either: the shots of a player add up to his box-score attempts.
    const uncounted = !made && /\bheave\b/i.test(type);
    if (p.shootingPlay === true && (value === 2 || value === 3) && !uncounted && t && Number.isFinite(x) && Number.isFinite(y) && Math.abs(x) < NO_LOCATION) {
      const feet = /(\d+)-foot/.exec(text);
      // participants: shooter first; the second one assisted (on a make) or blocked the shot (on a miss)
      const assist = made && /assists\)/.test(text) ? p.participants?.[1]?.athlete?.id : null;
      shots.push({ t, p: String(p.participants?.[0]?.athlete?.id ?? ''), x, y, m: made ? 1 : 0, v: value, q, c, d: feet ? int(feet[1]) : null, a: assist ? String(assist) : null, type });
    }

    const home = homeWin.get(p.id);
    if (typeof home === 'number') {
      const torPct = round1((torIsHome ? home : 1 - home) * 100);
      if (winProb.length && winProb[winProb.length - 1][0] === e) winProb[winProb.length - 1][1] = torPct;
      else winProb.push([e, torPct]);
    }
  }
  return { plays, shots, points, winProb: winProb.length ? winProb : null, lastPeriod, lastElapsed };
}

/**
 * Lead changes, ties, largest leads, share of time in front and best unanswered runs.
 * @param {[number, number, number][]} points  [elapsed, tor, opp] after every scoring play, starting with [0, 0, 0]
 * @param {number} endTime  elapsed seconds up to which the last score has stood
 */
function flowSummary(points, endTime) {
  const largestLead = { tor: 0, opp: 0 };
  const led = { tor: 0, opp: 0 };
  const bestRun = { tor: 0, opp: 0 };
  let leadChanges = 0;
  let ties = 0;
  let lastLeader = null; // the side that led most recently; a tie in between does not reset it
  let run = { side: null, pts: 0 };

  points.forEach(([t, tor, opp], i) => {
    const leader = tor > opp ? 'tor' : opp > tor ? 'opp' : null;
    if (i > 0) {
      const gained = { tor: tor - points[i - 1][1], opp: opp - points[i - 1][2] };
      for (const side of ['tor', 'opp']) {
        if (gained[side] <= 0) continue;
        run = { side, pts: (run.side === side ? run.pts : 0) + gained[side] };
        bestRun[side] = Math.max(bestRun[side], run.pts);
      }
      if (!leader) ties += 1;
      else if (lastLeader && leader !== lastLeader) leadChanges += 1;
    }
    if (leader) {
      lastLeader = leader;
      largestLead[leader] = Math.max(largestLead[leader], Math.abs(tor - opp));
      const until = i + 1 < points.length ? points[i + 1][0] : endTime;
      led[leader] += Math.max(0, until - t);
    }
  });
  const share = (seconds) => (endTime > 0 ? round1((seconds / endTime) * 100) : 0);
  return { largestLead, leadChanges, ties, timeLedPct: { tor: share(led.tor), opp: share(led.opp) }, bestRun };
}

/* ───────────────────────── the summary ───────────────────────── */

/**
 * @param {object} summary  ESPN summary response (final, in progress or pre-game)
 * @param {object} [options]
 * @param {string} [options.teamId]  the side reported as `tor`
 * @param {Record<string, object>|Map<string, object>|null} [options.teams]  id → TeamRef, to use the site-wide team colours
 * @param {Date|string|number|null} [options.now]  timestamp for `scrapedAt` (default: now)
 * @returns GameDetail (see scripts/DATA_CONTRACT.md); `highlights` is always [] and `settled` false here
 */
export function normalizeSummary(summary, { teamId = '28', teams = null, now = null } = {}) {
  const s = summary || {};
  const header = s.header || {};
  const comp = header.competitions?.[0] || {};
  const competitors = comp.competitors || [];
  const torC = competitors.find((c) => String(c.id ?? c.team?.id) === String(teamId)) || competitors[0] || {};
  const oppC = competitors.find((c) => c !== torC) || {};
  const idOf = (c) => String(c.id ?? c.team?.id ?? '');
  const torId = idOf(torC);
  const oppId = idOf(oppC);
  const sideOf = (id) => (id == null ? null : String(id) === torId ? 'tor' : String(id) === oppId ? 'opp' : null);

  const id = String(header.id ?? comp.id ?? '');
  const date = comp.date || '';
  const type = comp.status?.type || {};
  const state = type.state === 'in' || type.state === 'post' ? type.state : 'pre';
  const live = state === 'in';
  const torIsHome = torC.homeAway === 'home';

  const boxTeams = s.boxscore?.teams || [];
  const boxPlayers = s.boxscore?.players || [];
  const boxTeam = (teamIdOf) => boxTeams.find((t) => String(t.team?.id) === teamIdOf);
  const sideTeam = (c, other) => {
    const cid = idOf(c);
    const score = scoreOf(c);
    return {
      team: teamRef(cid, teams, boxTeam(cid)?.team, c.team),
      homeAway: c.homeAway === 'home' ? 'home' : 'away',
      score,
      winner: c.winner === true,
      record: (c.record || []).find((r) => r.type === 'total')?.summary ?? null,
      linescores: (c.linescores || []).map((l) => int(l.displayValue ?? l.value)),
      totals: teamTotals(boxTeam(cid)?.statistics, boxTeam(idOf(other))?.statistics, score),
      players: boxLines(boxPlayers.find((p) => String(p.team?.id) === cid), live),
    };
  };
  const tor = sideTeam(torC, oppC);
  const opp = sideTeam(oppC, torC);

  const walked = walkPlays(s.plays, s.winprobability, sideOf, torIsHome);
  // A final summary carries no period/clock in its header: fall back to the play list and line score.
  const period = int(comp.status?.period) || walked.lastPeriod || (state === 'pre' ? 0 : tor.linescores.length);
  const clock = comp.status?.displayClock ?? (state === 'post' ? '0.0' : (walked.plays.at(-1)?.c ?? ''));
  const periodEnds = Array.from({ length: period }, (_, i) => periodStart(i + 1) + periodLength(i + 1));
  const points = walked.points;
  // The flow of a finished game must end on the official score even if ESPN's play list misses a basket.
  if (state === 'post' && (points.at(-1)[1] !== tor.score || points.at(-1)[2] !== opp.score)) {
    points.push([periodEnds.at(-1) ?? walked.lastElapsed, tor.score, opp.score]);
  }
  const endTime = state === 'post' ? (periodEnds.at(-1) ?? walked.lastElapsed) : Math.max(walked.lastElapsed, live ? elapsedSeconds(period, clock) : 0);

  const article = s.article?.type === 'Recap' && s.article.headline ? s.article : null;
  const line = (s.pickcenter || []).find((p) => typeof p?.details === 'string' && p.details);
  const link = (rel) => (header.links || []).find((l) => l.rel?.includes(rel) && l.rel.includes('desktop'))?.href;
  const venue = s.gameInfo?.venue || {};
  const attendance = int(s.gameInfo?.attendance);
  const series = (comp.series || []).find((x) => x.type === 'playoff') || s.seasonseries?.[0] || comp.series?.[0];

  return {
    schema: 1,
    id,
    date,
    seasonType: int(header.season?.type) || 2,
    note: cleanText(header.gameNote || comp.notes?.[0]?.headline) || null,
    neutral: comp.neutralSite === true,
    status: { state, detail: type.detail || type.shortDetail || type.description || '', completed: type.completed === true, period, clock: String(clock) },
    home: torIsHome ? 'tor' : 'opp',
    venue: { name: venue.fullName || '', city: venue.address?.city ?? null, state: venue.address?.state ?? null },
    attendance: attendance > 0 ? attendance : null,
    officials: (s.gameInfo?.officials || []).map((o) => o.displayName || o.fullName).filter(Boolean),
    broadcasts: unique((comp.broadcasts || s.broadcasts || []).map((b) => b.media?.shortName)),
    teams: { tor, opp },
    series: series?.summary || null,
    odds: line ? { details: line.details, overUnder: typeof line.overUnder === 'number' ? line.overUnder : null } : null,
    flow: { points, periodEnds, ...flowSummary(points, endTime) },
    winProb: walked.winProb,
    shots: walked.shots,
    plays: walked.plays,
    leaders: { tor: leadersOf(tor.players), opp: leadersOf(opp.players) },
    recap: article && {
      headline: cleanText(article.headline),
      description: excerpt(article.description),
      url: https(article.links?.web?.href) || `https://www.espn.com/nba/recap?gameId=${id}`,
      published: article.published || null,
    },
    highlights: [],
    links: {
      espn: link('summary') || `https://www.espn.com/nba/game/_/gameId/${id}`,
      boxscore: link('boxscore') || `https://www.espn.com/nba/boxscore/_/gameId/${id}`,
      youtubeSearch: youtubeSearchUrl(tor.team.short, opp.team.short, date),
    },
    scrapedAt: toIso(now),
    settled: false,
  };
}

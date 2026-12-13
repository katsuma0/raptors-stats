// View-model helpers shared by sections and overlays: stat column definitions, labels and small
// derivations from the contract shapes (scripts/DATA_CONTRACT.md). Pure functions, no DOM.

import { fmt, dates } from './util.js';

/* ───────────────────────── labels ───────────────────────── */

/** "vs MIL" / "@ MIL" */
export const vsLabel = (game) => `${game.home ? 'vs' : '@'} ${game.opp.abbr}`;
/** "vs Bucks" / "@ Bucks" */
export const vsLabelLong = (game) => `${game.home ? 'vs' : '@'} ${game.opp.short}`;
/** "W 130-119" (Raptors' score first), "" when not final */
export const resultLabel = (game) => (game.result ? `${game.result.win ? 'W' : 'L'} ${game.result.tor}-${game.result.opp}${otLabel(game.result.ot)}` : '');
export const otLabel = (ot) => (!ot ? '' : ot === 1 ? ' (OT)' : ` (${ot}OT)`);

export const SEASON_TYPE = { 1: 'Preseason', 2: 'Regular season', 3: 'Playoffs', 5: 'Play-In' };

/** Short status chip for a schedule game: "FINAL", "FINAL/OT", "7:30 PM", "TBD", "PPD", "LIVE" */
export function statusChip(game) {
  if (game.status.postponed) return 'PPD';
  if (game.status.state === 'post') return game.result?.ot ? `FINAL/${game.result.ot > 1 ? game.result.ot : ''}OT` : 'FINAL';
  if (game.status.state === 'in') return 'LIVE';
  return game.timeTBD ? 'TBD' : dates.time(game.date);
}

/** Playoff picture label for a conference seed. */
export function seedZone(seed) {
  if (seed == null) return { key: 'out', label: '' };
  if (seed <= 6) return { key: 'playoff', label: 'Playoff spot' };
  if (seed <= 10) return { key: 'playin', label: 'Play-In spot' };
  return { key: 'out', label: 'Outside the Play-In' };
}

/* ───────────────────────── stat columns ───────────────────────── */

const pctOf = (made, att) => (att ? (made / att) * 100 : null);

/**
 * Column definitions for stat tables. `value` drives sorting and "best in column" marking,
 * `text` is what is shown. `best: 'max' | 'min' | null`.
 */
export const COL = {
  min: { key: 'min', label: 'MIN', title: 'Minutes', value: (l) => l.min, text: (l) => fmt.int(l.min), best: null },
  pts: { key: 'pts', label: 'PTS', title: 'Points', value: (l) => l.pts, text: (l) => fmt.int(l.pts), best: 'max', strong: true },
  reb: { key: 'reb', label: 'REB', title: 'Rebounds', value: (l) => l.reb, text: (l) => fmt.int(l.reb), best: 'max' },
  ast: { key: 'ast', label: 'AST', title: 'Assists', value: (l) => l.ast, text: (l) => fmt.int(l.ast), best: 'max' },
  stl: { key: 'stl', label: 'STL', title: 'Steals', value: (l) => l.stl, text: (l) => fmt.int(l.stl), best: 'max' },
  blk: { key: 'blk', label: 'BLK', title: 'Blocks', value: (l) => l.blk, text: (l) => fmt.int(l.blk), best: 'max' },
  tov: { key: 'tov', label: 'TO', title: 'Turnovers', value: (l) => l.tov, text: (l) => fmt.int(l.tov), best: null },
  fg: { key: 'fg', label: 'FG', title: 'Field goals made-attempted', value: (l) => l.fgm + l.fga / 1000, text: (l) => fmt.ma(l.fgm, l.fga), best: null },
  tp: { key: 'tp', label: '3PT', title: 'Three-pointers made-attempted', value: (l) => l.tpm + l.tpa / 1000, text: (l) => fmt.ma(l.tpm, l.tpa), best: null },
  ft: { key: 'ft', label: 'FT', title: 'Free throws made-attempted', value: (l) => l.ftm + l.fta / 1000, text: (l) => fmt.ma(l.ftm, l.fta), best: null },
  fgPct: { key: 'fgPct', label: 'FG%', title: 'Field-goal percentage', value: (l) => pctOf(l.fgm, l.fga), text: (l) => fmt.n(pctOf(l.fgm, l.fga)), best: null },
  tpPct: { key: 'tpPct', label: '3P%', title: 'Three-point percentage', value: (l) => pctOf(l.tpm, l.tpa), text: (l) => fmt.n(pctOf(l.tpm, l.tpa)), best: null },
  ftPct: { key: 'ftPct', label: 'FT%', title: 'Free-throw percentage', value: (l) => pctOf(l.ftm, l.fta), text: (l) => fmt.n(pctOf(l.ftm, l.fta)), best: null },
  oreb: { key: 'oreb', label: 'OREB', title: 'Offensive rebounds', value: (l) => l.oreb, text: (l) => fmt.int(l.oreb), best: null },
  dreb: { key: 'dreb', label: 'DREB', title: 'Defensive rebounds', value: (l) => l.dreb, text: (l) => fmt.int(l.dreb), best: null },
  pf: { key: 'pf', label: 'PF', title: 'Personal fouls', value: (l) => l.pf, text: (l) => fmt.int(l.pf), best: null },
  plusMinus: { key: 'plusMinus', label: '+/−', title: 'Plus/minus: team point differential while on the floor', value: (l) => l.plusMinus, text: (l) => fmt.signed(l.plusMinus), best: 'max', signed: true },
  gameScore: { key: 'gameScore', label: 'GmSc', title: 'Game score: a one-number summary of the box-score line', value: (l) => l.gameScore, text: (l) => fmt.n(l.gameScore), best: 'max' },
};

/** Box score (one game): what a fan expects left to right. */
export const BOX_COLUMNS = [COL.min, COL.pts, COL.reb, COL.ast, COL.stl, COL.blk, COL.tov, COL.fg, COL.tp, COL.ft];
/** Player game log rows. */
export const LOG_COLUMNS = [COL.min, COL.pts, COL.reb, COL.ast, COL.stl, COL.blk, COL.tov, COL.fg, COL.tp, COL.ft];

const avgCol = (key, label, title, digits = 1, best = 'max') => ({
  key,
  label,
  title,
  value: (p) => p.stats?.avg?.[key] ?? null,
  text: (p) => fmt.n(p.stats?.avg?.[key], digits),
  best,
});
const pctCol = (key, label, title) => ({ key: `pct_${key}`, label, title, value: (p) => p.stats?.pct?.[key] ?? null, text: (p) => fmt.n(p.stats?.pct?.[key]), best: null });

/** Season averages table (one row per player; rows are Player objects). */
export const SEASON_COLUMNS = [
  { key: 'gp', label: 'GP', title: 'Games played', value: (p) => p.stats?.gp ?? 0, text: (p) => fmt.int(p.stats?.gp ?? 0), best: null },
  { key: 'gs', label: 'GS', title: 'Games started', value: (p) => p.stats?.gs ?? 0, text: (p) => fmt.int(p.stats?.gs ?? 0), best: null },
  avgCol('min', 'MIN', 'Minutes per game', 1, null),
  { ...avgCol('pts', 'PTS', 'Points per game'), strong: true },
  avgCol('reb', 'REB', 'Rebounds per game'),
  avgCol('ast', 'AST', 'Assists per game'),
  avgCol('stl', 'STL', 'Steals per game'),
  avgCol('blk', 'BLK', 'Blocks per game'),
  avgCol('tov', 'TO', 'Turnovers per game', 1, null),
  pctCol('fg', 'FG%', 'Field-goal percentage'),
  pctCol('tp', '3P%', 'Three-point percentage'),
  pctCol('ft', 'FT%', 'Free-throw percentage'),
  pctCol('ts', 'TS%', 'True shooting percentage (accounts for threes and free throws)'),
  { key: 'pm', label: '+/−', title: 'Plus/minus per game', value: (p) => p.stats?.avg?.plusMinus ?? null, text: (p) => fmt.signed(p.stats?.avg?.plusMinus, 1), best: 'max', signed: true },
];

/** Leader categories for the "who leads the team" views. value(p) per-game unless noted. */
export const LEADER_CATS = [
  { key: 'pts', label: 'Points', short: 'PPG', unit: 'per game', digits: 1 },
  { key: 'reb', label: 'Rebounds', short: 'RPG', unit: 'per game', digits: 1 },
  { key: 'ast', label: 'Assists', short: 'APG', unit: 'per game', digits: 1 },
  { key: 'stl', label: 'Steals', short: 'SPG', unit: 'per game', digits: 1 },
  { key: 'blk', label: 'Blocks', short: 'BPG', unit: 'per game', digits: 1 },
  { key: 'tpm', label: 'Threes', short: '3PM', unit: 'made per game', digits: 1 },
  { key: 'fgPct', label: 'Field goal %', short: 'FG%', unit: 'percent', digits: 1, pct: true },
  { key: 'tpPct', label: 'Three-point %', short: '3P%', unit: 'percent', digits: 1, pct: true },
];

/* ───────────────────────── game derivations ───────────────────────── */

/** Best performers of one side of a GameDetail, by game score. */
export function topPerformers(detail, side = 'tor', n = 3) {
  return detail.teams[side].players
    .filter((p) => p.played)
    .slice()
    .sort((a, b) => b.gameScore - a.gameScore || b.pts - a.pts)
    .slice(0, n);
}

/** Notable feats in a box line: ["Triple-double", "5 threes"] */
export function feats(line) {
  const out = [];
  const tens = ['pts', 'reb', 'ast', 'stl', 'blk'].filter((k) => line[k] >= 10).length;
  if (tens >= 3) out.push('Triple-double');
  else if (tens === 2) out.push('Double-double');
  if (line.pts >= 40) out.push(`${line.pts}-point game`);
  if (line.tpm >= 5) out.push(`${line.tpm} threes`);
  if (line.blk >= 4) out.push(`${line.blk} blocks`);
  if (line.stl >= 4) out.push(`${line.stl} steals`);
  if (line.fga >= 8 && line.fgm / line.fga >= 0.7) out.push(`${Math.round((line.fgm / line.fga) * 100)}% shooting`);
  return out;
}

/** Rows for the head-to-head team comparison chart. */
export function compareRows(detail) {
  const a = detail.teams.tor.totals;
  const b = detail.teams.opp.totals;
  const row = (label, key, opts = {}) => ({ label, tor: a[key], opp: b[key], ...opts });
  const pctRow = (label, key) => ({ label, tor: a[key], opp: b[key], display: [fmt.pct(a[key]), fmt.pct(b[key])] });
  return [
    pctRow('Field goal %', 'fgPct'),
    pctRow('Three-point %', 'tpPct'),
    pctRow('Free throw %', 'ftPct'),
    row('Rebounds', 'reb'),
    row('Assists', 'ast'),
    row('Steals', 'stl'),
    row('Blocks', 'blk'),
    row('Turnovers', 'tov', { lowerIsBetter: true }),
  ].filter((r) => r.tor != null && r.opp != null);
}

/** Shots of a GameDetail in the shape charts.court() expects. side: 'tor' | 'opp'; playerId optional. */
export function gameShots(detail, { side = 'tor', playerId = null } = {}) {
  const names = new Map(detail.teams[side].players.map((p) => [p.id, p.short || p.name]));
  return detail.shots
    .filter((sh) => sh.t === side && (!playerId || sh.p === playerId))
    .map((sh) => ({
      x: sh.x,
      y: sh.y,
      made: !!sh.m,
      value: sh.v,
      title: `${names.get(sh.p) || 'Shot'} · Q${sh.q} ${sh.c}`,
      note: [sh.type, sh.d != null ? `${sh.d} ft` : null].filter(Boolean).join(' · '),
    }));
}

/** Season shots of one player from shots.json in the shape charts.court() expects. */
export function seasonShots(shotsFile, playerId) {
  const rows = shotsFile?.players?.[playerId] || [];
  return rows.map(([x, y, made, value]) => ({ x, y, made: !!made, value }));
}

export const ZONES = [
  { key: 'ra', label: 'At the rim' },
  { key: 'paint', label: 'In the paint' },
  { key: 'mid', label: 'Mid-range' },
  { key: 'corner3', label: 'Corner three' },
  { key: 'above3', label: 'Above the break' },
];

/* ───────────────────────── calendar ───────────────────────── */

/**
 * Month grid in the visitor's time zone. Returns weeks of 7 cells:
 * { date: Date, inMonth: bool, today: bool, games: ScheduleGame[] }
 */
export function monthGrid(year, month, games, now = new Date()) {
  const byDay = new Map();
  for (const g of games) {
    const key = dates.key(g.date);
    if (!byDay.has(key)) byDay.set(key, []);
    byDay.get(key).push(g);
  }
  const first = new Date(year, month, 1);
  const start = new Date(year, month, 1 - first.getDay());
  const weeks = [];
  const cursor = new Date(start);
  for (let w = 0; w < 6; w++) {
    const week = [];
    for (let d = 0; d < 7; d++) {
      const date = new Date(cursor);
      week.push({ date, inMonth: date.getMonth() === month, today: dates.sameDay(date, now), games: byDay.get(dates.key(date)) || [] });
      cursor.setDate(cursor.getDate() + 1);
    }
    if (w >= 4 && week.every((c) => !c.inMonth)) break;
    weeks.push(week);
  }
  return weeks;
}

/** Months (year, month) that contain at least one game, in order. */
export function scheduleMonths(games) {
  const seen = new Map();
  for (const g of games) {
    const d = new Date(g.date);
    const key = `${d.getFullYear()}-${d.getMonth()}`;
    if (!seen.has(key)) seen.set(key, { year: d.getFullYear(), month: d.getMonth(), key, label: dates.monthYear(d), short: dates.monthShort(d), count: 0 });
    seen.get(key).count += 1;
  }
  return [...seen.values()];
}

/* ───────────────────────── players ───────────────────────── */

/** "F · #4 · 6' 8\" · 237 lbs" */
export function bioLine(p) {
  return [p.posName || p.pos, p.jersey ? `#${p.jersey}` : null, p.bio?.height, p.bio?.weight].filter(Boolean).join(' · ');
}

export function experienceLabel(p) {
  const y = p.bio?.experience;
  if (y == null) return null;
  return y === 0 ? 'Rookie' : `${fmt.ordinal(y + 1)} season`;
}

/** Last n games actually played from a season log. */
export const lastPlayed = (stats, n = 5) => (stats?.log || []).filter((l) => l.played).slice(-n);

/** "27 PTS, 6 REB, 11 AST on 12-25 FG" */
export function lineSentence(l) {
  return `${l.pts} PTS, ${l.reb} REB, ${l.ast} AST on ${l.fgm}-${l.fga} FG`;
}

/* ───────────────────────── clips ───────────────────────── */

/** Length of one part of a highlight video in the clip feed, in seconds. */
export const CLIP_PART = 30;

/** Split a video of `duration` seconds into parts of about CLIP_PART seconds; a tail shorter than 12 s joins the part before it. */
export function splitParts(duration) {
  const d = Math.max(0, Math.floor(duration));
  if (!d) return [{ start: 0, end: null }];
  const parts = [];
  for (let start = 0; start < d; start += CLIP_PART) parts.push({ start, end: Math.min(d, start + CLIP_PART) });
  if (parts.length > 1 && parts.at(-1).end - parts.at(-1).start < 12) {
    const tail = parts.pop();
    parts.at(-1).end = tail.end;
  }
  return parts;
}

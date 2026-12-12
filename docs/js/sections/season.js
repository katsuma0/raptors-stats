// Season pulse: the numbers behind the record — every game's margin, where the wins come from,
// quarter by quarter, the four factors, and the best nights so far.

import { h, clear, fmt, dates } from '../util.js';
import { icon } from '../icons.js';
import { motion } from '../motion.js';
import { openGame } from '../router.js';
import { sectionHead, statTile, emptyState } from '../ui.js';
import { columns, meters, versus, quarterBars } from '../charts.js';

const rankSub = (r) => (r?.rank ? `${fmt.ordinal(r.rank)} of ${r.of} in the NBA` : null);
const wl = (r) => `${r.w}–${r.l}`;

function textTile(label, text, sub, tone) {
  return h('div.tile', { class: tone ? `tile--${tone}` : null }, h('p.tile__label', label), h('p.tile__value', text), sub ? h('p.tile__sub', sub) : null);
}

function panel(title, note, body, { cls = '', lit = false, seen = true } = {}) {
  return h(
    `section.panel.season__panel${cls ? `.${cls}` : ''}${lit ? '.panel--lit' : ''}`,
    { 'data-reveal': 'up', 'data-in': seen ? '' : null },
    h('header.panel__head', h('h3.panel__title', title), note ? h('span.panel__note', note) : null),
    h('div.panel__body', body),
  );
}

/* ───────────── headline tiles ───────────── */
function kpis(db) {
  const rec = db.meta.record || {};
  const t = db.team;
  const ranks = t.leagueRanks || {};
  const streak = t.streaks?.current || rec.streak || '';
  const tiles = [
    textTile('Record', `${rec.wins ?? 0}–${rec.losses ?? 0}`, rec.seed ? `${fmt.ordinal(rec.seed)} in the East` : rec.standingSummary, 'hot'),
    statTile({ label: 'Win %', value: rec.pct, decimals: 3, strip: true, sub: rankSub(ranks.pct) }),
    statTile({ label: 'Points for', value: t.avg?.pts, sub: rankSub(ranks.ppg) }),
    statTile({ label: 'Points against', value: t.opp?.pts, sub: rankSub(ranks.oppg) }),
    statTile({ label: 'Net rating', value: t.adv?.netRtg, signed: true, sub: t.adv ? `Off ${fmt.n(t.adv.ortg)} · Def ${fmt.n(t.adv.drtg)}` : null }),
    textTile('Streak', streak || '—', t.streaks ? `Longest W${t.streaks.longestWin} · L${t.streaks.longestLoss}` : null, streak.startsWith('W') ? 'hot' : 'dim'),
    textTile('Last ten', (rec.l10 || '—').replace('-', '–'), rec.gb && rec.gb !== '-' ? `${rec.gb} games back` : 'Top of the East'),
    statTile({ label: 'Pace', value: t.adv?.pace, sub: 'Possessions a game' }),
  ];
  const el = h('div.tiles.season__kpis', { 'data-reveal-group': '', 'data-stagger': '0.05' });
  for (const tile of tiles) {
    tile.dataset.reveal = 'up';
    el.append(tile);
  }
  return el;
}

/* ───────────── margin, game by game ───────────── */
function river(db) {
  const form = db.team.form || [];
  if (!form.length) return null;
  const best = form.reduce((a, b) => (b.margin > a.margin ? b : a));
  const worst = form.reduce((a, b) => (b.margin < a.margin ? b : a));
  const items = form.map((g) => ({
    value: g.margin,
    tone: g.win ? 'tor' : 'muted',
    date: g.date,
    title: `${g.win ? 'Win' : 'Loss'} ${g.tor}–${g.opp_pts} ${g.home ? 'vs' : '@'} ${g.opp}`,
    rows: [{ label: 'Margin', value: fmt.signed(g.margin) }],
    note: `${dates.full(g.date)} · open the box score`,
    mark: g === best || g === worst ? fmt.signed(g.margin) : null,
    onClick: () => openGame(g.gameId),
  }));
  const wins = form.filter((g) => g.win).length;
  const chart = columns(items, { height: 260, diverging: true, label: 'Winning margin in every game this season. Bars above the line are wins.' });
  const legend = h(
    'p.viz-legend.season__legend',
    h('span', h('i.viz-key.viz-key--tor'), `Win · ${wins}`),
    h('span', h('i.viz-key.viz-key--muted'), `Loss · ${form.length - wins}`),
    h('span.season__hint', icon('info', { size: 13 }), 'Tap a bar for that game'),
  );
  return panel('Every game · final margin', `${form.length} games`, [chart, legend], { cls: 'season__river', lit: true });
}

/* ───────────── splits ───────────── */
function splits(db) {
  const sp = db.team.splits || {};
  const defs = [
    ['home', 'At home', 'Scotiabank Arena'],
    ['road', 'On the road', null],
    ['east', 'vs East', null],
    ['west', 'vs West', null],
    ['cup', 'NBA Cup', 'Group play & knockouts'],
    ['close', 'Close games', 'Decided by 5 or fewer'],
    ['blowout', 'Blowouts', 'Decided by 15 or more'],
    ['overtime', 'Overtime', null],
  ];
  const rows = defs
    .filter(([key]) => sp[key] && sp[key].w + sp[key].l > 0)
    .map(([key, label, sub]) => {
      const r = sp[key];
      return { label, sub, value: r.w / (r.w + r.l), display: wl(r), tone: r.w >= r.l ? 'tor' : 'muted' };
    });
  if (!rows.length) return null;
  const chart = meters(rows, { max: 1, label: 'Win–loss record by situation; bar shows share of games won' });
  chart.classList.add('viz-meters--plain');
  return panel('Where the wins come from', 'Record · share won', chart, { cls: 'season__splits' });
}

/* ───────────── quarters ───────────── */
function quarters(db) {
  const q = db.team.quarters;
  if (!q?.tor?.length) return null;
  const diffs = q.tor.map((v, i) => v - (q.opp[i] ?? 0));
  const bestQ = diffs.indexOf(Math.max(...diffs));
  const worstQ = diffs.indexOf(Math.min(...diffs));
  const name = (i) => ['first', 'second', 'third', 'fourth'][i] || `OT`;
  const note = h(
    'p.season__read.t-body',
    'Best in the ',
    h('b', `${name(bestQ)} quarter`),
    ` (${fmt.signed(diffs[bestQ], 1)} a night)`,
    worstQ !== bestQ ? [', toughest in the ', h('b', name(worstQ)), ` (${fmt.signed(diffs[worstQ], 1)}).`] : '.',
  );
  return panel('Points by quarter', 'Average per game', [quarterBars(q.tor, q.opp, { torLabel: 'Raptors', oppLabel: 'Opponents', height: 210 }), note], { cls: 'season__quarters' });
}

/* ───────────── four factors + per-game comparison ───────────── */
function factors(db) {
  const a = db.team.adv;
  if (!a) return null;
  const pct = (v) => `${fmt.n(v, 1)}%`;
  const rows = [
    { label: 'Shooting · eFG%', tor: a.efg, opp: a.oppEfg, display: [pct(a.efg), pct(a.oppEfg)] },
    { label: 'Turnovers · TOV%', tor: a.tovPct, opp: a.oppTovPct, display: [pct(a.tovPct), pct(a.oppTovPct)], lowerIsBetter: true },
    { label: 'Off. rebounds · ORB%', tor: a.orbPct, opp: 100 - a.drbPct, display: [pct(a.orbPct), pct(100 - a.drbPct)] },
    { label: 'Free throws · FT rate', tor: a.ftRate, opp: a.oppFtRate, display: [pct(a.ftRate), pct(a.oppFtRate)] },
  ];
  const chart = versus(rows, { torLabel: 'Raptors', oppLabel: 'Opponents', label: 'The four factors: Raptors versus their opponents' });
  const won = rows.filter((r) => (r.lowerIsBetter ? r.tor < r.opp : r.tor > r.opp)).length;
  return panel('The four factors', `Winning ${won} of 4`, chart, { cls: 'season__factors' });
}

function tape(db) {
  const t = db.team.avg;
  const o = db.team.opp;
  if (!t || !o) return null;
  const one = (v) => fmt.n(v, 1);
  const pct = (v) => `${fmt.n(v, 1)}%`;
  const row = (label, key, opts = {}) => ({ label, tor: t[key], opp: o[key], display: opts.pct ? [pct(t[key]), pct(o[key])] : [one(t[key]), one(o[key])], lowerIsBetter: opts.low });
  const rows = [
    row('Points', 'pts'),
    row('Field goal %', 'fgPct', { pct: true }),
    row('Three-point %', 'tpPct', { pct: true }),
    row('Threes made', 'tpm'),
    row('Rebounds', 'reb'),
    row('Assists', 'ast'),
    row('Steals', 'stl'),
    row('Blocks', 'blk'),
    row('Turnovers', 'tov', { low: true }),
    row('Points in the paint', 'paintPts'),
    row('Fast-break points', 'fastBreakPts'),
    row('Points off turnovers', 'ptsOffTov'),
  ].filter((r) => r.tor != null && r.opp != null);
  const chart = versus(rows, { torLabel: 'Raptors', oppLabel: 'Opponents', label: 'Per-game averages: Raptors versus their opponents' });
  return panel('Raptors vs the other bench', 'Per game', chart, { cls: 'season__tape' });
}

/* ───────────── month by month ───────────── */
function months(db) {
  const list = db.team.splits?.byMonth || [];
  if (!list.length) return null;
  const body = h(
    'div.season__months',
    { role: 'table', 'aria-label': 'Record by month' },
    h('div.season__month.season__month--head', { role: 'row' }, ...['Month', 'W–L', 'For', 'Against', 'Diff'].map((t) => h('span', { role: 'columnheader' }, t))),
    ...list.map((m) => {
      const diff = m.ppg - m.oppg;
      return h(
        'div.season__month',
        { role: 'row' },
        h('span.season__month-name', { role: 'cell' }, m.label),
        h('b', { role: 'cell' }, wl(m)),
        h('span', { role: 'cell' }, fmt.n(m.ppg, 1)),
        h('span', { role: 'cell' }, fmt.n(m.oppg, 1)),
        h('span', { role: 'cell', class: diff >= 0 ? 'is-up' : 'is-down' }, fmt.signed(diff, 1)),
      );
    }),
  );
  return panel('Month by month', 'Points per game', body, { cls: 'season__monthly', seen: false });
}

/* ───────────── bests ───────────── */
function bests(db) {
  const r = db.team.records;
  if (!r) return null;
  const card = (label, rec, big, unit, extra) => {
    if (!rec) return null;
    const game = db.gamesById.get(rec.gameId);
    const btn = h(
      'button.best',
      { type: 'button', 'data-reveal': 'up', 'aria-label': `${label}: ${big} ${unit}, ${rec.label}, ${dates.full(rec.date)}. Open the game.` },
      h('span.best__label.t-label', label),
      h('span.best__value.t-num', big, h('small.t-mono', unit)),
      extra ? h('span.best__who', extra) : null,
      h('span.best__game.t-mono', rec.label, h('i', ' · '), dates.monthDay(rec.date)),
      h('span.best__go', icon('arrow-up-right', { size: 18 })),
    );
    btn.addEventListener('click', () => (game ? openGame(rec.gameId, btn) : null));
    return btn;
  };
  const p = r.bestPlayerGame;
  const cards = [
    p ? card('Game of the season', p, p.line.split(',')[0].replace(/[^0-9]/g, ''), 'points', h('span', h('b', p.name), ` · ${p.line.split(',').slice(1).join(',').trim()}`)) : null,
    card('Biggest win', r.biggestWin, fmt.signed(r.biggestWin?.value ?? 0), 'margin'),
    card('Most points', r.mostPoints, String(r.mostPoints?.value ?? ''), 'scored'),
    card('Stingiest night', r.fewestAllowed, String(r.fewestAllowed?.value ?? ''), 'allowed'),
    card('Roughest night', r.worstLoss, fmt.signed(r.worstLoss?.value ?? 0), 'margin'),
  ].filter(Boolean);
  if (!cards.length) return null;
  if (p) cards[0].classList.add('best--star');
  return h('div.season__bests', { 'data-reveal-group': '', 'data-stagger': '0.06' }, ...cards);
}

export function createSeason() {
  const body = h('div.season');
  const head = h('div');
  const el = h('section.section.section--season#season', { 'aria-labelledby': 'season-title' }, h('div.wrap', head, body));

  return {
    id: 'season',
    el,
    update(db) {
      const c = db.meta.counts || {};
      clear(head).append(
        sectionHead({
          id: 'season',
          index: '04',
          kicker: `${db.meta.season?.display || ''} regular season · ${c.played ?? db.counted.length} of ${c.total ?? 82} played`,
          title: ['Season ', h('em', 'pulse')],
          lede: 'The record, and the reasons for it. Regular-season games only.',
        }),
      );
      clear(body);
      if (!db.team?.gp) {
        body.append(emptyState('The season has not tipped off', 'Numbers land here after the first regular-season game.'));
      } else {
        const two = (a, b, cls) => (a || b ? h(`div.season__row${cls ? `.${cls}` : ''}`, a, b) : null);
        const nodes = [kpis(db), river(db), two(splits(db), quarters(db), 'season__row--a'), two(h('div.season__stack', factors(db), months(db)), tape(db), 'season__row--b'), h('p.rule.t-label.season__rule', { 'data-reveal': 'up' }, h('b', 'Season bests'), h('span', 'Tap for the box score')), bests(db)];
        body.append(...nodes.filter(Boolean));
      }
      motion.scan(el);
    },
  };
}

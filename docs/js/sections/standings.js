// Standings: both conferences in seed order, with the playoff and Play-In cut lines and a
// short read on where the Raptors sit.

import { h, clear, fmt, dates, TEAM_ID } from '../util.js';
import { motion } from '../motion.js';
import { sectionHead, segmented, teamMark, statTile } from '../ui.js';
import { statTable } from '../table.js';
import { seedZone } from '../model.js';

const recPct = (text) => {
  const [w, l] = String(text || '').split('-').map(Number);
  return Number.isFinite(w) && Number.isFinite(l) && w + l > 0 ? w / (w + l) + w / 10000 : null;
};
const recText = (text) => (text ? String(text).replace('-', '–') : '—');
const streakValue = (text) => {
  const m = /^([WL])(\d+)$/.exec(text || '');
  return m ? (m[1] === 'W' ? 1 : -1) * Number(m[2]) : null;
};
const gamesBehind = (a, b) => (b.w - a.w + (a.l - b.l)) / 2; // how far a trails b

const COLUMNS = [
  { key: 'w', label: 'W', title: 'Wins', value: (r) => r.w, text: (r) => String(r.w), strong: true },
  { key: 'l', label: 'L', title: 'Losses', value: (r) => r.l, text: (r) => String(r.l) },
  { key: 'pct', label: 'PCT', title: 'Winning percentage', value: (r) => r.pct, text: (r) => fmt.winPct(r.pct) },
  { key: 'gb', label: 'GB', title: 'Games behind the conference leader', value: (r) => (r.gb === '-' ? 0 : Number(r.gb)), text: (r) => (r.gb === '-' ? '—' : String(r.gb)) },
  { key: 'home', label: 'HOME', title: 'Home record', value: (r) => recPct(r.home), text: (r) => recText(r.home) },
  { key: 'road', label: 'ROAD', title: 'Road record', value: (r) => recPct(r.road), text: (r) => recText(r.road) },
  { key: 'conf', label: 'CONF', title: 'Record against the same conference', value: (r) => recPct(r.conf), text: (r) => recText(r.conf) },
  { key: 'div', label: 'DIV', title: 'Record against the same division', value: (r) => recPct(r.div), text: (r) => recText(r.div) },
  { key: 'ppg', label: 'PPG', title: 'Points per game', value: (r) => r.ppg, text: (r) => fmt.n(r.ppg, 1) },
  { key: 'oppg', label: 'OPP', title: 'Opponent points per game', value: (r) => r.oppg, text: (r) => fmt.n(r.oppg, 1) },
  { key: 'diff', label: 'DIFF', title: 'Average point differential', value: (r) => r.diff, text: (r) => fmt.signed(r.diff, 1), signed: true },
  { key: 'streak', label: 'STRK', title: 'Current streak', value: (r) => streakValue(r.streak), text: (r) => r.streak || '—' },
  { key: 'l10', label: 'L10', title: 'Record in the last ten games', value: (r) => recPct(r.l10), text: (r) => recText(r.l10) },
];

export function createStandings() {
  const head = h('div');
  const snap = h('div');
  const bar = h('div.standings__bar', { 'data-reveal': 'up' });
  const host = h('div.standings__table', { 'data-reveal': 'up' });
  const el = h('section.section.section--standings#standings', { 'aria-labelledby': 'standings-title' }, h('div.wrap', head, h('div.standings', snap, bar, host)));

  let data = null;
  let conf = 'east';

  const teamsOf = (id) => data.standings?.conferences?.find((c) => c.id === id)?.teams || [];

  function drawTable() {
    const rows = teamsOf(conf);
    const name = data.standings?.conferences?.find((c) => c.id === conf)?.name || (conf === 'east' ? 'Eastern Conference' : 'Western Conference');
    const table = statTable({
      caption: `${name} standings`,
      lead: {
        label: 'Team',
        render: (r) => h('span.st-team', h('span.seed', { 'aria-label': `Seed ${r.seed}` }, String(r.seed)), teamMark(r, { size: 28 }), h('span.st-team__name', r.name), h('span.st-team__abbr', r.abbr)),
      },
      columns: COLUMNS,
      rows,
      rowKey: (r) => r.id,
      rowClass: (r) => [r.id === TEAM_ID ? 'is-tor' : null, r.seed === 6 ? 'cut-playoff' : null, r.seed === 10 ? 'cut-playin' : null].filter(Boolean).join(' '),
      markBest: false,
    });
    clear(host).append(table.el);
  }

  function drawSnap() {
    clear(snap);
    const east = teamsOf(data.standings?.raptors?.conference || 'east');
    const me = east.find((t) => t.id === TEAM_ID);
    if (!me) return;
    const zone = seedZone(me.seed);
    const bySeed = (n) => east.find((t) => t.seed === n);
    const first = bySeed(1);
    const sixth = bySeed(6);
    const tenth = bySeed(10);
    const eleventh = bySeed(11);
    const tiles = [statTile({ label: 'Seed', value: me.seed, decimals: 0, sub: zone.label, tone: 'hot' })];
    if (first && first !== me) tiles.push(statTile({ label: 'Behind first', value: gamesBehind(me, first), decimals: 1, sub: `${first.abbr} lead the East` }));
    if (me.seed > 6 && sixth) tiles.push(statTile({ label: 'Behind a playoff spot', value: gamesBehind(me, sixth), decimals: 1, sub: `${sixth.abbr} hold sixth` }));
    else if (me.seed <= 6 && bySeed(7)) tiles.push(statTile({ label: 'Playoff cushion', value: gamesBehind(bySeed(7), me), decimals: 1, sub: `Over ${bySeed(7).abbr} in seventh` }));
    if (me.seed <= 10 && eleventh) tiles.push(statTile({ label: 'Play-In cushion', value: gamesBehind(eleventh, me), decimals: 1, sub: `Over ${eleventh.abbr} in eleventh` }));
    else if (me.seed > 10 && tenth) tiles.push(statTile({ label: 'Behind the Play-In', value: gamesBehind(me, tenth), decimals: 1, sub: `${tenth.abbr} hold tenth` }));
    const grid = h('div.tiles.standings__snap', { 'data-reveal-group': '', 'data-stagger': '0.05' });
    for (const tile of tiles) {
      tile.dataset.reveal = 'up';
      grid.append(tile);
    }
    snap.append(grid);
  }

  return {
    id: 'standings',
    el,
    update(db) {
      data = db;
      const mine = db.standings?.raptors?.conference || 'east';
      if (!teamsOf(conf).length) conf = mine;
      const me = teamsOf(mine).find((t) => t.id === TEAM_ID);
      clear(head).append(
        sectionHead({
          id: 'standings',
          index: '06',
          kicker: me ? `${fmt.ordinal(me.seed)} in the East · ${me.w}–${me.l}` : 'NBA standings',
          title: ['The ', h('em', 'standings')],
          lede: 'Top six go straight to the playoffs. Seven to ten play in.',
        }),
      );
      const seg = segmented({
        label: 'Conference',
        value: conf,
        options: [
          { value: 'east', label: 'East' },
          { value: 'west', label: 'West' },
        ],
        onChange: (v) => {
          conf = v;
          drawTable();
        },
      });
      clear(bar).append(
        seg.el,
        h('p.standings__key.t-mono', h('span', h('i'), 'Playoff line'), h('span', h('i.is-playin'), 'Play-In line'), db.standings?.generatedAt ? h('span', `Updated ${dates.ago(db.standings.generatedAt)}`) : null),
      );
      drawSnap();
      drawTable();
      motion.scan(el);
    },
  };
}

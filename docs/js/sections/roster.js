// The roster: a card for every player (photo, number, averages) and a sortable season table.

import { h, clear, headshot, img, fmt, store } from '../util.js';
import { icon } from '../icons.js';
import { motion } from '../motion.js';
import { openPlayer } from '../router.js';
import { sectionHead, segmented, playerChip } from '../ui.js';
import { statTable } from '../table.js';
import { SEASON_COLUMNS, experienceLabel, lastPlayed } from '../model.js';

const POS = [
  { value: 'all', label: 'Everyone', test: () => true },
  { value: 'G', label: 'Guards', test: (p) => /G/.test(p.pos) },
  { value: 'F', label: 'Forwards', test: (p) => /F/.test(p.pos) },
  { value: 'C', label: 'Centres', test: (p) => /C/.test(p.pos) },
];

const stat = (value, label, hot = false) => h('span', { class: hot ? 'is-hot' : null }, h('b', fmt.n(value)), label);

/** Player card. size 'lg' for the starting five, 'sm' for the bench. */
export function playerCard(p, { size = 'lg' } = {}) {
  const st = p.stats;
  const out = !!p.injury && /out/i.test(p.injury.status);
  const last = lastPlayed(st, 1)[0];
  const el = h(
    'a.pc',
    {
      href: `#/player/${p.id}`,
      class: [`pc--${size}`, p.bio?.canadian ? 'is-can' : null, p.injury ? 'is-hurt' : null, out ? 'is-out' : null, (p.last || '').length > 10 ? 'is-long' : null],
      'data-tilt': '5',
      'aria-label': `${p.name}, ${p.posName || p.pos}${p.jersey ? `, number ${p.jersey}` : ''}. ${st ? `${fmt.n(st.avg.pts)} points, ${fmt.n(st.avg.reb)} rebounds and ${fmt.n(st.avg.ast)} assists per game.` : 'No games played yet.'}${p.injury ? ` ${p.injury.status}.` : ''} Open the player page.`,
    },
    h(
      'span.pc__photo',
      p.jersey ? h('span.pc__no', { 'aria-hidden': 'true' }, p.jersey) : null,
      img(headshot(p.id, 350), '', { class: 'pc__img', width: 350, height: 254 }),
      h('span.pc__pos', h('b', p.pos), p.bio?.canadian ? h('span.pc__flag.t-mono', icon('leaf', { size: 15 }), 'CAN') : null),
      p.injury ? h('span.pc__tape', h('b', p.injury.status)) : null,
    ),
    h('span.pc__plate', h('span.pc__first', p.first), h('span.pc__last', p.last), h('span.pc__meta.t-mono', [p.bio?.height, p.bio?.weight, experienceLabel(p)].filter(Boolean).join(' · '))),
    h('span.pc__line.t-mono', st ? [stat(st.avg.pts, 'PTS', true), stat(st.avg.reb, 'REB'), stat(st.avg.ast, 'AST')] : h('span', 'No games yet'), last ? h('span.pc__when', `Last ${last.pts} pts`) : null),
    h('span.pc__glare', { 'aria-hidden': 'true' }),
  );
  el.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    openPlayer(p.id, el);
  });
  return el;
}

/** The five most frequent starters, ordered guard → forward → centre. */
function startingFive(roster) {
  const rank = (p) => (/^G/.test(p.pos) ? 0 : /^F/.test(p.pos) ? 1 : /^C/.test(p.pos) ? 2 : 1);
  return roster
    .filter((p) => p.stats?.gs)
    .sort((a, b) => b.stats.gs - a.stats.gs || b.stats.avg.min - a.stats.avg.min)
    .slice(0, 5)
    .sort((a, b) => rank(a) - rank(b) || b.stats.avg.pts - a.stats.avg.pts);
}

export function createRoster() {
  const head = h('div');
  const body = h('div.roster__body');
  const el = h('section.section.section--roster#roster', { 'aria-labelledby': 'roster-title' }, h('div.wrap', head, body));

  let data = null;
  let view = store.get('roster-view', 'cards');
  let pos = 'all';
  let posSeg = null;

  function cardsView() {
    const roster = data.roster;
    const frag = h('div.roster__cards');
    const byMinutes = (a, b) => (b.stats?.avg.min ?? -1) - (a.stats?.avg.min ?? -1);
    if (pos === 'all') {
      const five = startingFive(roster);
      const rest = roster.filter((p) => !five.includes(p)).sort(byMinutes);
      if (five.length === 5) {
        frag.append(h('p.rule.t-label', h('b', 'Starting five'), h('span', 'most starts this season')), h('div.roster__grid.roster__grid--five', five.map((p) => playerCard(p, { size: 'lg' }))));
        frag.append(h('p.rule.t-label', h('b', 'Bench & reserves'), h('span', `${rest.length} players`)), h('div.roster__grid.roster__grid--six', rest.map((p) => playerCard(p, { size: 'sm' }))));
      } else {
        frag.append(h('div.roster__grid.roster__grid--six', roster.slice().sort(byMinutes).map((p) => playerCard(p, { size: 'sm' }))));
      }
    } else {
      const test = POS.find((x) => x.value === pos).test;
      const list = roster.filter(test).sort(byMinutes);
      frag.append(h('div.roster__grid.roster__grid--five', list.map((p) => playerCard(p, { size: 'lg' }))));
    }
    return frag;
  }

  function tableView() {
    const test = POS.find((x) => x.value === pos).test;
    const rows = data.players.filter((p) => (p.onRoster || p.stats) && test(p));
    const table = statTable({
      caption: 'Season averages for every Raptor',
      lead: { label: 'Player', render: (p) => playerChip(p, { size: 36, sub: [p.pos, p.jersey ? `#${p.jersey}` : null, p.onRoster ? null : 'no longer on the roster'].filter(Boolean).join(' · ') }) },
      columns: SEASON_COLUMNS,
      rows,
      rowKey: (p) => p.id,
      rowClass: (p) => (p.onRoster ? null : 'is-former'),
      onRow: (p, tr) => openPlayer(p.id, tr),
      inactive: (p) => !p.stats,
      note: () => 'No games played yet',
      sort: { key: 'pts', dir: 'desc' },
    });
    return h('div.roster__table', table.el, h('p.table-hint.t-mono', 'Per-game averages · tap a column to sort · tap a player for the full page'));
  }

  function draw({ animate = false } = {}) {
    clear(body).append(view === 'cards' ? cardsView() : tableView());
    motion.scan(body);
    if (animate) motion.enter(body.querySelectorAll('.pc, .rule, .roster__table'), { stagger: 0.03 });
    motion.refresh();
  }

  return {
    id: 'roster',
    el,
    update(db) {
      data = db;
      const roster = db.roster;
      const canadians = roster.filter((p) => p.bio?.canadian).length;
      const hurt = roster.filter((p) => p.injury).length;
      const count = (o) => (o.value === 'all' ? roster.length : roster.filter(o.test).length);
      posSeg = segmented({ label: 'Position', size: 'sm', value: pos, options: POS.map((o) => ({ value: o.value, label: o.label, count: count(o) })), onChange: (v) => ((pos = v), draw({ animate: true })) });
      const viewSeg = segmented({
        label: 'View',
        size: 'sm',
        iconOnly: true,
        value: view,
        options: [
          { value: 'cards', label: 'Player cards', icon: 'grid' },
          { value: 'table', label: 'Stats table', icon: 'table' },
        ],
        onChange: (v) => (store.set('roster-view', (view = v)), draw({ animate: true })),
      });
      clear(head).append(
        sectionHead({
          id: 'roster',
          index: '02',
          kicker: [`${roster.length} players`, canadians ? `${canadians} Canadian${canadians > 1 ? 's' : ''}` : null, hurt ? `${hurt} on the injury report` : null].filter(Boolean).join(' · '),
          title: ['The ', h('em', 'squad')],
          lede: 'Tap any player for his game log, shot chart, splits and season highs.',
          actions: [posSeg.el, viewSeg.el],
        }),
      );
      motion.scan(head);
      draw();
    },
  };
}

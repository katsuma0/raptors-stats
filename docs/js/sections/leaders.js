// Team leaders: pick a category, see who leads it (spotlight) and the ranking behind him.

import { h, clear, headshot, img, fmt } from '../util.js';
import { icon } from '../icons.js';
import { motion } from '../motion.js';
import { openPlayer } from '../router.js';
import { sectionHead, segmented, avatar, emptyState } from '../ui.js';
import { meters } from '../charts.js';
import { LEADER_CATS } from '../model.js';

const show = (cat, v) => (cat.signed ? fmt.signed(v, cat.digits) : cat.pct ? fmt.pct(v, cat.digits) : fmt.n(v, cat.digits));

export function createLeaders() {
  const head = h('div');
  const spot = h('div.leader', { 'aria-live': 'polite' });
  const list = h('div.leaders__list.panel', { 'data-in': '' });
  const body = h('div.leaders', { 'data-reveal': 'up' }, spot, list);
  const el = h('section.section.section--leaders#leaders', { 'aria-labelledby': 'leaders-title' }, h('div.wrap', head, body));

  let data = null;
  let key = 'pts';

  function draw(animate = false) {
    const cat = LEADER_CATS.find((c) => c.key === key) || LEADER_CATS[0];
    const rows = (data.team?.leaders?.[cat.key] || []).map((r) => ({ ...r, p: data.playersById.get(r.id) })).filter((r) => r.p);
    clear(spot);
    clear(list);
    if (!rows.length) {
      spot.append(emptyState('No leader yet', 'This category needs a few more games before it means anything.'));
      return;
    }
    const top = rows[0];
    const p = top.p;
    const card = h(
      'a.leader__card',
      { href: `#/player/${p.id}`, 'aria-label': `${p.name} leads the Raptors in ${cat.label.toLowerCase()}: ${show(cat, top.value)} ${cat.unit}. Open the player page.` },
      h('span.leader__photo', p.jersey ? h('span.leader__no', { 'aria-hidden': 'true' }, p.jersey) : null, img(headshot(p.id, 600), '', { class: 'leader__img', width: 600, height: 436 })),
      h(
        'span.leader__plate',
        h('span.leader__tag.t-label', icon('trophy', { size: 14 }), `${cat.label} leader`),
        h('span.leader__name', h('small', p.first), p.last),
        h(
          'span.leader__value',
          h('b.t-num', { 'data-count': top.value, 'data-decimals': cat.digits, 'data-signed': cat.signed ? '' : null, 'data-suffix': cat.pct ? '%' : null }),
          h('span.t-mono', cat.short, h('br'), cat.unit),
        ),
        h('span.leader__meta.t-mono', [p.posName, p.jersey ? `#${p.jersey}` : null, p.stats ? `${p.stats.gp} games` : null].filter(Boolean).join(' · ')),
        h('span.link', 'Player page', icon('arrow-right', { size: 16 })),
      ),
    );
    card.addEventListener('click', (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      e.preventDefault();
      openPlayer(p.id, card);
    });
    spot.append(card);

    const max = Math.max(...rows.map((r) => r.value), 1e-9);
    const chart = meters(
      rows.map((r, i) => ({
        label: r.p.name,
        sub: [r.p.pos, r.p.stats ? `${r.p.stats.gp} GP` : null].filter(Boolean).join(' · '),
        value: Math.max(0, r.value),
        display: show(cat, r.value),
        media: avatar(r.p, { size: 40 }),
        tone: i === 0 ? 'tor' : 'muted',
        onClick: (e) => openPlayer(r.p.id, e.currentTarget),
      })),
      { max: cat.pct ? Math.max(max, 60) : max, label: `${cat.label}: team ranking` },
    );
    list.append(h('header.panel__head', h('h3.panel__title', `${cat.label} · ${cat.unit}`), h('span.panel__note', `Top ${rows.length}`)), h('div.panel__body', chart));
    motion.scan(spot);
    if (animate) {
      motion.enter([card], { y: 30 });
      motion.replay(list);
    }
  }

  return {
    id: 'leaders',
    el,
    update(db) {
      data = db;
      const cats = LEADER_CATS.filter((c) => db.team?.leaders?.[c.key]?.length);
      if (!cats.some((c) => c.key === key)) key = cats[0]?.key || 'pts';
      const seg = segmented({ label: 'Category', value: key, options: cats.map((c) => ({ value: c.key, label: c.label })), onChange: (v) => ((key = v), draw(true)) });
      clear(head).append(
        sectionHead({
          id: 'leaders',
          index: '03',
          kicker: `Per-game leaders · ${db.team?.gp ?? db.counted.length} games`,
          title: ['Team ', h('em', 'leaders')],
          lede: 'Who is carrying what. Pick a category.',
        }),
        h('div.leaders__cats', { 'data-reveal': 'up' }, seg.el),
      );
      motion.scan(head);
      draw();
    },
  };
}

// The frame around the sections: top-bar status, phone tab bar, scroll-spy, chant bands, footer.

import { h, clear, dates, $, $$ } from './util.js';
import { icon, leaf } from './icons.js';

export function mountShell() {
  for (const a of $$('#tabs a')) a.prepend(icon(a.dataset.icon, { size: 22 }));
  $('#footer-leaf')?.append(leaf({ size: 44 }));
}

/** The pill at the right of the top bar: live score, or the next tip-off in the visitor's time. */
export function setStatus(db, liveState = null) {
  const el = $('#nav-status');
  if (!el) return;
  clear(el);
  el.hidden = false;
  const detail = liveState?.detail;
  const live = liveState?.phase === 'live' && detail;
  el.classList.toggle('is-live', !!live);
  // on a phone the wordmark steps aside while the pill is carrying a score
  el.closest('.nav')?.classList.toggle('has-score', !!detail && (liveState.phase === 'live' || liveState.phase === 'final'));
  if (live) {
    const { tor, opp } = detail.teams;
    const p = detail.status.period;
    const period = p > 4 ? (p === 5 ? 'OT' : `${p - 4}OT`) : `Q${p}`;
    el.href = '#game';
    el.setAttribute('aria-label', `Live: ${tor.team.abbr} ${tor.score}, ${opp.team.abbr} ${opp.score}, ${period} ${detail.status.clock}. Go to the live board.`);
    el.append(h('i.pip'), h('span', h('b', 'Live'), h('span.long', ' /')), h('span', h('b', `${tor.team.abbr} ${tor.score}`), ` – ${opp.team.abbr} ${opp.score}`), h('span.long', `${period} ${detail.status.clock}`));
    return;
  }
  if (liveState?.phase === 'final' && detail) {
    const { tor, opp } = detail.teams;
    el.href = '#game';
    el.removeAttribute('aria-label');
    el.append(h('i.pip'), h('span', h('b', 'Final'), h('span.long', ' /')), h('span', h('b', `${tor.team.abbr} ${tor.score}`), ` – ${opp.team.abbr} ${opp.score}`));
    return;
  }
  const next = db?.nextGame;
  el.href = '#schedule';
  el.removeAttribute('aria-label');
  if (!next) {
    el.append(h('i.pip'), h('span', 'No game scheduled'));
    return;
  }
  const when = next.timeTBD ? `${dates.weekday(next.date)} ${dates.monthDay(next.date)}` : `${dates.relativeDay(next.date).replace(/,.*/, '')} ${dates.time(next.date)}`;
  el.append(h('i.pip'), h('span.long', 'No game live /'), h('span', h('span.nav__lbl', 'Next tip '), h('b', when)), h('span.long', `${next.home ? 'vs' : '@'} ${next.opp.abbr}`));
}

export function setUpdated(db) {
  const el = $('#footer-updated');
  if (!el || !db) return;
  clear(el).append('Board updated ', h('b', dates.stamp(db.meta.generatedAt)), ` ${dates.tzAbbr()}`);
}

/** Highlights the nav link / tab of the section crossing the middle of the screen. */
export function watchSections(ids) {
  const links = $$('[data-spy]');
  const set = (id) => {
    for (const a of links) {
      if (a.dataset.spy.split(' ').includes(id)) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    }
  };
  const io = new IntersectionObserver(
    (entries) => {
      for (const e of entries) if (e.isIntersecting) set(e.target.id);
    },
    { rootMargin: '-45% 0px -50% 0px' },
  );
  for (const id of ids) {
    const el = document.getElementById(id);
    if (el) io.observe(el);
  }
}

/** A slanted marquee band of chant words between sections. words: string[] (every second one filled). */
export function chant(words, { flip = false, speed = 90 } = {}) {
  const track = h('div.chant__track');
  words.forEach((w, i) => track.append(leaf({ size: 40 }), h('span', { class: i % 2 ? 'is-fill' : null }, w)));
  return h('div.chant', { class: flip ? 'chant--flip' : null, 'aria-hidden': 'true' }, h('div', { 'data-marquee': speed, 'data-reverse': flip ? '' : null }, track));
}

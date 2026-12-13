// The opening screen: LED wall + title, and the scoreboard bar with the record, the next game
// (add-to-calendar) and a countdown. While a game is on, the bar turns into the live score.

import { h, clear, dates, rafThrottle, fmt } from '../util.js';
import { icon } from '../icons.js';
import { teamMark, countdown, calendarButton, roller } from '../ui.js';
import { motion } from '../motion.js';
import { resultLabel } from '../model.js';

const dash = (s) => String(s ?? '').replace(/-/g, '–');

export function createHero() {
  const stage = h(
    'div.hero__stage',
    { 'aria-hidden': 'true' },
    h('i.hero__wall-off'),
    h('i.hero__wall-glow', h('i.hero__wall-on')),
    h('i.hero__wall-fade'),
    [1, 2, 3, 4, 5].map((n) => h(`i.hero__beam.hero__beam--${n}`)),
    h('i.hero__haze'),
    h('i.hero__grain'),
  );
  const mega = h(
    'h1.hero__mega',
    { 'aria-label': 'We The North' },
    h('span.hero__mega-1', { 'aria-hidden': 'true' }, 'We the'),
    h('span.hero__mega-2', { 'aria-hidden': 'true' }, h('span.hero__mega-led', 'North')),
  );
  const copy = h('div.hero__copy', mega);
  const board = h('div.board');
  const el = h('section.hero#top', { 'aria-label': 'Overview' }, stage, h('div.wrap.hero__in', copy, board));

  let data = null;
  let liveState = { phase: 'idle', game: null, detail: null };
  let boardKey = '';
  let liveRefs = null;

  /* ───────── scoreboard bar cells ───────── */

  function seasonCell() {
    const r = data.meta.record;
    const summary = (r.standingSummary || '').replace(' in ', ' ').replace(/ Division$/i, '');
    const item = (value, label, hot = false) => h('li', { class: hot ? 'is-hot' : null }, h('b', value), h('span', label));
    return h(
      'section.board__cell.board__cell--season',
      { 'aria-label': 'Season record' },
      h('h2.board__head.t-label', h('span', 'Season record'), h('span', summary)),
      h('div.board__rec', { role: 'img', 'aria-label': `${r.wins} wins, ${r.losses} losses` }, h('span', { 'data-count': r.wins, 'data-decimals': 0 }), h('i'), h('span.is-l', { 'data-count': r.losses, 'data-decimals': 0 })),
      h('ul.board__meta', r.seed ? item(fmt.ordinal(r.seed), 'East') : null, item(r.streak || '—', 'Streak', /^W/.test(r.streak || '')), item(dash(r.home), 'Home'), item(dash(r.road), 'Road')),
    );
  }

  function nextCell(game) {
    if (!game) {
      const last = data.lastGame;
      return h(
        'section.board__cell.board__cell--next',
        { 'aria-label': 'Next game' },
        h('h2.board__head.t-label', h('span', h('b', 'Next game'))),
        h('p.t-mono', 'Nothing on the schedule right now.', last ? h('br') : null, last ? `Last time out: ${resultLabel(last)} ${last.home ? 'vs' : 'at'} ${last.opp.short}.` : null),
      );
    }
    return h(
      'section.board__cell.board__cell--next',
      { 'aria-label': 'Next game' },
      h('h2.board__head.t-label', h('span', h('b', 'Next game')), h('span', `${dates.weekday(game.date)} ${dates.monthDay(game.date)}`)),
      h(
        'div.board__mu',
        h('div.board__team', teamMark(data.meta.team, { size: 54 }), h('b', data.meta.team.abbr)),
        h('span.board__at', game.home ? 'vs' : '@'),
        h('div.board__team', h('b', game.opp.abbr), teamMark(game.opp, { size: 54 })),
        h('div.board__when', h('b', game.timeTBD ? 'TBD' : dates.time(game.date)), h('span.t-label', game.timeTBD ? 'Time to be set' : `Tip-off · ${dates.tzAbbr(game.date)}`)),
      ),
      h(
        'div.board__foot',
        h('p.t-mono', h('b', game.venue?.name || (game.home ? 'Home' : 'Away')), game.venue?.city ? ` · ${game.venue.city}` : '', h('br'), game.broadcasts?.length ? `TV · ${game.broadcasts.slice(0, 3).join(' / ')}` : game.note || data.meta.season.typeName),
        calendarButton(game, { variant: 'solid', size: 'sm' }),
      ),
    );
  }

  function clockCell(game) {
    const head = (left, right) => h('h2.board__head.t-label', h('span', h('b', left)), right);
    if (!game || game.timeTBD) {
      return h('section.board__cell.board__cell--clock', { 'aria-label': 'Countdown' }, head('Tip-off', null), h('p.t-mono', game ? 'Time not set yet.' : 'No game scheduled.'));
    }
    if (new Date(game.date).getTime() <= Date.now()) {
      return h('section.board__cell.board__cell--clock', { 'aria-label': 'Game time' }, head('Game time', null), h('p.t-mono', 'Starting now. The live score appears here at tip-off.'));
    }
    const cd = countdown(game.date, { onZero: () => setTimeout(() => renderBoard(true), 1500) });
    return h('section.board__cell.board__cell--clock', { 'aria-label': 'Countdown to tip-off' }, head('Tip-off in', null), cd.el);
  }

  function liveCells(detail, final) {
    const tor = detail.teams.tor;
    const opp = detail.teams.opp;
    const torScore = roller(tor.score, { label: tor.team.abbr });
    const oppScore = roller(opp.score, { label: opp.team.abbr });
    const clock = h('b');
    const period = h('span');
    const status = h('span.hot');
    liveRefs = { torScore, oppScore, clock, period, status };
    const scoreCell = h(
      'section.board__cell.board__cell--next',
      { 'aria-label': final ? 'Final score' : 'Live score' },
      h('h2.board__head.t-label', h('span', h('b', final ? 'Final' : 'Live now'), ` · ${detail.home === 'tor' ? 'vs' : '@'} ${opp.team.short}`), status),
      h(
        'div.board__live',
        h('div.board__live-side', teamMark(tor.team, { size: 46 }), h('b', tor.team.abbr)),
        h('span.board__live-score', torScore.el),
        h('span.board__live-score.is-opp', oppScore.el),
        h('div.board__live-side', h('b', opp.team.abbr), teamMark(opp.team, { size: 46 })),
      ),
    );
    const clockCellEl = h(
      'section.board__cell.board__cell--clock',
      { 'aria-label': 'Game clock' },
      h('h2.board__head.t-label', h('span', h('b', final ? 'Full time' : 'Game clock')), h('a.link', { href: '#game' }, final ? 'See the full board' : 'Open the live board', icon('arrow-down', { size: 14 }))),
      h('div.board__clock', clock, period),
    );
    updateLive(detail, final);
    return [scoreCell, clockCellEl];
  }

  function updateLive(detail, final) {
    if (!liveRefs) return;
    const { tor, opp } = detail.teams;
    liveRefs.torScore.set(tor.score);
    liveRefs.oppScore.set(opp.score);
    const margin = tor.score - opp.score;
    clear(liveRefs.status).append(h('i.pip'), final ? (margin > 0 ? 'Raptors win' : 'Final') : margin === 0 ? 'Tied' : `${margin > 0 ? tor.team.abbr : opp.team.abbr} by ${Math.abs(margin)}`);
    if (final) {
      liveRefs.clock.textContent = 'FINAL';
      liveRefs.period.textContent = margin > 0 ? `W +${margin}` : `L ${fmt.signed(margin)}`;
    } else {
      const p = detail.status.period;
      liveRefs.clock.textContent = detail.status.clock || '—';
      liveRefs.period.textContent = p ? (p > 4 ? (p === 5 ? 'OT' : `${p - 4}OT`) : `Q${p}`) : '';
    }
  }

  function renderBoard(force = false) {
    if (!data) return;
    const showLive = (liveState.phase === 'live' || liveState.phase === 'final') && liveState.detail;
    const game = data.nextGame;
    const key = showLive ? `live:${liveState.detail.id}:${liveState.phase}` : `next:${game?.id || 'none'}:${game?.date || ''}:${data.meta.generatedAt}`;
    if (key === boardKey && !force) {
      if (showLive) updateLive(liveState.detail, liveState.phase === 'final');
      return;
    }
    boardKey = key;
    liveRefs = null;
    clear(board);
    board.classList.toggle('is-live', !!showLive);
    board.append(seasonCell(), ...(showLive ? liveCells(liveState.detail, liveState.phase === 'final') : [nextCell(game), clockCell(game)]));
    motion.scan(board);
  }

  /* ───────── motion ───────── */

  let introPlayed = false;
  /** Opening sequence. Called once, as the boot screen wipes away. */
  function intro() {
    if (introPlayed) return;
    introPlayed = true;
    el.classList.add('is-lit');
    if (!motion.enabled) return;
    const gsap = motion.gsap;
    const split = (node) => {
      const text = node.textContent;
      clear(node);
      return [...text].map((ch) => {
        const span = h('span.char', ch === ' ' ? ' ' : ch);
        node.append(span);
        return span;
      });
    };
    const top = split(mega.querySelector('.hero__mega-1'));
    const led = split(mega.querySelector('.hero__mega-led'));
    const tl = gsap.timeline({ defaults: { ease: 'expo.out' } });
    tl.from(top, { yPercent: 70, skewX: -18, autoAlpha: 0, duration: 1, stagger: 0.045 }, 0.2)
      .from(led, { yPercent: 70, autoAlpha: 0, duration: 1, stagger: 0.05 }, 0.42)
      .to(mega.querySelector('.hero__mega-2'), { keyframes: { opacity: [0.15, 1, 0.35, 1, 0.6, 1, 0.8, 1], easeEach: 'none' }, duration: 0.9, ease: 'none' }, 0.5)
      .from(board, { y: 70, autoAlpha: 0, duration: 1.1 }, 0.75);
    tl.eventCallback('onComplete', () => gsap.set([...top, ...led, board], { clearProps: 'transform,opacity,visibility' }));

    // The stage drifts and the chant recedes as the page scrolls on.
    gsap.to(stage, { yPercent: 14, ease: 'none', scrollTrigger: { trigger: el, start: 'top top', end: 'bottom top', scrub: true } });
    gsap.to(mega, { yPercent: -10, ease: 'none', scrollTrigger: { trigger: el, start: 'top top', end: 'bottom top', scrub: true } });

    if (!motion.touch) {
      const move = rafThrottle((e) => {
        const r = el.getBoundingClientRect();
        el.style.setProperty('--mx', (((e.clientX - r.left) / r.width) * 2 - 1).toFixed(3));
        el.style.setProperty('--my', (((e.clientY - r.top) / r.height) * 2 - 1).toFixed(3));
      });
      el.addEventListener('pointermove', move);
    }
  }
  new IntersectionObserver(([entry]) => el.classList.toggle('is-away', !entry.isIntersecting)).observe(el);

  return {
    id: 'top',
    el,
    intro,
    update(db) {
      data = db;
      renderBoard(true);
    },
    onLive(state) {
      liveState = state;
      renderBoard();
    },
  };
}

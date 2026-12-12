// Schedule: a month calendar in the visitor's own time zone, the next games up, and calendar
// buttons everywhere (one game → Google / Apple / Outlook; the whole season → subscribe).

import { h, clear, dates, store } from '../util.js';
import { icon } from '../icons.js';
import { motion } from '../motion.js';
import { openGame } from '../router.js';
import { sectionHead, segmented, teamMark, dateBlock, calendarButton, seasonCalendarButton, resultPill, pill, emptyState } from '../ui.js';
import { monthGrid, scheduleMonths, statusChip } from '../model.js';

const WEEKDAYS = [
  ['Sun', 'Sunday'],
  ['Mon', 'Monday'],
  ['Tue', 'Tuesday'],
  ['Wed', 'Wednesday'],
  ['Thu', 'Thursday'],
  ['Fri', 'Friday'],
  ['Sat', 'Saturday'],
];

function tagFor(g) {
  if (g.seasonType === 1) return 'Preseason';
  if (g.seasonType === 3) return 'Playoffs';
  if (g.seasonType === 5) return 'Play-In';
  if (g.note && /cup/i.test(g.note)) return 'NBA Cup';
  return null;
}

const timeText = (g) => (g.status.postponed ? 'Postponed' : g.timeTBD ? 'Time TBD' : dates.time(g.date));

function gameLabel(g) {
  const what = g.result ? `${g.result.win ? 'won' : 'lost'} ${g.result.tor} to ${g.result.opp}` : timeText(g);
  return `${dates.weekdayLong(g.date)}, ${dates.monthDay(g.date)}: ${g.home ? 'home against' : 'away at'} ${g.opp.name}, ${what}`;
}

/* ───────────── calendar cell ───────────── */
function calGame(g, nextId) {
  const done = !!g.result;
  const btn = h(
    'button.cal__game',
    {
      type: 'button',
      class: [g.home ? 'is-home' : 'is-away', done ? (g.result.win ? 'is-win' : 'is-loss') : 'is-ahead', g.id === nextId ? 'is-next' : null, g.status.state === 'in' ? 'is-live' : null],
      'aria-label': `${gameLabel(g)}. ${done ? 'Open the box score' : 'Open the game preview'}`,
    },
    h('span.cal__vs', g.home ? 'vs' : '@'),
    teamMark(g.opp, { size: 34 }),
    h('span.cal__abbr', g.opp.abbr),
    done ? h('span.cal__res', h('b', g.result.win ? 'W' : 'L'), h('span', `${g.result.tor}–${g.result.opp}`)) : h('span.cal__when', g.status.state === 'in' ? 'Live' : g.status.postponed ? 'PPD' : statusChip(g)),
  );
  btn.addEventListener('click', () => openGame(g.id, btn));
  return btn;
}

function monthView(m, games, nextId) {
  const weeks = monthGrid(m.year, m.month, games);
  const grid = h('div.cal', { role: 'grid', 'aria-label': `${m.label}: games` });
  grid.append(h('div.cal__week.cal__week--head', { role: 'row' }, WEEKDAYS.map(([short, long]) => h('span.cal__dow', { role: 'columnheader', 'aria-label': long }, short))));
  for (const week of weeks) {
    grid.append(
      h(
        'div.cal__week',
        { role: 'row' },
        week.map((c) =>
          h(
            'div.cal__day',
            { role: 'gridcell', class: [c.inMonth ? null : 'is-out', c.today ? 'is-today' : null, c.inMonth && c.games.length ? 'has-game' : null] },
            h('span.cal__num', c.today ? { 'aria-label': `Today, ${c.date.getDate()}` } : {}, String(c.date.getDate())),
            c.inMonth ? c.games.map((g) => calGame(g, nextId)) : null,
          ),
        ),
      ),
    );
  }
  return grid;
}

/* ───────────── list row (month list + "next up") ───────────── */
function gameRow(g, { nextId = null, big = false } = {}) {
  const done = !!g.result;
  const tag = tagFor(g);
  const meta = [done ? null : timeText(g), g.venue?.name ? (g.home || g.neutral ? g.venue.name : `${g.venue.name}, ${g.venue.city}`) : null, !done && g.broadcasts?.length ? g.broadcasts.slice(0, 2).join(' / ') : null].filter(Boolean);
  const main = h(
    'button.sched-row__main',
    { type: 'button', 'aria-label': `${gameLabel(g)}. ${done ? 'Open the box score' : 'Open the game preview'}` },
    teamMark(g.opp, { size: big ? 54 : 42 }),
    h(
      'span.sched-row__text',
      h('span.sched-row__opp', h('small', g.home ? 'vs' : '@'), g.opp.short || g.opp.name),
      h('span.sched-row__meta.t-mono', meta.join(' · ')),
      tag || g.id === nextId ? h('span.sched-row__tags', g.id === nextId ? pill(dates.relativeDay(g.date) || 'Next', 'accent') : null, tag ? pill(tag, tag === 'NBA Cup' ? 'gold' : 'muted') : null) : null,
    ),
  );
  main.addEventListener('click', () => openGame(g.id, main));
  return h(
    'li.sched-row',
    { class: [g.home ? 'is-home' : 'is-away', done ? 'is-done' : null, big ? 'sched-row--big' : null, g.id === nextId ? 'is-next' : null], 'data-reveal': 'up' },
    dateBlock(g.date),
    main,
    h('span.sched-row__side', done ? resultPill(g) : calendarButton(g, { variant: 'icon', size: 'sm' })),
  );
}

export function createSchedule() {
  const head = h('div');
  const calHead = h('header.sched__cal-head');
  const monthsBar = h('div.sched__months');
  const calBody = h('div.sched__body');
  const legend = h('p.sched__legend.t-mono');
  const cal = h('div.sched__cal.panel.panel--lit', { 'data-reveal': 'up' }, calHead, monthsBar, calBody, legend);
  const next = h('aside.sched__next', { 'aria-label': 'Next games' });
  const el = h('section.section.section--schedule#schedule', { 'aria-labelledby': 'schedule-title' }, h('div.wrap', head, h('div.sched', cal, next)));

  let data = null;
  let months = [];
  let monthKey = null;
  let view = store.get('schedule-view', 'grid') === 'list' ? 'list' : 'grid';
  let monthSeg = null;

  const current = () => months.find((m) => m.key === monthKey) || months[0];
  const gamesIn = (m) =>
    data.games.filter((g) => {
      const d = new Date(g.date);
      return d.getFullYear() === m.year && d.getMonth() === m.month;
    });

  function drawBody(dir = 0) {
    const m = current();
    clear(calBody);
    if (!m) {
      calBody.append(emptyState('No games on the calendar yet', 'The schedule appears here as soon as it is released.'));
      return;
    }
    const games = gamesIn(m);
    const nextId = data.nextGame?.id || null;
    const node = view === 'grid' ? monthView(m, data.games, nextId) : h('ol.sched__list', games.map((g) => gameRow(g, { nextId })));
    if (view === 'list') for (const li of node.children) li.removeAttribute('data-reveal');
    calBody.append(node);

    // header: month name, summary, arrows
    const idx = months.indexOf(m);
    const home = games.filter((g) => g.home).length;
    const done = games.filter((g) => g.result);
    const wins = done.filter((g) => g.result.win).length;
    const sum = [`${games.length} ${games.length === 1 ? 'game' : 'games'}`, `${home} home`, `${games.length - home} road`, done.length ? `${wins}–${done.length - wins} so far` : null].filter(Boolean).join(' · ');
    const arrow = (delta, name, label) => {
      const target = months[idx + delta];
      const b = h('button.btn.btn--icon.btn--sm', { type: 'button', 'aria-label': target ? `${label}: ${target.label}` : label, disabled: !target }, icon(name, { size: 18 }));
      b.addEventListener('click', () => target && setMonth(target.key, delta));
      return b;
    };
    const [monthName, year] = [dates.month(new Date(m.year, m.month, 1)), String(m.year)];
    const viewSeg = segmented({
      label: 'Calendar view',
      value: view,
      size: 'sm',
      iconOnly: true,
      options: [
        { value: 'grid', label: 'Month grid', icon: 'grid' },
        { value: 'list', label: 'List', icon: 'rows' },
      ],
      onChange: (v) => {
        view = v;
        store.set('schedule-view', v);
        drawBody();
      },
    });
    clear(calHead).append(h('div.sched__nav', arrow(-1, 'chevron-left', 'Previous month'), arrow(1, 'chevron-right', 'Next month')), h('h3.sched__month', { 'aria-live': 'polite' }, monthName, ' ', h('em', year)), h('p.sched__sum.t-mono', sum), viewSeg.el);

    if (motion.enabled) {
      const items = view === 'grid' ? calBody.querySelectorAll('.cal__game') : calBody.querySelectorAll('.sched-row');
      if (items.length) motion.gsap.from(items, { opacity: 0, y: 14, x: dir * 26, duration: 0.5, stagger: 0.022, ease: 'power3.out', clearProps: 'opacity,transform' });
    }
  }

  function setMonth(key, dir = 0) {
    monthKey = key;
    monthSeg?.set(key, { silent: true });
    drawBody(dir);
  }

  // swipe between months on touch screens
  let startX = null;
  let startY = null;
  calBody.addEventListener(
    'touchstart',
    (e) => {
      startX = e.touches[0].clientX;
      startY = e.touches[0].clientY;
    },
    { passive: true },
  );
  calBody.addEventListener(
    'touchend',
    (e) => {
      if (startX == null || view !== 'grid') return;
      const dx = e.changedTouches[0].clientX - startX;
      const dy = e.changedTouches[0].clientY - startY;
      startX = null;
      if (Math.abs(dx) < 60 || Math.abs(dx) < Math.abs(dy) * 1.5) return;
      const idx = months.indexOf(current());
      const target = months[idx + (dx < 0 ? 1 : -1)];
      if (target) setMonth(target.key, dx < 0 ? 1 : -1);
    },
    { passive: true },
  );

  function drawNext() {
    clear(next);
    const up = data.upcoming.slice(0, 5);
    const tz = dates.tzAbbr();
    next.append(h('p.rule.t-label', { 'data-reveal': 'up' }, h('b', 'Next up'), h('span', tz ? `Times in ${tz}` : 'Your local time')));
    if (!up.length) {
      next.append(emptyState('That is the season', 'No more games on the schedule. See you at training camp.'));
    } else {
      next.append(h('ol.sched__list.sched__list--next', { 'data-reveal-group': '', 'data-stagger': '0.06' }, up.map((g, i) => gameRow(g, { nextId: data.nextGame?.id, big: i === 0 }))));
    }
    next.append(
      h(
        'div.sched__sub',
        { 'data-reveal': 'up' },
        h('p.sched__sub-title', icon('calendar-plus', { size: 20 }), 'Never miss a tip-off'),
        h('p.sched__sub-text', 'Subscribe once and every game lands in your calendar, with tip times that update themselves.'),
        seasonCalendarButton({ variant: 'solid', text: 'Subscribe to the season' }),
      ),
    );
  }

  return {
    id: 'schedule',
    el,
    update(db) {
      data = db;
      months = scheduleMonths(db.games);
      const anchor = db.nextGame || db.lastGame;
      if (!monthKey || !months.some((m) => m.key === monthKey)) {
        const d = anchor ? new Date(anchor.date) : new Date();
        monthKey = months.find((m) => m.year === d.getFullYear() && m.month === d.getMonth())?.key || months.at(-1)?.key || null;
      }
      const left = db.upcoming.length;
      const homeLeft = db.upcoming.filter((g) => g.home).length;
      clear(head).append(
        sectionHead({
          id: 'schedule',
          index: '05',
          kicker: left ? `${left} games to go · ${homeLeft} at Scotiabank Arena` : 'Season complete',
          title: ['The ', h('em', 'schedule')],
          lede: 'Every game in your own time zone. Tap one to add it to your calendar.',
          actions: seasonCalendarButton({ variant: 'ghost', text: 'Subscribe' }),
        }),
      );
      monthSeg = segmented({ label: 'Month', value: monthKey, size: 'sm', options: months.map((m) => ({ value: m.key, label: m.short, count: m.count })), onChange: (v) => setMonth(v, months.findIndex((m) => m.key === v) > months.indexOf(current()) ? 1 : -1) });
      clear(monthsBar).append(monthSeg.el);
      clear(legend).append(h('span', h('i.is-home'), 'Home'), h('span', h('i.is-away'), 'Road'), h('span', h('b', 'W'), '/', h('b.is-l', 'L'), ' Final score'), h('span', h('i.is-next'), 'Next game'));
      drawBody();
      drawNext();
      motion.scan(el);
    },
  };
}

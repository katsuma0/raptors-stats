// Shared interface atoms used by every section and overlay: headings, segmented controls,
// avatars, team marks, pills, the calendar menu, rolling digits, countdown, toasts, sharing.

import { h, clear, img, headshot, teamLogo, fmt, dates, calendar, clamp, teamTone } from './util.js';
import { icon } from './icons.js';
import { motion } from './motion.js';
import { resultLabel } from './model.js';

/* ───────────────────────── section heading ───────────────────────── */

/**
 * <header class="section-head"> with a numbered kicker, a kinetic title and optional lede/actions.
 * @param {{ id: string, index?: string, kicker?: string, title: string, lede?: string, actions?: Node|Node[] }} cfg
 */
export function sectionHead({ id, index = '', kicker = '', title, lede = '', actions = null }) {
  return h(
    'header.section-head',
    (index || kicker) &&
      h('p.section-head__kicker', { 'data-reveal': 'up' }, index && h('span.section-head__index', { 'aria-hidden': 'true' }, index), kicker && h('span', kicker)),
    h('h2.section-head__title', { id: `${id}-title`, 'data-split': 'chars' }, title),
    lede && h('p.section-head__lede', { 'data-reveal': 'up', 'data-delay': '0.15' }, lede),
    actions && h('div.section-head__actions', { 'data-reveal': 'up', 'data-delay': '0.2' }, actions),
  );
}

/* ───────────────────────── segmented control ───────────────────────── */

/**
 * A row of mutually exclusive buttons with a sliding thumb.
 * @param {{ label: string, options: Array<{ value: string, label: string, count?: number, icon?: string, title?: string }>, value: string, onChange: (value: string) => void, size?: 'sm'|'md', iconOnly?: boolean }} cfg
 * @returns {{ el: HTMLElement, set: (value: string, opts?: { silent?: boolean }) => void, value: () => string, setOptions: (options: Array) => void }}
 */
export function segmented({ label, options, value, onChange, size = 'md', iconOnly = false }) {
  const thumb = h('span.seg__thumb', { 'aria-hidden': 'true' });
  const el = h(`div.seg.seg--${size}`, { role: 'group', 'aria-label': label }, thumb);
  let current = value;
  let buttons = new Map();

  function moveThumb(instant = false) {
    const btn = buttons.get(current);
    if (!btn) {
      thumb.style.opacity = '0';
      return;
    }
    thumb.style.opacity = '1';
    if (instant) thumb.style.transition = 'none';
    thumb.style.setProperty('--x', `${btn.offsetLeft}px`);
    thumb.style.setProperty('--w', `${btn.offsetWidth}px`);
    if (instant) requestAnimationFrame(() => (thumb.style.transition = ''));
  }

  function set(next, { silent = false } = {}) {
    if (!buttons.has(next)) return;
    const changed = next !== current;
    current = next;
    for (const [v, btn] of buttons) btn.setAttribute('aria-pressed', String(v === current));
    moveThumb();
    const btn = buttons.get(current);
    // keep the active option in view when the row scrolls horizontally
    if (el.scrollWidth > el.clientWidth) el.scrollTo({ left: btn.offsetLeft - el.clientWidth / 2 + btn.offsetWidth / 2, behavior: motion.reduced ? 'auto' : 'smooth' });
    if (changed && !silent) onChange?.(current);
  }

  function setOptions(next) {
    for (const btn of buttons.values()) btn.remove();
    buttons = new Map();
    for (const opt of next) {
      const btn = h(
        'button.seg__btn',
        { type: 'button', 'aria-pressed': String(opt.value === current), title: opt.title || (iconOnly ? opt.label : null), 'aria-label': iconOnly ? opt.label : null, on: { click: () => set(opt.value) } },
        opt.icon && icon(opt.icon, { size: 16 }),
        !iconOnly && h('span', opt.label),
        opt.count != null && h('span.seg__count', String(opt.count)),
      );
      buttons.set(opt.value, btn);
      el.append(btn);
    }
    if (!buttons.has(current) && next.length) current = next[0].value;
    requestAnimationFrame(() => moveThumb(true));
  }

  el.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
    const keys = [...buttons.keys()];
    const i = keys.indexOf(current);
    const next = keys[clamp(i + (e.key === 'ArrowRight' ? 1 : -1), 0, keys.length - 1)];
    if (next !== current) {
      e.preventDefault();
      set(next);
      buttons.get(next).focus();
    }
  });
  new ResizeObserver(() => moveThumb(true)).observe(el);
  document.fonts?.ready.then(() => moveThumb(true));
  setOptions(options);

  return { el, set, value: () => current, setOptions };
}

/* ───────────────────────── people & teams ───────────────────────── */

const initials = (name = '') =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .map((w) => w[0])
    .slice(0, 2)
    .join('')
    .toUpperCase();

/**
 * Round-cornered head shot with an initials fallback underneath (shown while loading / on 404).
 * `person` needs { id, name }. size is the rendered width in px (image is fetched at 2×).
 */
export function avatar(person, { size = 48, eager = false, class: cls = '' } = {}) {
  const src = person.id ? headshot(person.id, size <= 55 ? 110 : size <= 110 ? 220 : size <= 175 ? 350 : 600) : '';
  return h(
    'span.avatar',
    { class: [cls, src ? null : 'is-empty'], style: { '--size': `${size}px` } },
    src ? img(src, '', { class: 'avatar__img', width: size, height: Math.round(size * 0.727), loading: eager ? 'eager' : 'lazy' }) : null,
    h('span.avatar__fallback', { 'aria-hidden': 'true' }, initials(person.name)),
  );
}

/** Avatar + name (+ optional sub line) — the standard way to show a player in a list or table. */
export function playerChip(person, { size = 36, sub = null, jersey = null, starter = false, onCourt = false } = {}) {
  return h(
    'span.player-chip',
    { class: [onCourt ? 'is-on-court' : null] },
    avatar(person, { size }),
    h(
      'span.player-chip__text',
      h('span.player-chip__name', person.short || person.name, jersey ? h('span.player-chip__num', ` #${jersey}`) : null, starter ? h('abbr.player-chip__tag', { title: 'Starter' }, 'S') : null),
      sub ? h('span.player-chip__sub', sub) : null,
    ),
  );
}

/**
 * Team logo. Decorative by default (pair it with the team name in text); pass { label: true } to
 * give the image its own accessible name.
 */
export function teamMark(team, { size = 40, label = false, class: cls = '' } = {}) {
  const src = team ? teamLogo(team, size <= 48 ? 96 : size <= 100 ? 200 : 400) : '';
  return h(
    'span.team-mark',
    { class: [cls, src ? null : 'is-empty'], style: { '--size': `${size}px`, '--tone': teamTone(team) } },
    src ? img(src, label ? `${team.name} logo` : '', { class: 'team-mark__img', width: size, height: size }) : null,
    h('span.team-mark__fallback', { 'aria-hidden': label ? null : 'true' }, team?.abbr || ''),
  );
}

/* ───────────────────────── pills & tiles ───────────────────────── */

/** Small label. tone: 'win' | 'loss' | 'live' | 'accent' | 'muted' | 'gold' */
export function pill(text, tone = 'muted', { iconName = null, title = null } = {}) {
  return h(`span.pill.pill--${tone}`, { title }, iconName && icon(iconName, { size: 14 }), h('span', text));
}

/** "W 130-119" / "L 98-104 (OT)" — the letter carries the meaning, colour only reinforces it. */
export function resultPill(game) {
  if (!game?.result) return null;
  return h(`span.pill.pill--${game.result.win ? 'win' : 'loss'}`, { title: game.result.win ? 'Raptors win' : 'Raptors loss' }, h('span', resultLabel(game)));
}

export function liveBadge(text = 'Live') {
  return h('span.live-badge', h('span.live-badge__dot', { 'aria-hidden': 'true' }), h('span', text));
}

/**
 * Big number with a label. `value` counts up when scrolled into view.
 * @param {{ label: string, value: number|null, decimals?: number, suffix?: string, prefix?: string, signed?: boolean, strip?: boolean, group?: boolean, sub?: string|Node, title?: string, tone?: 'hot'|'dim' }} cfg  (strip drops a leading 0: .435; group adds thousands separators)
 */
export function statTile({ label, value, decimals = 1, suffix = '', prefix = '', signed = false, strip = false, group = false, sub = null, title = null, tone = null }) {
  const num =
    value == null || Number.isNaN(value)
      ? h('span', '—')
      : h('span', {
          'data-count': value,
          'data-decimals': decimals,
          'data-suffix': suffix || null,
          'data-prefix': prefix || null,
          'data-signed': signed ? '' : null,
          'data-strip': strip ? '' : null,
          'data-group': group ? '' : null,
        });
  return h('div.tile', { class: tone ? `tile--${tone}` : null, title }, h('p.tile__label', label), h('p.tile__value', num), sub ? h('p.tile__sub', sub) : null);
}

export function emptyState(title, text = '', action = null) {
  return h('div.empty', icon('ball', { size: 28 }), h('p.empty__title', title), text && h('p.empty__text', text), action);
}

/* ───────────────────────── rolling digits ───────────────────────── */

/**
 * Odometer-style number: each digit is a strip that rolls to its value.
 * @returns {{ el: HTMLElement, set: (value: string|number) => void }}
 */
export function roller(value, { pad = 0, label = null } = {}) {
  const sr = h('span.sr-only');
  const vis = h('span.roll__digits', { 'aria-hidden': 'true' });
  const el = h('span.roll', sr, vis);
  let cols = [];
  let pattern = null;

  function set(v) {
    const str = String(v).padStart(pad, '0');
    sr.textContent = label ? `${label} ${v}` : str;
    const nextPattern = str.replace(/\d/g, '0');
    if (nextPattern !== pattern) {
      pattern = nextPattern;
      clear(vis);
      cols = [...str].map((ch) => {
        if (!/\d/.test(ch)) {
          const sep = h('span.roll__sep', ch);
          vis.append(sep);
          return null;
        }
        const col = h('span.roll__col', h('span.roll__strip', '0123456789'.split('').map((d) => h('span', d))));
        vis.append(col);
        return col;
      });
    }
    [...str].forEach((ch, i) => cols[i]?.style.setProperty('--d', ch));
  }

  set(value);
  return { el, set };
}

/**
 * Live countdown to a date: days / hours / minutes / seconds with rolling digits.
 * Stops itself when removed from the page.
 * @returns {{ el: HTMLElement, destroy: () => void }}
 */
export function countdown(date, { onZero = null, compact = false } = {}) {
  const target = dates.toDate(date).getTime();
  const units = [
    ['d', 'days', 'Days'],
    ['h', 'hours', 'Hrs'],
    ['m', 'minutes', 'Min'],
    ['s', 'seconds', 'Sec'],
  ];
  const rollers = {};
  const el = h('div.countdown', { class: compact ? 'countdown--compact' : null, role: 'timer', 'aria-label': `Time until tip-off` });
  for (const [key, long, short] of units) {
    rollers[key] = roller('00', { pad: 2 });
    el.append(h(`div.countdown__unit.countdown__unit--${key}`, rollers[key].el, h('span.countdown__label', { title: long }, short)));
  }
  let timer = null;
  let fired = false;

  function tick() {
    if (!el.isConnected && timer) {
      destroy();
      return;
    }
    const left = target - Date.now();
    const parts = dates.countdown(left);
    for (const [key] of units) rollers[key].set(String(parts[key]).padStart(2, '0'));
    el.classList.toggle('has-days', parts.d > 0);
    el.classList.toggle('is-soon', left < 3600e3);
    if (left <= 0 && !fired) {
      fired = true;
      onZero?.();
    }
  }
  function destroy() {
    clearInterval(timer);
    timer = null;
  }
  tick();
  // start after the element is attached so the isConnected guard does not stop it early
  requestAnimationFrame(() => {
    timer = setInterval(tick, 1000);
  });
  return { el, destroy };
}

/* ───────────────────────── popup menu ───────────────────────── */

let menuEl = null;
let menuClose = null;

/**
 * Open a small menu anchored to a button. items: [{ label, sub?, icon?, href?, target?, onSelect? } | 'divider']
 * Renders as a bottom sheet on narrow screens.
 */
export function openMenu(anchor, items, { label = 'Options', heading = null } = {}) {
  menuClose?.();
  const sheet = window.matchMedia('(max-width: 639px)').matches;
  const list = h('div.menu__list', { role: 'menu', 'aria-label': label });
  menuEl = h('div.menu', { class: sheet ? 'menu--sheet' : null }, h('div.menu__backdrop'), h('div.menu__panel', heading && h('p.menu__heading', heading), list));

  const close = ({ refocus = true } = {}) => {
    if (!menuEl) return;
    const el = menuEl;
    menuEl = null;
    menuClose = null;
    document.removeEventListener('pointerdown', onDocDown, true);
    document.removeEventListener('keydown', onKey, true);
    window.removeEventListener('resize', onResize);
    window.removeEventListener('scroll', onScroll, true);
    anchor.setAttribute('aria-expanded', 'false');
    el.classList.remove('is-open');
    setTimeout(() => el.remove(), 220);
    if (sheet) motion.unlock();
    if (refocus) anchor.focus?.({ preventScroll: true });
  };
  menuClose = close;

  for (const item of items) {
    if (item === 'divider') {
      list.append(h('div.menu__divider', { role: 'separator' }));
      continue;
    }
    const inner = [item.icon && icon(item.icon, { size: 18 }), h('span.menu__text', h('span.menu__label', item.label), item.sub && h('span.menu__sub', item.sub)), item.href && item.target === '_blank' && icon('arrow-up-right', { size: 14, class: 'menu__out' })];
    const node = item.href
      ? h('a.menu__item', { role: 'menuitem', href: item.href, target: item.target || null, rel: item.target === '_blank' ? 'noopener' : null, tabindex: -1 }, inner)
      : h('button.menu__item', { role: 'menuitem', type: 'button', tabindex: -1 }, inner);
    node.addEventListener('click', () => {
      item.onSelect?.();
      close({ refocus: !item.href });
    });
    list.append(node);
  }

  const itemsEls = () => Array.from(list.querySelectorAll('.menu__item'));
  function onKey(e) {
    const els = itemsEls();
    const i = els.indexOf(document.activeElement);
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      close();
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      els[(i + (e.key === 'ArrowDown' ? 1 : -1) + els.length) % els.length]?.focus();
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      els.at(e.key === 'Home' ? 0 : -1)?.focus();
    } else if (e.key === 'Tab') {
      close({ refocus: false });
    }
  }
  function onDocDown(e) {
    if (e.target.closest('.menu__panel') || e.target === anchor || anchor.contains(e.target)) return;
    close({ refocus: false });
  }
  const onResize = () => close({ refocus: false });
  const onScroll = (e) => {
    if (!sheet && !e.target.closest?.('.menu')) close({ refocus: false });
  };

  document.body.append(menuEl);
  anchor.setAttribute('aria-expanded', 'true');
  const panel = menuEl.querySelector('.menu__panel');
  if (sheet) {
    motion.lock();
  } else {
    const r = anchor.getBoundingClientRect();
    const pw = panel.offsetWidth;
    const ph = panel.offsetHeight;
    const left = clamp(r.left + r.width / 2 - pw / 2, 12, window.innerWidth - pw - 12);
    const below = r.bottom + 8 + ph < window.innerHeight - 8 || r.top < ph + 16;
    panel.style.left = `${left}px`;
    panel.style.top = `${below ? r.bottom + 8 : r.top - ph - 8}px`;
    panel.style.setProperty('--origin-x', `${r.left + r.width / 2 - left}px`);
    panel.dataset.side = below ? 'below' : 'above';
  }
  requestAnimationFrame(() => {
    menuEl?.classList.add('is-open');
    itemsEls()[0]?.focus({ preventScroll: true });
  });
  // listeners after this click finishes, so the opening click does not close it
  setTimeout(() => {
    if (!menuEl) return;
    document.addEventListener('pointerdown', onDocDown, true);
    document.addEventListener('keydown', onKey, true);
    window.addEventListener('resize', onResize);
    window.addEventListener('scroll', onScroll, true);
  }, 0);
  return close;
}

function menuButton(content, items, { label, heading, class: cls = '' }) {
  const btn = h('button.btn', { class: cls, type: 'button', 'aria-haspopup': 'menu', 'aria-expanded': 'false' }, content);
  btn.addEventListener('click', (e) => {
    e.stopPropagation();
    if (btn.getAttribute('aria-expanded') === 'true') menuClose?.();
    else openMenu(btn, typeof items === 'function' ? items() : items, { label, heading });
  });
  return btn;
}

/* ───────────────────────── calendar ───────────────────────── */

/** Menu items that add one game to a calendar. */
export function gameCalendarItems(game) {
  return [
    { label: 'Google Calendar', sub: 'Opens with the game filled in', icon: 'calendar-plus', href: calendar.google(game), target: '_blank' },
    { label: 'Apple Calendar', sub: 'Downloads an .ics file', icon: 'calendar', onSelect: () => (calendar.download(game), toast('Calendar file downloaded — open it to add the game')) },
    { label: 'Outlook', sub: 'Outlook.com calendar', icon: 'calendar', href: calendar.outlook(game), target: '_blank' },
    'divider',
    { label: 'Download .ics', sub: 'Works with any calendar app', icon: 'download', onSelect: () => (calendar.download(game), toast('Calendar file downloaded')) },
  ];
}

/** Menu items that subscribe to the whole season (stays up to date as times change). */
export function seasonCalendarItems() {
  return [
    { label: 'Google Calendar', sub: 'Subscribe to every game', icon: 'calendar-plus', href: calendar.googleSubscribe(), target: '_blank' },
    { label: 'Apple Calendar / Outlook', sub: 'Opens your calendar app', icon: 'calendar', href: calendar.webcal() },
    'divider',
    {
      label: 'Copy calendar link',
      sub: 'Paste into any app that subscribes by URL',
      icon: 'link',
      onSelect: async () => {
        try {
          await navigator.clipboard.writeText(calendar.feedUrl());
          toast('Calendar link copied');
        } catch {
          toast(calendar.feedUrl(), { duration: 8000 });
        }
      },
    },
    { label: 'Download .ics', sub: 'One-time import of the full schedule', icon: 'download', href: calendar.feedUrl() },
  ];
}

/**
 * "Add to calendar" button for one game.
 * variant: 'solid' | 'ghost' | 'icon'
 */
export function calendarButton(game, { variant = 'ghost', text = 'Add to calendar', size = 'md' } = {}) {
  const content = variant === 'icon' ? icon('calendar-plus', { size: 18 }) : [icon('calendar-plus', { size: 18 }), h('span', text)];
  const btn = menuButton(content, () => gameCalendarItems(game), {
    label: `Add ${game.home ? 'home' : 'road'} game against ${game.opp.name} to a calendar`,
    heading: `${game.home ? 'vs' : '@'} ${game.opp.short} · ${dates.weekday(game.date)}, ${dates.monthDay(game.date)} · ${game.timeTBD ? 'Time TBD' : dates.time(game.date)}`,
    class: `btn--${variant === 'icon' ? 'icon' : variant} btn--${size}`,
  });
  if (variant === 'icon') btn.setAttribute('aria-label', `Add to calendar: ${game.home ? 'vs' : 'at'} ${game.opp.name}, ${dates.monthDay(game.date)}`);
  return btn;
}

export function seasonCalendarButton({ variant = 'solid', text = 'Subscribe to the season', size = 'md' } = {}) {
  return menuButton([icon('calendar-plus', { size: 18 }), h('span', text)], seasonCalendarItems, {
    label: 'Subscribe to the full Raptors schedule',
    heading: 'Every game, kept up to date',
    class: `btn--${variant} btn--${size}`,
  });
}

/* ───────────────────────── toast & share ───────────────────────── */

let toastStack = null;

export function toast(text, { duration = 3600, iconName = 'check' } = {}) {
  if (!toastStack) {
    toastStack = h('div.toasts', { role: 'status', 'aria-live': 'polite' });
    document.body.append(toastStack);
  }
  const el = h('div.toast', icon(iconName, { size: 16 }), h('span', text));
  toastStack.append(el);
  requestAnimationFrame(() => el.classList.add('is-in'));
  setTimeout(() => {
    el.classList.remove('is-in');
    setTimeout(() => el.remove(), 400);
  }, duration);
}

export async function share({ title, text = '', url = location.href }) {
  if (navigator.share) {
    try {
      await navigator.share({ title, text, url });
      return;
    } catch (err) {
      if (err?.name === 'AbortError') return;
    }
  }
  try {
    await navigator.clipboard.writeText(url);
    toast('Link copied');
  } catch {
    toast(url, { duration: 8000, iconName: 'link' });
  }
}

export function shareButton(data, { text = 'Share', variant = 'ghost' } = {}) {
  return h(`button.btn.btn--${variant}.btn--md`, { type: 'button', on: { click: () => share(typeof data === 'function' ? data() : data) } }, icon('share', { size: 18 }), h('span', text));
}

/* ───────────────────────── horizontal strip ───────────────────────── */

/**
 * Swipeable row with snap points and previous/next buttons (the buttons hide on touch screens).
 * @returns {{ el: HTMLElement, nav: HTMLElement, track: HTMLElement }}  place `nav` wherever the layout wants it
 */
export function strip(children, { label }) {
  const track = h('div.strip__track', { tabindex: 0, role: 'group', 'aria-label': label }, children);
  const step = (dir) => track.scrollBy({ left: dir * Math.max(240, track.clientWidth * 0.8), behavior: motion.reduced ? 'auto' : 'smooth' });
  const prev = h('button.btn.btn--icon.btn--sm', { type: 'button', 'aria-label': `${label}: scroll back`, on: { click: () => step(-1) } }, icon('chevron-left', { size: 16 }));
  const next = h('button.btn.btn--icon.btn--sm', { type: 'button', 'aria-label': `${label}: scroll forward`, on: { click: () => step(1) } }, icon('chevron-right', { size: 16 }));
  const nav = h('div.strip__nav', prev, next);
  const sync = () => {
    prev.disabled = track.scrollLeft < 4;
    next.disabled = track.scrollLeft + track.clientWidth > track.scrollWidth - 4;
  };
  track.addEventListener('scroll', sync, { passive: true });
  new ResizeObserver(sync).observe(track);
  return { el: h('div.strip', track), nav, track };
}

/* ───────────────────────── small formatters with markup ───────────────────────── */

/** "27 PTS · 6 REB · 11 AST" as a definition-like inline list (numbers emphasised). */
export function statLine(line, keys = ['pts', 'reb', 'ast']) {
  const LABEL = { pts: 'PTS', reb: 'REB', ast: 'AST', stl: 'STL', blk: 'BLK', tpm: '3PM', min: 'MIN', tov: 'TO' };
  return h(
    'span.stat-line',
    keys.map((k) => h('span.stat-line__item', h('b', fmt.int(line[k])), ` ${LABEL[k] || k.toUpperCase()}`)),
  );
}

/** Date block: weekday, day number, month — for schedule rows and cards. */
export function dateBlock(date) {
  return h('time.date-block', { datetime: dates.toDate(date).toISOString() }, h('span.date-block__dow', dates.weekday(date)), h('span.date-block__day', String(dates.day(date))), h('span.date-block__month', dates.monthShort(date)));
}

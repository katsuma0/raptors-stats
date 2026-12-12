// Small shared helpers: DOM builders, formatters, dates, image URLs, calendar links.
// No dependencies; safe to import from any module.

export const TEAM_ID = '28';
export const TEAM_ABBR = 'TOR';

/* ───────────────────────── DOM ───────────────────────── */

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

const SVG_NS = 'http://www.w3.org/2000/svg';

function applyAttrs(el, attrs, isSvg) {
  for (const [key, value] of Object.entries(attrs)) {
    if (value == null || value === false) continue;
    if (key === 'class') {
      const cls = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
      if (isSvg) el.setAttribute('class', `${el.getAttribute('class') || ''} ${cls}`.trim());
      else el.className = `${el.className} ${cls}`.trim();
    } else if (key === 'style' && typeof value === 'object') {
      for (const [prop, v] of Object.entries(value)) {
        if (v == null) continue;
        if (prop.startsWith('--')) el.style.setProperty(prop, v);
        else el.style[prop] = v;
      }
    } else if (key === 'dataset') {
      for (const [k, v] of Object.entries(value)) if (v != null) el.dataset[k] = v;
    } else if (key === 'on') {
      for (const [evt, fn] of Object.entries(value)) if (fn) el.addEventListener(evt, fn);
    } else if (key === 'html') {
      el.innerHTML = value;
    } else if (key === 'text') {
      el.textContent = value;
    } else if (value === true) {
      el.setAttribute(key, '');
    } else {
      el.setAttribute(key, value);
    }
  }
}

function appendChildren(el, children) {
  for (const child of children) {
    if (child == null || child === false || child === true) continue;
    if (Array.isArray(child)) appendChildren(el, child);
    else el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
}

function create(ns, spec, args) {
  // spec: "div.card.is-live#hero" → tag, classes, id
  const [, tag = 'div', rest = ''] = /^([a-zA-Z][\w-]*)?(.*)$/.exec(spec) || [];
  const el = ns ? document.createElementNS(ns, tag) : document.createElement(tag);
  for (const m of rest.matchAll(/([.#])([\w-]+)/g)) {
    if (m[1] === '#') el.id = m[2];
    else el.classList.add(m[2]);
  }
  let children = args;
  const first = args[0];
  if (first && typeof first === 'object' && !(first instanceof Node) && !Array.isArray(first)) {
    applyAttrs(el, first, !!ns);
    children = args.slice(1);
  }
  appendChildren(el, children);
  return el;
}

/** Hyperscript: h('div.card', { dataset: { id } , on: { click } }, child, 'text', [more]) */
export const h = (spec, ...args) => create(null, spec, args);
/** Same for SVG elements: s('circle', { cx: 4, cy: 4, r: 2 }) */
export const s = (spec, ...args) => create(SVG_NS, spec, args);

export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

export function escapeHtml(str) {
  return String(str ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ───────────────────────── math ───────────────────────── */

export const clamp = (v, min, max) => Math.min(max, Math.max(min, v));
export const lerp = (a, b, t) => a + (b - a) * t;
export const mapRange = (v, inMin, inMax, outMin, outMax) =>
  inMax === inMin ? outMin : outMin + ((v - inMin) * (outMax - outMin)) / (inMax - inMin);
export const sum = (arr, fn = (x) => x) => arr.reduce((acc, x) => acc + (fn(x) || 0), 0);
export const maxBy = (arr, fn) => arr.reduce((best, x) => (best == null || fn(x) > fn(best) ? x : best), null);

/* ───────────────────────── environment ───────────────────────── */

export const prefersReducedMotion = () =>
  window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
  new URLSearchParams(location.search).has('still');
export const isTouch = () => window.matchMedia('(hover: none), (pointer: coarse)').matches;
export const isDesktop = () => window.matchMedia('(min-width: 1024px)').matches;

export function debounce(fn, ms = 150) {
  let t;
  return (...args) => {
    clearTimeout(t);
    t = setTimeout(() => fn(...args), ms);
  };
}

export function rafThrottle(fn) {
  let queued = false;
  let lastArgs;
  return (...args) => {
    lastArgs = args;
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      fn(...lastArgs);
    });
  };
}

export const store = {
  get(key, fallback = null) {
    try {
      const raw = localStorage.getItem(`raptors:${key}`);
      return raw == null ? fallback : JSON.parse(raw);
    } catch {
      return fallback;
    }
  },
  set(key, value) {
    try {
      localStorage.setItem(`raptors:${key}`, JSON.stringify(value));
    } catch {
      /* private mode / quota: ignore */
    }
  },
};

/* ───────────────────────── numbers ───────────────────────── */

const DASH = '—';

export const fmt = {
  /** 12.34 → "12.3"; null → "—" */
  n(v, digits = 1) {
    return v == null || Number.isNaN(v) ? DASH : Number(v).toFixed(digits);
  },
  int(v) {
    return v == null || Number.isNaN(v) ? DASH : String(Math.round(v));
  },
  /** +6 / -3 / 0 (uses a real minus sign) */
  signed(v, digits = 0) {
    if (v == null || Number.isNaN(v)) return DASH;
    const abs = Math.abs(v).toFixed(digits);
    if (Number(abs) === 0) return digits ? (0).toFixed(digits) : '0';
    return `${v > 0 ? '+' : '−'}${abs}`;
  },
  /** 48.5 → "48.5%" (values are already 0–100) */
  pct(v, digits = 1) {
    return v == null || Number.isNaN(v) ? DASH : `${Number(v).toFixed(digits)}%`;
  },
  /** 0.435 → ".435" (win percentage style) */
  winPct(v) {
    if (v == null || Number.isNaN(v)) return DASH;
    return v >= 1 ? '1.000' : v.toFixed(3).replace(/^0/, '');
  },
  /** made/attempted → "7-13" */
  ma(made, att) {
    return `${made ?? 0}-${att ?? 0}`;
  },
  ordinal(n) {
    if (n == null) return DASH;
    const v = n % 100;
    const suffix = v >= 11 && v <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th';
    return `${n}${suffix}`;
  },
  /** "27 PTS · 6 REB · 11 AST" for a box line */
  line(l) {
    if (!l) return '';
    const parts = [`${l.pts} PTS`, `${l.reb} REB`, `${l.ast} AST`];
    if (l.stl >= 3) parts.push(`${l.stl} STL`);
    if (l.blk >= 3) parts.push(`${l.blk} BLK`);
    return parts.join(' · ');
  },
  money(v) {
    if (v == null) return DASH;
    return v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : `$${Math.round(v / 1e3)}K`;
  },
};

/* ───────────────────────── dates ───────────────────────── */

// The board is written in English, so its dates are too: a visitor whose browser is set to another
// language still gets "Sun, Dec 13" rather than a French date inside an English sentence. What stays
// theirs is the time zone and the choice between a 12-hour and a 24-hour clock.
const browserLocale = (typeof navigator !== 'undefined' && navigator.language) || 'en-CA';
const LOCALE = /^en\b/i.test(browserLocale) ? browserLocale : 'en-CA';
const TWELVE_HOUR = new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12 !== false;
const dtf = (opts) => new Intl.DateTimeFormat(LOCALE, 'hour' in opts ? { ...opts, hourCycle: TWELVE_HOUR ? 'h12' : 'h23' } : opts);
const F = {
  time: dtf({ hour: 'numeric', minute: '2-digit' }),
  weekday: dtf({ weekday: 'short' }),
  weekdayLong: dtf({ weekday: 'long' }),
  monthDay: dtf({ month: 'short', day: 'numeric' }),
  month: dtf({ month: 'long' }),
  monthShort: dtf({ month: 'short' }),
  monthYear: dtf({ month: 'long', year: 'numeric' }),
  full: dtf({ weekday: 'long', month: 'long', day: 'numeric' }),
  fullYear: dtf({ weekday: 'short', month: 'short', day: 'numeric', year: 'numeric' }),
  stamp: dtf({ month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }),
  tz: dtf({ timeZoneName: 'short' }),
};

const toDate = (d) => (d instanceof Date ? d : new Date(d));

/**
 * Clock times the way a scoreboard writes them: "7:30 PM" on a 12-hour clock, however the locale
 * spells it ("7:30 p.m." in Canada, "7:30 pm" in Australia). A 24-hour clock has no day period.
 */
const clock = (format, d) =>
  format
    .formatToParts(toDate(d))
    .map((part) => (part.type === 'dayPeriod' ? part.value.replace(/[.\s]/g, '').toUpperCase() : part.value))
    .join('');

export const dates = {
  toDate,
  time: (d) => clock(F.time, d),
  weekday: (d) => F.weekday.format(toDate(d)),
  weekdayLong: (d) => F.weekdayLong.format(toDate(d)),
  monthDay: (d) => F.monthDay.format(toDate(d)),
  month: (d) => F.month.format(toDate(d)),
  monthShort: (d) => F.monthShort.format(toDate(d)),
  monthYear: (d) => F.monthYear.format(toDate(d)),
  full: (d) => F.full.format(toDate(d)),
  fullYear: (d) => F.fullYear.format(toDate(d)),
  stamp: (d) => clock(F.stamp, d),
  day: (d) => toDate(d).getDate(),
  /** Visitor's time-zone abbreviation, e.g. "EST" */
  tzAbbr(d = new Date()) {
    const part = F.tz.formatToParts(toDate(d)).find((p) => p.type === 'timeZoneName');
    return part ? part.value : '';
  },
  /** Local calendar key "2026-12-13" (visitor's zone) */
  key(d) {
    const x = toDate(d);
    return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, '0')}-${String(x.getDate()).padStart(2, '0')}`;
  },
  sameDay: (a, b) => dates.key(a) === dates.key(b),
  /** Whole local days from today: 0 today, 1 tomorrow, -1 yesterday */
  daysFromToday(d, now = new Date()) {
    const a = toDate(d);
    const startA = new Date(a.getFullYear(), a.getMonth(), a.getDate());
    const startB = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    return Math.round((startA - startB) / 864e5);
  },
  /** "Today" / "Tomorrow" / "Yesterday" / "Sun, Dec 13" */
  relativeDay(d, now = new Date()) {
    const diff = dates.daysFromToday(d, now);
    if (diff === 0) return 'Today';
    if (diff === 1) return 'Tomorrow';
    if (diff === -1) return 'Yesterday';
    return `${dates.weekday(d)}, ${dates.monthDay(d)}`;
  },
  /** "3 hours ago", "in 2 days" */
  ago(d, now = new Date()) {
    const diff = (toDate(d) - now) / 1000;
    const abs = Math.abs(diff);
    const rtf = new Intl.RelativeTimeFormat(LOCALE, { numeric: 'auto' });
    if (abs < 60) return rtf.format(Math.round(diff), 'second');
    if (abs < 3600) return rtf.format(Math.round(diff / 60), 'minute');
    if (abs < 86400) return rtf.format(Math.round(diff / 3600), 'hour');
    return rtf.format(Math.round(diff / 86400), 'day');
  },
  /** Split a millisecond span into countdown parts */
  countdown(ms) {
    const t = Math.max(0, Math.floor(ms / 1000));
    return { d: Math.floor(t / 86400), h: Math.floor((t % 86400) / 3600), m: Math.floor((t % 3600) / 60), s: t % 60 };
  },
};

/* ───────────────────────── images ───────────────────────── */

const COMBINER = 'https://a.espncdn.com/combiner/i';

/** Player head shot (transparent PNG), resized by ESPN's image service. w: 110 | 220 | 350 | 600 */
export function headshot(playerOrId, w = 350) {
  const id = typeof playerOrId === 'object' ? playerOrId?.id : playerOrId;
  if (!id) return '';
  if (w >= 600) return `https://a.espncdn.com/i/headshots/nba/players/full/${id}.png`;
  const hgt = Math.round((w * 436) / 600);
  return `${COMBINER}?img=/i/headshots/nba/players/full/${id}.png&w=${w}&h=${hgt}`;
}

/** Team logo by TeamRef (preferred: uses its own logo path) or abbreviation, resized by ESPN's image service. */
export function teamLogo(teamOrAbbr, size = 96) {
  const isObj = teamOrAbbr && typeof teamOrAbbr === 'object';
  const own = isObj && /espncdn\.com(\/i\/teamlogos\/[\w/.-]+\.png)/.exec(teamOrAbbr.logo || '');
  if (own) return `${COMBINER}?img=${own[1]}&w=${size}&h=${size}`;
  const abbr = (isObj ? teamOrAbbr.abbr : teamOrAbbr) || '';
  if (!abbr) return (isObj && teamOrAbbr.logo) || '';
  return `${COMBINER}?img=/i/teamlogos/nba/500/${abbr.toLowerCase()}.png&w=${size}&h=${size}`;
}

/** <img> with lazy loading, async decode and a graceful fallback when the image 404s. */
export function img(src, alt = '', attrs = {}) {
  const el = h('img', { src, alt, loading: 'lazy', decoding: 'async', draggable: 'false', ...attrs });
  el.addEventListener('error', () => el.classList.add('is-broken'), { once: true });
  return el;
}

/** YouTube thumbnail for a video id. quality: 'mq' 320 | 'hq' 480 | 'sd' 640 | 'maxres' 1280 (may not exist) */
export const ytThumb = (id, quality = 'hq') => `https://i.ytimg.com/vi/${id}/${quality}default.jpg`;

/* ───────────────────────── calendar ───────────────────────── */

const GAME_MINUTES = 150;

const icsStamp = (d) => toDate(d).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');

export function gameTitle(game) {
  return game.home ? `Raptors vs ${game.opp.short}` : `Raptors @ ${game.opp.short}`;
}

function gameCalendarFields(game) {
  const start = toDate(game.date);
  const end = new Date(start.getTime() + GAME_MINUTES * 60000);
  const where = [game.venue?.name, game.venue?.city, game.venue?.state].filter(Boolean).join(', ');
  const lines = [`${game.home ? game.opp.name + ' at Toronto Raptors' : 'Toronto Raptors at ' + game.opp.name}`];
  if (game.note) lines.push(game.note);
  if (game.broadcasts?.length) lines.push(`Watch: ${game.broadcasts.join(', ')}`);
  lines.push(`Stats & highlights: ${location.origin}${location.pathname}`);
  return { title: `🏀 ${gameTitle(game)}`, start, end, where, details: lines.join('\n') };
}

export const calendar = {
  google(game) {
    const f = gameCalendarFields(game);
    const p = new URLSearchParams({
      action: 'TEMPLATE',
      text: f.title,
      dates: `${icsStamp(f.start)}/${icsStamp(f.end)}`,
      details: f.details,
      location: f.where,
    });
    return `https://calendar.google.com/calendar/render?${p}`;
  },
  outlook(game) {
    const f = gameCalendarFields(game);
    const p = new URLSearchParams({
      path: '/calendar/action/compose',
      rru: 'addevent',
      subject: f.title,
      startdt: f.start.toISOString(),
      enddt: f.end.toISOString(),
      body: f.details,
      location: f.where,
    });
    return `https://outlook.live.com/calendar/0/deeplink/compose?${p}`;
  },
  /** Single-event .ics text (Apple Calendar, Outlook desktop, anything else) */
  ics(game) {
    const f = gameCalendarFields(game);
    const esc = (t) => String(t).replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/([,;])/g, '\\$1');
    return [
      'BEGIN:VCALENDAR',
      'VERSION:2.0',
      'PRODID:-//raptors-stats//fan site//EN',
      'CALSCALE:GREGORIAN',
      'METHOD:PUBLISH',
      'BEGIN:VEVENT',
      `UID:raptors-${game.id}@raptors-stats`,
      `DTSTAMP:${icsStamp(new Date())}`,
      `DTSTART:${icsStamp(f.start)}`,
      `DTEND:${icsStamp(f.end)}`,
      `SUMMARY:${esc(f.title)}`,
      `LOCATION:${esc(f.where)}`,
      `DESCRIPTION:${esc(f.details)}`,
      'BEGIN:VALARM',
      'ACTION:DISPLAY',
      'DESCRIPTION:Raptors tip-off in 30 minutes',
      'TRIGGER:-PT30M',
      'END:VALARM',
      'END:VEVENT',
      'END:VCALENDAR',
    ].join('\r\n');
  },
  download(game) {
    const blob = new Blob([calendar.ics(game)], { type: 'text/calendar;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = h('a', { href: url, download: `raptors-${game.home ? 'vs' : 'at'}-${game.opp.abbr.toLowerCase()}-${dates.key(game.date)}.ics` });
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 2000);
  },
  /** Absolute URL of the season feed generated by the scraper */
  feedUrl() {
    return new URL('data/raptors.ics', document.baseURI).href;
  },
  /** webcal:// link – opens the "subscribe" dialog in Apple Calendar / Outlook */
  webcal() {
    return calendar.feedUrl().replace(/^https?:/, 'webcal:');
  },
  /** Subscribe to the whole season in Google Calendar */
  googleSubscribe() {
    return `https://calendar.google.com/calendar/render?cid=${encodeURIComponent(calendar.webcal())}`;
  },
};

/* ───────────────────────── misc ───────────────────────── */

/** Readable text colour (#000/#fff) for a hex background */
export function contrastOn(hex) {
  const c = String(hex || '').replace('#', '');
  if (c.length < 6) return '#fff';
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16) / 255);
  const lum = [r, g, b].map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * lum[0] + 0.7152 * lum[1] + 0.0722 * lum[2] > 0.4 ? '#000' : '#fff';
}

/** A team colour that stays visible on a dark background (falls back to the alt colour or silver). */
export function teamTone(team) {
  const pick = (hex) => {
    const c = String(hex || '').replace('#', '');
    if (c.length < 6) return null;
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(c.slice(i, i + 2), 16));
    return (r * 299 + g * 587 + b * 114) / 1000 > 55 ? `#${c}` : null;
  };
  return pick(team?.color) || pick(team?.altColor) || '#a1a1a4';
}

export const wait = (ms) => new Promise((r) => setTimeout(r, ms));

export function onVisible(el, fn, { rootMargin = '0px 0px -10% 0px', once = true } = {}) {
  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        fn(entry.target);
        if (once) io.unobserve(entry.target);
      }
    },
    { rootMargin },
  );
  io.observe(el);
  return () => io.disconnect();
}

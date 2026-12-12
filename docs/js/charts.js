// Chart kit. Every chart is plain SVG/HTML drawn at real pixel size (re-rendered on resize so text
// and strokes never scale), styled only through the --viz-* tokens in css/viz.css.
//
// Shared conventions
//   • Raptors = accent red, opponent / de-emphasis = cool neutral. Never colour alone: wins and
//     losses carry a W/L label, made and missed shots differ in shape.
//   • Marks stay thin (bars ≤ 24px, lines 2px, dots r ≥ 4 with a surface ring); grids are hairlines.
//   • Every chart has a hover/focus read-out, and the same numbers live in a table elsewhere on
//     the page (box score, game log, zone table), so tooltips never gate information.
//   • Entrance animation is CSS transitions: marks sit in a "before" state while the nearest
//     [data-in] ancestor lacks the class `is-in` (motion.js adds it on scroll) and transition to
//     their real state when it arrives. Charts created later under an `.is-in` ancestor (resize,
//     live updates, tab switches) simply appear — nothing replays.

import { h, s, clear, clamp, fmt, dates, debounce } from './util.js';

/* ───────────────────────── tooltip ───────────────────────── */

let tipEl = null;

function ensureTip() {
  if (!tipEl) {
    tipEl = h('div.viz-tip', { role: 'status', 'aria-live': 'polite' });
    document.body.append(tipEl);
  }
  return tipEl;
}

export const tip = {
  /** rows: [{ value, label, key?: 'tor' | 'opp' | 'muted' }], title optional. x/y are viewport coordinates. */
  show({ title, rows = [], note }, x, y) {
    const el = ensureTip();
    clear(el);
    if (title) el.append(h('div.viz-tip__title', title));
    for (const row of rows) {
      el.append(
        h('div.viz-tip__row', row.key ? h(`i.viz-key.viz-key--${row.key}`) : null, h('b', row.value), h('span', row.label)),
      );
    }
    if (note) el.append(h('div.viz-tip__note', note));
    el.classList.add('is-on');
    const pad = 12;
    const { width, height } = el.getBoundingClientRect();
    let left = x + 14;
    let top = y - height - 14;
    if (left + width > innerWidth - pad) left = x - width - 14;
    if (left < pad) left = pad;
    if (top < pad) top = y + 18;
    if (top + height > innerHeight - pad) top = innerHeight - height - pad;
    el.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  },
  hide() {
    tipEl?.classList.remove('is-on');
  },
};

/**
 * Draw into a stage inside `host` and re-run `render(width, stage)` whenever the width changes
 * (so text and strokes never scale). Captions/legends appended to the host are left alone.
 */
function responsive(host, render) {
  const stage = h('div.viz__stage');
  host.append(stage);
  let last = 0;
  const run = () => {
    const w = Math.round(stage.clientWidth);
    if (!w || w === last) return;
    last = w;
    clear(stage);
    render(w, stage);
  };
  const ro = new ResizeObserver(debounce(run, 80));
  ro.observe(stage);
  requestAnimationFrame(run);
  host.__rerender = () => {
    last = 0;
    run();
  };
  return host;
}

const figure = (cls, label) => h(`figure.viz.${cls}`, { role: 'group', 'aria-label': label });

function niceStep(range, target = 4) {
  const raw = range / target;
  const pow = 10 ** Math.floor(Math.log10(raw || 1));
  const n = raw / pow;
  return (n >= 5 ? 10 : n >= 2.5 ? 5 : n >= 1.5 ? 2 : 1) * pow;
}

/* ───────────────────────── sparkline ───────────────────────── */

/** Tiny trend line. values: number[]; highlights the last point. */
export function sparkline(values, { width = 120, height = 32, label = 'Trend' } = {}) {
  const svg = s('svg.viz-spark', { viewBox: `0 0 ${width} ${height}`, width, height, role: 'img', 'aria-label': label });
  const pts = values.filter((v) => v != null);
  if (pts.length < 2) return svg;
  const min = Math.min(...pts);
  const max = Math.max(...pts);
  const pad = 5;
  const x = (i) => pad + (i * (width - pad * 2)) / (pts.length - 1);
  const y = (v) => (max === min ? height / 2 : height - pad - ((v - min) * (height - pad * 2)) / (max - min));
  const d = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)},${y(v).toFixed(1)}`).join('');
  svg.append(
    s('path.viz-spark__line', { d, pathLength: 1 }),
    s('circle.viz-spark__dot', { cx: x(pts.length - 1), cy: y(pts.at(-1)), r: 3.5 }),
  );
  return svg;
}

/* ───────────────────────── columns (one value per game) ───────────────────────── */

/**
 * A column per game. Used for "points by game" (all one tone) and the season margin river
 * (diverging: wins up, losses down).
 * items: [{ value, tone: 'tor' | 'opp' | 'muted', title, rows, note, onClick, mark? }]
 * opts: { height, diverging, reference: { value, label }, yLabel, label, highlightLast }
 */
export function columns(items, opts = {}) {
  const { height = 200, diverging = false, reference = null, label = 'Chart', highlightLast = false } = opts;
  const host = figure('viz-columns', label);

  responsive(host, (width, stage) => {
    const m = { top: 14, right: reference ? 56 : 8, bottom: 22, left: 30 };
    const iw = width - m.left - m.right;
    const ih = height - m.top - m.bottom;
    const svg = s('svg', { width, height, viewBox: `0 0 ${width} ${height}` });

    const vals = items.map((d) => d.value || 0);
    let lo = diverging ? Math.min(0, ...vals) : 0;
    let hi = Math.max(1, ...vals, reference?.value || 0);
    if (diverging) {
      const span = Math.max(Math.abs(lo), Math.abs(hi));
      lo = -span;
      hi = span;
    }
    const step = niceStep(hi - lo, diverging ? 4 : 3);
    hi = Math.ceil(hi / step) * step;
    if (diverging) lo = -hi;
    const y = (v) => m.top + ih - ((v - lo) / (hi - lo)) * ih;
    const band = iw / Math.max(items.length, 1);
    const bw = clamp(band - 2, 2, 24); // thin marks, 2px surface gap
    const x = (i) => m.left + band * i + (band - bw) / 2;

    // grid + y ticks
    const grid = s('g.viz-grid');
    for (let v = lo; v <= hi + 1e-9; v += step) {
      grid.append(s('line', { x1: m.left, x2: m.left + iw, y1: y(v), y2: y(v), class: v === 0 ? 'viz-grid__base' : null }));
      grid.append(s('text.viz-tick', { x: m.left - 8, y: y(v), dy: '0.32em', 'text-anchor': 'end' }, diverging && v > 0 ? `+${v}` : String(v)));
    }
    svg.append(grid);

    // bars
    const bars = s('g.viz-bars');
    items.forEach((d, i) => {
      const v = d.value || 0;
      const y0 = y(0);
      const y1 = y(v);
      const top = Math.min(y0, y1);
      const hgt = Math.max(Math.abs(y1 - y0), d.value == null ? 0 : 1.5);
      const r = Math.min(4, bw / 2, hgt);
      // rounded data-end, square at the baseline
      const up = v >= 0;
      const path = up
        ? `M${x(i)},${y0}V${top + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${y0}Z`
        : `M${x(i)},${y0}V${top + hgt - r}q0,${r} ${r},${r}h${bw - 2 * r}q${r},0 ${r},-${r}V${y0}Z`;
      const bar = s(`path.viz-bar.viz-bar--${d.tone || 'tor'}`, {
        d: d.value == null ? `M${x(i)},${y0 - 1}h${bw}v2h-${bw}Z` : path,
        style: { '--i': i, transformOrigin: `${x(i) + bw / 2}px ${y0}px` },
      });
      if (highlightLast && i === items.length - 1) bar.classList.add('is-current');
      bars.append(bar);
      if (d.mark) bars.append(s('text.viz-bar__mark', { x: x(i) + bw / 2, y: (up ? top : top + hgt) + (up ? -5 : 11), 'text-anchor': 'middle' }, d.mark));
    });
    svg.append(bars);

    // reference line (dashed, labelled with name + number)
    if (reference?.value != null) {
      const ry = y(reference.value);
      svg.append(
        s('line.viz-ref', { x1: m.left, x2: m.left + iw, y1: ry, y2: ry }),
        s('text.viz-ref__label', { x: m.left + iw + 6, y: ry, dy: '0.32em' }, `${reference.label} ${fmt.n(reference.value)}`),
      );
    }

    // x labels: first / last / month changes only (selective)
    const xl = s('g.viz-xlabels');
    let lastMonth = null;
    items.forEach((d, i) => {
      if (!d.date) return;
      const mo = dates.monthShort(d.date);
      if (mo !== lastMonth) {
        if (band * (items.length - i) > 28) xl.append(s('text.viz-tick', { x: x(i), y: height - 6 }, mo));
        lastMonth = mo;
      }
    });
    svg.append(xl);

    // hit targets: full-height bands, keyboard focusable
    const hits = s('g.viz-hits');
    items.forEach((d, i) => {
      const hit = s('rect.viz-hit', {
        x: m.left + band * i,
        y: m.top,
        width: band,
        height: ih,
        tabindex: d.onClick ? 0 : null,
        role: d.onClick ? 'button' : null,
        'aria-label': [d.title, ...(d.rows || []).map((r) => `${r.value} ${r.label}`)].filter(Boolean).join(', '),
      });
      const show = (evt) => {
        const box = hit.getBoundingClientRect();
        bars.children[i]?.classList.add('is-hover');
        tip.show({ title: d.title, rows: d.rows, note: d.note }, evt?.clientX ?? box.left + box.width / 2, evt?.clientY ?? box.top);
      };
      const hide = () => {
        tip.hide();
        for (const b of bars.querySelectorAll('.is-hover')) b.classList.remove('is-hover');
      };
      hit.addEventListener('pointermove', show);
      hit.addEventListener('pointerleave', hide);
      hit.addEventListener('focus', () => show());
      hit.addEventListener('blur', hide);
      if (d.onClick) {
        hit.addEventListener('click', () => d.onClick(d));
        hit.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            d.onClick(d);
          }
        });
      }
      hits.append(hit);
    });
    svg.append(hits);
    stage.append(svg);
  });

  return host;
}

/* ───────────────────────── game flow / win probability ───────────────────────── */

const periodLabel = (i, regulation = 4) => (i < regulation ? `Q${i + 1}` : i === regulation ? 'OT' : `${i - regulation + 1}OT`);

function clockAt(t, periodEnds) {
  for (let i = 0; i < periodEnds.length; i++) {
    if (t <= periodEnds[i] || i === periodEnds.length - 1) {
      const left = Math.max(0, periodEnds[i] - t);
      return `${periodLabel(i)} ${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    }
  }
  return '';
}

/**
 * Lead tracker (mode 'lead': score margin around 0) or win probability (mode 'prob': around 50%).
 * detail: GameDetail. Above the baseline = Raptors (accent), below = opponent (cool neutral).
 */
export function flowChart(detail, { mode = 'lead', height = 260 } = {}) {
  const tor = detail.teams.tor.team.abbr;
  const opp = detail.teams.opp.team.abbr;
  const host = figure('viz-flow', mode === 'lead' ? `Lead tracker, ${tor} versus ${opp}` : `Win probability, ${tor} versus ${opp}`);
  const uid = `flow${Math.random().toString(36).slice(2, 8)}`;

  responsive(host, (width, stage) => {
    const regulationEnd = 2880;
    const periodEnds = detail.flow.periodEnds.length ? detail.flow.periodEnds : [720, 1440, 2160, 2880];
    const T = Math.max(regulationEnd, periodEnds.at(-1) || 0);
    const allEnds = [];
    for (let e = 720; e <= regulationEnd; e += 720) allEnds.push(e);
    for (const e of periodEnds) if (e > regulationEnd) allEnds.push(e);

    const series =
      mode === 'lead'
        ? detail.flow.points.map(([t, a, b]) => ({ t, v: a - b, a, b }))
        : (detail.winProb || []).map(([t, p]) => ({ t, v: p - 50, p }));
    if (!series.length) {
      stage.append(h('p.viz-empty', mode === 'lead' ? 'The lead tracker appears once the game tips off.' : 'Win probability is not available for this game.'));
      return;
    }

    const m = { top: 20, right: 14, bottom: 26, left: 38 };
    const iw = width - m.left - m.right;
    const ih = height - m.top - m.bottom;
    const span = mode === 'lead' ? Math.max(10, Math.ceil(Math.max(...series.map((p) => Math.abs(p.v))) / 5) * 5) : 50;
    const x = (t) => m.left + (t / T) * iw;
    const y = (v) => m.top + ih / 2 - (v / span) * (ih / 2);
    const y0 = y(0);

    const svg = s('svg', { width, height, viewBox: `0 0 ${width} ${height}` });

    // clip regions: above / below the baseline
    svg.append(
      s('defs', s('clipPath', { id: `${uid}a` }, s('rect', { x: m.left, y: m.top, width: iw, height: ih / 2 })), s('clipPath', { id: `${uid}b` }, s('rect', { x: m.left, y: y0, width: iw, height: ih / 2 }))),
    );

    // grid
    const grid = s('g.viz-grid');
    const step = mode === 'lead' ? niceStep(span * 2, 4) : 25;
    // ticks are mirrored around the baseline so 0 (a tie / 50%) is always one of them
    const ticks = [0];
    for (let v = step; v <= span + 1e-9; v += step) ticks.push(v, -v);
    for (const v of ticks) {
      grid.append(s('line', { x1: m.left, x2: m.left + iw, y1: y(v), y2: y(v), class: v === 0 ? 'viz-grid__base' : null }));
      const text = mode === 'lead' ? (v === 0 ? 'TIE' : `+${Math.abs(v)}`) : `${Math.round(v + 50)}%`;
      grid.append(s('text.viz-tick', { x: m.left - 8, y: y(v), dy: '0.32em', 'text-anchor': 'end' }, text));
    }
    let prev = 0;
    allEnds.forEach((end, i) => {
      if (i < allEnds.length - 1 || end < T) grid.append(s('line', { x1: x(end), x2: x(end), y1: m.top, y2: m.top + ih }));
      grid.append(s('text.viz-tick', { x: x((prev + end) / 2), y: height - 7, 'text-anchor': 'middle' }, periodLabel(i)));
      prev = end;
    });
    svg.append(grid);

    // side labels double as the key (identity is never colour alone)
    svg.append(
      s('text.viz-side.viz-side--tor', { x: m.left + 8, y: m.top + 12 }, mode === 'lead' ? `${tor} LEAD` : `${tor} FAVOURED`),
      s('text.viz-side.viz-side--opp', { x: m.left + 8, y: m.top + ih - 6 }, mode === 'lead' ? `${opp} LEAD` : `${opp} FAVOURED`),
    );

    // step path for score margin, straight segments for probability
    const lastT = series.at(-1).t;
    let line = '';
    series.forEach((p, i) => {
      const px = x(p.t).toFixed(1);
      const py = y(p.v).toFixed(1);
      if (!i) line += `M${px},${py}`;
      else line += mode === 'lead' ? `H${px}V${py}` : `L${px},${py}`;
    });
    if (mode === 'lead') line += `H${x(lastT).toFixed(1)}`;
    const area = `${line}L${x(lastT).toFixed(1)},${y0}L${x(series[0].t).toFixed(1)},${y0}Z`;

    svg.append(
      s('path.viz-area.viz-area--tor', { d: area, 'clip-path': `url(#${uid}a)` }),
      s('path.viz-area.viz-area--opp', { d: area, 'clip-path': `url(#${uid}b)` }),
      s('path.viz-line.viz-line--tor', { d: line, 'clip-path': `url(#${uid}a)`, pathLength: 1 }),
      s('path.viz-line.viz-line--opp', { d: line, 'clip-path': `url(#${uid}b)`, pathLength: 1 }),
    );

    // direct labels: the two extremes only
    if (mode === 'lead') {
      const best = series.reduce((a, b) => (b.v > a.v ? b : a));
      const worst = series.reduce((a, b) => (b.v < a.v ? b : a));
      const mark = (p, side) => {
        if (!p.v) return;
        const lx = clamp(x(p.t), m.left + 34, m.left + iw - 34);
        svg.append(
          s(`circle.viz-dot.viz-dot--${side}`, { cx: x(p.t), cy: y(p.v), r: 4.5 }),
          s('text.viz-label', { x: lx, y: y(p.v) + (side === 'tor' ? -10 : 17), 'text-anchor': 'middle' }, `${side === 'tor' ? tor : opp} +${Math.abs(p.v)}`),
        );
      };
      mark(best, 'tor');
      mark(worst, 'opp');
    }

    // live end marker
    if (detail.status.state === 'in') {
      const p = series.at(-1);
      svg.append(s('circle.viz-dot.viz-dot--live', { cx: x(p.t), cy: y(p.v), r: 5 }));
    }

    // crosshair + tooltip (snaps to the nearest point in time)
    const cross = s('g.viz-cross', { style: { display: 'none' } }, s('line', { y1: m.top, y2: m.top + ih }), s('circle', { r: 4.5 }));
    svg.append(cross);
    const hit = s('rect.viz-hit', { x: m.left, y: m.top, width: iw, height: ih, tabindex: 0, 'aria-label': 'Explore the game minute by minute with the arrow keys' });
    let cursor = series.length - 1;
    const showAt = (i, cx, cy) => {
      cursor = clamp(i, 0, series.length - 1);
      const p = series[cursor];
      const px = x(p.t);
      cross.style.display = '';
      cross.firstChild.setAttribute('x1', px);
      cross.firstChild.setAttribute('x2', px);
      cross.lastChild.setAttribute('cx', px);
      cross.lastChild.setAttribute('cy', y(p.v));
      cross.lastChild.setAttribute('class', p.v >= 0 ? 'viz-dot--tor' : 'viz-dot--opp');
      const box = svg.getBoundingClientRect();
      const rows =
        mode === 'lead'
          ? [
              { key: 'tor', value: p.a, label: tor },
              { key: 'opp', value: p.b, label: opp },
            ]
          : [
              { key: 'tor', value: `${Math.round(p.p)}%`, label: tor },
              { key: 'opp', value: `${Math.round(100 - p.p)}%`, label: opp },
            ];
      const note = mode === 'lead' ? (p.v === 0 ? 'Tied' : `${p.v > 0 ? tor : opp} by ${Math.abs(p.v)}`) : null;
      tip.show({ title: clockAt(p.t, periodEnds), rows, note }, cx ?? box.left + px, cy ?? box.top + y(p.v));
    };
    const nearest = (t) => {
      let lo = 0;
      let hi = series.length - 1;
      while (lo < hi) {
        const mid = (lo + hi + 1) >> 1;
        if (series[mid].t <= t) lo = mid;
        else hi = mid - 1;
      }
      return lo;
    };
    hit.addEventListener('pointermove', (e) => {
      const box = svg.getBoundingClientRect();
      const t = ((e.clientX - box.left - m.left) / iw) * T;
      showAt(nearest(t), e.clientX, e.clientY);
    });
    const hide = () => {
      cross.style.display = 'none';
      tip.hide();
    };
    hit.addEventListener('pointerleave', hide);
    hit.addEventListener('blur', hide);
    hit.addEventListener('focus', () => showAt(cursor));
    hit.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowRight') showAt(cursor + 1);
      else if (e.key === 'ArrowLeft') showAt(cursor - 1);
      else return;
      e.preventDefault();
    });
    svg.append(hit);
    stage.append(svg);
  });

  return host;
}

/* ───────────────────────── shot chart ───────────────────────── */

// Court frame (feet): x 0..50, hoop at (25, 1), baseline y = -4.25. We draw up to y = 34.
const COURT = { w: 50, top: 34, base: -4.25, hoopX: 25, hoopY: 1 };

function courtLines(g, X, Y, k) {
  const arcY = COURT.hoopY + Math.sqrt(23.75 ** 2 - 22 ** 2); // where the corner three meets the arc
  const add = (el) => g.append(el);
  // boundary
  add(s('rect', { x: X(0), y: Y(COURT.top), width: 50 * k, height: (COURT.top - COURT.base) * k }));
  // paint + free-throw circle
  add(s('rect', { x: X(17), y: Y(14.75), width: 16 * k, height: (14.75 - COURT.base) * k }));
  add(s('path', { d: `M${X(19)},${Y(14.75)}A${6 * k},${6 * k} 0 0 1 ${X(31)},${Y(14.75)}` }));
  // restricted area, hoop, backboard
  add(s('path', { d: `M${X(21)},${Y(COURT.hoopY)}A${4 * k},${4 * k} 0 0 1 ${X(29)},${Y(COURT.hoopY)}` }));
  add(s('circle', { cx: X(25), cy: Y(COURT.hoopY), r: 0.75 * k, class: 'viz-court__hoop' }));
  add(s('line', { x1: X(22), x2: X(28), y1: Y(-0.25), y2: Y(-0.25), class: 'viz-court__board' }));
  // three-point line
  add(s('path', { d: `M${X(3)},${Y(COURT.base)}V${Y(arcY)}A${23.75 * k},${23.75 * k} 0 0 1 ${X(47)},${Y(arcY)}V${Y(COURT.base)}` }));
}

/** Which floor zone a shot belongs to (same rules as the scraper's ShotZones). */
export function shotZone(x, y, value) {
  const dist = Math.hypot(x - COURT.hoopX, y - COURT.hoopY);
  if (value === 3) return y <= 9.95 && (x <= 3.5 || x >= 46.5) ? 'corner3' : 'above3';
  if (dist <= 4) return 'ra';
  if (x >= 17 && x <= 33 && y <= 14.75) return 'paint';
  return 'mid';
}

/**
 * Half-court shot chart (basket at the bottom).
 * shots: [{ x, y, made: bool, value: 2 | 3, title?, note? }]  — one team's or one player's shots.
 * opts: { label, dense } — dense draws smaller, translucent marks for season-long charts.
 */
export function court(shots, { label = 'Shot chart', dense = false } = {}) {
  const host = figure('viz-court', label);

  responsive(host, (width, stage) => {
    const k = width / COURT.w;
    const height = (COURT.top - COURT.base) * k;
    const X = (x) => x * k;
    // Basket at the bottom: court y grows away from the hoop, screen y grows downward.
    const flipY = (y) => height - (y - COURT.base) * k;
    const svg = s('svg', { width, height, viewBox: `0 0 ${width} ${height}` });
    const lines = s('g.viz-court__lines');
    courtLines(lines, X, flipY, k);
    svg.append(lines);

    const r = dense ? Math.max(2.4, k * 0.42) : Math.max(4, k * 0.62);
    const marks = s('g.viz-court__shots', { class: dense ? 'is-dense' : null });
    const visible = shots.filter((sh) => sh.y <= COURT.top && sh.y >= COURT.base - 1 && sh.x >= -1 && sh.x <= 51);
    // misses first so makes sit on top
    const ordered = [...visible].sort((a, b) => Number(a.made) - Number(b.made));
    ordered.forEach((sh, i) => {
      const cx = X(sh.x);
      const cy = flipY(sh.y);
      if (sh.made) {
        marks.append(s('circle.viz-shot.viz-shot--made', { cx, cy, r, style: { '--i': i % 60 } }));
      } else {
        const d = r * 0.72;
        marks.append(s('path.viz-shot.viz-shot--miss', { d: `M${cx - d},${cy - d}L${cx + d},${cy + d}M${cx + d},${cy - d}L${cx - d},${cy + d}`, style: { '--i': i % 60 } }));
      }
    });
    svg.append(marks);

    // nearest-point hover (a 4px dot is not a hit target)
    const ring = s('circle.viz-court__focus', { r: r + 4, style: { display: 'none' } });
    svg.append(ring);
    const hit = s('rect.viz-hit', { x: 0, y: 0, width, height });
    hit.addEventListener('pointermove', (e) => {
      const box = svg.getBoundingClientRect();
      const px = e.clientX - box.left;
      const py = e.clientY - box.top;
      let best = null;
      let bestD = 28 ** 2;
      for (const sh of visible) {
        const d = (X(sh.x) - px) ** 2 + (flipY(sh.y) - py) ** 2;
        if (d < bestD) {
          bestD = d;
          best = sh;
        }
      }
      if (!best) {
        ring.style.display = 'none';
        tip.hide();
        return;
      }
      ring.style.display = '';
      ring.setAttribute('cx', X(best.x));
      ring.setAttribute('cy', flipY(best.y));
      tip.show(
        {
          title: best.title || (best.made ? 'Made shot' : 'Missed shot'),
          rows: [{ key: best.made ? 'tor' : 'muted', value: best.made ? `+${best.value}` : 'Miss', label: `${best.value}-pointer` }],
          note: best.note,
        },
        e.clientX,
        e.clientY,
      );
    });
    hit.addEventListener('pointerleave', () => {
      ring.style.display = 'none';
      tip.hide();
    });
    svg.append(hit);
    stage.append(svg);
  });

  // legend: shape + colour
  const made = shots.filter((sh) => sh.made).length;
  host.append(
    h(
      'figcaption.viz-legend',
      h('span', h('i.viz-key.viz-key--dot'), `Made ${made}`),
      h('span', h('i.viz-key.viz-key--x'), `Missed ${shots.length - made}`),
    ),
  );
  return host;
}

/* ───────────────────────── meters & ranked bars ───────────────────────── */

/**
 * Meter list: one row per item — name, thin bar, value. For ratios against a whole (shooting
 * zones, percentages) or ranked magnitudes (team leaders).
 * rows: [{ label, value (0..max), display, sub?, tone?: 'tor' | 'muted', media?: Node, onClick? }]
 */
export function meters(rows, { max = null, label = 'Comparison' } = {}) {
  const top = max ?? Math.max(1e-9, ...rows.map((r) => r.value || 0));
  const list = h('div.viz.viz-meters', { role: 'list', 'aria-label': label });
  rows.forEach((row, i) => {
    const frac = clamp((row.value || 0) / top, 0, 1);
    const el = h(
      row.onClick ? 'button.viz-meter' : 'div.viz-meter',
      { role: 'listitem', type: row.onClick ? 'button' : null, style: { '--i': i, '--v': frac.toFixed(4) }, on: { click: row.onClick } },
      row.media ? h('span.viz-meter__media', row.media) : null,
      h('span.viz-meter__label', row.label, row.sub ? h('small', row.sub) : null),
      h('span.viz-meter__track', h(`span.viz-meter__fill.viz-meter__fill--${row.tone || 'tor'}`)),
      h('span.viz-meter__value', row.display ?? fmt.n(row.value)),
    );
    list.append(el);
  });
  return list;
}

/**
 * Head-to-head comparison rows (team stats: Raptors vs opponent). Bars grow from the centre.
 * rows: [{ label, tor, opp, display?: [torText, oppText], lowerIsBetter? }]
 */
export function versus(rows, { torLabel = 'TOR', oppLabel = 'OPP', label = 'Team comparison' } = {}) {
  const list = h('div.viz.viz-versus', { role: 'table', 'aria-label': label });
  list.append(
    h('div.viz-versus__head', { role: 'row' }, h('span', { role: 'columnheader' }, h('i.viz-key.viz-key--tor'), torLabel), h('span', { role: 'columnheader' }, 'Stat'), h('span', { role: 'columnheader' }, oppLabel, h('i.viz-key.viz-key--opp'))),
  );
  rows.forEach((row, i) => {
    const total = (row.tor || 0) + (row.opp || 0) || 1;
    const torWins = row.lowerIsBetter ? row.tor < row.opp : row.tor > row.opp;
    const oppWins = row.lowerIsBetter ? row.opp < row.tor : row.opp > row.tor;
    list.append(
      h(
        'div.viz-versus__row',
        { role: 'row', style: { '--i': i, '--a': ((row.tor || 0) / total).toFixed(4), '--b': ((row.opp || 0) / total).toFixed(4) } },
        h('b.viz-versus__num', { role: 'cell', class: torWins ? 'is-best' : null }, row.display?.[0] ?? fmt.int(row.tor)),
        h('span.viz-versus__mid', { role: 'cell' }, h('span.viz-versus__label', row.label), h('span.viz-versus__bars', h('i.viz-versus__bar.viz-versus__bar--tor'), h('i.viz-versus__bar.viz-versus__bar--opp'))),
        h('b.viz-versus__num', { role: 'cell', class: oppWins ? 'is-best' : null }, row.display?.[1] ?? fmt.int(row.opp)),
      ),
    );
  });
  return list;
}

/** Grouped thin columns: average points per quarter, Raptors vs opponents. */
export function quarterBars(tor, opp, { torLabel = 'TOR', oppLabel = 'OPP', height = 180, labels = null } = {}) {
  const host = figure('viz-quarters', `Points by quarter, ${torLabel} versus ${oppLabel}`);
  responsive(host, (width, stage) => {
    const m = { top: 22, right: 8, bottom: 24, left: 8 };
    const n = Math.max(tor.length, opp.length);
    const iw = width - m.left - m.right;
    const ih = height - m.top - m.bottom;
    const hi = Math.max(1, ...tor, ...opp);
    const band = iw / n;
    const bw = clamp(band / 4, 8, 22);
    const y = (v) => m.top + ih - (v / hi) * ih;
    const svg = s('svg', { width, height, viewBox: `0 0 ${width} ${height}` });
    svg.append(s('line.viz-grid__base', { x1: m.left, x2: m.left + iw, y1: y(0), y2: y(0) }));
    for (let i = 0; i < n; i++) {
      const cx = m.left + band * i + band / 2;
      const draw = (v, side, dx) => {
        if (v == null) return;
        const x0 = cx + dx;
        const top = y(v);
        const r = Math.min(4, bw / 2);
        svg.append(
          s(`path.viz-bar.viz-bar--${side}`, {
            d: `M${x0},${y(0)}V${top + r}q0,-${r} ${r},-${r}h${bw - 2 * r}q${r},0 ${r},${r}V${y(0)}Z`,
            style: { '--i': i * 2 + (side === 'opp' ? 1 : 0), transformOrigin: `${x0 + bw / 2}px ${y(0)}px` },
          }),
          s('text.viz-label', { x: x0 + bw / 2, y: top - 6, 'text-anchor': 'middle', class: side === 'opp' ? 'viz-label--muted' : null }, fmt.n(v, Number.isInteger(v) ? 0 : 1)),
        );
      };
      draw(tor[i], 'tor', -bw - 1);
      draw(opp[i], 'opp', 1);
      svg.append(s('text.viz-tick', { x: cx, y: height - 6, 'text-anchor': 'middle' }, labels?.[i] ?? periodLabel(i)));
    }
    stage.append(svg);
  });
  host.append(h('figcaption.viz-legend', h('span', h('i.viz-key.viz-key--tor'), torLabel), h('span', h('i.viz-key.viz-key--opp'), oppLabel)));
  return host;
}

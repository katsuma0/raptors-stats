// Sortable stat table used for box scores, game logs, season averages and standings.
// Sticky first column, horizontal scroll on small screens (with edge fades), keyboard-sortable
// headers (aria-sort), "best in column" marking, optional click-through rows.

import { h, clear, rafThrottle } from './util.js';
import { motion } from './motion.js';

/**
 * @param {object} cfg
 * @param {string} cfg.caption            accessible caption (visually hidden)
 * @param {{ label: string, title?: string, render: (row) => Node|string, sortValue?: (row) => any }} cfg.lead   first (sticky) column
 * @param {Array}  cfg.columns            [{ key, label, title, value(row), text(row), best, strong, signed }]
 * @param {Array}  cfg.rows
 * @param {(row) => string} cfg.rowKey
 * @param {(row) => string|null} [cfg.rowClass]
 * @param {(row, tr) => void} [cfg.onRow] click / Enter on a row
 * @param {(row) => boolean} [cfg.inactive] rows without numbers (DNP): rendered after the others with `note(row)`
 * @param {(row) => string} [cfg.note]
 * @param {{ label: string, cells: (col) => string }} [cfg.footer] totals row
 * @param {{ key: string, dir: 'asc'|'desc' } | null} [cfg.sort] initial sort (null = given order)
 * @param {boolean} [cfg.markBest=true]
 */
export function statTable(cfg) {
  const { caption, lead, columns, rowKey, rowClass, onRow, inactive, note, markBest = true } = cfg;
  let { footer } = cfg;
  let rows = cfg.rows;
  let sort = cfg.sort || null;

  const table = h('table.stat-table');
  const scroller = h('div.table-scroll', { tabindex: 0, role: 'region', 'aria-label': caption }, table);
  const wrap = h('div.table-wrap', scroller);

  const thead = h('thead');
  const tbody = h('tbody');
  table.append(h('caption.sr-only', caption), thead, tbody);

  const headRow = h('tr');
  const leadTh = h('th.stat-table__lead', { scope: 'col' }, lead.label);
  headRow.append(leadTh);
  const ths = new Map();
  for (const col of columns) {
    const btn = h('button.stat-table__sort', { type: 'button', title: col.title || col.label, on: { click: () => sortBy(col.key) } }, col.label);
    const th = h('th', { scope: 'col', 'aria-sort': 'none' }, btn);
    ths.set(col.key, th);
    headRow.append(th);
  }
  thead.append(headRow);

  const tfoot = h('tfoot');
  function renderFooter() {
    clear(tfoot);
    if (!footer) {
      tfoot.remove();
      return;
    }
    tfoot.append(h('tr', h('th.stat-table__lead', { scope: 'row' }, footer.label), columns.map((col) => h('td', footer.cells(col)))));
    if (!tfoot.isConnected) table.append(tfoot);
  }
  renderFooter();

  function bestValues(active) {
    const best = new Map();
    if (!markBest || active.length < 2) return best;
    for (const col of columns) {
      if (!col.best) continue;
      const vals = active.map((r) => col.value(r)).filter((v) => v != null && !Number.isNaN(v));
      if (!vals.length) continue;
      const top = col.best === 'min' ? Math.min(...vals) : Math.max(...vals);
      if (top !== 0) best.set(col.key, top);
    }
    return best;
  }

  function ordered() {
    const active = rows.filter((r) => !inactive?.(r));
    const rest = rows.filter((r) => inactive?.(r));
    if (sort) {
      const col = columns.find((c) => c.key === sort.key);
      const get = sort.key === '__lead' ? lead.sortValue : col?.value;
      if (get) {
        const dir = sort.dir === 'asc' ? 1 : -1;
        active.sort((a, b) => {
          const va = get(a);
          const vb = get(b);
          if (va == null && vb == null) return 0;
          if (va == null) return 1; // blanks always last
          if (vb == null) return -1;
          return va > vb ? dir : va < vb ? -dir : 0;
        });
      }
    }
    return { active, rest };
  }

  function buildRow(row, best) {
    const off = inactive?.(row);
    const tr = h('tr', { dataset: { key: rowKey(row) }, class: [rowClass?.(row), off ? 'is-inactive' : null, onRow ? 'is-clickable' : null] });
    tr.append(h('th.stat-table__lead', { scope: 'row' }, lead.render(row)));
    if (off) {
      tr.append(h('td.stat-table__note', { colspan: columns.length }, note?.(row) || '—'));
    } else {
      for (const col of columns) {
        const v = col.value(row);
        const td = h('td', col.text(row));
        if (col.strong) td.classList.add('is-strong');
        if (col.signed && v != null) td.classList.add(v > 0 ? 'is-pos' : v < 0 ? 'is-neg' : 'is-zero');
        if (best.has(col.key) && v === best.get(col.key)) td.classList.add('is-best');
        if (sort?.key === col.key) td.classList.add('is-sorted');
        tr.append(td);
      }
    }
    if (onRow) {
      tr.tabIndex = 0;
      tr.addEventListener('click', (e) => {
        if (e.target.closest('a,button')) return;
        onRow(row, tr);
      });
      tr.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') onRow(row, tr);
      });
    }
    return tr;
  }

  function render({ animate = false } = {}) {
    const { active, rest } = ordered();
    const best = bestValues(active);
    const draw = () => {
      clear(tbody);
      for (const row of active) tbody.append(buildRow(row, best));
      for (const row of rest) tbody.append(buildRow(row, best));
    };
    if (animate && active.length <= 30) {
      // FLIP the rows to their new positions.
      const before = new Map(Array.from(tbody.children).map((tr) => [tr.dataset.key, tr.getBoundingClientRect().top]));
      draw();
      if (motion.enabled) {
        for (const tr of tbody.children) {
          const prev = before.get(tr.dataset.key);
          if (prev == null) continue;
          const dy = prev - tr.getBoundingClientRect().top;
          if (Math.abs(dy) > 1) motion.gsap.fromTo(tr, { y: dy }, { y: 0, duration: 0.55, ease: 'power3.out', clearProps: 'transform' });
        }
      }
    } else {
      draw();
    }
    for (const [key, th] of ths) th.setAttribute('aria-sort', sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none');
    updateEdges();
  }

  function sortBy(key, dir = null) {
    if (dir) sort = { key, dir };
    else if (sort?.key === key) sort = sort.dir === 'desc' ? { key, dir: 'asc' } : null; // desc → asc → original order
    else sort = { key, dir: 'desc' };
    render({ animate: true });
  }

  // Edge fades tell the reader there is more to scroll.
  const updateEdges = rafThrottle(() => {
    const max = scroller.scrollWidth - scroller.clientWidth;
    wrap.style.setProperty('--lead-w', `${leadTh.offsetWidth}px`);
    wrap.classList.toggle('can-scroll-left', scroller.scrollLeft > 4);
    wrap.classList.toggle('can-scroll-right', max - scroller.scrollLeft > 4);
  });
  scroller.addEventListener('scroll', updateEdges, { passive: true });
  new ResizeObserver(updateEdges).observe(scroller);

  render();

  return {
    el: wrap,
    /** Replace the rows (e.g. live box score update) keeping the current sort; optionally a new totals row. */
    update(next, nextFooter = undefined) {
      rows = next;
      if (nextFooter !== undefined) {
        footer = nextFooter;
        renderFooter();
      }
      render();
    },
    sortBy,
  };
}

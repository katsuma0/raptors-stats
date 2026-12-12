// Separate pages instead of one long scroll. Only the page on screen is shown, so the browser only
// lays out, paints and animates that one. The address says which page is open:
//   #home  #roster  #stats  #schedule  #standings  #clips
// Older section links (#game, #leaders, #season, #highlights, #news, #top) open the page that
// holds that section and land on it. Player and game pages (#/player/…, #/game/…) open over the
// current page and leave it as it is.

import { bus } from './data.js';
import { motion } from './motion.js';
import { $$ } from './util.js';

export const PAGES = [
  { id: 'home', sections: ['top', 'game'] },
  { id: 'roster', sections: ['roster'] },
  { id: 'stats', sections: ['leaders', 'season'] },
  { id: 'schedule', sections: ['schedule'] },
  { id: 'standings', sections: ['standings'] },
  { id: 'clips', sections: ['highlights', 'news'] },
];

const pageOf = new Map();
for (const page of PAGES) {
  pageOf.set(page.id, page);
  for (const id of page.sections) pageOf.set(id, page);
}

const els = new Map(); // page id → element
let current = null;

/** Where a hash leads: { page, section }, or null for player and game routes (#/player/…). */
export function resolve(hash = location.hash) {
  const key = hash.replace(/^#/, '');
  if (key.startsWith('/')) return null;
  const page = pageOf.get(key) || PAGES[0];
  // The first section of a page is its top: no need to scroll to it.
  const section = page.sections.indexOf(key) > 0 ? key : null;
  return { page, section };
}

/** One container per page, holding the given elements; returns them for <main>. */
export function buildPages(content) {
  return PAGES.map((page) => {
    const el = document.createElement('div');
    el.className = `page page--${page.id}`;
    el.dataset.page = page.id;
    el.hidden = true;
    el.append(...(content[page.id] || []));
    els.set(page.id, el);
    return el;
  });
}

function mark(id) {
  for (const a of $$('[data-page-link]')) {
    if (a.dataset.pageLink === id) a.setAttribute('aria-current', 'page');
    else a.removeAttribute('aria-current');
  }
}

function show(target, { first = false } = {}) {
  if (!target) return; // a player or game page: the page underneath stays as it is
  const { page, section } = target;
  if (current !== page.id) {
    for (const [id, el] of els) el.hidden = id !== page.id;
    const el = els.get(page.id);
    current = page.id;
    mark(page.id);
    if (!first) {
      el.classList.toggle('is-entering', false);
      void el.offsetWidth; // restart the entrance
      el.classList.toggle('is-entering', true);
    }
    window.scrollTo(0, 0);
    motion.refresh();
    bus.emit('page', { page: page.id });
  } else if (!section && !first) {
    motion.scrollTo(0);
  }
  if (section) {
    const el = document.getElementById(section);
    if (el) requestAnimationFrame(() => motion.scrollTo(el, { immediate: first }));
    // Opened from a link: the charts above it are still being drawn, so land on it once more.
    if (el && first) setTimeout(() => motion.scrollTo(el, { immediate: true }), 2200);
  }
}

export function startPages() {
  show(resolve(), { first: true });
  window.addEventListener('hashchange', () => show(resolve()));
  // Tapping the page you are already on takes you back to its top.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[data-page-link]');
    if (a && a.dataset.pageLink === current && location.hash === `#${current}`) {
      e.preventDefault();
      motion.scrollTo(0);
    }
  });
}

export const currentPage = () => current;

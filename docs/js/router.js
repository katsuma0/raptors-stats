// Hash router for the two detail overlays, so every player and every game has a shareable URL
// and the browser's back button closes the overlay:
//   #/player/<playerId>      #/game/<gameId>      #/clips/<videoId>
// Plain section anchors (#roster, #schedule …) are left to the scroll system.

import { bus } from './data.js';

const ROUTE = /^#\/(player|game|clips)\/([\w-]+)/;

const handlers = new Map(); // kind → { open(id, { from }), close() }
let active = null; // { kind, id }
let pendingOrigin = null; // element the overlay should animate from
let openedByApp = false; // true when we pushed the history entry ourselves

export function parse(hash = location.hash) {
  const m = ROUTE.exec(hash);
  return m ? { kind: m[1], id: m[2] } : null;
}

/** Register an overlay controller: { open(id, { from }), close() } (both may be async). */
export function register(kind, controller) {
  handlers.set(kind, controller);
}

export function openPlayer(id, from = null) {
  navigate(`#/player/${id}`, from);
}

export function openGame(id, from = null) {
  navigate(`#/game/${id}`, from);
}

export function openClips(id = 'latest', from = null) {
  navigate(`#/clips/${id}`, from);
}

function navigate(hash, from) {
  if (location.hash === hash) return;
  pendingOrigin = from;
  if (active) {
    // Overlay → overlay (e.g. box-score row → player): replace so "back" returns to the page.
    history.replaceState({ overlay: true }, '', hash);
    sync();
  } else {
    openedByApp = true;
    history.pushState({ overlay: true }, '', hash);
    sync();
  }
}

export function closeOverlay() {
  if (!active) return;
  if (openedByApp) {
    history.back(); // triggers popstate → sync()
  } else {
    // Deep link: there is no page entry behind us, so just clear the hash.
    history.replaceState(null, '', location.pathname + location.search);
    sync();
  }
}

export const currentRoute = () => active;

async function sync() {
  const next = parse();
  const prev = active;
  if (prev && next && prev.kind === next.kind && prev.id === next.id) return;

  if (prev && (!next || next.kind !== prev.kind)) {
    await handlers.get(prev.kind)?.close?.();
  }
  active = next;
  if (!next) openedByApp = false;
  document.documentElement.classList.toggle('has-overlay', !!next);

  if (next) {
    const from = pendingOrigin;
    pendingOrigin = null;
    await handlers.get(next.kind)?.open?.(next.id, { from, swap: !!prev && prev.kind === next.kind });
  }
  bus.emit('route', { route: next, previous: prev });
}

export function startRouter() {
  window.addEventListener('popstate', sync);
  window.addEventListener('hashchange', sync);
  sync();
}

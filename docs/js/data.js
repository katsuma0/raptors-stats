// Loads the static JSON produced by the scraper (see scripts/DATA_CONTRACT.md), builds a few
// indexes, and keeps the page fresh: when the scraper publishes new data the open page picks it
// up without a reload.

const DATA_BASE = new URL('../data/', import.meta.url);
const REFRESH_MS = 3 * 60 * 1000;

const listeners = new Map();

/** Tiny event bus shared by every module. Events: 'data', 'live', 'route'. */
export const bus = {
  on(type, fn) {
    if (!listeners.has(type)) listeners.set(type, new Set());
    listeners.get(type).add(fn);
    return () => listeners.get(type)?.delete(fn);
  },
  emit(type, payload) {
    for (const fn of listeners.get(type) || []) {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[bus] ${type} handler failed`, err);
      }
    }
  },
};

async function getJSON(name, { optional = false } = {}) {
  try {
    const res = await fetch(new URL(name, DATA_BASE), { cache: 'no-cache' });
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    return await res.json();
  } catch (err) {
    if (optional) return null;
    throw err;
  }
}

/** The current data set. Replaced wholesale on refresh; modules read it through `db()`. */
let current = null;
export const db = () => current;

function index(raw) {
  const { meta, schedule, players, team, standings, highlights, news } = raw;
  const games = schedule.games;
  const gamesById = new Map(games.map((g) => [g.id, g]));
  const playersById = new Map(players.players.map((p) => [p.id, p]));
  const completed = games.filter((g) => g.status.completed && g.result);
  const upcoming = games.filter((g) => !g.status.completed && !g.status.postponed);
  const counted = completed.filter((g) => g.countsForStats);

  return {
    meta,
    schedule,
    games,
    players: players.players,
    roster: players.players.filter((p) => p.onRoster),
    team,
    standings,
    highlights: highlights?.videos || [],
    news: news?.articles || [],
    gamesById,
    playersById,
    completed,
    counted,
    upcoming,
    lastGame: gamesById.get(meta.lastGameId) || completed.at(-1) || null,
    nextGame: gamesById.get(meta.nextGameId) || upcoming[0] || null,
    east: standings?.conferences?.find((c) => c.id === 'east')?.teams || [],
    west: standings?.conferences?.find((c) => c.id === 'west')?.teams || [],
  };
}

export async function loadData() {
  const [meta, schedule, players, team, standings, highlights, news] = await Promise.all([
    getJSON('meta.json'),
    getJSON('schedule.json'),
    getJSON('players.json'),
    getJSON('team.json'),
    getJSON('standings.json'),
    getJSON('highlights.json', { optional: true }),
    getJSON('news.json', { optional: true }),
  ]);
  current = index({ meta, schedule, players, team, standings, highlights, news });
  return current;
}

/* ───────────── lazy, cached per-game detail and shot data ───────────── */

const gameCache = new Map();

/** GameDetail for a completed game (docs/data/games/<id>.json). Rejects when the file does not exist. */
export function loadGame(id) {
  if (!gameCache.has(id)) {
    const p = getJSON(`games/${id}.json`).catch((err) => {
      gameCache.delete(id);
      throw err;
    });
    gameCache.set(id, p);
  }
  return gameCache.get(id);
}

let shotsPromise = null;
/** Season shot locations (shots.json), loaded once on demand. Resolves to null when unavailable. */
export function loadShots() {
  if (!shotsPromise) shotsPromise = getJSON('shots.json', { optional: true });
  return shotsPromise;
}

/* ───────────── background refresh ───────────── */

let refreshTimer = null;

async function checkForUpdate() {
  if (document.visibilityState !== 'visible' || !current) return;
  try {
    const meta = await getJSON('meta.json');
    if (meta.generatedAt === current.meta.generatedAt) return;
    const previous = current;
    gameCache.clear();
    shotsPromise = null;
    await loadData();
    bus.emit('data', { db: current, previous, reason: 'refresh' });
  } catch (err) {
    console.warn('[data] refresh check failed', err);
  }
}

export function startAutoRefresh() {
  if (refreshTimer) return;
  refreshTimer = setInterval(checkForUpdate, REFRESH_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') checkForUpdate();
  });
}

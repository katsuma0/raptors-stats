// Live game tracking. While a Raptors game is on, the browser polls ESPN's public summary API
// directly (it sends CORS headers) and normalises the response with the same function the scraper
// uses, so a live game has exactly the GameDetail shape of a finished one.
//
// Emits on the shared bus:
//   'live' { phase: 'idle' | 'pregame' | 'live' | 'final', game: ScheduleGame | null, detail: GameDetail | null }

import { bus, db } from './data.js';
import { normalizeSummary } from './shared/espn-normalize.js';
import { TEAM_ID } from './util.js';

const ESPN = 'https://site.api.espn.com/apis/site/v2/sports/basketball/nba';

const MIN = 60 * 1000;
const PREGAME_WINDOW = 45 * MIN; // start watching 45 minutes before tip-off
const GAME_WINDOW = 5 * 60 * MIN; // stop looking for a game 5 hours after tip-off
const POLL_LIVE = 12 * 1000;
const POLL_PREGAME = 60 * 1000;
const POLL_FINAL = 60 * 1000;
const FINAL_LINGER = 15 * MIN; // keep polling a finished game briefly for last corrections
const IDLE_RECHECK = 5 * MIN;

const state = {
  phase: 'idle',
  game: null,
  detail: null,
  timer: null,
  finalSince: 0,
  failures: 0,
  demo: null,
};

export const live = {
  get phase() {
    return state.phase;
  },
  get game() {
    return state.game;
  },
  get detail() {
    return state.detail;
  },
  start,
};

function publish() {
  bus.emit('live', { phase: state.phase, game: state.game, detail: state.detail });
}

function setPhase(phase) {
  if (state.phase === phase) return;
  state.phase = phase;
  document.documentElement.dataset.live = phase;
}

/** The game that could be live right now, if any. */
function candidate(now = Date.now()) {
  const data = db();
  if (!data) return null;
  return (
    data.games.find((g) => {
      if (g.status.postponed) return false;
      const tip = new Date(g.date).getTime();
      if (now < tip - PREGAME_WINDOW || now > tip + GAME_WINDOW) return false;
      // Already final AND published by the scraper → nothing left to track.
      return !(g.status.completed && g.hasDetail);
    }) || null
  );
}

async function fetchSummary(id) {
  const ctrl = new AbortController();
  const timeout = setTimeout(() => ctrl.abort(), 10000);
  try {
    const res = await fetch(`${ESPN}/summary?event=${id}`, { signal: ctrl.signal, cache: 'no-store' });
    if (!res.ok) throw new Error(`ESPN summary HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timeout);
  }
}

function schedule(ms) {
  clearTimeout(state.timer);
  state.timer = setTimeout(tick, ms);
}

async function tick() {
  if (state.demo) return;
  const game = candidate();

  if (!game) {
    if (state.phase !== 'idle') {
      setPhase('idle');
      state.game = null;
      state.detail = null;
      publish();
    }
    schedule(IDLE_RECHECK);
    return;
  }

  // Do not poll in a background tab; resume on visibilitychange.
  if (document.visibilityState !== 'visible') {
    schedule(POLL_PREGAME);
    return;
  }

  state.game = game;
  try {
    const raw = await fetchSummary(game.id);
    const detail = normalizeSummary(raw, { teamId: TEAM_ID });
    state.failures = 0;
    state.detail = detail;

    if (detail.status.state === 'in') {
      setPhase('live');
      state.finalSince = 0;
      publish();
      schedule(POLL_LIVE);
    } else if (detail.status.state === 'post') {
      setPhase('final');
      if (!state.finalSince) state.finalSince = Date.now();
      publish();
      if (Date.now() - state.finalSince < FINAL_LINGER) schedule(POLL_FINAL);
      else schedule(IDLE_RECHECK);
    } else {
      setPhase('pregame');
      publish();
      schedule(POLL_PREGAME);
    }
  } catch (err) {
    state.failures += 1;
    console.warn('[live] poll failed', err);
    // Back off: 12s, 24s, 48s … capped at 2 minutes. Keep showing the last good data.
    schedule(Math.min(POLL_LIVE * 2 ** state.failures, 2 * MIN));
  }
}

/* ───────────── demo: replay the last finished game as if it were live (?demo=live) ───────────── */

function sliceDetail(full, t) {
  const total = full.flow.periodEnds.at(-1) || 2880;
  const frac = Math.min(1, t / total);
  const points = full.flow.points.filter((p) => p[0] <= t);
  const [, tor, opp] = points.at(-1) || [0, 0, 0];
  let period = full.flow.periodEnds.findIndex((end) => t < end) + 1;
  if (period === 0) period = full.flow.periodEnds.length;
  const periodEnd = full.flow.periodEnds[period - 1];
  const left = Math.max(0, periodEnd - t);
  const clock = left >= 60 ? `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}` : left.toFixed(1);

  const scaleLine = (line) => {
    const out = { ...line };
    for (const k of ['min', 'pts', 'reb', 'ast', 'stl', 'blk', 'tov', 'fgm', 'fga', 'tpm', 'tpa', 'ftm', 'fta', 'oreb', 'dreb', 'pf', 'plusMinus']) {
      out[k] = Math.round((line[k] || 0) * frac);
    }
    out.gameScore = Math.round((line.gameScore || 0) * frac * 10) / 10;
    return out;
  };
  const scaleTeam = (side, score) => {
    const team = full.teams[side];
    const players = team.players.map((p, i) => ({ ...scaleLine(p), onCourt: p.played && (i + Math.floor(t / 400)) % 2 === 0 && i < 10 }));
    const startOf = (q) => (q === 1 ? 0 : full.flow.periodEnds[q - 2]);
    const idx = side === 'tor' ? 1 : 2;
    const linescores = full.flow.periodEnds.slice(0, period).map((end, qi) => {
      const upTo = (limit) => (points.filter((p) => p[0] <= limit).at(-1) || [0, 0, 0])[idx];
      return upTo(Math.min(end, t)) - upTo(startOf(qi + 1));
    });
    return { ...team, score, winner: false, linescores, players, totals: { ...team.totals, ...scaleLine(team.totals), pts: score } };
  };

  return {
    ...full,
    status: { state: frac >= 1 ? 'post' : 'in', detail: frac >= 1 ? 'Final' : `${clock} - Q${period}`, completed: frac >= 1, period, clock },
    teams: { tor: scaleTeam('tor', tor), opp: scaleTeam('opp', opp) },
    flow: { ...full.flow, points, periodEnds: full.flow.periodEnds.slice(0, period) },
    winProb: full.winProb ? full.winProb.filter((p) => p[0] <= t) : null,
    shots: full.shots.filter((sh) => {
      const play = full.plays.find((pl) => pl.q === sh.q && pl.c === sh.c);
      return play ? play.e <= t : true;
    }),
    plays: full.plays.filter((pl) => pl.e <= t),
  };
}

async function startDemo(speed = 40) {
  const data = db();
  if (!data?.lastGame) return;
  const { loadGame } = await import('./data.js');
  const full = await loadGame(data.lastGame.id);
  const total = full.flow.periodEnds.at(-1) || 2880;
  let t = 600;
  state.demo = true;
  state.game = { ...data.lastGame, status: { ...data.lastGame.status, state: 'in', completed: false } };
  document.documentElement.dataset.demo = 'live';
  const step = () => {
    t = Math.min(total, t + speed);
    state.detail = sliceDetail(full, t);
    setPhase(t >= total ? 'final' : 'live');
    publish();
    if (t < total) state.timer = setTimeout(step, 2000);
  };
  step();
}

function start() {
  const demo = new URLSearchParams(location.search).get('demo');
  if (demo === 'live') {
    startDemo();
    return;
  }
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && state.phase !== 'idle') tick();
  });
  bus.on('data', () => tick());
  tick();
}

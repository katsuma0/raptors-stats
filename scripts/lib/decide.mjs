// Auto-mode policy: what a scheduled run has to do, decided from the stored state and schedule and
// the current time only. Pure functions (inject `now`), so the whole timeline is unit-testable.
//
// Life of a game:
//   tip-off − 10 min … final   "watched": one cheap scoreboard request per run, nothing is written
//                              (the browser shows live games straight from ESPN)
//   pass 1  "final"            first run that sees the game final → games/<id>.json, settled: false
//   pass 2  "settle"           first run ≥ SETTLE_MINUTES after the final buzzer → settled: true
//                              (box scores get corrected in the hour or two after a game)
//   pass 3  "final-pass"       first run ≥ FINAL_PASS_HOURS after the buzzer → done: true
//                              (overnight league stat corrections); never fetched again
// Between passes the summary is not requested at all.

export const SETTLE_MINUTES = 105;
export const FINAL_PASS_HOURS = 10;
export const FULL_REFRESH_HOURS = 6;
export const WATCH_BEFORE_MINUTES = 10;
export const GIVE_UP_HOURS = 12;
export const HIGHLIGHT_WINDOW_HOURS = 72;
export const HEARTBEAT_DAYS = 7;
/** After a game the video feeds are read on every run for this long (interviews keep coming in). */
export const HIGHLIGHT_FRESH_HOURS = 12;
/** A failing run only fails the workflow when the last good run is older than this. */
export const STALE_AFTER_HOURS = 36;
/** Used when the real end of a game is unknown. */
export const TYPICAL_GAME_MINUTES = 150;

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

const ms = (value) => (value == null ? NaN : new Date(value).getTime());
const iso = (value) => new Date(value).toISOString().replace(/\.\d{3}Z$/, 'Z');
/** True when `since` is missing, unreadable or more than `span` ms before `now`. */
const olderThan = (since, span, now) => !(ms(now) - ms(since) <= span);

/** Why a full refresh is due, or null. */
export function fullRefreshReason(state, schedule, now) {
  if (!state) return 'no state yet';
  if (!schedule?.games?.length) return 'no schedule yet';
  if (!state.lastFullRefreshAt) return 'never fully refreshed';
  if (olderThan(state.lastFullRefreshAt, FULL_REFRESH_HOURS * HOUR, now)) {
    return `last full refresh ${((ms(now) - ms(state.lastFullRefreshAt)) / HOUR).toFixed(1)} h ago`;
  }
  return null;
}

/** ESPN moved on to another season than the one the stored data belongs to. */
export const seasonChanged = (state, seasonYear) => Boolean(state?.seasonYear && seasonYear && state.seasonYear !== seasonYear);

const NONE = Object.freeze({ type: 'none' });

/**
 * What to do right now for one schedule game.
 *   { type: 'none' }               not started yet, finished with all passes, postponed or given up
 *   { type: 'check' }              watched but not known to be final → ask the scoreboard
 *   { type: 'fetch', pass }        fetch the summary now; pass: 'final' | 'settle' | 'final-pass'
 *   { type: 'wait', pass, until }  final; the next pass is due at `until`
 * @param {object} game            ScheduleGame from schedule.json
 * @param {object|undefined} entry state.games[game.id]
 */
export function gameAction(game, entry, now) {
  const t = ms(now);
  if (entry?.done) return NONE;
  if (entry?.endedAt && game.hasDetail) {
    const ended = ms(entry.endedAt);
    const [pass, due] = entry.settled ? ['final-pass', ended + FINAL_PASS_HOURS * HOUR] : ['settle', ended + SETTLE_MINUTES * MINUTE];
    return t >= due ? { type: 'fetch', pass } : { type: 'wait', pass, until: iso(due) };
  }
  if (game.status?.completed) return { type: 'fetch', pass: 'final' }; // just went final, or a backfill
  if (game.status?.postponed || game.timeTBD) return NONE;
  const tip = ms(game.date);
  if (!(t >= tip - WATCH_BEFORE_MINUTES * MINUTE)) return NONE;
  // Still not final GIVE_UP_HOURS after tip-off: treat it as postponed until a full refresh says otherwise.
  if (t > tip + GIVE_UP_HOURS * HOUR) return NONE;
  return { type: 'check' };
}

/**
 * State entry after a summary was fetched and written.
 * @param {object|undefined} entry  previous state.games[id]
 * @param {string} endedAt          end of the game as reported by this summary (kept from the first pass)
 */
export function afterPass(entry, endedAt, now) {
  const ended = entry?.endedAt || iso(endedAt);
  const age = ms(now) - ms(ended);
  return {
    endedAt: ended,
    firstFinalAt: entry?.firstFinalAt || iso(now),
    lastScrapedAt: iso(now),
    passes: (entry?.passes || 0) + 1,
    settled: age >= SETTLE_MINUTES * MINUTE,
    done: age >= FINAL_PASS_HOURS * HOUR,
  };
}

/**
 * State entry after the summary of a final game could not be fetched or failed validation.
 * It is retried on every run for GIVE_UP_HOURS, then left alone (a manual full run tries again).
 */
export function afterFailure(entry, now) {
  const firstFinalAt = entry?.firstFinalAt || iso(now);
  return {
    endedAt: entry?.endedAt ?? null,
    firstFinalAt,
    lastScrapedAt: entry?.lastScrapedAt ?? null,
    passes: entry?.passes || 0,
    settled: entry?.settled === true,
    done: ms(now) - ms(firstFinalAt) > GIVE_UP_HOURS * HOUR,
  };
}

/** Best knowledge of when a completed game ended. */
export const gameEnd = (game, entry) => (entry?.endedAt ? ms(entry.endedAt) : ms(game.date) + TYPICAL_GAME_MINUTES * MINUTE);

/**
 * The video feeds are worth reading when a game ended in the last HIGHLIGHT_FRESH_HOURS, or one
 * from the last HIGHLIGHT_WINDOW_HOURS still has no game-highlights video.
 */
export function highlightsDue(state, schedule, now) {
  return (schedule?.games || []).some((game) => {
    if (!game.status?.completed) return false;
    const age = ms(now) - gameEnd(game, state?.games?.[game.id]);
    if (!(age >= 0)) return false;
    if (age < HIGHLIGHT_FRESH_HOURS * HOUR) return true;
    return age < HIGHLIGHT_WINDOW_HOURS * HOUR && !(game.highlights || []).some((video) => video.kind === 'game');
  });
}

/** Nothing has been written for HEARTBEAT_DAYS: commit a sign of life so GitHub keeps the schedule enabled. */
export const heartbeatDue = (state, now) => olderThan(state?.lastHeartbeatAt, HEARTBEAT_DAYS * DAY, now);

/** A failed run is only an error when the data has been stale for a while (or never existed). */
export const failureIsFatal = (state, now) => olderThan(state?.lastSuccessAt, STALE_AFTER_HOURS * HOUR, now);

/**
 * The whole plan of an auto run.
 * @returns {{ fullRefresh: string|null, games: object[], highlights: boolean, heartbeat: boolean }}
 *   games: the non-'none' gameAction results, each with the game `id`
 */
export function plan(state, schedule, now) {
  const fullRefresh = fullRefreshReason(state, schedule, now);
  const games = (schedule?.games || [])
    .map((game) => ({ id: game.id, ...gameAction(game, state?.games?.[game.id], now) }))
    .filter((action) => action.type !== 'none');
  return {
    fullRefresh,
    games,
    highlights: Boolean(fullRefresh) || highlightsDue(state, schedule, now),
    heartbeat: heartbeatDue(state, now),
  };
}

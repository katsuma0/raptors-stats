// "Last game": the full board for the most recent final, plus a strip of earlier results.
// While a game is being played the same section becomes the live board.

import { h, clear, dates } from '../util.js';
import { icon } from '../icons.js';
import { loadGame } from '../data.js';
import { motion } from '../motion.js';
import { openGame } from '../router.js';
import { sectionHead, shareButton, teamMark, strip, emptyState } from '../ui.js';
import { gameView } from '../game-view.js';
import { vsLabel, resultLabel } from '../model.js';
import { celebrate } from '../fx.js';

/** One finished game as a compact card (used in the results strip). */
export function resultCard(game) {
  const win = game.result.win;
  const top = game.leaders?.pts;
  return h(
    'button.result',
    { type: 'button', class: win ? 'is-win' : 'is-loss', 'aria-label': `${dates.monthDay(game.date)}: ${win ? 'win' : 'loss'} ${game.result.tor}-${game.result.opp} ${game.home ? 'against' : 'at'} ${game.opp.name}. Open the box score.`, on: { click: (e) => openGame(game.id, e.currentTarget) } },
    h('span.result__date.t-mono', `${dates.weekday(game.date)} ${dates.monthDay(game.date)}`),
    h('span.result__opp', teamMark(game.opp, { size: 34 }), h('b', vsLabel(game))),
    h('span.result__score', h('i', win ? 'W' : 'L'), h('b', `${game.result.tor}–${game.result.opp}`), game.result.ot ? h('small', game.result.ot > 1 ? `${game.result.ot}OT` : 'OT') : null),
    top ? h('span.result__top.t-mono', `${top.name} ${top.value} pts`) : null,
  );
}

export function createGame() {
  const head = h('div');
  const body = h('div.game-host');
  const more = h('div.game-more');
  const el = h('section.section.section--game#game', { 'aria-labelledby': 'game-title' }, h('div.wrap', head, body, more));

  let data = null;
  let shownId = null; // id of the game currently rendered
  let shownMode = null; // 'final' | 'live'
  let view = null;
  let celebrated = false;
  let token = 0;

  function setHead({ kicker, title, live = false }) {
    clear(head).append(
      sectionHead({
        id: 'game',
        index: '01',
        kicker,
        title,
        actions: live ? null : [shareButton(() => ({ title: document.title, text: kicker, url: `${location.origin}${location.pathname}#/game/${shownId}` }), { text: 'Share this game' })],
      }),
    );
    motion.scan(head);
  }

  async function showFinal(game) {
    const mine = ++token;
    shownId = game.id;
    shownMode = 'final';
    setHead({ kicker: `${game.status.detail} · ${dates.weekday(game.date)} ${dates.monthDay(game.date)} · ${game.venue?.name || ''}`, title: 'Last game' });
    try {
      const detail = await loadGame(game.id);
      if (mine !== token) return;
      view = gameView(detail, { game, mode: 'section' });
      clear(body).append(view.el);
      motion.scan(body);
      motion.refresh();
      if (game.result?.win && !celebrated) {
        celebrated = true;
        // a short burst of red and white the first time a win scrolls into view
        motion.onEnter(view.el, () => celebrate(view.el.querySelector('.sb') || view.el));
      }
    } catch (err) {
      if (mine !== token) return;
      console.error('[game] could not load the last game', err);
      clear(body).append(emptyState('The box score is on its way', 'The full board for this game appears here about an hour or two after the final buzzer.'));
    }
  }

  function showLive(state) {
    const { detail, game, phase } = state;
    const id = detail.id;
    const live = phase === 'live';
    const kicker = live ? `Live · ${detail.status.detail}` : `Final · updating in a moment`;
    if (shownMode === 'live' && shownId === id && view) {
      view.update(detail);
      const k = head.querySelector('.section-head__kicker span:last-child');
      if (k) k.textContent = kicker;
      return;
    }
    token++;
    shownId = id;
    shownMode = 'live';
    setHead({ kicker, title: live ? 'Live now' : 'Final', live: true });
    view = gameView(detail, { game, mode: 'live' });
    clear(body).append(view.el);
    motion.scan(body);
    motion.refresh();
  }

  function renderMore() {
    clear(more);
    const past = data.completed.filter((g) => g.id !== data.lastGame?.id).slice(-14).reverse();
    if (!past.length) return;
    const row = strip(past.map(resultCard), { label: 'Earlier results' });
    more.append(h('div.strip-head', { 'data-reveal': 'up' }, h('p.rule.t-label', h('b', 'Earlier results'), h('span', `${data.completed.length} games played`)), row.nav), row.el, h('p.game-more__foot', { 'data-reveal': 'up' }, h('a.link', { href: '#schedule' }, 'Every game, by month', icon('arrow-down', { size: 16 }))));
    motion.scan(more);
  }

  return {
    id: 'game',
    el,
    update(db) {
      data = db;
      renderMore();
      if (shownMode === 'live') return; // the live board owns the section until the game is published
      const game = db.lastGame;
      if (!game) {
        shownId = null;
        setHead({ kicker: db.meta.season.typeName, title: 'First game' });
        clear(body).append(emptyState('The season has not tipped off yet', 'The first box score lands here after the opening night buzzer.'));
        return;
      }
      if (shownId !== game.id || shownMode !== 'final') showFinal(game);
    },
    onLive(state) {
      if ((state.phase === 'live' || state.phase === 'final') && state.detail) {
        showLive(state);
        if (state.phase === 'final' && state.detail.teams.tor.winner && !celebrated) {
          celebrated = true;
          celebrate(view.el.querySelector('.sb') || view.el, { big: true });
        }
      } else if (shownMode === 'live') {
        shownMode = null;
        shownId = null;
        if (data?.lastGame) showFinal(data.lastGame);
      }
    },
  };
}

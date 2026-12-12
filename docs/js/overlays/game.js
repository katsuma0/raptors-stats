// Game sheet (#/game/<id>): the full board for a finished game, the live board for the one being
// played, and a preview (countdown, calendar buttons, tale of the tape, season series) for games
// still to come.

import { h, dates, fmt, TEAM_ID } from '../util.js';
import { icon } from '../icons.js';
import { bus, db, loadGame } from '../data.js';
import { live } from '../live.js';
import { motion } from '../motion.js';
import { closeOverlay, openGame, currentRoute } from '../router.js';
import { createOverlay } from '../overlay.js';
import { gameView } from '../game-view.js';
import { teamMark, calendarButton, countdown, emptyState, pill, shareButton, resultPill } from '../ui.js';
import { versus } from '../charts.js';
import { vsLabelLong, SEASON_TYPE } from '../model.js';

const typeLabel = (g) => (g.note && /cup/i.test(g.note) ? 'NBA Cup' : SEASON_TYPE[g.seasonType] || 'Game');

function sheetHead(game, data) {
  const list = data.games;
  const i = list.indexOf(game);
  const nav = (delta, label, name) => {
    const target = list[i + delta];
    const b = h('button.btn.btn--ghost.btn--sm', { type: 'button', disabled: !target, 'aria-label': target ? `${label}: ${vsLabelLong(target)}, ${dates.monthDay(target.date)}` : label }, delta < 0 ? icon(name, { size: 16 }) : null, h('span', target ? `${target.home ? 'vs' : '@'} ${target.opp.abbr}` : label), delta > 0 ? icon(name, { size: 16 }) : null);
    b.addEventListener('click', () => target && openGame(target.id));
    return b;
  };
  const counted = data.counted.indexOf(game);
  return h(
    'header.sheet-head',
    h('p.sheet-head__kicker.t-mono', [typeLabel(game), counted >= 0 ? `Game ${counted + 1}` : null, dates.full(game.date), game.venue?.name].filter(Boolean).join(' · ')),
    h('div.sheet-head__nav', nav(-1, 'Previous game', 'arrow-left'), nav(1, 'Next game', 'arrow-right')),
  );
}

/* ───────────── preview of a game still to come ───────────── */
function preview(game, data) {
  const opp = game.opp;
  const tor = data.meta.team;
  const rows = [...data.east, ...data.west];
  const me = rows.find((t) => t.id === TEAM_ID);
  const them = rows.find((t) => t.id === opp.id);
  const side = (team, row, cls) =>
    h(
      `div.pre__team.${cls}`,
      teamMark(team, { size: 96, label: true }),
      h('p.pre__name', team.short || team.name),
      h('p.pre__rec.t-mono', row ? `${row.w}–${row.l} · ${fmt.ordinal(row.seed)} ${data.east.includes(row) ? 'East' : 'West'}` : ''),
    );
  const away = game.home ? side(opp, them, 'is-opp') : side(tor, me, 'is-tor');
  const home = game.home ? side(tor, me, 'is-tor') : side(opp, them, 'is-opp');

  const when = game.status.postponed ? 'Postponed' : game.timeTBD ? 'Time to be announced' : `${dates.time(game.date)} ${dates.tzAbbr(game.date) || ''}`.trim();
  const facts = [
    [icon('calendar', { size: 16 }), `${dates.weekdayLong(game.date)}, ${dates.monthDay(game.date)}`],
    [icon('clock', { size: 16 }), when],
    game.venue?.name ? [icon('pin', { size: 16 }), [game.venue.name, game.venue.city].filter(Boolean).join(', ')] : null,
    game.broadcasts?.length ? [icon('tv', { size: 16 }), game.broadcasts.join(' / ')] : null,
  ].filter(Boolean);

  const cd = !game.status.postponed && !game.timeTBD && new Date(game.date) > new Date() ? countdown(game.date) : null;

  const hero = h(
    'section.pre',
    h('p.pre__tag', pill(dates.relativeDay(game.date) || typeLabel(game), 'accent'), game.home ? pill('Home game', 'white') : pill('On the road', 'muted'), typeLabel(game) !== 'Regular season' ? pill(typeLabel(game), 'gold') : null),
    h('div.pre__mu', away, h('span.pre__at', game.home ? 'vs' : 'at'), home),
    cd ? h('div.pre__clock', h('p.t-label', 'Tip-off in'), cd.el) : null,
    h('ul.pre__facts', facts.map(([ic, text]) => h('li', ic, h('span', text)))),
    h(
      'div.pre__actions',
      game.status.postponed ? null : calendarButton(game, { variant: 'solid', text: 'Add to calendar' }),
      game.links?.espn ? h('a.btn.btn--ghost', { href: game.links.espn, target: '_blank', rel: 'noopener' }, h('span', 'Preview on ESPN'), icon('arrow-up-right', { size: 16 })) : null,
      shareButton(() => ({ title: `Raptors ${game.home ? 'vs' : '@'} ${opp.short}`, text: `${dates.weekday(game.date)} ${dates.monthDay(game.date)}, ${when}`, url: `${location.origin}${location.pathname}#/game/${game.id}` })),
    ),
  );

  const blocks = [hero];

  // tale of the tape from the standings
  if (me && them) {
    const pct = (v) => fmt.winPct(v);
    const tape = versus(
      [
        { label: 'Win %', tor: me.pct, opp: them.pct, display: [pct(me.pct), pct(them.pct)] },
        { label: 'Points per game', tor: me.ppg, opp: them.ppg, display: [fmt.n(me.ppg, 1), fmt.n(them.ppg, 1)] },
        { label: 'Points allowed', tor: me.oppg, opp: them.oppg, display: [fmt.n(me.oppg, 1), fmt.n(them.oppg, 1)], lowerIsBetter: true },
      ],
      { torLabel: 'Raptors', oppLabel: opp.short || opp.abbr, label: `Season comparison: Raptors versus ${opp.name}` },
    );
    const line = (label, a, b) => h('div.pre__line', h('b', a || '—'), h('span.t-mono', label), h('b', b || '—'));
    blocks.push(
      h(
        'section.panel.pre__tape',
        { 'data-in': '' },
        h('header.panel__head', h('h3.panel__title', 'Tale of the tape'), h('span.panel__note', 'Season to date')),
        h(
          'div.panel__body',
          tape,
          h(
            'div.pre__lines',
            line('Last ten', me.l10?.replace('-', '–'), them.l10?.replace('-', '–')),
            line('Streak', me.streak, them.streak),
            line(game.home ? 'Home / road' : 'Road / home', (game.home ? me.home : me.road)?.replace('-', '–'), (game.home ? them.road : them.home)?.replace('-', '–')),
            line('Point diff', fmt.signed(me.diff, 1), fmt.signed(them.diff, 1)),
          ),
        ),
      ),
    );
  }

  // season series
  const meetings = data.games.filter((g) => g.opp.id === opp.id && g.seasonType === game.seasonType);
  const played = meetings.filter((g) => g.result);
  if (meetings.length > 1) {
    const wins = played.filter((g) => g.result.win).length;
    const item = (g) => {
      const b = h(
        'button.pre__meet',
        { type: 'button', class: g.id === game.id ? 'is-this' : null, disabled: g.id === game.id, 'aria-label': `${dates.monthDay(g.date)} ${vsLabelLong(g)}${g.result ? `, ${g.result.win ? 'won' : 'lost'} ${g.result.tor} to ${g.result.opp}` : ''}` },
        h('span.t-mono', `${dates.monthDay(g.date)} · ${g.home ? 'Home' : 'Road'}`),
        g.result ? resultPill(g) : h('b', g.id === game.id ? 'This game' : dates.time(g.date)),
      );
      b.addEventListener('click', () => openGame(g.id));
      return b;
    };
    blocks.push(
      h(
        'section.panel.pre__series',
        h('header.panel__head', h('h3.panel__title', 'Season series'), h('span.panel__note', played.length ? `Raptors ${wins}–${played.length - wins}` : 'First meeting')),
        h('div.panel__body.pre__meets', meetings.map(item)),
      ),
    );
  }

  // who is unavailable
  const hurt = data.roster.filter((p) => p.injury);
  if (hurt.length) {
    blocks.push(
      h(
        'section.panel.pre__inj',
        h('header.panel__head', h('h3.panel__title', 'Raptors injury report'), h('span.panel__note', `${hurt.length} listed`)),
        h('ul.panel__body.pre__hurt', hurt.map((p) => h('li', h('b', p.name), h('span.t-mono', [p.injury.status, p.injury.detail].filter(Boolean).join(' · '))))),
      ),
    );
  }

  return { el: h('div.sheet.sheet--preview', blocks), destroy: () => cd?.destroy?.() };
}

export function createGameOverlay() {
  const overlay = createOverlay({ kind: 'game', label: 'Game', onRequestClose: closeOverlay });
  let token = 0;
  let cleanup = null;
  let liveView = null; // { id, view }

  async function render(id) {
    const my = ++token;
    cleanup?.();
    cleanup = null;
    liveView = null;
    const data = db();
    const game = data?.gamesById.get(id);
    if (!game) {
      overlay.setLabel('Game not found');
      overlay.setContent(h('div.sheet', emptyState('Game not found', 'That game is not on this season’s schedule.', h('button.btn.btn--solid', { type: 'button', on: { click: closeOverlay } }, 'Back to the board'))));
      return;
    }
    overlay.setLabel(`Raptors ${vsLabelLong(game)}, ${dates.monthDay(game.date)}`);
    const head = sheetHead(game, data);

    // being played right now: mirror the live board
    if (live.game?.id === id && live.detail && live.phase !== 'idle' && live.phase !== 'pregame') {
      const view = gameView(live.detail, { game, mode: 'live' });
      liveView = { id, view };
      overlay.setContent(head, h('div.sheet', view.el));
      motion.scan(overlay.body);
      return;
    }

    if (!game.result) {
      const pre = preview(game, data);
      cleanup = pre.destroy;
      overlay.setContent(head, pre.el);
      motion.scan(overlay.body);
      return;
    }

    const host = h('div.sheet', h('p.sheet__loading.t-mono', 'Loading the box score…'));
    overlay.setContent(head, host);
    try {
      const detail = await loadGame(id);
      if (my !== token) return;
      const view = gameView(detail, { game, mode: 'overlay' });
      host.replaceChildren(view.el);
      motion.scan(overlay.body);
    } catch {
      if (my !== token) return;
      host.replaceChildren(
        h(
          'div.sheet__final',
          h('p.sheet__score', h('b', String(game.result.tor)), h('span', '–'), h('b', String(game.result.opp))),
          h('p.t-label', `${game.result.win ? 'Win' : 'Loss'} ${vsLabelLong(game)}`),
          emptyState('The full box score is not in yet', 'It is added automatically a couple of hours after the final buzzer.', game.links?.espn ? h('a.btn.btn--ghost', { href: game.links.espn, target: '_blank', rel: 'noopener' }, 'Open on ESPN ↗') : null),
        ),
      );
    }
  }

  bus.on('live', (state) => {
    if (!overlay.isOpen) return;
    const route = currentRoute();
    if (route?.kind !== 'game') return;
    if (liveView && state.detail && state.game?.id === liveView.id) liveView.view.update(state.detail);
    else if (!liveView && state.game?.id === route.id && state.detail && (state.phase === 'live' || state.phase === 'final')) render(route.id);
  });
  bus.on('data', () => {
    const route = currentRoute();
    if (overlay.isOpen && route?.kind === 'game' && !liveView) render(route.id);
  });

  return {
    async open(id, { from = null } = {}) {
      render(id); // fills the sheet synchronously, then swaps the box score in when it arrives
      await overlay.open({ from });
    },
    async close() {
      token += 1;
      cleanup?.();
      cleanup = null;
      liveView = null;
      await overlay.close();
    },
  };
}

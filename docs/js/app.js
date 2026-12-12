// Entry point: load the data, build every section, start motion, routing, live tracking and
// background refresh.

import { loadData, db, bus, startAutoRefresh } from './data.js';
import { motion } from './motion.js';
import { startRouter, register, parse } from './router.js';
import { live } from './live.js';
import { $, h, clear, wait, dates } from './util.js';
import { vsLabelLong } from './model.js';
import { emptyState } from './ui.js';
import { mountShell, setStatus, setUpdated, watchSections, chant } from './shell.js';
import { createHero } from './sections/hero.js';
import { createGame } from './sections/game.js';
import { createRoster } from './sections/roster.js';
import { createLeaders } from './sections/leaders.js';
import { createSeason } from './sections/season.js';
import { createSchedule } from './sections/schedule.js';
import { createStandings } from './sections/standings.js';
import { createHighlights, createNews } from './sections/media.js';
import { createPlayerOverlay } from './overlays/player.js';
import { createGameOverlay } from './overlays/game.js';

const BASE_TITLE = document.title;
const SHORT_TITLE = BASE_TITLE.split(' — ')[0];

function fail(err) {
  console.error('[app] could not start', err);
  const boot = $('#boot');
  if (!boot) return;
  boot.classList.add('is-error');
  const text = $('#boot-text');
  if (text) text.textContent = 'The board could not load its data. Check your connection and try again.';
  if (!boot.querySelector('.btn')) {
    boot.firstElementChild.append(h('button.btn.btn--solid.btn--md', { type: 'button', on: { click: () => location.reload() } }, h('span', 'Try again')));
  }
}

/** Run a section update without letting one broken section take the page down. */
function safeUpdate(section, data) {
  try {
    section.update(data);
  } catch (err) {
    console.error(`[app] section "${section.id}" failed to render`, err);
    const wrap = section.el.querySelector('.wrap') || section.el;
    if (!wrap.querySelector('.empty')) wrap.append(emptyState('This part of the board is dark', 'Something went wrong drawing this section. The rest of the board is unaffected.'));
  }
}

async function start() {
  mountShell();
  motion.init();

  let data;
  try {
    data = await loadData();
  } catch (err) {
    fail(err);
    return;
  }

  const hero = createHero();
  const game = createGame();
  const sections = [hero, game, createRoster(), createLeaders(), createSeason(), createSchedule(), createStandings(), createHighlights(), createNews()];
  const byId = Object.fromEntries(sections.map((s) => [s.id, s]));

  const main = $('#main');
  clear(main).append(
    hero.el,
    game.el,
    chant(['We the North', 'Let’s go Raptors', 'We the North', 'Defence']),
    byId.roster.el,
    byId.leaders.el,
    byId.season.el,
    chant(['Rep the 6ix', 'We the North', 'True North', 'Let’s go Raptors'], { flip: true }),
    byId.schedule.el,
    byId.standings.el,
    byId.highlights.el,
    byId.news.el,
  );
  for (const section of sections) safeUpdate(section, data);
  motion.scan(document.getElementById('app'));
  watchSections(sections.map((s) => s.id));

  let liveState = { phase: 'idle', game: null, detail: null };
  setStatus(data, liveState);
  setUpdated(data);

  register('player', createPlayerOverlay());
  register('game', createGameOverlay());

  bus.on('data', ({ db: next }) => {
    for (const section of sections) safeUpdate(section, next);
    motion.scan(main);
    setStatus(next, liveState);
    setUpdated(next);
  });

  bus.on('live', (state) => {
    liveState = state;
    for (const section of sections) {
      try {
        section.onLive?.(state);
      } catch (err) {
        console.error(`[app] section "${section.id}" failed on a live update`, err);
      }
    }
    setStatus(db(), state);
    retitle();
  });

  // The tab title follows what is on screen: an open player or game page first, then a live score.
  let route = parse();
  function retitle() {
    const data = db();
    const d = liveState.detail;
    const score = liveState.phase === 'live' && d ? `● ${d.teams.tor.team.abbr} ${d.teams.tor.score}–${d.teams.opp.score} ${d.teams.opp.team.abbr}` : '';
    let page = '';
    if (route?.kind === 'player') page = data?.playersById.get(route.id)?.name || '';
    if (route?.kind === 'game') {
      const g = data?.gamesById.get(route.id);
      if (g) page = `Raptors ${vsLabelLong(g)}, ${dates.monthDay(g.date)}`;
    }
    document.title = [score, page, score || page ? SHORT_TITLE : BASE_TITLE].filter(Boolean).join(' · ');
  }
  bus.on('route', (e) => {
    route = e.route;
    retitle();
  });

  // Lift the boot screen once the display font is ready (never wait long for it).
  await Promise.race([document.fonts?.ready ?? Promise.resolve(), wait(1800)]);
  $('#boot')?.classList.add('is-done');
  hero.intro();

  // A section link opened directly (…/#schedule) lands on its section; overlay routes open themselves.
  if (location.hash.length > 1 && !parse()) {
    const target = document.getElementById(location.hash.slice(1));
    if (target) requestAnimationFrame(() => motion.scrollTo(target, { immediate: true }));
  }

  startRouter();
  live.start();
  startAutoRefresh();
}

start();

// Clips: the official game highlight videos as a vertical, swipeable feed of short parts.
//
// Nothing is downloaded or re-cut: every card plays one stretch (about 30 seconds) of the
// official YouTube video in YouTube's own player, from a start time to an end time. Swipe or
// scroll to the next part; when a part ends the feed moves on by itself. Older games are added
// to the end of the feed as you get there.
//
// Route: #/clips/<videoId> (or #/clips/latest). One YouTube player is reused for every card, so
// sound stays on once it has been turned on.

import { h, clear, dates, $ } from './util.js';
import { icon } from './icons.js';
import { db, loadGame } from './data.js';
import { motion } from './motion.js';
import { closeOverlay, openClips } from './router.js';
import { vsLabel, resultLabel, splitParts, CLIP_PART as PART } from './model.js';


let api = null; // Promise<YT>
function youtubeApi() {
  if (api) return api;
  api = new Promise((resolve, reject) => {
    if (window.YT?.Player) return resolve(window.YT);
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      api = null;
      reject(new Error('YouTube could not be reached'));
    };
    document.head.append(script);
  });
  return api;
}

const mmss = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

export function createShorts() {
  const list = h('div.shorts__list', { role: 'feed', 'aria-label': 'Highlight clips' });
  const host = h('div.shorts__player-host');
  const playerBox = h('div.shorts__player', { 'aria-hidden': 'true' }, host);
  const sound = h('button.shorts__sound', { type: 'button' }, icon('bell', { size: 16 }), h('span', 'Tap for sound'));
  const closeBtn = h('button.shorts__close', { type: 'button', 'aria-label': 'Close clips' }, icon('close', { size: 20 }));
  const el = h('div.shorts', { role: 'dialog', 'aria-modal': 'true', 'aria-label': 'Highlight clips', tabindex: -1, hidden: true }, list, playerBox, closeBtn, sound);
  document.body.append(el);

  let player = null;
  let ready = null;
  let items = []; // { video, game, part, of, start, end, card }
  let active = null;
  let soundOn = false;
  let queue = []; // older completed games still to look at
  let loadingMore = false;
  let tick = null;
  let settleTimer = null;

  closeBtn.addEventListener('click', () => closeOverlay());
  sound.addEventListener('click', () => {
    soundOn = true;
    sound.hidden = true;
    player?.unMute?.();
    player?.setVolume?.(100);
  });
  document.addEventListener('keydown', (e) => {
    if (el.hidden) return;
    if (e.key === 'Escape') closeOverlay();
    if (e.key === 'ArrowDown' || e.key === 'j') step(1, e);
    if (e.key === 'ArrowUp' || e.key === 'k') step(-1, e);
  });

  function step(dir, e) {
    e?.preventDefault();
    const i = items.indexOf(active);
    const next = items[i + dir];
    if (next) next.card.scrollIntoView({ behavior: motion.reduced ? 'auto' : 'smooth', block: 'start' });
  }

  /* ───────── cards ───────── */

  function card(item) {
    const { video, game } = item;
    const result = game?.result ? h('span.shorts__result', { class: game.result.win ? 'is-win' : 'is-loss' }, resultLabel(game)) : null;
    const node = h(
      'article.shorts__card',
      { 'aria-label': `${video.title}, part ${item.part}` },
      h('div.shorts__slot', h('img.shorts__thumb', { src: video.thumb || `https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`, alt: '', loading: 'lazy', decoding: 'async' })),
      h(
        'div.shorts__info',
        h('p.shorts__game', game ? h('b', vsLabel(game)) : null, result, game ? h('span', dates.monthDay(game.date)) : null),
        h('h2.shorts__title', video.title),
        h('p.shorts__part', h('span.shorts__part-n'), h('a', { href: video.url || `https://www.youtube.com/watch?v=${video.id}`, target: '_blank', rel: 'noopener' }, 'Full video on YouTube ↗')),
        h('div.shorts__bar', h('i')),
      ),
    );
    item.card = node;
    labelPart(item);
    return node;
  }

  function labelPart(item) {
    const span = item.card?.querySelector('.shorts__part-n');
    if (!span) return;
    const range = item.end != null ? ` · ${mmss(item.start)}–${mmss(item.end)}` : '';
    span.textContent = item.of ? `Part ${item.part} of ${item.of}${range}` : `Part ${item.part}${range}`;
  }

  const io = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (entry.isIntersecting && entry.intersectionRatio >= 0.6) {
          const item = items.find((it) => it.card === entry.target);
          if (item && item !== active) activate(item);
        }
      }
    },
    { root: list, threshold: [0.6] },
  );

  function add(item, after = null) {
    const node = card(item);
    if (after) {
      after.card.after(node);
      items.splice(items.indexOf(after) + 1, 0, item);
    } else {
      list.append(node);
      items.push(item);
    }
    io.observe(node);
  }

  /* ───────── feed ───────── */

  const seen = new Set();
  function addVideo(video, game) {
    if (!video?.id || seen.has(video.id)) return false;
    seen.add(video.id);
    add({ video, game, part: 1, of: null, start: 0, end: PART, whole: false });
    return true;
  }

  /** Append the highlight videos of older games until a few more cards are waiting. */
  async function more() {
    if (loadingMore) return;
    loadingMore = true;
    try {
      let added = 0;
      while (queue.length && added < 2) {
        const game = queue.shift();
        const detail = await loadGame(game.id).catch(() => null);
        for (const v of detail?.highlights || game.highlights || []) if (v.kind === 'game' && addVideo(v, game)) added += 1;
      }
      if (!items.length) {
        list.append(h('div.shorts__empty', h('h2', 'No clips yet'), h('p', 'Game highlights show up here after the next game.')));
      }
    } finally {
      loadingMore = false;
    }
  }

  /* ───────── player ───────── */

  function place() {
    if (!active) return;
    const slot = active.card.querySelector('.shorts__slot').getBoundingClientRect();
    const box = el.getBoundingClientRect();
    Object.assign(playerBox.style, { left: `${slot.left - box.left}px`, top: `${slot.top - box.top}px`, width: `${slot.width}px`, height: `${slot.height}px` });
  }

  async function ensurePlayer() {
    if (ready) return ready;
    ready = youtubeApi().then(
      (YT) =>
        new Promise((resolve) => {
          player = new YT.Player(host, {
            host: 'https://www.youtube-nocookie.com',
            playerVars: { autoplay: 1, mute: 1, playsinline: 1, rel: 0, modestbranding: 1, controls: 1, iv_load_policy: 3 },
            events: {
              onReady: () => resolve(player),
              onStateChange: onState,
            },
          });
        }),
    );
    return ready;
  }

  function onState(e) {
    const YT = window.YT;
    if (!active) return;
    if (e.data === YT.PlayerState.PLAYING) {
      playerBox.classList.add('is-on');
      if (soundOn) player.unMute();
      expand(active);
    }
    if (e.data === YT.PlayerState.ENDED) next();
  }

  /** Once the length of a video is known, its other parts join the feed right after part 1. */
  function expand(item) {
    if (item.whole) return;
    const d = player.getDuration?.() || 0;
    if (!d) return;
    const parts = splitParts(d);
    const siblings = items.filter((it) => it.video.id === item.video.id);
    for (const it of siblings) it.whole = true;
    const first = siblings[0];
    Object.assign(first, { of: parts.length, start: parts[0].start, end: parts[0].end });
    labelPart(first);
    let prev = first;
    for (let i = 1; i < parts.length; i++) {
      const extra = { video: item.video, game: item.game, part: i + 1, of: parts.length, start: parts[i].start, end: parts[i].end, whole: true };
      add(extra, prev);
      prev = extra;
    }
    if (active === first && first.end !== PART) player.loadVideoById({ videoId: first.video.id, startSeconds: player.getCurrentTime(), endSeconds: first.end });
  }

  function next() {
    const i = items.indexOf(active);
    if (items[i + 1]) items[i + 1].card.scrollIntoView({ behavior: motion.reduced ? 'auto' : 'smooth', block: 'start' });
  }

  async function activate(item) {
    if (item === active) return;
    active = item;
    for (const it of items) it.card.classList.toggle('is-active', it === item);
    playerBox.classList.remove('is-on');
    const i = items.indexOf(item);
    if (items.length - i < 4) more();
    history.replaceState(history.state, '', `#/clips/${item.video.id}`);
    await ensurePlayer().catch(() => null);
    if (!player || active !== item) return;
    place();
    player.loadVideoById({ videoId: item.video.id, startSeconds: item.start, endSeconds: item.end ?? undefined });
    if (!soundOn) player.mute();
    clearInterval(tick);
    const bar = item.card.querySelector('.shorts__bar i');
    tick = setInterval(() => {
      if (active !== item || !player?.getCurrentTime) return;
      const t = player.getCurrentTime();
      const end = item.end ?? player.getDuration?.() ?? 0;
      if (end > item.start) bar.style.transform = `scaleX(${Math.min(1, Math.max(0, (t - item.start) / (end - item.start))).toFixed(3)})`;
      // a safety net for players that run past the end time
      if (item.end != null && t >= item.end + 0.6) next();
    }, 250);
  }

  // While the list is moving the player hides, so the thumbnails scroll; it comes back on the card that settles.
  list.addEventListener(
    'scroll',
    () => {
      playerBox.classList.add('is-moving');
      clearTimeout(settleTimer);
      settleTimer = setTimeout(() => {
        playerBox.classList.remove('is-moving');
        place();
      }, 140);
    },
    { passive: true },
  );
  window.addEventListener('resize', () => place());

  /* ───────── open / close ───────── */

  return {
    async open(id) {
      const data = db();
      if (!data) return;
      el.hidden = false;
      document.documentElement.classList.add('has-shorts');
      motion.lock();
      if (!items.length) {
        queue = [...data.completed].reverse();
        // a video asked for by address goes first
        if (id && id !== 'latest') {
          const known = (data.highlights || []).find((v) => v.id === id);
          if (known) addVideo(known, known.gameId ? data.gamesById.get(known.gameId) : null);
        }
        for (const v of data.highlights || []) if (v.kind === 'game') addVideo(v, data.gamesById.get(v.gameId));
        await more();
      }
      el.focus?.();
      const start = items.find((it) => it.video.id === id) || items[0];
      if (start) {
        start.card.scrollIntoView({ block: 'start' });
        activate(start);
      }
    },
    close() {
      el.hidden = true;
      document.documentElement.classList.remove('has-shorts');
      clearInterval(tick);
      active = null;
      player?.pauseVideo?.();
      playerBox.classList.remove('is-on');
      motion.unlock();
    },
  };
}

/** A button that opens the clip feed. */
export function shortsButton({ text = 'Watch clips', variant = 'solid', videoId = 'latest' } = {}) {
  const a = h('a.btn.btn--' + variant, { href: `#/clips/${videoId}` }, icon('film', { size: 16 }), h('span', text));
  a.addEventListener('click', (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
    e.preventDefault();
    openClips(videoId, a);
  });
  return a;
}

export const hasShorts = () => !!$('.shorts');

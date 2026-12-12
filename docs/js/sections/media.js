// Highlights (official YouTube clips, grouped by game) and the news wire (headlines that link out).

import { h, clear, dates, img, ytThumb } from '../util.js';
import { icon } from '../icons.js';
import { motion } from '../motion.js';
import { openGame } from '../router.js';
import { playVideo } from '../overlay.js';
import { sectionHead, teamMark, resultPill, strip, emptyState } from '../ui.js';
import { vsLabelLong } from '../model.js';

const KIND_LABEL = { game: 'Game highlights', extended: 'Extended highlights', postgame: 'Post-game', player: 'Player highlights', other: 'From the team' };

/* ───────────── a clip card ───────────── */
function thumb(video, { big = false } = {}) {
  const el = img(big ? ytThumb(video.id, 'maxres') : video.thumb || ytThumb(video.id, 'hq'), '', { width: big ? 1280 : 480, height: big ? 720 : 360 });
  if (big) {
    // YouTube answers a missing max-res thumbnail with a 120px placeholder: fall back to the standard one.
    const fallback = () => {
      if (el.dataset.fallback) return;
      el.dataset.fallback = '1';
      el.classList.remove('is-broken');
      el.src = video.thumb || ytThumb(video.id, 'hq');
    };
    el.addEventListener('load', () => el.naturalWidth > 0 && el.naturalWidth <= 120 && fallback());
    el.addEventListener('error', fallback);
  }
  return el;
}

function reel(video, { big = false, label = null } = {}) {
  const el = h(
    'button.reel',
    { type: 'button', class: big ? 'reel--big' : null, 'aria-label': `Play video: ${video.title}` },
    h('span.reel__thumb', thumb(video, { big }), h('span.reel__play', icon('play', { size: big ? 30 : 20 })), label ? h('span.reel__kind.t-label', label) : null),
    h('span.reel__meta', h('span.reel__channel.t-mono', `${video.channel} · ${dates.ago(video.publishedAt)}`), h('span.reel__title', video.title)),
  );
  el.addEventListener('click', () => playVideo(video, el));
  return el;
}

/* ───────────── highlights ───────────── */
export function createHighlights() {
  const head = h('div');
  const body = h('div.reels');
  const el = h('section.section.section--highlights#highlights', { 'aria-labelledby': 'highlights-title' }, h('div.wrap', head, body));

  return {
    id: 'highlights',
    el,
    update(db) {
      const videos = db.highlights || [];
      const channelUrl = db.meta.highlights?.channelUrl || 'https://www.youtube.com/@raptors';
      const channel = h('a.btn.btn--ghost', { href: channelUrl, target: '_blank', rel: 'noopener' }, icon('film', { size: 18 }), h('span', 'Raptors on YouTube'), icon('arrow-up-right', { size: 16 }));
      clear(head).append(
        sectionHead({
          id: 'highlights',
          index: '07',
          kicker: 'Official clips · straight from the team and the league',
          title: ['The ', h('em', 'highlights')],
          lede: 'New clips appear on their own once they are posted after each game.',
          actions: channel,
        }),
      );
      clear(body);

      if (!videos.length) {
        body.append(emptyState('No clips yet', 'Highlights show up here shortly after each final buzzer.', h('a.btn.btn--solid', { href: channelUrl, target: '_blank', rel: 'noopener' }, 'Open the Raptors channel')));
        motion.scan(el);
        return;
      }

      // group by game, newest game first
      const byGame = new Map();
      const loose = [];
      for (const v of videos) {
        const game = v.gameId ? db.gamesById.get(v.gameId) : null;
        if (!game) {
          loose.push(v);
          continue;
        }
        if (!byGame.has(game.id)) byGame.set(game.id, { game, videos: [] });
        byGame.get(game.id).videos.push(v);
      }
      const order = ['game', 'extended', 'player', 'postgame', 'other'];
      const groups = [...byGame.values()].sort((a, b) => new Date(b.game.date) - new Date(a.game.date));
      for (const g of groups) g.videos.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind) || new Date(a.publishedAt) - new Date(b.publishedAt));

      const gameHead = (game, nav = null) => {
        const btn = h(
          'button.reels__game',
          { type: 'button', 'aria-label': `${dates.monthDay(game.date)} ${vsLabelLong(game)}: open the box score` },
          teamMark(game.opp, { size: 40 }),
          h('span.reels__game-text', h('b', vsLabelLong(game)), h('span.t-mono', `${dates.weekday(game.date)} ${dates.monthDay(game.date)}`)),
          resultPill(game),
          h('span.link', 'Box score', icon('arrow-right', { size: 16 })),
        );
        btn.addEventListener('click', () => openGame(game.id, btn));
        return h('div.reels__head', { 'data-reveal': 'up' }, btn, nav);
      };

      // the latest game leads: big player + the rest of that night's clips
      const lead = groups[0];
      if (lead) {
        const [first, ...rest] = lead.videos;
        body.append(
          gameHead(lead.game),
          h(
            'div.reels__lead',
            { 'data-reveal-group': '', 'data-stagger': '0.07' },
            reel(first, { big: true, label: KIND_LABEL[first.kind] }),
            rest.length ? h('div.reels__side', rest.slice(0, 3).map((v) => reel(v, { label: KIND_LABEL[v.kind] }))) : null,
          ),
        );
        for (const node of body.querySelectorAll('.reels__lead .reel')) node.dataset.reveal = 'up';
      }

      for (const g of groups.slice(1, 7)) {
        const row = strip(
          g.videos.map((v) => reel(v, { label: KIND_LABEL[v.kind] })),
          { label: `Clips: ${vsLabelLong(g.game)}, ${dates.monthDay(g.game.date)}` },
        );
        row.el.dataset.reveal = 'up';
        body.append(gameHead(g.game, row.nav), row.el);
      }

      if (loose.length) {
        const row = strip(
          loose.slice(0, 12).map((v) => reel(v)),
          { label: 'More from the Raptors channel' },
        );
        row.el.dataset.reveal = 'up';
        body.append(h('div.strip-head.reels__more', { 'data-reveal': 'up' }, h('p.rule.t-label', h('b', 'More from the team'), h('span', 'Shows, interviews and everything else')), row.nav), row.el);
      }
      motion.scan(el);
    },
  };
}

/* ───────────── news wire ───────────── */
const TYPE_LABEL = { Recap: 'Recap', Preview: 'Preview', HeadlineNews: 'News', Story: 'Story', Media: 'Video' };

function story(a, { big = false } = {}) {
  return h(
    'a.story',
    { href: a.url, target: '_blank', rel: 'noopener', class: [big ? 'story--big' : null, a.image ? null : 'story--plain'], 'data-reveal': 'up' },
    h('span.story__media', a.image ? img(a.image, '', { width: 600, height: 400 }) : null, h('span.story__type.t-label', TYPE_LABEL[a.type] || 'News')),
    h(
      'span.story__body',
      h('span.story__when.t-mono', dates.ago(a.published)),
      h('span.story__title', a.headline),
      a.description && big ? h('span.story__desc', a.description) : null,
      h('span.story__src.t-mono', 'ESPN', icon('arrow-up-right', { size: 14 })),
    ),
  );
}

export function createNews() {
  const head = h('div');
  const body = h('div.wire');
  const el = h('section.section.section--news#news', { 'aria-labelledby': 'news-title' }, h('div.wrap', head, body));

  return {
    id: 'news',
    el,
    update(db) {
      const list = (db.news || []).slice(0, 9);
      el.hidden = !list.length;
      if (!list.length) return;
      clear(head).append(
        sectionHead({
          id: 'news',
          index: '08',
          kicker: 'Headlines · every story opens at its source',
          title: ['The ', h('em', 'wire')],
        }),
      );
      clear(body).append(h('div.wire__grid', { 'data-reveal-group': '', 'data-stagger': '0.05' }, list.map((a, i) => story(a, { big: i === 0 }))));
      motion.scan(el);
    },
  };
}

// Full-screen overlay shell shared by the player sheet, the game sheet and the video player.
// Handles: scroll locking, focus trap + restore, Escape / backdrop / close button, the iris
// reveal that grows from the element that was clicked, and `inert` on the page behind.

import { h, clear } from './util.js';
import { motion } from './motion.js';

const stack = [];

export function createOverlay({ kind, label, onRequestClose }) {
  const scroll = h('div.overlay__scroll', { 'data-lenis-prevent': true });
  const closeBtn = h('button.overlay__close', { type: 'button', 'aria-label': 'Close' }, h('span', { 'aria-hidden': 'true' }, '✕'), h('span.overlay__close-label', 'Close'));
  const panel = h('div.overlay__panel', { tabindex: -1 }, closeBtn, scroll);
  const backdrop = h('div.overlay__backdrop');
  const el = h(`div.overlay.overlay--${kind}`, { role: 'dialog', 'aria-modal': 'true', 'aria-label': label, hidden: true }, backdrop, panel);
  document.body.append(el);

  let open = false;
  let restoreFocus = null;
  let tl = null;

  const requestClose = () => (onRequestClose ? onRequestClose() : api.close());
  closeBtn.addEventListener('click', requestClose);
  backdrop.addEventListener('click', requestClose);

  function onKey(e) {
    if (stack.at(-1) !== api) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      requestClose();
      return;
    }
    if (e.key !== 'Tab') return;
    const focusables = Array.from(panel.querySelectorAll('a[href],button:not([disabled]),input,select,textarea,iframe,[tabindex]:not([tabindex="-1"])')).filter((n) => n.offsetParent !== null);
    if (!focusables.length) return;
    const first = focusables[0];
    const last = focusables.at(-1);
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  }

  function originOf(from) {
    if (!from?.getBoundingClientRect) return { x: innerWidth / 2, y: innerHeight * 0.6 };
    const r = from.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  }

  const api = {
    el,
    panel,
    body: scroll,
    get isOpen() {
      return open;
    },
    setLabel(text) {
      el.setAttribute('aria-label', text);
    },
    setContent(...nodes) {
      clear(scroll);
      scroll.append(...nodes);
      scroll.scrollTop = 0;
    },
    /** Open (or, when already open, just swap content with a quick cross-fade). */
    async open({ from = null } = {}) {
      if (open) {
        if (motion.enabled) motion.gsap.fromTo(scroll, { autoAlpha: 0, y: 16 }, { autoAlpha: 1, y: 0, duration: 0.45, clearProps: 'all' });
        return;
      }
      open = true;
      restoreFocus = document.activeElement;
      stack.push(api);
      el.hidden = false;
      motion.lock();
      document.getElementById('app')?.setAttribute('inert', '');
      document.addEventListener('keydown', onKey);
      const { x, y } = originOf(from);
      el.style.setProperty('--ox', `${x}px`);
      el.style.setProperty('--oy', `${y}px`);
      if (motion.enabled) {
        tl?.kill();
        tl = motion.gsap.timeline();
        tl.fromTo(backdrop, { autoAlpha: 0 }, { autoAlpha: 1, duration: 0.4, ease: 'power2.out' }, 0);
        tl.fromTo(panel, { clipPath: `circle(0% at ${x}px ${y}px)` }, { clipPath: `circle(150% at ${x}px ${y}px)`, duration: 0.9, ease: 'power3.inOut', clearProps: 'clipPath' }, 0);
        tl.fromTo(scroll, { y: 40, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration: 0.7, ease: 'expo.out', clearProps: 'transform,opacity,visibility' }, 0.25);
      }
      el.classList.add('is-open');
      requestAnimationFrame(() => panel.focus({ preventScroll: true }));
    },
    async close() {
      if (!open) return;
      open = false;
      stack.splice(stack.indexOf(api), 1);
      document.removeEventListener('keydown', onKey);
      el.classList.remove('is-open');
      const finish = () => {
        el.hidden = true;
        clear(scroll);
        motion.unlock();
        if (!stack.length) document.getElementById('app')?.removeAttribute('inert');
        restoreFocus?.focus?.({ preventScroll: true });
        restoreFocus = null;
      };
      if (motion.enabled) {
        tl?.kill();
        await new Promise((resolve) => {
          tl = motion.gsap.timeline({ onComplete: resolve });
          tl.to(panel, { yPercent: 6, autoAlpha: 0, duration: 0.35, ease: 'power2.in' }, 0);
          tl.to(backdrop, { autoAlpha: 0, duration: 0.35, ease: 'power2.in' }, 0);
        });
        motion.gsap.set([panel, backdrop], { clearProps: 'all' });
      }
      finish();
    },
  };
  return api;
}

/* ───────────────────────── video player ───────────────────────── */

let videoOverlay = null;

/** Play a YouTube highlight in a lightbox. `video` is a Highlight from the data contract. */
export function playVideo(video, from = null) {
  if (!videoOverlay) videoOverlay = createOverlay({ kind: 'video', label: 'Video player' });
  const src = `https://www.youtube-nocookie.com/embed/${encodeURIComponent(video.id)}?autoplay=1&rel=0&playsinline=1&modestbranding=1`;
  videoOverlay.setLabel(video.title || 'Video player');
  videoOverlay.setContent(
    h(
      'div.video',
      h('div.video__frame', h('iframe', { src, title: video.title || 'Highlight video', allow: 'accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share', allowfullscreen: true, referrerpolicy: 'strict-origin-when-cross-origin' })),
      h(
        'div.video__meta',
        h('div', h('p.video__channel', video.channel || 'YouTube'), h('h2.video__title', video.title || '')),
        h('a.btn.btn--ghost', { href: video.url || `https://www.youtube.com/watch?v=${video.id}`, target: '_blank', rel: 'noopener' }, 'Watch on YouTube ↗'),
      ),
    ),
  );
  videoOverlay.open({ from });
}

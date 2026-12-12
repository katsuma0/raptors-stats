// Motion system: scroll-linked effects (GSAP ScrollTrigger) and a small
// declarative vocabulary so markup can opt into effects without bespoke code.
//
//   data-reveal="up|down|left|right|fade|scale|clip|wipe"   entrance when scrolled into view
//       data-delay="0.1"  data-duration="1.1"
//   data-reveal-group        children with data-reveal enter together, staggered in DOM order
//   data-split="chars|words|lines"   masked kinetic text reveal
//   data-count="27.4"  data-decimals="1"  data-prefix  data-suffix  data-signed  data-strip  data-group   number count-up
//   data-scrub               sets --p (0 → 1) on the element as it crosses the viewport; use it in CSS calc()
//   data-parallax="0.2"      drifts against the scroll (fraction of 120px)
//   data-marquee="60"        endless ticker (px/s); scroll velocity speeds it up; data-reverse flips it
//   data-magnetic            pulls toward the pointer (desktop)
//   data-tilt                3D tilt + --mx/--my for glare (desktop)
//   data-draw                SVG path draws itself on entrance
//   data-pin-x               pinned horizontal scroll on desktop, native swipe on touch
//   data-in                  no effect of its own: just receives `is-in` when scrolled into view
//                            (charts inside it then play their entrance, see css/viz.css)
//
// Anything revealed also receives the class `is-in`; chart entrances (css/viz.css) key off it.
// With prefers-reduced-motion (or ?still in the URL) nothing is hidden and nothing moves.

import { prefersReducedMotion, isTouch, clamp, debounce, fmt } from './util.js';

const g = () => window.gsap;

const state = {
  ready: false,
  enabled: false, // GSAP present and motion allowed
  reduced: false,
  touch: false,
  lenis: null,
  io: null,
  seen: new WeakSet(),
  locks: 0,
  marquees: new Set(),
  velocity: 0,
};

/** querySelectorAll that also considers `root` itself. */
const all = (root, sel) => {
  const list = Array.from(root.querySelectorAll(sel));
  if (root.nodeType === 1 && root.matches(sel)) list.unshift(root);
  return list;
};

const EASE = { out: 'expo.out', inOut: 'power3.inOut', back: 'back.out(1.6)', soft: 'power2.out' };

/* ───────────────────────── setup ───────────────────────── */

function init() {
  if (state.ready) return motion;
  state.ready = true;
  state.reduced = prefersReducedMotion();
  state.touch = isTouch();
  const gsap = g();
  const root = document.documentElement;
  root.classList.toggle('is-touch', state.touch);

  if (!gsap || state.reduced) {
    root.classList.add('no-motion');
    return motion;
  }

  state.enabled = true;
  root.classList.add('has-motion');
  const { ScrollTrigger, SplitText, Flip, CustomEase, DrawSVGPlugin, ScrambleTextPlugin } = window;
  gsap.registerPlugin(...[ScrollTrigger, SplitText, Flip, CustomEase, DrawSVGPlugin, ScrambleTextPlugin].filter(Boolean));
  gsap.defaults({ ease: EASE.out, duration: 0.9 });
  gsap.config({ nullTargetWarn: false });
  ScrollTrigger.config({ ignoreMobileResize: true });

  // Scrolling stays native everywhere: the browser scrolls on its own thread, so it never waits
  // for script and never lags behind the wheel or finger.

  // Scroll signals. Only the progress bar is restyled on every frame; the classes on the root change
  // a few times per scroll at most (a style change on the root restyles the whole page).
  let lastDir = 0;
  let scrolled = null;
  const bar = document.querySelector('.nav__progress');
  ScrollTrigger.create({
    start: 0,
    end: 'max',
    onUpdate(self) {
      bar?.style.setProperty('transform', `scaleX(${self.progress.toFixed(4)})`);
      state.velocity = clamp(self.getVelocity() / 2500, -1, 1);
      const y = self.scroll();
      const dir = y < 120 ? -1 : self.direction;
      if (dir !== lastDir) {
        lastDir = dir;
        root.classList.toggle('is-scrolling-down', dir === 1);
      }
      if (scrolled !== y > 40) {
        scrolled = y > 40;
        root.classList.toggle('is-scrolled', scrolled);
      }
    },
  });
  gsap.ticker.add(() => {
    state.velocity *= 0.9;
  });

  // One observer for every entrance.
  state.io = new IntersectionObserver(onIntersect, { rootMargin: '0px 0px -10% 0px', threshold: 0.01 });

  // In-page anchors glide instead of jumping.
  document.addEventListener('click', (e) => {
    const a = e.target.closest?.('a[href^="#"]');
    if (!a || e.defaultPrevented || e.metaKey || e.ctrlKey) return;
    const hash = a.getAttribute('href');
    if (hash.length < 2 || hash.startsWith('#/') || a.hasAttribute('data-page-link')) return;
    const target = document.getElementById(hash.slice(1));
    if (!target || target.closest('.page[hidden]')) return;
    e.preventDefault();
    scrollTo(target);
    history.replaceState(history.state, '', hash);
  });

  window.addEventListener('resize', debounce(() => refresh(), 200));
  document.fonts?.ready.then(() => refresh());
  return motion;
}

/* ───────────────────────── entrances ───────────────────────── */

const FROM = {
  up: { y: 48, autoAlpha: 0 },
  down: { y: -48, autoAlpha: 0 },
  left: { x: 64, autoAlpha: 0 },
  right: { x: -64, autoAlpha: 0 },
  fade: { autoAlpha: 0 },
  scale: { scale: 0.9, autoAlpha: 0 },
  clip: { clipPath: 'inset(100% 0% 0% 0%)' },
  wipe: { clipPath: 'inset(0% 100% 0% 0%)' },
};
const TO_CLIP = 'inset(0% 0% 0% 0%)';

function prepare(el) {
  const type = el.dataset.reveal || 'up';
  const from = FROM[type] || FROM.up;
  g().set(el, from);
  el.__reveal = type;
}

function play(el, delay = 0) {
  const type = el.__reveal || 'up';
  const from = FROM[type] || FROM.up;
  const vars = { delay: delay + Number(el.dataset.delay || 0), duration: Number(el.dataset.duration || (from.clipPath ? 1.2 : 1)), ease: EASE.out, overwrite: 'auto' };
  if (from.clipPath) vars.clipPath = TO_CLIP;
  else Object.assign(vars, { x: 0, y: 0, scale: 1, autoAlpha: 1 });
  vars.onStart = () => el.classList.add('is-in');
  vars.onComplete = () => g().set(el, { clearProps: 'transform,clipPath,willChange' });
  g().to(el, vars);
}

function onIntersect(entries) {
  // Elements entering in the same frame cascade top-to-bottom, left-to-right.
  const entering = entries.filter((e) => e.isIntersecting).sort((a, b) => a.boundingClientRect.top - b.boundingClientRect.top || a.boundingClientRect.left - b.boundingClientRect.left);
  let i = 0;
  for (const entry of entering) {
    const el = entry.target;
    state.io.unobserve(el);
    if (el.__group) {
      el.classList.add('is-in');
      el.__group.forEach((child, n) => play(child, n * Number(el.dataset.stagger || 0.07)));
    } else if (el.__enter) {
      el.classList.add('is-in');
      el.__enter(el);
    } else {
      play(el, Math.min(i, 8) * 0.06);
      i += 1;
    }
  }
}

function wireReveals(root) {
  for (const group of all(root, '[data-reveal-group]')) {
    if (state.seen.has(group)) continue;
    state.seen.add(group);
    const kids = Array.from(group.querySelectorAll('[data-reveal]')).filter((k) => k.closest('[data-reveal-group]') === group);
    for (const k of kids) {
      state.seen.add(k);
      prepare(k);
    }
    group.__group = kids;
    state.io.observe(group);
  }
  for (const el of all(root, '[data-reveal]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    prepare(el);
    state.io.observe(el);
  }
}

/** [data-in]: a plain "has been seen" marker for CSS-driven entrances (charts, meters, bars). */
function wireIns(root) {
  for (const el of all(root, '[data-in]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    if (!el.__enter) el.__enter = () => {};
    state.io.observe(el);
  }
}

/* ───────────────────────── kinetic text ───────────────────────── */

function wireSplits(root) {
  const { SplitText } = window;
  for (const el of all(root, '[data-split]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    if (!SplitText) {
      el.classList.add('is-in');
      continue;
    }
    const type = el.dataset.split || 'chars';
    const unit = type === 'lines' ? 'lines' : type === 'words' ? 'words' : 'chars';
    g().set(el, { autoAlpha: 0 });
    el.__enter = () => {
      g().set(el, { autoAlpha: 1 });
      SplitText.create(el, {
        type: unit === 'chars' ? 'words,chars' : unit === 'lines' ? 'lines' : 'words',
        mask: unit,
        autoSplit: unit === 'lines',
        onSplit(self) {
          return g().from(self[unit], {
            yPercent: 110,
            rotate: unit === 'chars' ? 4 : 0,
            duration: unit === 'chars' ? 0.9 : 1.05,
            stagger: unit === 'chars' ? 0.022 : unit === 'words' ? 0.05 : 0.09,
            delay: Number(el.dataset.delay || 0),
            ease: EASE.out,
          });
        },
      });
    };
    state.io.observe(el);
  }
}

/* ───────────────────────── numbers ───────────────────────── */

function formatCount(el, v) {
  const decimals = Number(el.dataset.decimals || 0);
  let text = el.dataset.signed != null ? fmt.signed(v, decimals) : Math.abs(v).toFixed(decimals);
  if (el.dataset.signed == null && v < 0) text = `−${text}`;
  if (el.dataset.strip != null) text = text.replace(/^0(?=\.)/, '');
  if (el.dataset.group != null) text = text.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${el.dataset.prefix || ''}${text}${el.dataset.suffix || ''}`;
}

/** Count an element up to a value. Works on [data-count] automatically; call directly for live updates. */
function countTo(el, value, { duration = 1.4, from = null } = {}) {
  const target = Number(value);
  if (Number.isNaN(target)) return;
  const start = from ?? Number(el.__count ?? 0);
  el.__count = target;
  el.setAttribute('aria-label', formatCount(el, target));
  if (!state.enabled || start === target) {
    el.textContent = formatCount(el, target);
    return;
  }
  const proxy = { v: start };
  g().to(proxy, {
    v: target,
    duration,
    ease: 'power3.out',
    overwrite: true,
    onUpdate: () => {
      el.textContent = formatCount(el, proxy.v);
    },
    onComplete: () => {
      el.textContent = formatCount(el, target);
    },
  });
}

function wireCounts(root) {
  for (const el of all(root, '[data-count]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    const value = Number(el.dataset.count);
    el.setAttribute('aria-label', formatCount(el, value));
    if (!state.enabled) {
      el.textContent = formatCount(el, value);
      continue;
    }
    el.textContent = formatCount(el, 0);
    el.__count = 0;
    el.__enter = () => countTo(el, value, { duration: Number(el.dataset.duration || 1.6), from: 0 });
    state.io.observe(el);
  }
}

/* ───────────────────────── scroll-linked ───────────────────────── */

function wireScrubs(root) {
  const { ScrollTrigger } = window;
  for (const el of all(root, '[data-scrub]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    ScrollTrigger.create({
      trigger: el,
      start: el.dataset.scrubStart || 'top bottom',
      end: el.dataset.scrubEnd || 'bottom top',
      onUpdate: (self) => el.style.setProperty('--p', self.progress.toFixed(4)),
    });
  }
  for (const el of all(root, '[data-parallax]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    const amount = Number(el.dataset.parallax || 0.2) * (state.touch ? 60 : 120);
    g().fromTo(
      el,
      { y: amount },
      { y: -amount, ease: 'none', scrollTrigger: { trigger: el.closest('[data-parallax-root]') || el, start: 'top bottom', end: 'bottom top', scrub: true } },
    );
  }
  for (const el of all(root, '[data-draw]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    if (!window.DrawSVGPlugin) continue;
    const paths = el.matches('path,line,polyline,circle,rect') ? [el] : Array.from(el.querySelectorAll('path,line,polyline,circle'));
    g().set(paths, { drawSVG: '0%' });
    el.__enter = () => g().to(paths, { drawSVG: '100%', duration: Number(el.dataset.duration || 1.6), stagger: 0.08, ease: EASE.inOut });
    state.io.observe(el);
  }
  for (const el of all(root, '[data-pin-x]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    const track = el.querySelector('[data-pin-track]') || el.firstElementChild;
    if (!track || state.touch || !window.matchMedia('(min-width: 1024px)').matches) {
      el.classList.add('is-swipe');
      continue;
    }
    const distance = () => Math.max(0, track.scrollWidth - el.clientWidth);
    g().to(track, {
      x: () => -distance(),
      ease: 'none',
      scrollTrigger: { trigger: el, start: 'center center', end: () => `+=${distance()}`, pin: true, scrub: 0.6, invalidateOnRefresh: true, anticipatePin: 1 },
    });
  }
}

/* ───────────────────────── marquee ───────────────────────── */

function wireMarquees(root) {
  for (const el of all(root, '[data-marquee]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    const inner = el.firstElementChild;
    if (!inner) continue;
    // Repeat the content until it covers the row twice, so the loop is seamless.
    const unit = inner.cloneNode(true);
    unit.setAttribute('aria-hidden', 'true');
    const fill = () => {
      const need = Math.ceil((el.clientWidth * 2) / Math.max(inner.offsetWidth, 1)) + 1;
      while (el.children.length < need) el.append(unit.cloneNode(true));
    };
    fill();
    const item = { el, inner, x: 0, speed: Number(el.dataset.marquee || 60) * (el.dataset.reverse != null ? -1 : 1), visible: false, fill };
    new IntersectionObserver(([entry]) => (item.visible = entry.isIntersecting), { rootMargin: '100px' }).observe(el);
    state.marquees.add(item);
  }
  if (state.marquees.size && !state.marqueeTicking) {
    state.marqueeTicking = true;
    let last = performance.now();
    g().ticker.add(() => {
      const now = performance.now();
      const dt = Math.min(0.05, (now - last) / 1000);
      last = now;
      for (const m of state.marquees) {
        if (!m.visible) continue;
        const w = m.inner.offsetWidth || 1;
        const boost = 1 + Math.abs(state.velocity) * 6;
        m.x -= m.speed * boost * dt * (state.velocity < -0.05 ? -1 : 1);
        m.x = ((m.x % w) - w) % w; // keep in (−w, 0]
        const x = Math.round(m.x * 2) / 2;
        if (x !== m.drawn) {
          m.drawn = x;
          for (const child of m.el.children) child.style.transform = `translate3d(${x}px,0,0)`;
        }
      }
    });
  }
}

/* ───────────────────────── pointer effects ───────────────────────── */

function wirePointer(root) {
  if (state.touch) return;
  for (const el of all(root, '[data-magnetic]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    const strength = Number(el.dataset.magnetic || 0.3);
    const xTo = g().quickTo(el, 'x', { duration: 0.5, ease: 'power3.out' });
    const yTo = g().quickTo(el, 'y', { duration: 0.5, ease: 'power3.out' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      xTo((e.clientX - r.left - r.width / 2) * strength);
      yTo((e.clientY - r.top - r.height / 2) * strength);
    });
    el.addEventListener('pointerleave', () => {
      g().to(el, { x: 0, y: 0, duration: 0.9, ease: 'elastic.out(1, 0.4)', overwrite: true });
    });
  }
  for (const el of all(root, '[data-tilt]')) {
    if (state.seen.has(el)) continue;
    state.seen.add(el);
    const max = Number(el.dataset.tilt || 7);
    const rx = g().quickTo(el, 'rotationX', { duration: 0.6, ease: 'power3.out' });
    const ry = g().quickTo(el, 'rotationY', { duration: 0.6, ease: 'power3.out' });
    g().set(el, { transformPerspective: 900, transformStyle: 'preserve-3d' });
    el.addEventListener('pointermove', (e) => {
      const r = el.getBoundingClientRect();
      const px = (e.clientX - r.left) / r.width;
      const py = (e.clientY - r.top) / r.height;
      ry((px - 0.5) * 2 * max);
      rx(-(py - 0.5) * 2 * max);
      el.style.setProperty('--mx', px.toFixed(3));
      el.style.setProperty('--my', py.toFixed(3));
      el.classList.add('is-tilting');
    });
    el.addEventListener('pointerleave', () => {
      rx(0);
      ry(0);
      el.classList.remove('is-tilting');
    });
  }
}

/* ───────────────────────── public helpers ───────────────────────── */

/** Wire every declarative effect inside `root`. Safe to call again after rendering new content. */
function scan(root = document) {
  if (!state.ready) init();
  if (!state.enabled) {
    // Static mode: final values, everything "in".
    for (const el of all(root, '[data-count]')) {
      el.textContent = formatCount(el, Number(el.dataset.count));
    }
    for (const el of all(root, '[data-reveal],[data-reveal-group],[data-split],[data-draw],[data-in]')) el.classList.add('is-in');
    for (const el of all(root, '[data-pin-x]')) el.classList.add('is-swipe');
    for (const el of all(root, '[data-scrub]')) el.style.setProperty('--p', '0.5');
    return;
  }
  wireReveals(root);
  wireIns(root);
  wireSplits(root);
  wireCounts(root);
  wireScrubs(root);
  wireMarquees(root);
  wirePointer(root);
  refresh();
}

const refresh = debounce(() => {
  if (state.enabled) window.ScrollTrigger.refresh();
}, 120);

/** Animate freshly rendered elements right away (e.g. after a filter or tab change). */
function enter(els, { y = 24, stagger = 0.035, duration = 0.7, delay = 0 } = {}) {
  const list = Array.from(els);
  for (const el of list) el.classList.add('is-in');
  if (!state.enabled || !list.length) return;
  g().fromTo(list, { y, autoAlpha: 0 }, { y: 0, autoAlpha: 1, duration, stagger, delay, ease: EASE.out, clearProps: 'transform,opacity,visibility', overwrite: true });
}

/** Animate a layout change (sorting, filtering) with FLIP. `mutate` performs the DOM change. */
function flip(targets, mutate, { duration = 0.7, stagger = 0.015 } = {}) {
  const { Flip } = window;
  if (!state.enabled || !Flip) {
    mutate();
    return;
  }
  const flipState = Flip.getState(targets);
  mutate();
  Flip.from(flipState, { duration, stagger, ease: EASE.inOut, absolute: false, scale: false, onComplete: refresh });
}

function scrollTo(target, { offset = null, immediate = false } = {}) {
  const el = typeof target === 'string' ? document.querySelector(target) : target;
  if (el == null && typeof target !== 'number') return;
  const navOffset = offset ?? -(parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--nav-h')) || 64);
  if (state.lenis) {
    state.lenis.scrollTo(el ?? target, { offset: navOffset, immediate, duration: 1.3 });
  } else {
    const top = typeof target === 'number' ? target : el.getBoundingClientRect().top + window.scrollY + navOffset;
    window.scrollTo({ top, behavior: state.reduced || immediate ? 'auto' : 'smooth' });
  }
}

/** Freeze page scrolling while an overlay is open (nestable). */
function lock() {
  state.locks += 1;
  if (state.locks > 1) return;
  const scrollbar = window.innerWidth - document.documentElement.clientWidth;
  document.documentElement.style.setProperty('--scrollbar', `${scrollbar}px`);
  document.documentElement.classList.add('is-locked');
  state.lenis?.stop();
}

function unlock() {
  state.locks = Math.max(0, state.locks - 1);
  if (state.locks) return;
  document.documentElement.classList.remove('is-locked');
  state.lenis?.start();
}

/**
 * Replay a CSS-driven entrance: drops `is-in` from a [data-in] element so freshly rendered charts
 * start in their "before" state, then restores it two frames later.
 */
function replay(el) {
  if (!el || !state.enabled) return;
  el.classList.remove('is-in');
  requestAnimationFrame(() => requestAnimationFrame(() => requestAnimationFrame(() => el.classList.add('is-in'))));
}

/** Run `fn(el)` once when `el` first scrolls into view (immediately in static mode). */
function onEnter(el, fn) {
  if (!state.enabled) {
    el.classList.add('is-in');
    fn(el);
    return;
  }
  el.__enter = fn;
  state.io.observe(el);
}

export const motion = {
  init,
  scan,
  refresh,
  enter,
  flip,
  countTo,
  scrollTo,
  lock,
  unlock,
  onEnter,
  replay,
  EASE,
  get enabled() {
    return state.enabled;
  },
  get reduced() {
    return state.reduced;
  },
  get touch() {
    return state.touch;
  },
  get lenis() {
    return state.lenis;
  },
  get gsap() {
    return g();
  },
  get velocity() {
    return state.velocity;
  },
};

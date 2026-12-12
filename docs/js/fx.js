// Celebration: a burst of red-and-white confetti and maple leaves when the Raptors win.
// One short-lived canvas over the page; it removes itself when the last piece has fallen.

import { LEAF_PATH } from './icons.js';
import { prefersReducedMotion } from './util.js';

const COLORS = ['#ce1141', '#ff2a52', '#ffffff', '#ffffff', '#a1a1a4', '#e6cc8f'];
let running = null;

/**
 * @param {Element|null} origin  the burst starts from the top edge of this element (or mid-screen)
 * @param {{ big?: boolean }} [opts]
 */
export function celebrate(origin = null, { big = false } = {}) {
  if (prefersReducedMotion() || running) return;
  const canvas = document.createElement('canvas');
  canvas.className = 'fx-canvas';
  canvas.setAttribute('aria-hidden', 'true');
  document.body.append(canvas);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    canvas.remove();
    return;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth;
  const H = window.innerHeight;
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  const rect = origin?.getBoundingClientRect?.();
  const oy = rect ? Math.min(Math.max(rect.top + 40, 80), H * 0.7) : H * 0.45;
  const leafShape = new Path2D(LEAF_PATH);
  const count = Math.round((big ? 220 : 120) * Math.min(1, W / 900 + 0.35));
  const pieces = [];
  for (let i = 0; i < count; i++) {
    // two cannons, one from each side, firing up and inward
    const fromLeft = i % 2 === 0;
    const angle = (fromLeft ? -Math.PI / 3.4 : -Math.PI + Math.PI / 3.4) + (Math.random() - 0.5) * 0.9;
    const speed = (big ? 15 : 12) + Math.random() * (big ? 13 : 10);
    pieces.push({
      x: fromLeft ? -10 : W + 10,
      y: oy + (Math.random() - 0.5) * 60,
      vx: Math.cos(angle) * speed,
      vy: Math.sin(angle) * speed,
      size: 5 + Math.random() * 7,
      rot: Math.random() * Math.PI * 2,
      vr: (Math.random() - 0.5) * 0.3,
      tilt: Math.random() * Math.PI * 2,
      color: COLORS[(Math.random() * COLORS.length) | 0],
      leaf: i % 5 === 0,
      life: 0,
    });
  }

  let last = performance.now();
  const frame = (now) => {
    const dt = Math.min(2.4, (now - last) / 16.67);
    last = now;
    ctx.clearRect(0, 0, W, H);
    let alive = 0;
    for (const p of pieces) {
      p.life += dt;
      p.vx *= 0.985 ** dt;
      p.vy = p.vy * 0.985 ** dt + 0.32 * dt;
      p.x += p.vx * dt + Math.sin(p.life * 0.08 + p.tilt) * 0.8 * dt;
      p.y += p.vy * dt;
      p.rot += p.vr * dt;
      if (p.y > H + 40) continue;
      alive++;
      const fade = Math.min(1, Math.max(0, (H + 40 - p.y) / 160));
      ctx.save();
      ctx.globalAlpha = fade;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      if (p.leaf) {
        const k = (p.size * 1.9) / 112;
        ctx.scale(k, k * (0.55 + 0.45 * Math.abs(Math.cos(p.life * 0.09 + p.tilt))));
        ctx.fill(leafShape);
      } else {
        // a slanted chip that flips as it falls
        ctx.transform(1, 0, -0.3, Math.cos(p.life * 0.14 + p.tilt), 0, 0);
        ctx.fillRect(-p.size / 2, -p.size / 3, p.size, p.size * 0.66);
      }
      ctx.restore();
    }
    if (alive && now - start < 9000) running = requestAnimationFrame(frame);
    else {
      canvas.remove();
      running = null;
    }
  };
  const start = performance.now();
  running = requestAnimationFrame(frame);
}

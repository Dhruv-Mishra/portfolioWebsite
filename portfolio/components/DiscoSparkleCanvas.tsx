"use client";

/**
 * DiscoSparkleCanvas — fixed full-viewport canvas that renders a particle
 * system while disco mode is on.
 *
 * Particles are drawn in three shapes — doodle stars, confetti squares, and
 * tiny specks — colored from the rainbow palette. Density scales down on
 * mobile to respect the perf budget, and the rAF loop parks itself while the
 * tab is hidden to avoid burning cycles off-screen.
 *
 * The canvas sits BELOW content but ABOVE the paper texture, using the shared
 * `mix-blend-mode: screen` so the sparkles add light rather than blocking it.
 *
 * Mount contract: caller only renders this component while disco is on. The
 * rAF loop is torn down on unmount; no orphan frames.
 *
 * Particle math (spawn + step + count) lives in `lib/discoSparkleUtils.ts` so
 * it can be exercised in a pure-node test environment. This file owns the
 * canvas side-effects (context, draw routines, rAF loop).
 */

import { useEffect, useRef } from 'react';
import { useEffectiveReducedMotion } from '@/hooks/useEffectiveReducedMotion';
import { useIsMobile } from '@/hooks/useMediaQuery';
import { Z_INDEX } from '@/lib/designTokens';
import {
  spawnParticle,
  stepParticle,
  particleCountForViewport,
  type Particle,
} from '@/lib/discoSparkleUtils';

// ─── Draw routines ─────────────────────────────────────────────────────
function drawStar(ctx: CanvasRenderingContext2D, p: Particle, alpha: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.globalAlpha = alpha;
  ctx.strokeStyle = p.color;
  ctx.fillStyle = p.color;
  ctx.lineWidth = 1.2;
  ctx.lineCap = 'round';
  const s = p.size;
  ctx.beginPath();
  ctx.moveTo(-s, 0);
  ctx.quadraticCurveTo(0, 0, s, 0);
  ctx.moveTo(0, -s);
  ctx.quadraticCurveTo(0, 0, 0, s);
  ctx.moveTo(-s * 0.6, -s * 0.6);
  ctx.lineTo(s * 0.6, s * 0.6);
  ctx.moveTo(s * 0.6, -s * 0.6);
  ctx.lineTo(-s * 0.6, s * 0.6);
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(0, 0, 1.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawConfetti(ctx: CanvasRenderingContext2D, p: Particle, alpha: number): void {
  ctx.save();
  ctx.translate(p.x, p.y);
  ctx.rotate(p.rot);
  ctx.globalAlpha = alpha;
  ctx.fillStyle = p.color;
  const w = p.size;
  const h = p.size * 0.55;
  ctx.fillRect(-w / 2, -h / 2, w, h);
  ctx.strokeStyle = 'rgba(0,0,0,0.18)';
  ctx.lineWidth = 0.6;
  ctx.strokeRect(-w / 2, -h / 2, w, h);
  ctx.restore();
}

function drawSpeck(ctx: CanvasRenderingContext2D, p: Particle, alpha: number): void {
  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.fillStyle = p.color;
  ctx.beginPath();
  ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

// ─── Component ────────────────────────────────────────────────────────
export default function DiscoSparkleCanvas(): React.ReactElement | null {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const isMobile = useIsMobile();
  const reducedMotion = useEffectiveReducedMotion();

  useEffect(() => {
    if (reducedMotion) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) return;

    // Cap the backing-store resolution aggressively on mobile. A retina
    // 390x844 viewport at dpr=3 would be ~2.96M pixels — the clear + draw cost
    // per frame is non-trivial. Capping at 1 keeps each frame to a ~330K-pixel
    // fill, which on a 4x-throttled CPU is what turns 24fps into 50+fps.
    const dpr = isMobile ? 1 : Math.min(window.devicePixelRatio || 1, 2);
    let width = 0;
    let height = 0;

    const resize = (): void => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    // Reallocating the backing store per resize event janks window drags; the frame loop applies it at most once per frame.
    let resizePending = false;
    const onResize = (): void => {
      resizePending = true;
    };
    window.addEventListener('resize', onResize);

    const targetCount = particleCountForViewport(width, height, isMobile);

    const particles: Particle[] = [];
    for (let i = 0; i < targetCount; i++) {
      particles.push(spawnParticle(width, height, false));
    }

    let rafId = 0;
    let lastTs = performance.now();
    let running = true;

    const frame = (ts: number): void => {
      rafId = 0;
      if (!running || document.visibilityState === 'hidden') return;

      const dt = Math.min(0.05, (ts - lastTs) / 1000);
      lastTs = ts;
      if (resizePending) {
        resizePending = false;
        resize();
      }

      ctx.clearRect(0, 0, width, height);
      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const alive = stepParticle(p, dt, width, height);
        if (!alive) {
          particles[i] = spawnParticle(width, height, true);
          continue;
        }
        const lifeFrac = p.life / p.maxLife;
        let alpha = 0.85;
        if (lifeFrac > 0.82) alpha = ((1 - lifeFrac) / 0.18) * 0.85;
        else if (lifeFrac < 0.2) alpha = (lifeFrac / 0.2) * 0.85;

        if (p.kind === 'star') drawStar(ctx, p, alpha);
        else if (p.kind === 'confetti') drawConfetti(ctx, p, alpha);
        else drawSpeck(ctx, p, alpha);
      }
      if (running) {
        rafId = requestAnimationFrame(frame);
      }
    };

    const startLoop = (): void => {
      if (!running || rafId !== 0 || document.visibilityState === 'hidden') return;
      lastTs = performance.now();
      rafId = requestAnimationFrame(frame);
    };

    const stopLoop = (): void => {
      if (rafId !== 0) {
        cancelAnimationFrame(rafId);
        rafId = 0;
      }
    };

    startLoop();

    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        stopLoop();
      } else {
        startLoop();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      running = false;
      stopLoop();
      window.removeEventListener('resize', onResize);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [isMobile, reducedMotion]);

  if (reducedMotion) return null;

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      data-disco-media
      className="disco-sparkle-canvas"
      style={{
        position: 'fixed',
        inset: 0,
        // Prefer the dynamic viewport units on the CSS display box so iOS
        // Safari's collapsing address bar doesn't leave a strip of undrawn
        // viewport at the bottom while the toolbar is visible. The canvas
        // backing-store width/height are still driven by `window.innerWidth`
        // / `window.innerHeight` inside the resize handler (which DO return
        // the dynamic viewport value on Safari), so this CSS sizing only
        // matters for the initial paint before the resize handler fires.
        width: '100dvw',
        height: '100dvh',
        pointerEvents: 'none',
        zIndex: Z_INDEX.texture,
        // `mix-blend-mode: screen` forces a full-viewport composite pass every
        // frame. Desktop GPUs breeze through this; on mobile it was one of the
        // worst offenders. Particles already use per-pixel alpha via
        // `globalAlpha` in the draw routines, so plain compositing still reads
        // as "sparkles on top of the disco scene" — just additive-light rather
        // than pure screen-blend.
        mixBlendMode: isMobile ? 'normal' : 'screen',
        // Safari desktop fix: `mix-blend-mode` on a position:fixed element only
        // blends correctly when its stacking context has `isolation: isolate`
        // AND the element is explicitly promoted to its own compositor layer.
        // Without these, Safari's GPU compositor silently drops the blend pass
        // and the sparkles render against transparent pixels (i.e. invisible
        // on many gradient stops). Chrome/Firefox handle this without the
        // hints, but Safari requires them. See:
        // https://webkit.org/blog/3908/mix-blend-mode/
        isolation: 'isolate',
        transform: 'translateZ(0)',
        WebkitTransform: 'translateZ(0)',
        WebkitBackfaceVisibility: 'hidden',
      }}
    />
  );
}

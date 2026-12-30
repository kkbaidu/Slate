'use client';

import gsap from 'gsap';

export const calm = () => document.hidden || matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Every animation must end, even if frames are throttled. */
const finishSoon = (t: gsap.core.Animation) => setTimeout(() => t.progress(1), 1200);

export function ripple(targets: Element[], options: gsap.TweenVars = {}) {
  if (calm() || !targets.length) return;
  finishSoon(gsap.from(targets, { y: 14, opacity: 0, duration: 0.4, ease: 'power3.out', stagger: 0.015, clearProps: 'transform,opacity', ...options }));
}

/** A copy of the chosen photo travels into the booking bar. Purely for show: it never delays the tap. */
export function fly(image: Element | null, to: Element | null) {
  if (calm() || !(image instanceof HTMLImageElement) || !to) return;
  const a = image.getBoundingClientRect();
  const z = to.getBoundingClientRect();
  const copy = image.cloneNode() as HTMLImageElement;
  Object.assign(copy.style, {
    position: 'fixed', left: `${a.left}px`, top: `${a.top}px`, width: `${a.width}px`, height: `${a.height}px`,
    borderRadius: '18px', zIndex: '30', pointerEvents: 'none', objectFit: 'cover',
  });
  document.body.append(copy);
  const tween = gsap.to(copy, { x: z.left + 40 - a.left, y: z.top - a.top, scale: 0.2, opacity: 0.3, duration: 0.55, ease: 'power3.in', onComplete: () => copy.remove() });
  finishSoon(tween);
}

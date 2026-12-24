/**
 * Container-transform flights between a small card on the page and the large sheet it opens into.
 * Only translate/scale/rotate and opacity animate, so the work stays on the compositor. A clone of the card's face
 * rides on the sheet and cross-fades with the sheet's own content, so the card appears to grow into the sheet.
 */

export interface Box {
  /** Centre in viewport px. */
  x: number;
  y: number;
  /** Layout size, before any rotation. */
  w: number;
  h: number;
  rotate: number;
}

export function boxOf(el: HTMLElement, rotate = 0): Box {
  const rect = el.getBoundingClientRect();
  return { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2, w: el.offsetWidth, h: el.offsetHeight, rotate };
}

/** The on-screen tilt of `el`: its own `rotate` plus its ancestors' up to `depth` levels (cards tilt via their list item). */
export function rotationOf(el: Element, depth = 1): number {
  let total = 0;
  let node: Element | null = el;
  for (let level = 0; node && level <= depth; level += 1, node = node.parentElement) {
    total += Number.parseFloat(getComputedStyle(node).rotate) || 0;
  }
  return total;
}

export const FLIGHT = { outMs: 500, backMs: 440 };

const LAUNCH = 'cubic-bezier(0.3, 0, 0.6, 0.6)';
const GLIDE = 'cubic-bezier(0.2, 0.7, 0.25, 1)';
const DROP = 'cubic-bezier(0.5, 0, 0.9, 0.5)';

/** Scale is relative to the open sheet, so `grow` 1.06 means a little nearer the viewer than the card itself. */
interface Pose { x: number; y: number; sx: number; sy: number; rotate: number }
const frame = ({ x, y, sx, sy, rotate }: Pose, offset?: number, easing?: string): Keyframe => ({
  translate: `${x}px ${y}px`, scale: `${sx} ${sy}`, rotate: `${rotate}deg`,
  ...(offset === undefined ? {} : { offset }), ...(easing ? { easing } : {}),
});

/** Off the wall toward the viewer, across with a lean, and a soft overshoot into place. */
function flyOut(card: Pose, open: Pose): Keyframe[] {
  const lean = Math.max(-5, Math.min(5, -card.x / 60)) || 2;
  return [
    frame(card, 0, LAUNCH),
    frame({ x: card.x * .92, y: card.y * .92 - 14, sx: card.sx * 1.07, sy: card.sy * 1.07, rotate: card.rotate + lean }, .2, GLIDE),
    frame({ ...open, sx: 1.018, sy: 1.018, rotate: open.rotate - lean * .12 }, .76, 'ease-in-out'),
    frame(open, 1),
  ];
}

/** Back over its place, held a moment above the wall, then dropped onto it. */
function flyBack(open: Pose, card: Pose): Keyframe[] {
  return [
    frame(open, 0, 'cubic-bezier(0.4, 0, 0.3, 1)'),
    frame({ x: card.x, y: card.y - 12, sx: card.sx * 1.07, sy: card.sy * 1.07, rotate: card.rotate * .4 }, .76, DROP),
    frame(card, 1),
  ];
}

function cloneFace(face: HTMLElement, from: Box, to: Box): HTMLElement {
  const clone = face.cloneNode(true) as HTMLElement;
  for (const node of [clone, ...clone.querySelectorAll<HTMLElement>('[id], [data-project-slug], [data-away]')]) {
    node.removeAttribute('id');
    node.removeAttribute('data-project-card');
    node.removeAttribute('data-project-slug');
    node.removeAttribute('data-away');
  }
  // Pins and tape stay on the wall.
  for (const fastener of clone.querySelectorAll('[data-fastener]')) fastener.remove();
  clone.inert = true;
  clone.setAttribute('aria-hidden', 'true');
  Object.assign(clone.style, {
    position: 'absolute',
    inset: '0 auto auto 0',
    margin: '0',
    width: `${from.w}px`,
    height: `${from.h}px`,
    transformOrigin: '0 0',
    transform: 'none',
    translate: 'none',
    rotate: 'none',
    scale: `${to.w / from.w} ${to.h / from.h}`,
    pointerEvents: 'none',
    animation: 'none',
  });
  return clone;
}

/**
 * The clone leaves the page, so it would lose container-query styles. Its host re-creates the nearest query
 * container at the same width, and carries the custom properties the card inherits.
 */
function faceHost(face: HTMLElement, clone: HTMLElement): HTMLElement {
  const host = document.createElement('div');
  const inherited = getComputedStyle(face);
  let container = face.parentElement;
  while (container && getComputedStyle(container).containerType === 'normal') container = container.parentElement;
  const style: Partial<CSSStyleDeclaration> = { position: 'absolute', inset: '0 auto auto 0', height: '0', zIndex: '20', pointerEvents: 'none' };
  if (container) {
    const box = getComputedStyle(container);
    style.width = `${container.clientWidth - Number.parseFloat(box.paddingLeft) - Number.parseFloat(box.paddingRight)}px`;
    style.containerType = box.containerType;
    style.containerName = box.containerName;
  }
  Object.assign(host.style, style);
  for (const name of FACE_VARS) host.style.setProperty(name, inherited.getPropertyValue(name));
  host.append(clone);
  return host;
}

/** Custom properties cards inherit from their list item that change how the face looks. */
const FACE_VARS = ['--photo-tilt', '--tape-x', '--torn-card', '--tilt', '--accent'] as const;

export interface FlightOptions {
  /** Laid out at its final, open position. */
  sheet: HTMLElement;
  /** The card on the page; its clone rides the sheet. */
  face: HTMLElement;
  from: Box;
  /** Fade the contents as one layer instead of promoting every control. */
  content: HTMLElement;
  /** Fly the open sheet back into `from`. */
  back?: boolean;
  /** Wait this long before leaving, while the card's fastener lets go in plain view. The sheet stays unseen until then. */
  delay?: number;
  /** The sheet has taken the card's place: hide the card now. */
  onLaunch?: () => void;
  /** The sheet's own resting rotation. */
  restRotate?: number;
}

export interface Flight {
  finished: Promise<void>;
  /** Removes the clone and the held end state; call once whatever replaces the flight is in place. */
  cleanup: () => void;
}

/** The newest flight on each sheet; an older flight's cleanup must not end a newer one. */
const latestFlight = new WeakMap<HTMLElement, object>();

export function fly({ sheet, face, from, content, back = false, delay = 0, onLaunch, restRotate = 0 }: FlightOptions): Flight {
  const token = {};
  latestFlight.set(sheet, token);
  // Set before measuring: they switch off the sheet's own entrance animation, which would skew its resting box.
  sheet.dataset.flying = '';
  sheet.dataset.flown = '';
  const to = boxOf(sheet, restRotate);
  const card: Pose = { x: from.x - to.x, y: from.y - to.y, sx: from.w / to.w, sy: from.h / to.h, rotate: from.rotate };
  const open: Pose = { x: 0, y: 0, sx: 1, sy: 1, rotate: restRotate };
  const duration = back ? FLIGHT.backMs : FLIGHT.outMs;
  const timing = { duration, delay, fill: 'both' as const };
  const clone = cloneFace(face, from, to);
  const host = faceHost(face, clone);
  sheet.append(host);

  const animations = [
    sheet.animate(back ? flyBack(open, card) : flyOut(card, open), timing),
    // One face is always opaque: the card's covers the sheet's while it fades, so the wall never shows through.
    clone.animate(back
      ? [{ opacity: 0 }, { opacity: 0, offset: .08 }, { opacity: 1, offset: .42 }, { opacity: 1 }]
      : [{ opacity: 1 }, { opacity: 1, offset: .24 }, { opacity: 0, offset: .62 }, { opacity: 0 }], timing),
    content.animate(back
      ? [{ opacity: 1 }, { opacity: 1, offset: .42 }, { opacity: 0, offset: .5 }, { opacity: 0 }]
      : [{ opacity: 0 }, { opacity: 1, offset: .2 }, { opacity: 1 }], timing),
  ];

  // Hidden by opacity, not visibility: the dialog has already moved focus inside the sheet.
  let launch: ReturnType<typeof setTimeout> | undefined;
  if (delay > 0) {
    sheet.dataset.held = '';
    launch = setTimeout(() => {
      delete sheet.dataset.held;
      onLaunch?.();
    }, delay);
  } else {
    onLaunch?.();
  }

  return {
    finished: Promise.all(animations.map((animation) => animation.finished)).then(() => undefined, () => undefined),
    cleanup: () => {
      clearTimeout(launch);
      host.remove();
      if (latestFlight.get(sheet) === token) {
        delete sheet.dataset.flying;
        delete sheet.dataset.held;
      }
      for (const animation of animations) animation.cancel();
    },
  };
}

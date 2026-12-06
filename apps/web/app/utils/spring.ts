import { crumb } from './diag';

/**
 * A small interruptible spring (Apple's model: damping ratio + response in seconds, mass 1).
 * `to()` always continues from the current animated value and velocity, so a new target mid-flight
 * never jumps. Runs on requestAnimationFrame and stops when settled. Under reduced motion it jumps.
 */
export interface SpringOptions {
  /** Seconds to (roughly) reach the target. Lower is snappier. */
  response?: number;
  /** 1 = no overshoot; below 1 overshoots. */
  damping?: number;
  onUpdate: (value: number) => void;
  onRest?: () => void;
  now?: () => number;
  raf?: (cb: (t: number) => void) => number;
  caf?: (id: number) => void;
  reducedMotion?: () => boolean;
}

export interface Spring {
  readonly value: number;
  readonly velocity: number;
  readonly target: number;
  readonly moving: boolean;
  /** Animate to `target`; `velocity` (units/s) hands off a gesture's speed. */
  to(target: number, velocity?: number): void;
  /** Set the value at once (dragging 1:1); stops any animation. */
  jump(value: number): void;
  stop(): void;
}

const STEP = 1 / 240;
let loggedFirstFrame = false;

export function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export function createSpring(initial: number, o: SpringOptions): Spring {
  const response = o.response ?? 0.35;
  const ratio = o.damping ?? 1;
  const k = ((2 * Math.PI) / response) ** 2;
  const c = (4 * Math.PI * ratio) / response;
  const now = o.now ?? (() => performance.now());
  const raf = o.raf ?? ((cb) => requestAnimationFrame(cb));
  const caf = o.caf ?? ((id) => cancelAnimationFrame(id));
  const reduced = o.reducedMotion ?? prefersReducedMotion;

  let x = initial;
  let v = 0;
  let target = initial;
  let frame: number | null = null;
  let last = 0;

  function settle() {
    if (frame !== null) caf(frame);
    frame = null;
    o.onRest?.();
  }
  function tick() {
    if (!loggedFirstFrame && typeof window !== 'undefined') {
      loggedFirstFrame = true; // once per page: places a freeze before or after animations start
      crumb('first spring frame');
    }
    const t = now();
    let dt = Math.min(0.064, Math.max(0, (t - last) / 1000)); // cap long frames (tab hidden)
    last = t;
    while (dt > 0) {
      const h = Math.min(STEP, dt);
      v += (-k * (x - target) - c * v) * h;
      x += v * h;
      dt -= h;
    }
    const scale = Math.max(1, Math.abs(target));
    if (Math.abs(x - target) < 0.001 * scale && Math.abs(v) < 0.01 * scale) {
      x = target;
      v = 0;
      o.onUpdate(x);
      frame = null;
      o.onRest?.();
      return;
    }
    o.onUpdate(x);
    frame = raf(tick);
  }

  return {
    get value() {
      return x;
    },
    get velocity() {
      return v;
    },
    get target() {
      return target;
    },
    get moving() {
      return frame !== null;
    },
    to(t: number, velocity?: number) {
      target = t;
      if (velocity !== undefined) v = velocity;
      if (reduced()) {
        x = t;
        v = 0;
        o.onUpdate(x);
        if (frame !== null) settle();
        return;
      }
      if (frame === null) {
        last = now();
        frame = raf(tick);
      }
    },
    jump(value: number) {
      x = target = value;
      v = 0;
      if (frame !== null) settle();
      o.onUpdate(x);
    },
    stop() {
      if (frame !== null) settle();
      v = 0;
    },
  };
}

/** Progressive resistance past a boundary (Apple's rubber band). Result is always < dimension. */
export function rubberband(overshoot: number, dimension: number, constant = 0.55): number {
  const sign = Math.sign(overshoot);
  const o = Math.abs(overshoot);
  return (sign * (o * dimension * constant)) / (dimension + constant * o);
}

/** Where a flick at `velocity` (px/s) would come to rest (scroll-like deceleration). */
export function project(velocity: number, decelerationRate = 0.998): number {
  return ((velocity / 1000) * decelerationRate) / (1 - decelerationRate);
}

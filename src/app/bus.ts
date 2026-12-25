import type { SceneInput } from '../render/stage';
import type { PrunePreview } from '../tree/ops';
import type { BranchId, TreeState } from '../tree/types';

/** One-shot visual effects requested by actions, consumed by the viewport. */
export type FxEvent =
  | { type: 'cut'; before: SceneInput; preview: PrunePreview }
  | { type: 'pulse'; id: BranchId }
  | { type: 'grow'; before: TreeState; days: number }
  | { type: 'skipGrowth' }
  | { type: 'resetCamera' }
  | { type: 'frame' }
  | { type: 'orbit'; yaw: number; pitch: number }
  | { type: 'zoom'; factor: number };

const fxListeners = new Set<(e: FxEvent) => void>();
export const onFx = (l: (e: FxEvent) => void) => {
  fxListeners.add(l);
  return () => {
    fxListeners.delete(l);
  };
};
export const emitFx = (e: FxEvent) => {
  for (const l of fxListeners) l(e);
};

/** Live camera info shared outside React (scoring uses the yaw as "front"). */
export const view = {
  yaw: 0.35,
  listeners: new Set<() => void>(),
  setYaw(y: number) {
    if (Math.abs(y - this.yaw) < 1e-4) return;
    this.yaw = y;
    for (const l of this.listeners) l();
  },
  onChange(l: () => void) {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  },
};

/** The calendar while a time-lapse plays: which day is on show, and how long the stretch is. */
export const clock = {
  /** Null when time is standing still. */
  day: null as number | null,
  from: 0,
  to: 0,
  listeners: new Set<() => void>(),
  start(from: number, to: number) {
    this.from = from;
    this.to = to;
  },
  set(day: number | null) {
    if (day === this.day) return;
    this.day = day;
    for (const l of [...this.listeners]) l();
  },
  onChange(l: () => void) {
    clock.listeners.add(l);
    return () => {
      clock.listeners.delete(l);
    };
  },
  /** Resolves once no time-lapse is playing. */
  idle(): Promise<void> {
    if (clock.day === null) return Promise.resolve();
    return new Promise((resolve) => {
      const off = clock.onChange(() => {
        if (clock.day !== null) return;
        off();
        resolve();
      });
    });
  },
};

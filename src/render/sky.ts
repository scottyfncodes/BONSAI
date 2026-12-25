import { clamp } from '../tree/vec';

/** Where the sun stands during a time-lapse. */
export interface Sky {
  /** Position of the light in the scene. */
  sun: [number, number, number];
  /** 1 in full day, falling toward 0.2 as the sun goes under. */
  light: number;
  /** Offset of the painted sun from its resting place, in vw / vh. */
  disc: [number, number];
}

/** Where the resting sun sits along its daily arc, so a time-lapse starts and ends in the studio's own light. */
const REST = 0.3;

/** The sky after `suns` suns have crossed it (whole numbers return to the resting light). */
export function skyAt(suns: number): Sky {
  const c = (((REST + suns) % 1) + 1) % 1;
  const a = Math.PI * c;
  const height = Math.sin(a);
  // Dusk and dawn each take a tenth of the day; at rest the light is full.
  const light = 0.2 + 0.8 * Math.min(1, height / Math.sin(Math.PI * 0.18));
  return {
    sun: [Math.cos(a) * 5.95, 2 + height * 6.18, 4.5],
    light: clamp(light, 0.2, 1),
    // Painted sun: rises on one side, sets on the other.
    disc: [(Math.cos(Math.PI * REST) - Math.cos(a)) * -34, (Math.sin(Math.PI * REST) - height) * 34],
  };
}

/** Screen time for a stretch of growth: long enough to watch, short enough to repeat. */
export function lapseSeconds(days: number): number {
  if (days <= 10) return 1.4;
  if (days <= 45) return 2.6;
  if (days <= 120) return 4.6;
  return Math.min(16, 4.6 + ((days - 90) / 270) * 5.4);
}

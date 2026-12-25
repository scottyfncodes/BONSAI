import { lerpShape } from './ops';
import { YEAR_DAYS, seasonOf } from './species';
import type { Branch, BranchId, TreeState } from './types';
import { clamp, lerp } from './vec';

/**
 * Time-lapse: any moment between two states of the same tree, reconstructed
 * from its first and last frame. Growth only ever adds and thickens, so two
 * keyframes are enough: shoots appear on the day they were born and
 * extend with the season's energy, everything older swells between the two.
 */

/** Growth energy per day by season: wood moves in spring, slows, and rests in winter. */
const ENERGY = { spring: 1, summer: 0.6, autumn: 0.18, winter: 0 };
const YEAR_ENERGY = 90 * (1 + 0.6 + 0.18);

/** Accumulated growth energy from day 0 to `day`. */
export function growthEnergy(day: number): number {
  const years = Math.floor(day / YEAR_DAYS);
  let left = day - years * YEAR_DAYS;
  let e = years * YEAR_ENERGY;
  let d = years * YEAR_DAYS;
  while (left > 0) {
    const span = Math.min(90, left);
    e += span * ENERGY[seasonOf(d)];
    d += span;
    left -= span;
  }
  return e;
}

/** A shoot reaches its full length over roughly this many days. */
const EXTEND_DAYS = 75;

const easeOut = (x: number) => 1 - (1 - x) * (1 - x);

/** The tree as it stood on `day`, somewhere between `before` and `after`. */
export function growthFrame(before: TreeState, after: TreeState, day: number): TreeState {
  if (day >= after.day) return after;
  const d = Math.max(before.day, day);
  const span = Math.max(1, after.day - before.day);
  const time = (d - before.day) / span;
  const e0 = growthEnergy(before.day);
  const e1 = growthEnergy(after.day);
  const energy = e1 > e0 ? (growthEnergy(d) - e0) / (e1 - e0) : time;

  const branches: Record<BranchId, Branch> = {};
  for (const [id, b] of Object.entries(after.branches)) {
    const a = before.branches[id];
    if (a) {
      branches[id] = {
        ...b,
        length: lerp(a.length, b.length, energy),
        radius: lerp(a.radius, b.radius, energy),
        foliage: lerp(a.foliage, b.foliage, energy),
        vigor: lerp(a.vigor, b.vigor, time),
        shape: a.shape === b.shape || sameShape(a, b) ? b.shape : lerpShape(a.shape, b.shape, energy),
      };
      continue;
    }
    if (b.bornDay >= d) continue;
    const grown = easeOut(clamp((d - b.bornDay) / Math.min(EXTEND_DAYS, Math.max(12, after.day - b.bornDay)), 0, 1));
    branches[id] = {
      ...b,
      length: Math.max(0.004, b.length * grown),
      radius: b.radius * (0.35 + 0.65 * grown),
      foliage: b.foliage * grown,
    };
  }
  const buds: TreeState['buds'] = {};
  for (const [id, bud] of Object.entries(before.buds)) if (after.buds[id] && branches[bud.branchId]) buds[id] = bud;
  const wounds: TreeState['wounds'] = {};
  for (const [id, w] of Object.entries(after.wounds)) {
    const a = before.wounds[id];
    if (branches[w.branchId]) wounds[id] = a ? { ...w, heal: lerp(a.heal, w.heal, time) } : w;
  }
  const roots = after.roots && { ...after.roots, spread: lerp(before.roots?.spread ?? 0, after.roots.spread, energy) };
  return { ...after, day: d, branches, buds, wounds, ...(roots ? { roots } : {}) };
}

function sameShape(a: Branch, b: Branch): boolean {
  const p = a.shape;
  const q = b.shape;
  return p.divergence === q.divergence && p.roll === q.roll && p.bend === q.bend && p.bendAngle === q.bendAngle;
}

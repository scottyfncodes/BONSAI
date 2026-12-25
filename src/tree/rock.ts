import { rngFor } from './rng';
import type { Rock } from './types';
import type { V3 } from './vec';

/** The boulder of a root-over-rock tree: one smooth function that the tree, its roots and the drawn stone all follow. */

/** Radius of the largest rock at soil level. */
export const ROCK_RADIUS = 0.44;
/** How far it goes into the soil. */
const SUNK = 0.12;

interface Form {
  height: number;
  /** Sideways lean of the summit. */
  lean: V3;
  lumps: { turns: number; rise: number; phase: number; depth: number }[];
}

const forms = new Map<string, Form>();
function formOf(rock: Rock): Form {
  const key = `${rock.seed}:${rock.size}`;
  let f = forms.get(key);
  if (!f) {
    const r = rngFor(rock.seed, 'rock');
    f = {
      height: (0.56 + r() * 0.2) * rock.size,
      lean: [(r() - 0.5) * 0.16 * rock.size, 0, (r() - 0.5) * 0.1 * rock.size],
      lumps: [2, 3, 5, 8].map((turns, i) => ({ turns, rise: 1.5 + r() * 5 + i * 2, phase: r() * Math.PI * 2, depth: [0.13, 0.1, 0.06, 0.035][i]! * (0.7 + r() * 0.6) })),
    };
    if (forms.size > 24) forms.clear();
    forms.set(key, f);
  }
  return f;
}

/** Where the trunk stands. */
export function rockTop(rock: Rock): V3 {
  const f = formOf(rock);
  return [f.lean[0], f.height - 0.015, f.lean[2]];
}

/** A point on the rock: `az` around it, `up` from 0 (under the soil) to 1 (the summit). */
export function rockPoint(rock: Rock, az: number, up: number): V3 {
  const f = formOf(rock);
  const a = (Math.min(1, Math.max(0, up)) * Math.PI) / 2;
  const h = Math.sin(a) ** 0.8;
  let bulge = 1;
  for (const l of f.lumps) bulge += Math.sin(az * l.turns + h * l.rise + l.phase) * l.depth;
  // Ledges, where the stone has split along its bed.
  bulge += 0.05 * (Math.abs(((h * 4.3 + Math.sin(az + f.lumps[0]!.phase) * 0.35) % 1) - 0.5) * 2 - 0.5);
  const r = ROCK_RADIUS * rock.size * Math.cos(a) ** 0.5 * bulge;
  return [Math.cos(az) * r + f.lean[0] * h, -SUNK + (f.height + SUNK) * h, Math.sin(az) * r * 0.86 + f.lean[2] * h];
}

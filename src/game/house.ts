import { advance } from '../tree/growth';
import { type TreeLayout, computeLayout, layoutBounds } from '../tree/layout';
import { prune } from '../tree/ops';
import { SPECIES, YEAR_DAYS } from '../tree/species';
import type { TreeState } from '../tree/types';
import type { Workpiece } from './model';
import { type NamePick, START_DAY, WEEKLY_DAYS, weeklySapling, weeklyTree } from './weekly';
import { DEFAULT_SURFACE, type PotStyle } from './pots';

/**
 * The studio's own answers to the tree of the week. They keep the gallery
 * from ever being empty, and show how far one sapling can be taken.
 *
 * Each is made the way a grower would: a silhouette is decided on, the tree is
 * left to grow, and twice a year whatever has left the silhouette is cut back.
 */
interface Hand {
  name: NamePick;
  /**
   * Whether the silhouette holds a branch that ends here. `up` is 0 at the
   * soil and 1 at the sapling's top; `x` and `z` are measured from the trunk
   * at that height, in the same unit.
   */
  holds: (up: number, x: number, z: number) => boolean;
  pot: PotStyle;
}

const HANDS: Hand[] = [
  {
    // A mountain: broad and low, a clear trunk, a small rounded crown.
    name: [1, 3],
    holds: (up, x, z) => up > 0.3 && Math.hypot(x, z) < 0.13 + 0.5 * Math.max(0, 1 - up / 1.04),
    pot: { shape: 'rectangle', size: 1, colorId: 'clay' },
  },
  {
    // Everything streams to one side, longest at the bottom.
    name: [18, 14],
    holds: (up, x, z) => up > 0.26 && up < 1.06 && x > -0.07 && x < 0.2 + 0.62 * Math.max(0, 1.05 - up) && Math.abs(z) < 0.3,
    pot: { shape: 'oval', size: 1.05, colorId: 'stone' },
  },
  {
    // A long bare line, and a little life at the top.
    name: [15, 15],
    holds: (up, x, z) => up > 0.7 && up < 1.1 && Math.hypot(x, z) < 0.34 - 0.24 * Math.abs(up - 0.8),
    pot: { shape: 'round', size: 0.85, colorId: 'charcoal' },
  },
];
export const HOUSE_COUNT = HANDS.length;

/** Where the trunk stands at height `y`. */
function trunkAt(tree: TreeState, layout: TreeLayout, y: number): [number, number] {
  let best: [number, number] = [0, 0];
  let near = Infinity;
  for (const b of Object.values(tree.branches)) {
    if (b.kind !== 'trunk') continue;
    const { start, control, end } = layout.get(b.id)!;
    for (const p of [start, control, end]) {
      if (Math.abs(p[1] - y) < near) {
        near = Math.abs(p[1] - y);
        best = [p[0], p[2]];
      }
    }
  }
  return best;
}

function cutBack(tree: TreeState, hand: Hand, height: number): TreeState {
  const layout = computeLayout(tree);
  const outside = Object.values(tree.branches)
    .filter((b) => b.kind === 'branch')
    .filter((b) => {
      const [x, y, z] = layout.get(b.id)!.end;
      const [tx, tz] = trunkAt(tree, layout, y);
      return !hand.holds(y / height, (x - tx) / height, (z - tz) / height);
    })
    .sort((a, b) => layout.get(a.id)!.depth - layout.get(b.id)!.depth);
  let out = tree;
  for (const { id } of outside) {
    if (!out.branches[id]) continue;
    const r = prune(out, id, 0);
    // Never to the bone: a tree needs something to grow from.
    if (r.ok && Object.keys(r.tree.branches).length > 16) out = r.tree;
  }
  return out;
}

/** The studio's `index`-th tree for a week: cut back twice a year for three years. */
export function houseTree(week: number, index: number): { name: NamePick; work: Workpiece } {
  const hand = HANDS[index % HANDS.length]!;
  let tree = weeklySapling(week);
  const height = layoutBounds(computeLayout(tree)).max[1];
  // Shown on its best day: maples in autumn colour, plums in blossom.
  const { bestDay = START_DAY } = SPECIES[weeklyTree(week).species];
  const days = WEEKLY_DAYS - ((START_DAY - bestDay + YEAR_DAYS) % YEAR_DAYS);
  for (let i = 0; i < 6; i++) {
    tree = cutBack(tree, hand, height);
    tree = advance(tree, Math.floor(days / 6), { feed: true, placement: 'sun', unwire: true }).tree;
  }
  return { name: hand.name, work: { tree: cutBack(tree, hand, height), pot: hand.pot, surface: { ...DEFAULT_SURFACE, moss: 0.5 } } };
}

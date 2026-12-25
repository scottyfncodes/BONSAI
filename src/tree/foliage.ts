import { type TreeLayout, bezierPoint } from './layout';
import { rngFor } from './rng';
import type { SpeciesDef } from './species';
import type { BranchId, TreeState } from './types';
import { type V3, clamp } from './vec';

export interface FoliageCluster {
  branchId: BranchId;
  pos: V3;
  size: number;
  /** Which way the branch is heading here: foliage fans out along it. */
  dir: V3;
  /** Position in the branch's row of clusters – a stable identity while the branch grows. */
  index: number;
}

/**
 * Where foliage sits on the tree. Seeded per branch so cutting one branch
 * never reshuffles the foliage on another.
 *
 * `grown` is the tree this one is growing into: a time-lapse lays out the
 * clusters the finished branch will have, so pads swell instead of popping.
 */
export function foliageClusters(tree: TreeState, layout: TreeLayout, sp: SpeciesDef, grown: TreeState = tree): FoliageCluster[] {
  const out: FoliageCluster[] = [];
  const perLen = sp.foliage.kind === 'scale' ? 9 : sp.foliage.kind === 'palmate' ? 7 : 6;
  for (const b of Object.values(tree.branches)) {
    const full = grown.branches[b.id] ?? b;
    if (full.foliage < 0.03) continue;
    const l = layout.get(b.id);
    if (!l) continue;
    // 1 for a finished branch; a shoot still unfolding carries smaller foliage.
    const unfolding = full === b ? 1 : Math.sqrt(clamp(b.length / full.length, 0, 1));
    const rng = rngFor(tree.seed, b.id, 'foliage');
    const n = Math.max(1, Math.round(full.length * perLen * Math.sqrt(full.foliage)));
    const tStart = l.depth <= 1 ? 0.55 : 0.3;
    for (let i = 0; i < n; i++) {
      const t = n === 1 ? 1 : tStart + ((1 - tStart) * (i + rng() * 0.6)) / (n - 0.4);
      const p = bezierPoint(l, clamp(t, 0, 1));
      const s = sp.foliage.padSize * (0.085 + rng() * 0.05) * (0.55 + 0.45 * b.foliage) * unfolding;
      out.push({
        branchId: b.id,
        pos: [p[0] + (rng() - 0.5) * s * 0.6, p[1] + s * 0.35, p[2] + (rng() - 0.5) * s * 0.6],
        size: s,
        dir: l.frame.t,
        index: i,
      });
    }
  }
  return out;
}


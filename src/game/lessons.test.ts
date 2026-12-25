import { describe, expect, it } from 'vitest';
import { advance } from '../tree/growth';
import { computeLayout } from '../tree/layout';
import { aimTip, applyWire, carveShari, makeJin, prune, releaseShape } from '../tree/ops';
import type { TreeState } from '../tree/types';
import { type V3, dot, norm } from '../tree/vec';
import { LESSONS, checkLesson, lessonDef, lessonKey, lessonTree, nextLesson } from './lessons';
import { type TreeRecord, type Workpiece, trunkChain } from './model';
import { plantCompanion, rearrangeForest, refit, setOnRock } from './planting';
import { analyze, viewAxes } from './scoring';
import { unlockDef } from './unlocks';

const YAW = 0.35;
const primaries = (t: TreeState) => Object.values(t.branches).filter((b) => b.kind === 'branch' && t.branches[b.parentId!]!.kind === 'trunk');
const cut = (t: TreeState, id: string): TreeState => {
  const r = prune(t, id, 0);
  return r.ok ? r.tree : t;
};
/** What a player's drag does: pull towards a direction and let go, a few times over. */
const pull = (t: TreeState, id: string, dir: V3, times = 14): TreeState => {
  for (let i = 0; i < times; i++) {
    const layout = computeLayout(t);
    const from = layout.get(id)!.start;
    const r = aimTip(t, layout, id, [from[0] + dir[0] * 5, from[1] + dir[1] * 5, from[2] + dir[2] * 5]);
    if (r.ok) t = releaseShape(t, r.tree, id);
  }
  return t;
};
const grow = (t: TreeState, days: number) => advance(t, days, { feed: true, placement: 'sun' }).tree;
const shorter = (t: TreeState, n: number) => {
  while (primaries(t).length > n) {
    // The least of any two that crowd each other; otherwise the thinnest.
    const layout = computeLayout(t);
    const by = primaries(t).sort((a, b) => layout.get(a.id)!.start[1] - layout.get(b.id)!.start[1]);
    let pick = [...by].sort((a, b) => a.radius - b.radius)[0]!;
    let near = Infinity;
    for (let i = 1; i < by.length; i++) {
      const gap = layout.get(by[i]!.id)!.start[1] - layout.get(by[i - 1]!.id)!.start[1];
      if (gap < near) {
        near = gap;
        pick = by[i]!.radius < by[i - 1]!.radius ? by[i]! : by[i - 1]!;
      }
    }
    t = cut(t, pick.id);
  }
  return t;
};
const right = viewAxes(YAW).right;

/** Each lesson, worked through with the tools a player has. */
const WORK: Record<string, (w: Workpiece) => Workpiece> = {
  'informal-upright': (w) => {
    // Take the main branch whose going clears the most, let it grow, and look again.
    const faults = (t: TreeState) => {
      const f = analyze({ ...w, tree: t }, YAW).facts;
      return f.crossings + f.barPairs * 3 + Math.max(0, f.primaries - 8) * 4;
    };
    const trim = (t: TreeState) => {
      while (primaries(t).length > 5 && faults(t) > 0) {
        const options = primaries(t).map((x) => cut(t, x.id));
        t = options.sort((x, y) => faults(x) - faults(y))[0]!;
      }
      return t;
    };
    return { ...w, tree: trim(grow(trim(w.tree), 90)) };
  },
  'formal-upright': (w) => {
    let t = w.tree;
    for (let pass = 0; pass < 3; pass++) for (const id of trunkChain(t)) t = pull(t, id, [0, 1, 0]);
    const top = Math.max(...[...computeLayout(t).values()].map((l) => l.end[1]));
    for (const b of primaries(t)) if (computeLayout(t).get(b.id)!.start[1] < top * 0.27) t = cut(t, b.id);
    return { ...w, tree: t };
  },
  slanting: (w) => {
    let t = w.tree;
    const chain = trunkChain(t);
    const over = norm([right[0] * 0.75, 1, right[2] * 0.75]);
    for (const id of chain.slice(0, -1)) t = pull(t, id, over);
    t = pull(t, chain[chain.length - 1]!, [0, 1, 0]);
    const low = primaries(t).filter((b) => b.length > 0.5)[0]!;
    return { ...w, tree: pull(t, low.id, [-right[0], 0.1, -right[2]]) };
  },
  windswept: (w) => {
    let t = w.tree;
    const down = analyze(w, YAW).facts.downwind;
    const wind: V3 = [right[0] * down, 0.1, right[2] * down];
    for (const id of trunkChain(t)) t = pull(t, id, norm([wind[0] * 0.5, 1, wind[2] * 0.5]));
    for (const b of primaries(t)) {
      if (dot(computeLayout(t).get(b.id)!.frame.t, wind) < 0) t = cut(t, b.id);
      else t = pull(t, b.id, wind);
    }
    return { ...w, tree: t };
  },
  cascade: (w) => {
    let t = w.tree;
    const chain = trunkChain(t);
    for (const id of chain) {
      const r = applyWire(t, id);
      if (r.ok) t = r.tree;
    }
    const pot = { ...w.pot, shape: 'cascade' as const };
    t = refit(t, pot);
    for (let year = 0; year < 3; year++) {
      chain.forEach((id, i) => (t = pull(t, id, norm(i === 0 ? [right[0], 0.45, right[2]] : [right[0], -0.9 - i * 0.3, right[2]]))));
      t = grow(t, 60);
    }
    const head = primaries(t).filter((b) => b.parentId === chain[0] || b.parentId === chain[1]).sort((a, b) => b.length - a.length)[0]!;
    return { ...w, pot, tree: pull(t, head.id, [0, 1, 0]) };
  },
  literati: (w) => {
    let t = w.tree;
    const top = Math.max(...[...computeLayout(t).values()].map((l) => l.end[1]));
    for (const b of primaries(t)) if (computeLayout(t).get(b.id)!.start[1] < top * 0.55) t = cut(t, b.id);
    t = shorter(t, 5);
    return { ...w, pot: { ...w.pot, shape: 'round', size: 0.9 }, tree: grow(t, 300) };
  },
  driftwood: (w) => {
    let t = w.tree;
    for (const b of primaries(t).filter((x) => x.radius >= 0.012).sort((a, b) => a.length - b.length).slice(0, 2)) {
      const r = makeJin(t, b.id);
      if (r.ok) t = r.tree;
    }
    for (const id of trunkChain(t).slice(0, 2)) {
      const r = carveShari(t, computeLayout(t), id, viewAxes(YAW).toward);
      if (r.ok) t = r.tree;
    }
    return { ...w, tree: grow(t, 120) };
  },
  'root-over-rock': (w) => {
    const r = setOnRock(shorter(w.tree, 8), w.pot, 5);
    if (!r.ok) throw new Error(r.reason);
    return { ...w, tree: shorter(grow(r.tree, 360), 9) };
  },
  forest: (w) => {
    const pot = { ...w.pot, shape: 'oval' as const, size: 1.2 };
    let t = refit(w.tree, pot);
    for (let i = 0; i < 2; i++) {
      const r = plantCompanion(t, pot, 40 + i);
      if (!r.ok) throw new Error(r.reason);
      t = r.tree;
    }
    for (let seed = 0; seed < 12 && !checkLesson(lessonDef('forest')!, { ...w, pot, tree: t }, YAW).every((s) => s.met); seed++) t = rearrangeForest(t, pot, seed);
    return { ...w, pot, tree: t };
  },
};

describe('the apprenticeship', () => {
  it.each(LESSONS.map((l) => [l.id, l] as const))('%s starts unfinished and can be finished with the tools a player has', (id, l) => {
    const r: TreeRecord = lessonTree(l);
    const before = checkLesson(l, r.work, YAW);
    // Every lesson has real work in it: most of it is still to do.
    expect(before.filter((s) => !s.met).length, before.map((s) => `${s.met} ${s.step.label}`).join('; ')).toBeGreaterThanOrEqual(2);
    const after = checkLesson(l, WORK[id]!(r.work), YAW);
    expect(after.filter((s) => !s.met).map((s) => s.step.label)).toEqual([]);
  });

  it('offers the next style without a seal, and none when all are earned', () => {
    expect(nextLesson([])!.id).toBe('informal-upright');
    expect(nextLesson([lessonKey('informal-upright')], 'informal-upright')!.id).toBe('formal-upright');
    expect(nextLesson([lessonKey('forest')], 'forest')!.id).toBe('informal-upright');
    expect(nextLesson(LESSONS.map((l) => lessonKey(l.id)))).toBeNull();
    expect(unlockDef('pot:kaki')).toBeDefined();
  });
});

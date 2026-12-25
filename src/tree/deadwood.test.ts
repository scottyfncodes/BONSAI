import { describe, expect, it } from 'vitest';
import { packWork, unpackWork } from '../game/exhibit';
import { DEFAULT_POT, DEFAULT_SURFACE } from '../game/pots';
import { bloomLife, buildFoliage, foliageClusters } from '../render/foliage';
import { buildBarkGeometry } from '../render/barkMesh';
import { generateSapling } from './generate';
import { advance } from './growth';
import { bezierPoint, childrenIndex, computeLayout, frameAt } from './layout';
import { canStrip, canWire, carveShari, makeJin, prune, setShape } from './ops';
import { SPECIES, SPECIES_IDS } from './species';
import { MAX_SHARI, type TreeState } from './types';
import { validateTree } from './validate';
import { type V3, dot } from './vec';

const tree = generateSapling('juniper', 42);
/** The stoutest first branch with twigs of its own. */
const stout = (t: TreeState) => {
  const kids = childrenIndex(t);
  return Object.values(t.branches)
    .filter((b) => b.kind === 'branch' && t.branches[b.parentId!]!.kind === 'trunk' && (kids.get(b.id)?.length ?? 0) > 1)
    .sort((a, b) => b.radius - a.radius)[0]!.id;
};
const ok = (r: ReturnType<typeof makeJin>): TreeState => {
  if (!r.ok) throw new Error(r.reason);
  return r.tree;
};

describe('deadwood', () => {
  it('a jin loses its leaves and tip, and points where the branch did', () => {
    const id = stout(tree);
    const t = ok(makeJin(tree, id));
    expect(validateTree(t)).toEqual([]);
    const b = t.branches[id]!;
    expect(b).toMatchObject({ dead: true, foliage: 0, wire: null });
    expect(b.length).toBeLessThan(tree.branches[id]!.length * 0.7);
    // It lies along the branch it was: same start, end on the old curve.
    const was = computeLayout(tree).get(id)!;
    const now = computeLayout(t).get(id)!;
    const on = Math.min(...Array.from({ length: 101 }, (_, i) => Math.hypot(...bezierPoint(was, i / 100).map((v, k) => v - now.end[k]!))));
    expect(on).toBeLessThan(0.01);
    // At most one dead fork is left on it.
    const below = Object.values(t.branches).filter((c) => c.parentId === id);
    expect(below.length).toBeLessThanOrEqual(1);
    expect(below.every((c) => c.dead)).toBe(true);
    expect(Object.values(t.buds).some((u) => u.branchId === id)).toBe(false);
  });

  it('stays exactly as it is while the rest of the tree grows', () => {
    const id = stout(tree);
    const t = ok(makeJin(tree, id));
    const later = advance(t, 720, { feed: true, placement: 'sun' }).tree;
    expect(later.branches[id]).toEqual(t.branches[id]);
    expect(Object.values(later.branches).filter((b) => b.parentId === id).every((b) => b.dead)).toBe(true);
    expect(Object.keys(later.branches).length).toBeGreaterThan(Object.keys(t.branches).length);
  });

  it('can’t be bent, wired or stripped twice, but can still be cut away cleanly', () => {
    const id = stout(tree);
    const t = ok(makeJin(tree, id));
    expect(canWire(t.branches[id]!).ok).toBe(false);
    expect(canStrip(t, id).ok).toBe(false);
    const bent = setShape(t, id, { ...t.branches[id]!.shape, divergence: 2 });
    expect(bent.ok && bent.tree.branches[id]!.shape).toEqual(t.branches[id]!.shape);
    const cut = prune(t, id, 0);
    expect(cut.ok && cut.tree.branches[id]).toBeUndefined();
    const shorter = prune(t, id, 0.5);
    expect(shorter.ok && Object.keys(shorter.tree.buds).length).toBe(Object.keys(t.buds).length);
  });

  it('shari faces the viewer, widens, and always leaves a live vein', () => {
    const layout = computeLayout(tree);
    const toward: V3 = [0.6, 0, 0.8];
    let t = ok(carveShari(tree, layout, tree.rootId, toward));
    const s = t.branches[tree.rootId]!.shari!;
    const f = frameAt(layout.get(tree.rootId)!, 0.5);
    const faces = [0, 1, 2].map((k) => f.n[k]! * Math.cos(s.roll) + f.b[k]! * Math.sin(s.roll)) as unknown as V3;
    expect(dot(faces, toward)).toBeGreaterThan(0.9);
    for (let i = 0; i < 9; i++) {
      const r = carveShari(t, layout, tree.rootId, toward);
      if (r.ok) t = r.tree;
    }
    expect(t.branches[tree.rootId]!.shari!.width).toBeCloseTo(MAX_SHARI);
    expect(t.branches[tree.rootId]!.shari!.roll).toBe(s.roll);
    expect(validateTree(t)).toEqual([]);
  });

  it('is only for wood that lasts, and survives the trip to the gallery', () => {
    const elm = generateSapling('elm', 7);
    const refused = makeJin(elm, stout(elm));
    expect(refused.ok).toBe(false);
    const t = ok(carveShari(ok(makeJin(tree, stout(tree))), computeLayout(tree), tree.rootId, [0, 0, 1]));
    const back = unpackWork(JSON.parse(JSON.stringify(packWork({ tree: t, pot: DEFAULT_POT, surface: DEFAULT_SURFACE }))))!;
    expect(back.tree.branches[stout(tree)]!.dead).toBe(true);
    expect(back.tree.branches[t.rootId]!.shari!.width).toBeCloseTo(0.2);
  });

  it('is drawn without a broken vertex', () => {
    const t = ok(carveShari(ok(makeJin(tree, stout(tree))), computeLayout(tree), tree.rootId, [0, 0, 1]));
    const g = buildBarkGeometry(t, computeLayout(t), SPECIES.juniper);
    expect((g.getAttribute('position').array as Float32Array).every(Number.isFinite)).toBe(true);
    expect((g.getAttribute('color').array as Float32Array).every(Number.isFinite)).toBe(true);
  });
});

describe('species', () => {
  it('every one grows from sapling to a sound tree, whatever the start', () => {
    for (const id of SPECIES_IDS) {
      const t = advance(generateSapling(id, 11, 'collected'), 720).tree;
      expect(validateTree(t), id).toEqual([]);
      expect(Object.keys(t.branches).length, id).toBeGreaterThan(20);
    }
  });

  it('plums blossom on bare winter wood, azaleas over summer leaves, and only then', () => {
    const count = (id: 'plum' | 'azalea' | 'maple', day: number) => {
      const t = { ...generateSapling(id, 5), day };
      const layout = computeLayout(t);
      const f = buildFoliage(t, foliageClusters(t, layout, SPECIES[id]), SPECIES[id], layout);
      const n = [f.leaves.mesh.count, f.flowers?.mesh.count ?? 0];
      f.dispose();
      return n as [number, number];
    };
    const [leaves, blossom] = count('plum', 350);
    expect(leaves).toBe(0);
    expect(blossom).toBeGreaterThan(300);
    expect(count('plum', 150)[1]).toBe(0);
    expect(count('azalea', 85)[1]).toBeGreaterThan(200);
    expect(count('azalea', 85)[0]).toBeGreaterThan(1000);
    expect(count('azalea', 200)[1]).toBe(0);
    expect(count('maple', 30)[1]).toBe(0);
    expect(bloomLife(SPECIES.plum, 715)!.open).toBeGreaterThan(0.5);
  });
});

import { describe, expect, it } from 'vitest';
import { buildBarkGeometry } from '../render/barkMesh';
import { advance, rootBound } from '../tree/growth';
import { generateSapling } from '../tree/generate';
import { computeLayout, isFoot, subtreeIds } from '../tree/layout';
import { growthFrame } from '../tree/lapse';
import { prune, setShape, totalFoliage } from '../tree/ops';
import { rockPoint, rockTop } from '../tree/rock';
import { SPECIES, SPECIES_IDS } from '../tree/species';
import type { TreeState } from '../tree/types';
import { validateTree } from '../tree/validate';
import { packWork, unpackWork } from './exhibit';
import { originOf } from './film';
import { createRecord, detectStyle, rebaseDay, trunkChain } from './model';
import { MAX_COMPANIONS, companions, goodForRoots, plantCompanion, rearrangeForest, refit, repot, setOnRock, startingTree, takeOffRock } from './planting';
import { DEFAULT_POT, DEFAULT_SURFACE, type PotStyle, potDims } from './pots';
import { analyze } from './scoring';
import { entryProblem, weeklySapling, weekOf } from './weekly';

const tray: PotStyle = { shape: 'oval', size: 1.2, colorId: 'clay' };
const ok = (r: ReturnType<typeof repot>): TreeState => {
  if (!r.ok) throw new Error(r.reason);
  return r.tree;
};
const inside = (t: TreeState, pot: PotStyle) => {
  const d = potDims(pot);
  return companions(t).every((b) => Math.hypot(b.at![0] / (d.width / 2 - 0.08), b.at![1] / (d.depthZ / 2 - 0.08)) < 1);
};

describe('forest', () => {
  const forest = startingTree('maple', 9, 'forest', tray);

  it('stands five trunks on their own feet, one of them the tallest', () => {
    expect(validateTree(forest)).toEqual([]);
    expect(companions(forest)).toHaveLength(4);
    expect(inside(forest, tray)).toBe(true);
    const layout = computeLayout(forest);
    for (const b of companions(forest)) expect(layout.get(b.id)!.start).toEqual([b.at![0], 0, b.at![1]]);
    const top = (id: string) => Math.max(...subtreeIds(forest, id).map((x) => layout.get(x)!.end[1]));
    const main = Math.max(...trunkChain(forest).map((x) => layout.get(x)!.end[1]));
    for (const b of companions(forest)) expect(top(b.id)).toBeLessThan(main * 1.12);
    // From the front no trunk hides behind another.
    const xs = [0, ...companions(forest).map((b) => b.at![0])].sort((a, b) => a - b);
    for (let i = 1; i < xs.length; i++) expect(xs[i]! - xs[i - 1]!).toBeGreaterThan(0.05);
    expect(detectStyle(forest, layout)).toBe('forest');
  });

  it('every species grows for two years as a sound forest, each trunk on its own crown', () => {
    for (const id of SPECIES_IDS) {
      const start = startingTree(id, 21, 'forest', tray);
      const later = advance(start, 720).tree;
      expect(validateTree(later), id).toEqual([]);
      for (const b of companions(later)) expect(later.branches[b.id]!.radius, id).toBeLessThan(0.25);
      // The main trunk is not fattened by its neighbours' leaves.
      const alone: TreeState = { ...start, branches: Object.fromEntries(Object.entries(start.branches).filter(([x]) => !companions(start).some((c) => subtreeIds(start, c.id).includes(x)))) };
      const alone2 = advance(alone, 720).tree;
      expect(later.branches[later.rootId]!.radius, id).toBeLessThan(alone2.branches[alone2.rootId]!.radius * 1.15);
    }
  });

  it('a companion comes out whole, and leaves no scar', () => {
    const id = companions(forest)[0]!.id;
    const r = ok(prune(forest, id, 0));
    expect(companions(r)).toHaveLength(3);
    expect(Object.keys(r.wounds)).toHaveLength(0);
    expect(validateTree(r)).toEqual([]);
    const lean = setShape(forest, id, { ...forest.branches[id]!.shape, divergence: 0.4 });
    expect(lean.ok && computeLayout(lean.tree).get(id)!.start).toEqual(computeLayout(forest).get(id)!.start);
  });

  it('knows its limits', () => {
    let t = generateSapling('pine', 3, 'forest');
    let reason = '';
    for (let i = 0; i < 12 && !reason; i++) {
      const r = plantCompanion(t, tray);
      if (r.ok) t = r.tree;
      else reason = r.reason;
    }
    expect(reason).not.toBe('');
    expect(companions(t).length).toBeGreaterThanOrEqual(4);
    expect(companions(t).length).toBeLessThanOrEqual(MAX_COMPANIONS);
    expect(setOnRock(t, tray, 1).ok).toBe(false);
  });

  it('moves in when the pot shrinks, and can be rearranged', () => {
    const small: PotStyle = { ...tray, size: 0.75 };
    expect(inside(forest, small)).toBe(false);
    expect(inside(refit(forest, small), small)).toBe(true);
    expect(refit(forest, tray)).toBe(forest);
    const moved = rearrangeForest(forest, tray, 77);
    expect(inside(moved, tray)).toBe(true);
    expect(companions(moved).map((b) => b.at)).not.toEqual(companions(forest).map((b) => b.at));
    expect(totalFoliage(moved)).toBeCloseTo(totalFoliage(forest));
  });

  it('is judged trunk by trunk', () => {
    const a = analyze({ tree: forest, pot: tray, surface: DEFAULT_SURFACE }, 0.35);
    expect(a.metrics.structure.score).toBeGreaterThan(20);
    expect(a.metrics.pot.score).toBeGreaterThan(60);
  });
});

describe('root over rock', () => {
  const rocky = startingTree('juniper', 5, 'rock', DEFAULT_POT);

  it('lifts the tree onto the stone and draws its roots down to the soil', () => {
    expect(validateTree(rocky)).toEqual([]);
    const layout = computeLayout(rocky);
    expect(layout.get(rocky.rootId)!.start).toEqual(rockTop(rocky.rock!));
    expect(layout.get(rocky.rootId)!.start[1]).toBeGreaterThan(0.4);
    expect(detectStyle(rocky, layout)).toBe('root-over-rock');
    const pos = buildBarkGeometry(rocky, layout, SPECIES.juniper).getAttribute('position').array as Float32Array;
    expect(pos.every(Number.isFinite)).toBe(true);
    let low = Infinity;
    for (let i = 1; i < pos.length; i += 3) low = Math.min(low, pos[i]!);
    expect(low).toBeLessThan(0);
  });

  it('every stone is closed, stands clear of the soil and fits its pot', () => {
    for (let seed = 0; seed < 40; seed++) {
      const rock = { seed, size: 1, day: 0 };
      for (let i = 0; i < 24; i++) {
        const az = (i / 24) * Math.PI * 2;
        expect(rockPoint(rock, az, 0)[1]).toBeLessThan(0);
        expect(Math.hypot(rockPoint(rock, az, 0.3)[0], rockPoint(rock, az, 0.3)[2])).toBeLessThan(0.75);
        const top = rockPoint(rock, az, 1);
        expect(Math.hypot(top[0] - rockTop(rock)[0], top[2] - rockTop(rock)[2])).toBeLessThan(0.01);
      }
    }
  });

  it('can be lifted off again only until the roots have gripped', () => {
    const t = ok(setOnRock(generateSapling('juniper', 5), DEFAULT_POT, 8));
    expect(takeOffRock(t).ok).toBe(true);
    const later = advance(t, 360).tree;
    expect(takeOffRock(later).ok).toBe(false);
    expect(setOnRock(later, DEFAULT_POT, 9).ok).toBe(false);
    expect(plantCompanion(t, DEFAULT_POT).ok).toBe(false);
  });
});

describe('repotting', () => {
  const tree = { ...generateSapling('maple', 4), day: 20 };

  it('is kind in early spring and costly in summer', () => {
    expect(goodForRoots(20)).toBe(true);
    expect(goodForRoots(350)).toBe(true);
    expect(goodForRoots(130)).toBe(false);
    const spring = ok(repot(tree)).stats.recentFoliageLoss;
    const summer = ok(repot({ ...tree, day: 130 })).stats.recentFoliageLoss;
    expect(summer).toBeGreaterThan(spring * 4);
    expect(repot(ok(repot(tree))).ok).toBe(false);
  });

  it('spreads the surface roots over years, not at once', () => {
    let t = ok(repot(tree));
    expect(t.roots).toMatchObject({ spread: 0, day: 20 });
    const half = growthFrame(t, advance(t, 180).tree, 80);
    expect(half.roots!.spread).toBeGreaterThan(0);
    t = advance(t, 720).tree;
    expect(t.roots!.spread).toBeCloseTo(0.34);
    expect(validateTree(t)).toEqual([]);
    const before = analyze({ tree: { ...t, roots: undefined }, pot: DEFAULT_POT, surface: DEFAULT_SURFACE }, 0).metrics.trunk.score;
    expect(analyze({ tree: { ...t, roots: { ...t.roots!, spread: 1 } }, pot: DEFAULT_POT, surface: DEFAULT_SURFACE }, 0).metrics.trunk.score).toBeGreaterThanOrEqual(before);
  });

  it('a pot lasts years before it holds a tree back', () => {
    expect(rootBound({ ...tree, day: 1080 })).toBe(0);
    expect(rootBound({ ...tree, day: 1440 })).toBe(1);
    expect(rootBound({ ...tree, day: 1440, roots: { day: 1400, combed: 0.3, spread: 0 } })).toBe(0);
    // Moving a tree to another calendar moves its last repotting too.
    expect(rebaseDay(ok(repot(tree)), 500).roots!.day).toBe(500);
  });
});

describe('planted trees elsewhere', () => {
  it('travel to the gallery whole', () => {
    for (const tree of [startingTree('elm', 9, 'forest', tray), startingTree('juniper', 5, 'rock', tray), ok(repot(generateSapling('elm', 2)))]) {
      const back = unpackWork(JSON.parse(JSON.stringify(packWork({ tree, pot: tray, surface: DEFAULT_SURFACE }))))!.tree;
      expect(back.rock?.seed).toBe(tree.rock?.seed);
      expect(back.roots).toEqual(tree.roots);
      expect(companions(back)).toHaveLength(companions(tree).length);
      const [a, b] = [computeLayout(tree), computeLayout(back)];
      for (const [id, l] of a) for (let k = 0; k < 3; k++) expect(b.get(id)!.end[k]!).toBeCloseTo(l.end[k]!, 2);
    }
  });

  it('start their films as they were planted', () => {
    for (const preset of ['forest', 'rock'] as const) {
      const r = createRecord({ species: 'elm', preset, seed: 12 });
      expect(originOf(r)!.tree).toEqual(r.work.tree);
    }
  });

  it('are not the tree of the week', () => {
    const week = weekOf();
    const base = weeklySapling(week);
    expect(entryProblem(base, week)).toBeNull();
    expect(entryProblem(ok(setOnRock(base, DEFAULT_POT, 3)), week)).toMatch(/alone/);
  });

  it('only trunks on the ground count as feet', () => {
    const t = startingTree('plum', 3, 'forest', tray);
    expect(Object.values(t.branches).filter(isFoot)).toHaveLength(1 + companions(t).length);
  });
});

import { describe, expect, it } from 'vitest';
import { buildFoliage, leafLife, snowOn } from '../render/foliage';
import { lapseSeconds, skyAt } from '../render/sky';
import { foliageClusters } from './foliage';
import { generateSapling } from './generate';
import { advance } from './growth';
import { growthEnergy, growthFrame } from './lapse';
import { computeLayout } from './layout';
import { SPECIES } from './species';
import type { TreeState } from './types';

const grown = (species: 'juniper' | 'maple' | 'pine', days: number, seed = 7) => {
  const before = generateSapling(species, seed);
  return { before, after: advance(before, days).tree };
};

const woodLength = (t: TreeState) => Object.values(t.branches).reduce((n, b) => n + b.length, 0);

describe('time-lapse frames', () => {
  it.each(['juniper', 'maple', 'pine'] as const)('%s: starts at the old tree and ends at the new one', (species) => {
    const { before, after } = grown(species, 360);
    const first = growthFrame(before, after, before.day);
    const kept = Object.keys(before.branches).filter((id) => after.branches[id]);
    expect(Object.keys(first.branches).sort()).toEqual(kept.sort());
    for (const id of kept) expect(first.branches[id]!.length).toBeCloseTo(before.branches[id]!.length, 9);
    expect(growthFrame(before, after, after.day)).toBe(after);
  });

  it.each(['juniper', 'maple', 'pine'] as const)('%s: every moment between is a whole tree that only grows', (species) => {
    const { before, after } = grown(species, 720);
    let wood = 0;
    for (let k = 0; k <= 24; k++) {
      const frame = growthFrame(before, after, before.day + (k / 24) * 720);
      for (const b of Object.values(frame.branches)) {
        if (b.parentId) expect(frame.branches[b.parentId], `${b.id} hangs in the air`).toBeDefined();
        expect(b.length).toBeGreaterThan(0);
        expect(b.radius).toBeGreaterThan(0);
      }
      for (const w of Object.values(frame.wounds)) expect(frame.branches[w.branchId]).toBeDefined();
      expect(computeLayout(frame).size).toBe(Object.keys(frame.branches).length);
      const now = woodLength(frame);
      expect(now).toBeGreaterThanOrEqual(wood - 1e-6);
      wood = now;
    }
  });

  it('rests in winter and moves most in spring', () => {
    expect(growthEnergy(360) - growthEnergy(270)).toBe(0);
    expect(growthEnergy(90)).toBeGreaterThan(growthEnergy(180) - growthEnergy(90));
    // Energy keeps adding up across years.
    expect(growthEnergy(450) - growthEnergy(360)).toBeCloseTo(growthEnergy(90));
  });

  it('keeps every leaf cluster in its place while the tree fills out', () => {
    const { before, after } = grown('maple', 360);
    const sp = SPECIES.maple;
    const at = (day: number) => {
      const f = growthFrame(before, after, day);
      return new Set(foliageClusters(f, computeLayout(f), sp, after).map((c) => `${c.branchId}/${c.index}`));
    };
    const end = at(after.day);
    for (const key of at(before.day + 200)) expect(end.has(key)).toBe(true);
  });
});

describe('the year in leaves, snow and light', () => {
  const maple = SPECIES.maple;
  it('never jumps from one day to the next', () => {
    for (let d = 0; d < 720; d++) {
      const [a, b] = [leafLife(maple, d), leafLife(maple, d + 1)];
      // Bare branches in late winter and unopened leaves in early spring look the same.
      const on = (l: typeof a) => Math.max(0, l.presence) * l.size;
      expect(Math.abs(on(a) - on(b)), `leaves, day ${d}`).toBeLessThan(0.08);
      if (a.presence > 0 && b.presence > 0) expect(Math.abs(a.turn - b.turn), `colour, day ${d}`).toBeLessThan(0.08);
      expect(Math.abs(snowOn(d) - snowOn(d + 1)), `snow, day ${d}`).toBeLessThan(0.12);
    }
  });

  it('is green in summer, red in autumn, bare in winter', () => {
    expect(leafLife(maple, 130)).toMatchObject({ presence: 1, size: 1, turn: 0 });
    expect(leafLife(maple, 220)).toMatchObject({ presence: 1, turn: 1 });
    expect(leafLife(maple, 300).presence).toBeLessThan(0);
    expect(leafLife(SPECIES.pine, 300).presence).toBe(1);
  });

  it('has every leaf on the ground before winter: none fall out of bare branches', () => {
    const tree = { ...generateSapling('maple', 7), day: 275 };
    const layout = computeLayout(tree);
    const bench = -0.7;
    const f = buildFoliage(tree, foliageClusters(tree, layout, maple), maple, layout, { falling: true, ground: { bench, soil: 0.07, rx: 0.8, rz: 0.5 } });
    const at = f.leaves.mesh.instanceMatrix.array;
    expect(f.leaves.owners.length).toBeGreaterThan(0);
    for (let i = 0; i < f.leaves.owners.length; i++) expect(at[i * 16 + 13]).toBeLessThan(0.12);
  });

  it('brings the sun back to the studio light after whole days', () => {
    const rest = skyAt(0);
    expect(rest.light).toBe(1);
    expect(rest.disc[0]).toBeCloseTo(0);
    for (const n of [1, 3, 6]) expect(skyAt(n).sun[0]).toBeCloseTo(rest.sun[0]);
    expect(rest.sun[0]).toBeCloseTo(3.5, 1);
    expect(rest.sun[1]).toBeCloseTo(7, 1);
  });

  it('takes longer for longer stretches, but never drags', () => {
    const s = [7, 30, 90, 360, 3600].map(lapseSeconds);
    expect([...s].sort((a, b) => a - b)).toEqual(s);
    expect(s[4]).toBeLessThanOrEqual(16);
  });
});

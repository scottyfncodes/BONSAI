import { describe, expect, it } from 'vitest';
import { computeLayout } from '../tree/layout';
import { aimTip, prune, releaseShape } from '../tree/ops';
import { CHALLENGES, bestOf, evaluateChallenge, restLeft, rewardsFor, starsFor, variantDef } from './challenges';
import { JUDGES, crownFactor, hearJudges } from './judges';
import { createRecord, detectStyle } from './model';
import { analyze } from './scoring';
import { generateSapling } from '../tree/generate';
import { advance } from '../tree/growth';
import type { TreeState } from '../tree/types';

describe('scoring', () => {
  it('is deterministic and bounded', () => {
    const r = createRecord({ species: 'juniper', seed: 11 });
    const a = analyze(r.work, 0.3);
    const b = analyze(r.work, 0.3);
    expect(a).toEqual(b);
    for (const m of Object.values(a.metrics)) {
      expect(m.score).toBeGreaterThanOrEqual(0);
      expect(m.score).toBeLessThanOrEqual(100);
      expect(m.note.length).toBeGreaterThan(5);
    }
  });

  it('rewards sweeping branches one way for the windswept challenge', () => {
    const def = CHALLENGES.find((c) => c.id === 'windswept')!;
    const v = def.variants[0]!;
    const r = createRecord({ species: v.species, preset: v.preset, seed: v.seed });
    const yaw = 0;
    const before = evaluateChallenge(r, def, v, yaw);
    // Swing every primary branch toward screen-right (+x at yaw 0).
    let tree = r.work.tree;
    for (const b of Object.values(tree.branches)) {
      if (b.kind !== 'branch' || tree.branches[b.parentId ?? '']?.kind !== 'trunk') continue;
      const layout = computeLayout(tree);
      const l = layout.get(b.id)!;
      const target = [l.start[0] + b.length, l.start[1] - 0.1 * b.length, l.start[2]] as const;
      const res = aimTip(tree, layout, b.id, target);
      if (res.ok) tree = releaseShape(tree, res.tree, b.id);
    }
    const after = evaluateChallenge({ ...r, work: { ...r.work, tree } }, def, v, yaw);
    expect(after.analysis.metrics.direction.score).toBeGreaterThan(before.analysis.metrics.direction.score + 10);
  });

  it('penalises crossings and rewards removing clutter in structure', () => {
    const r = createRecord({ species: 'maple', preset: 'overgrown', seed: 3301 });
    const a = analyze(r.work, 0);
    expect(a.facts.primaries).toBeGreaterThan(8);
    // Thin to the five lowest-placed primaries spread around.
    let tree = r.work.tree;
    const layout = computeLayout(tree);
    const prims = Object.values(tree.branches)
      .filter((b) => b.kind === 'branch' && tree.branches[b.parentId ?? '']?.kind === 'trunk')
      .sort((x, y) => layout.get(x.id)!.start[1] - layout.get(y.id)!.start[1]);
    const keep = new Set(prims.filter((_, i) => i % 3 === 0).map((b) => b.id));
    for (const b of prims) {
      if (keep.has(b.id)) continue;
      const res = prune(tree, b.id, 0);
      if (res.ok) tree = res.tree;
    }
    const after = analyze({ ...r.work, tree }, 0);
    expect(after.facts.primaries).toBeLessThan(a.facts.primaries);
    expect(after.metrics.structure.score).toBeGreaterThanOrEqual(a.metrics.structure.score);
  });

  it('detects styles from geometry', () => {
    expect(['informal-upright', 'formal-upright', 'slanting']).toContain(detectStyle(generateSapling('juniper', 1)));
  });
});

describe('challenges', () => {
  it('every variant starts from a valid tree and can be evaluated', () => {
    for (const def of CHALLENGES) {
      for (const v of def.variants) {
        const r = createRecord({ species: v.species, preset: v.preset, seed: v.seed });
        const res = evaluateChallenge(r, def, v, 0);
        expect(res.score).toBeGreaterThanOrEqual(0);
        expect(res.score).toBeLessThanOrEqual(100);
        expect(res.metrics.length).toBeGreaterThan(3);
        expect(variantDef(def.id, v.id)).toBe(v);
      }
    }
  });

  it('enforces the move budget in Less Is More', () => {
    const def = CHALLENGES.find((c) => c.id === 'less')!;
    const v = def.variants[0]!;
    const r = createRecord({ species: v.species, preset: v.preset, seed: v.seed });
    const over = { ...r, work: { ...r.work, tree: { ...r.work.tree, stats: { ...r.work.tree.stats, cuts: v.budget! + 1 } } } };
    const res = evaluateChallenge(over, def, v, 0);
    expect(res.passed).toBe(false);
    expect(res.stars).toBe(0);
    expect(res.requirements.find((q) => q.label.includes('moves'))!.met).toBe(false);
  });

  it('maps scores to stars', () => {
    expect(starsFor(10)).toBe(0);
    expect(starsFor(61)).toBe(0);
    expect(starsFor(62)).toBe(1);
    expect(starsFor(76)).toBe(2);
    expect(starsFor(87)).toBe(2);
    expect(starsFor(99)).toBe(3);
  });

  it('never grants the same reward twice', () => {
    const def = CHALLENGES[0]!;
    const first = rewardsFor(def, 2, new Set());
    expect(first.map((r) => r.key)).toEqual(['windswept:1', 'windswept:2']);
    const claimed = new Set(first.map((r) => r.key));
    expect(rewardsFor(def, 2, claimed)).toEqual([]);
    expect(rewardsFor(def, 3, claimed).map((r) => r.key)).toEqual(['windswept:3']);
  });
});

/** Cut away all but every nth main branch. */
function strip(tree: TreeState, keepEvery: number): TreeState {
  const prims = Object.values(tree.branches).filter((b) => b.kind === 'branch' && tree.branches[b.parentId ?? '']?.kind === 'trunk');
  let t = tree;
  prims.forEach((b, i) => {
    if (i % keepEvery === 0) return;
    const res = prune(t, b.id, 0);
    if (res.ok) t = res.tree;
  });
  return t;
}

describe('the judges', () => {
  const pine = () => {
    const def = CHALLENGES.find((c) => c.id === 'exhibition')!;
    const v = def.variants[0]!;
    const r = createRecord({ species: v.species, preset: v.preset, seed: v.seed });
    const mark = (tree: TreeState) => evaluateChallenge({ ...r, work: { ...r.work, tree } }, def, v, 0.35);
    return { tree: r.work.tree, mark };
  };

  it('three of them average into the score, each with something to say', () => {
    for (const def of CHALLENGES)
      for (const v of def.variants) {
        const r = createRecord({ species: v.species, preset: v.preset, seed: v.seed });
        const res = evaluateChallenge(r, def, v, 0);
        expect(res.verdicts.map((x) => x.judge)).toEqual(JUDGES.map((j) => j.id));
        expect(res.score).toBe(Math.round(res.verdicts.reduce((n, x) => n + x.score, 0) / 3));
        for (const x of res.verdicts) expect(x.comment.length).toBeGreaterThan(10);
      }
  });

  it('never let a stripped tree win: it loses marks with every one of them', () => {
    const { tree, mark } = pine();
    const whole = mark(tree);
    const bare = mark(strip(tree, 5));
    expect(bare.analysis.metrics.fullness.score).toBeLessThan(40);
    bare.verdicts.forEach((x, i) => expect(x.score).toBeLessThan(whole.verdicts[i]!.score));
    expect(bare.stars).toBeLessThan(2);
  });

  it('prize fine branching that only seasons can grow', () => {
    const { tree, mark } = pine();
    const young = strip(tree, 2);
    let old = young;
    for (let y = 0; y < 4; y++) old = advance(old, 360).tree;
    expect(mark(old).analysis.metrics.ramification.score).toBeGreaterThan(mark(young).analysis.metrics.ramification.score + 15);
  });

  it('disagree: the same tree is not the same to all three', () => {
    const m = (id: 'space' | 'ramification', score: number) => ({ id, label: id, score, note: '' });
    const airy = hearJudges({ space: m('space', 95), ramification: m('ramification', 20) }, {});
    const by = Object.fromEntries(airy.map((v) => [v.judge, v.score]));
    expect(by.sen!).toBeGreaterThan(by.kaede!);
    expect(by.kaede!).toBeGreaterThan(by.ishi!);
  });

  it('only marks a crown down when it is thin', () => {
    expect(crownFactor(100)).toBe(1);
    expect(crownFactor(60)).toBe(1);
    expect(crownFactor(0)).toBe(0.5);
  });

  it('look again only after a season', () => {
    const r = createRecord({ species: 'pine', seed: 3 });
    const day = r.work.tree.day;
    const link = { challengeId: 'exhibition', variantId: 'exhibition-pine', startedAt: 0 };
    const judged = { challengeId: 'exhibition', variantId: 'exhibition-pine', score: 70, stars: 1, at: 0 };
    expect(restLeft({ ...r, challenge: { ...link, submitted: null } })).toBe(0);
    expect(restLeft({ ...r, challenge: { ...link, submitted: { ...judged, day } } })).toBe(90);
    expect(restLeft({ ...r, challenge: { ...link, submitted: { ...judged, day: day - 90 } } })).toBe(0);
    // Trees judged before the panel existed may be shown at once.
    expect(restLeft({ ...r, challenge: { ...link, submitted: judged } })).toBe(0);
  });

  it('replace easier old scores but never take back a star', () => {
    const old = { score: 91, stars: 3 };
    const now = { score: 72, stars: 1, panel: true };
    expect(bestOf(undefined, now)).toEqual(now);
    expect(bestOf(old, now)).toEqual({ score: 72, stars: 3, panel: true });
    expect(bestOf(bestOf(old, now), old)).toEqual({ score: 72, stars: 3, panel: true });
    expect(bestOf(now, { score: 80, stars: 2, panel: true }).score).toBe(80);
  });
});

import { generateSapling, type SaplingPreset } from '../tree/generate';
import { computeLayout, layoutBounds } from '../tree/layout';
import type { OpResult } from '../tree/ops';
import { type Rng, rngFor } from '../tree/rng';
import { ROCK_RADIUS } from '../tree/rock';
import { YEAR_DAYS, seasonOf, seasonProgress } from '../tree/species';
import { type Branch, MAX_BRANCHES, type TreeState } from '../tree/types';
import { clamp } from '../tree/vec';
import { type PotStyle, potDims } from './pots';

/** Work below the branches: repotting, setting a tree on a rock, and planting a forest. */

// ------------------------------------------------------------- repotting

/** Roots are woken by the first warmth: late winter to early spring is the time. */
export function goodForRoots(day: number): boolean {
  const s = seasonOf(day);
  const p = seasonProgress(day);
  return (s === 'spring' && p < 0.6) || (s === 'winter' && p > 0.7);
}

const REST = 300;

/** Comb out the roots and give them fresh soil. */
export function repot(tree: TreeState): OpResult {
  if (tree.roots && tree.day - tree.roots.day < REST) return { ok: false, reason: 'The roots are still settling. Once a year is plenty.' };
  const good = goodForRoots(tree.day);
  return {
    ok: true,
    note: good ? 'Roots combed out, fresh soil. They will spread over the coming years.' : 'Repotted out of season: the tree will sulk for a while. Early spring is kinder.',
    tree: disturb({ ...tree, roots: { day: tree.day, combed: Math.min(1, (tree.roots?.combed ?? 0) + 0.34), spread: tree.roots?.spread ?? 0 } }, good),
  };
}

function disturb(tree: TreeState, good: boolean): TreeState {
  return { ...tree, stats: { ...tree.stats, recentFoliageLoss: tree.stats.recentFoliageLoss + (good ? 0.06 : 0.4) } };
}

// ------------------------------------------------------------------ rock

const potRoom = (pot: PotStyle) => {
  const d = potDims(pot);
  return { x: d.width / 2 - 0.2, z: d.depthZ / 2 - 0.16 };
};

const rockSize = (pot: PotStyle) => Math.min(1, (potRoom(pot).z + 0.02) / ROCK_RADIUS);

/** Lift the tree onto a boulder, or, if it already stands on one, try another. */
export function setOnRock(tree: TreeState, pot: PotStyle, seed: number): OpResult {
  if (companions(tree).length) return { ok: false, reason: 'A forest needs open ground, not a rock.' };
  const size = rockSize(pot);
  if (size < 0.55) return { ok: false, reason: 'There is no room for a rock in this pot.' };
  if (tree.rock && gripped(tree)) return { ok: false, reason: 'The roots have gripped this rock. They belong together now.' };
  const next = { ...tree, rock: { seed, size, day: tree.rock?.day ?? tree.day } };
  return { ok: true, tree: tree.rock ? next : disturb(next, goodForRoots(tree.day)) };
}

/** After a year the roots hold on for good. */
export const gripped = (tree: TreeState): boolean => !!tree.rock && tree.day - tree.rock.day >= YEAR_DAYS;

export function takeOffRock(tree: TreeState): OpResult {
  if (gripped(tree)) return { ok: false, reason: 'The roots have gripped this rock. They belong together now.' };
  const next = { ...tree };
  delete next.rock;
  return { ok: true, tree: next };
}

// ---------------------------------------------------------------- forest

export const MAX_COMPANIONS = 8;
/** Leave the trees some branches to grow into. */
const ROOM_TO_GROW = 60;

export const companions = (tree: TreeState): Branch[] => Object.values(tree.branches).filter((b) => b.at);

type Spot = [number, number];

/**
 * Where the next trunk goes: apart from the others, never hidden behind one
 * from the front, and heavier on one side, as a wood grows at its edge.
 */
function nextSpot(taken: Spot[], room: { x: number; z: number }, rng: Rng, heavy: 1 | -1): Spot {
  let best: Spot = [room.x * 0.5 * heavy, 0];
  let most = -Infinity;
  for (let i = 0; i < 60; i++) {
    const a = rng() * Math.PI * 2;
    const d = Math.sqrt(rng());
    const p: Spot = [Math.cos(a) * d * room.x, Math.sin(a) * d * room.z];
    let near = Infinity;
    let veiled = Infinity;
    for (const o of taken) {
      near = Math.min(near, Math.hypot(p[0] - o[0], (p[1] - o[1]) * 1.2));
      veiled = Math.min(veiled, Math.abs(p[0] - o[0]));
    }
    const score = Math.min(near, 0.42) + Math.min(veiled, 0.14) * 1.4 + (p[0] * heavy > 0 ? 0.05 : 0) - Math.abs(p[0]) * 0.06;
    if (score > most) [most, best] = [score, p];
  }
  return best;
}

/** Plant another young tree beside this one. */
export function plantCompanion(tree: TreeState, pot: PotStyle, seed = tree.seed): OpResult {
  const others = companions(tree);
  if (tree.rock) return { ok: false, reason: 'A tree on a rock stands alone.' };
  if (others.length >= MAX_COMPANIONS) return { ok: false, reason: 'The tray is full. A forest needs air between its trunks.' };
  const rng = rngFor(seed, 'grove', others.length);
  const young = generateSapling(tree.species, Math.floor(rng() * 1e9), 'forest');
  if (Object.keys(tree.branches).length + Object.keys(young.branches).length > MAX_BRANCHES - ROOM_TO_GROW) {
    return { ok: false, reason: 'This crown leaves no light for another tree. Thin it first.' };
  }
  const spot = nextSpot([[0, 0], ...others.map((b) => b.at!)], potRoom(pot), rng, seed % 2 ? 1 : -1);
  // One tree leads; the rest are shorter and thinner the further they stand from it.
  const main = tree.branches[tree.rootId]!;
  const tall = Math.max(...Object.values(tree.branches).filter((b) => b.kind === 'trunk' && !b.at).map((b) => computeLayout(tree).get(b.id)!.end[1]));
  const reach = Math.hypot(spot[0] / potRoom(pot).x, spot[1] / potRoom(pot).z);
  const scale = clamp(((0.88 - 0.36 * reach + (rng() - 0.5) * 0.12) * tall) / layoutBounds(computeLayout(young)).max[1], 0.25, 1.1);
  const thin = Math.min(scale, (main.radius * 0.82) / young.branches[young.rootId]!.radius);

  const shift = tree.nextId;
  const rename = (id: string) => `${id[0]}${Number(id.slice(1)) + shift}`;
  const next: TreeState = { ...tree, branches: { ...tree.branches }, buds: { ...tree.buds }, nextId: shift + young.nextId };
  for (const b of Object.values(young.branches)) {
    const id = rename(b.id);
    next.branches[id] = {
      ...b,
      id,
      parentId: b.parentId === null ? tree.rootId : rename(b.parentId),
      length: b.length * scale,
      radius: Math.max(0.007, b.radius * thin),
      bornDay: tree.day - YEAR_DAYS,
      ...(b.parentId === null ? { at: spot } : {}),
    };
  }
  for (const u of Object.values(young.buds)) next.buds[rename(u.id)] = { ...u, id: rename(u.id), branchId: rename(u.branchId) };
  return { ok: true, tree: next };
}

/** Move the companions to new places. */
export function rearrangeForest(tree: TreeState, pot: PotStyle, seed: number): TreeState {
  const rng = rngFor(seed, 'rearrange');
  const taken: Spot[] = [[0, 0]];
  const branches = { ...tree.branches };
  for (const b of companions(tree).sort((p, q) => q.radius - p.radius)) {
    const at = nextSpot(taken, potRoom(pot), rng, seed % 2 ? 1 : -1);
    taken.push(at);
    branches[b.id] = { ...b, at };
  }
  return { ...tree, branches };
}

/** Another pot: whatever stood too near the old rim moves in, and the rock is cut to size. */
export function refit(tree: TreeState, pot: PotStyle): TreeState {
  const room = potRoom(pot);
  let next = tree;
  for (const b of companions(tree)) {
    const over = Math.hypot(b.at![0] / room.x, b.at![1] / room.z);
    if (over > 1) next = { ...next, branches: { ...next.branches, [b.id]: { ...b, at: [b.at![0] / over, b.at![1] / over] } } };
  }
  if (tree.rock && tree.rock.size > rockSize(pot)) next = { ...next, rock: { ...tree.rock, size: Math.max(0.4, rockSize(pot)) } };
  return next;
}

/** What a new tree starts as: some come already planted together, or on a rock. */
export function startingTree(species: TreeState['species'], seed: number, preset: SaplingPreset, pot: PotStyle): TreeState {
  let tree = generateSapling(species, seed, preset);
  const settle = (r: OpResult) => (r.ok ? r.tree : tree);
  if (preset === 'rock') {
    tree = settle(setOnRock(tree, pot, seed));
    // It has stood there some years already.
    if (tree.rock) tree = { ...tree, rock: { ...tree.rock, day: tree.day - 2 * YEAR_DAYS }, stats: { ...tree.stats, recentFoliageLoss: 0 } };
  }
  if (preset === 'forest') for (let i = 0; i < 4; i++) tree = settle(plantCompanion(tree, pot));
  return tree;
}

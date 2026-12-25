import { type SpeciesId, type TreeState } from '../tree/types';
import { validateTree } from '../tree/validate';
import type { Workpiece } from './model';
import { MAX_COMPANIONS, companions } from './planting';
import { type PotShape, type StoneKind, MAX_STONES, POT_COLORS, POT_SHAPES, STONE_KINDS } from './pots';

/**
 * A tree as it travels to and from the gallery: only what is needed to see
 * it, as plain numbers. Nothing a player typed can be carried, and whatever
 * arrives is rebuilt from scratch and checked, never trusted.
 */
export interface Packed {
  v: 1;
  species: SpeciesId;
  seed: number;
  day: number;
  health: number;
  /** id, parent index, trunk?, attachT, length, radius, divergence, roll, bend, bendAngle, bornDay, foliage, vigor, wire (-1 none, 0 aluminium, 1 copper), dead?, shari roll, shari width */
  branches: [string, ...number[]][];
  /** branch index, x, z of the other trunks in the pot */
  planted?: number[][];
  /** last repotted, combed, spread */
  roots?: number[];
  /** seed, size, day */
  rock?: number[];
  /** branch index, t, roll, size, day, heal */
  wounds: number[][];
  /** shape, size, colour */
  pot: [number, number, number];
  moss: number;
  /** kind, x, z, scale, rotation */
  stones: number[][];
}

const round = (n: number) => Math.round(n * 1e4) / 1e4;

export function packWork({ tree, pot, surface }: Workpiece): Packed {
  // Parents first, so the list can be read in one pass.
  const order: string[] = [tree.rootId];
  const children = new Map<string, string[]>();
  for (const b of Object.values(tree.branches)) if (b.parentId) children.set(b.parentId, [...(children.get(b.parentId) ?? []), b.id]);
  for (let i = 0; i < order.length; i++) order.push(...(children.get(order[i]!) ?? []));
  const index = new Map(order.map((id, i) => [id, i]));
  return {
    v: 1,
    species: tree.species,
    seed: tree.seed,
    day: tree.day,
    health: round(tree.health),
    branches: order.map((id) => {
      const b = tree.branches[id]!;
      const s = b.shape;
      const parent = b.parentId === null ? -1 : index.get(b.parentId)!;
      const wire = b.wire ? (b.wire.copper ? 1 : 0) : -1;
      return [id, parent, b.kind === 'trunk' ? 1 : 0, ...[b.attachT, b.length, b.radius, s.divergence, s.roll, s.bend, s.bendAngle, b.bornDay, b.foliage, b.vigor].map(round), wire, b.dead ? 1 : 0, round(b.shari?.roll ?? 0), round(b.shari?.width ?? 0)];
    }),
    wounds: Object.values(tree.wounds)
      .filter((w) => index.has(w.branchId))
      .map((w) => [index.get(w.branchId)!, w.t, w.roll, w.size, w.day, w.heal].map(round)),
    ...(companions(tree).length ? { planted: companions(tree).map((b) => [index.get(b.id)!, ...b.at!].map(round)) } : {}),
    ...(tree.roots ? { roots: [tree.roots.day, tree.roots.combed, tree.roots.spread].map(round) } : {}),
    ...(tree.rock ? { rock: [tree.rock.seed, tree.rock.size, tree.rock.day].map(round) } : {}),
    pot: [POT_SHAPES.findIndex((s) => s.id === pot.shape), round(pot.size), POT_COLORS.findIndex((c) => c.id === pot.colorId)],
    moss: round(surface.moss),
    stones: surface.stones.map((s) => [STONE_KINDS.findIndex((k) => k.id === s.kind), s.x, s.z, s.scale, s.rot].map(round)),
  };
}

const isNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);
const row = (x: unknown, length: number): x is number[] => Array.isArray(x) && x.length === length && x.every(isNum);
const within = (n: number, lo: number, hi: number) => n >= lo && n <= hi;

/** Null for anything that isn't a sound tree in a sound pot. */
export function unpackWork(x: unknown): Workpiece | null {
  if (typeof x !== 'object' || x === null) return null;
  const p = x as Partial<Packed>;
  if (p.v !== 1 || !isNum(p.seed) || !isNum(p.day) || !isNum(p.health) || !isNum(p.moss) || typeof p.species !== 'string') return null;
  if (!Array.isArray(p.branches) || !p.branches.length || p.branches.length > 900 || !Array.isArray(p.wounds) || p.wounds.length > 900) return null;
  if (!Array.isArray(p.stones) || p.stones.length > MAX_STONES || !row(p.pot, 3)) return null;

  const ids: string[] = [];
  const branches: TreeState['branches'] = {};
  for (const b of p.branches as unknown[]) {
    if (!Array.isArray(b) || typeof b[0] !== 'string' || !/^[a-z]{1,8}\d{0,6}$/.test(b[0]) || !row(b.slice(1), 16)) return null;
    const [id, ...n] = b as [string, ...number[]];
    const [parent, trunk, attachT, length, radius, divergence, roll, bend, bendAngle, bornDay, foliage, vigor, wire, dead, shariRoll, shariWidth] = n as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number];
    if (Object.hasOwn(branches, id) || (ids.length === 0 ? parent !== -1 : !Number.isInteger(parent) || !within(parent, 0, ids.length - 1))) return null;
    if (!within(attachT, 0, 1) || !within(bend, 0, 2) || !within(vigor, 0, 2)) return null;
    const shape = { divergence, roll, bend, bendAngle };
    branches[id] = {
      id,
      parentId: parent === -1 ? null : ids[parent]!,
      kind: trunk === 1 ? 'trunk' : 'branch',
      attachT,
      length,
      radius,
      shape,
      rest: { ...shape },
      bornDay,
      foliage,
      vigor,
      wire: wire === -1 ? null : { appliedDay: p.day, set: 0, bite: 0, copper: wire === 1 },
      ...(dead === 1 ? { dead: true } : {}),
      ...(shariWidth > 0 ? { shari: { roll: shariRoll, width: shariWidth } } : {}),
    };
    ids.push(id);
  }
  const planted = p.planted ?? [];
  if (!Array.isArray(planted) || planted.length > MAX_COMPANIONS) return null;
  for (const f of planted) {
    if (!row(f, 3) || !ids[f[0]!]) return null;
    branches[ids[f[0]!]!]!.at = [f[1]!, f[2]!];
  }
  if ((p.roots !== undefined && !row(p.roots, 3)) || (p.rock !== undefined && !row(p.rock, 3))) return null;
  const wounds: TreeState['wounds'] = {};
  for (const [i, w] of p.wounds.entries()) {
    if (!row(w, 6) || !ids[w[0]!] || !within(w[1]!, 0, 1) || !within(w[3]!, 0, 0.6) || !within(w[5]!, 0, 1)) return null;
    const [at, t, roll, size, day, heal] = w as [number, number, number, number, number, number];
    wounds[`w${i}`] = { id: `w${i}`, branchId: ids[at]!, t, roll, size, day, heal };
  }
  const potShape = POT_SHAPES[p.pot[0]!];
  const potColor = POT_COLORS[p.pot[2]!];
  if (!potShape || !potColor || !within(p.pot[1]!, 0.5, 1.5) || !within(p.moss, 0, 1)) return null;
  const stones = [];
  for (const [i, s] of p.stones.entries()) {
    const kind = row(s, 5) ? STONE_KINDS[s[0]!] : undefined;
    if (!kind || !within(s[1]!, -2, 2) || !within(s[2]!, -2, 2) || !within(s[3]!, 0.1, 3)) return null;
    stones.push({ id: `s${i}`, kind: kind.id as StoneKind, x: s[1]!, z: s[2]!, scale: s[3]!, rot: s[4]! });
  }
  const tree: TreeState = {
    seed: p.seed,
    species: p.species as SpeciesId,
    rootId: ids[0]!,
    branches,
    buds: {},
    wounds,
    nextId: 1_000_000,
    day: p.day,
    health: p.health,
    stats: { cuts: 0, bends: 0, wiresApplied: 0, recentFoliageLoss: 0 },
    ...(p.roots ? { roots: { day: p.roots[0]!, combed: p.roots[1]!, spread: p.roots[2]! } } : {}),
    ...(p.rock ? { rock: { seed: p.rock[0]!, size: p.rock[1]!, day: p.rock[2]! } } : {}),
  };
  if (validateTree(tree).length) return null;
  return { tree, pot: { shape: potShape.id as PotShape, size: p.pot[1]!, colorId: potColor.id }, surface: { moss: p.moss, stones } };
}

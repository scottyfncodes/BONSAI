import { type SaplingPreset } from '../tree/generate';
import { type TreeLayout, bezierPoint, childrenIndex, computeLayout, layoutBounds } from '../tree/layout';
import { SPECIES, YEAR_DAYS, seasonOf } from '../tree/species';
import { type Branch, type Care, DEFAULT_CARE, type SpeciesId, type TreeState } from '../tree/types';
import { dateOfTreeDay, treeDayOf, yearFloor } from './almanac';
import type { WeeklyLink } from './weekly';
import { companions, startingTree } from './planting';
import { DEFAULT_POT, DEFAULT_SURFACE, type PotStyle, type SurfaceStyle } from './pots';

export type TreeStyle =
  | 'formal-upright'
  | 'informal-upright'
  | 'slanting'
  | 'windswept'
  | 'cascade'
  | 'literati'
  | 'broom'
  | 'twin-trunk'
  | 'forest'
  | 'root-over-rock';

export const STYLE_LABELS: Record<TreeStyle, string> = {
  'formal-upright': 'Formal upright',
  'informal-upright': 'Informal upright',
  slanting: 'Slanting',
  windswept: 'Windswept',
  cascade: 'Cascade',
  literati: 'Literati',
  broom: 'Broom',
  'twin-trunk': 'Twin trunk',
  forest: 'Forest',
  'root-over-rock': 'Root over rock',
};

/** Everything the player edits on a tree – the unit of undo/redo. */
export interface Workpiece {
  tree: TreeState;
  pot: PotStyle;
  surface: SurfaceStyle;
}

export interface ChallengeAttempt {
  challengeId: string;
  variantId: string;
  score: number;
  stars: number;
  at: number;
  /** The tree's own day when it was judged (absent on trees judged by the first panel). */
  day?: number;
}

/** A challenge in progress (or finished) on this tree. */
export interface ChallengeLink {
  challengeId: string;
  variantId: string;
  startedAt: number;
  submitted: ChallengeAttempt | null;
}

/** The one tree that lives on the real calendar. */
export interface HeirloomLink {
  plantedAt: number;
  /** The tree's own day when it was planted. */
  plantedDay: number;
  /** Tree days (see almanac.ts) that correspond to this tree's day 0. */
  epoch: number;
  southern: boolean;
}

/** A tree being used to learn one of the classical styles (see lessons.ts). */
export interface LessonLink {
  id: string;
  done: boolean;
}

export interface TreeRecord {
  id: string;
  name: string;
  species: SpeciesId;
  preset: SaplingPreset;
  /** Player override; when null the style is detected from the shape. */
  styleOverride: TreeStyle | null;
  createdAt: number;
  updatedAt: number;
  /** Age of the material when the player got it. */
  baseAgeYears: number;
  work: Workpiece;
  care: Care;
  challenge: ChallengeLink | null;
  history: ChallengeAttempt[];
  heirloom?: HeirloomLink;
  weekly?: WeeklyLink;
  lesson?: LessonLink;
}

export const PRESET_AGE: Record<SaplingPreset, number> = {
  nursery: 5,
  windswept: 6,
  overgrown: 7,
  collected: 38,
  literati: 12,
  forest: 8,
  rock: 14,
  whip: 3,
};

/** The pot each species arrives in. */
const FIRST_POT: Record<SpeciesId, Pick<PotStyle, 'shape' | 'colorId'>> = {
  juniper: { shape: 'rectangle', colorId: 'clay' },
  pine: { shape: 'rectangle', colorId: 'clay' },
  maple: { shape: 'oval', colorId: 'cream' },
  elm: { shape: 'oval', colorId: 'celadon' },
  plum: { shape: 'round', colorId: 'stone' },
  azalea: { shape: 'oval', colorId: 'cream' },
};

/** Forests come in a wide tray. */
export const firstPot = (species: SpeciesId, preset: SaplingPreset): PotStyle => ({
  ...DEFAULT_POT,
  ...FIRST_POT[species],
  ...(preset === 'forest' ? { shape: 'oval', size: 1.2 } : {}),
});

const NAMES = ['Kumo', 'Hoshi', 'Yūgen', 'Kaze', 'Shizuka', 'Tsuki', 'Hikari', 'Mori', 'Sora', 'Aki', 'Fuyu', 'Haru'];

export function suggestName(seed: number, species: SpeciesId): string {
  const base = NAMES[seed % NAMES.length]!;
  return `${base} ${SPECIES[species].short}`;
}

export function newId(): string {
  const rand = Math.random().toString(36).slice(2, 8);
  return `t${Date.now().toString(36)}${rand}`;
}

export function createRecord(opts: {
  species: SpeciesId;
  preset?: SaplingPreset;
  seed?: number;
  name?: string;
  pot?: PotStyle;
  challenge?: ChallengeLink | null;
  now?: number;
}): TreeRecord {
  const seed = opts.seed ?? Math.floor(Math.random() * 1e9);
  const preset = opts.preset ?? 'nursery';
  const now = opts.now ?? Date.now();
  const pot = opts.pot ?? firstPot(opts.species, preset);
  return {
    id: newId(),
    name: opts.name ?? suggestName(seed, opts.species),
    species: opts.species,
    preset,
    styleOverride: null,
    createdAt: now,
    updatedAt: now,
    baseAgeYears: PRESET_AGE[preset],
    work: {
      tree: startingTree(opts.species, seed, preset, pot),
      pot,
      surface: { ...DEFAULT_SURFACE, stones: [] },
    },
    care: { ...DEFAULT_CARE },
    challenge: opts.challenge ?? null,
    history: [],
  };
}

/** Start the Heirloom: a young tree standing in today's real season. */
export function createHeirloom(species: SpeciesId, name: string, southern: boolean, at = new Date()): TreeRecord {
  const r = createRecord({ species, name, now: at.getTime() });
  const today = treeDayOf(at, southern);
  const epoch = yearFloor(today);
  const tree = rebaseDay(r.work.tree, today - epoch);
  return { ...r, work: { ...r.work, tree }, heirloom: { plantedAt: at.getTime(), plantedDay: tree.day, epoch, southern } };
}

/** Move a tree to another day of its calendar without ageing it. */
export function rebaseDay(tree: TreeState, day: number): TreeState {
  const by = day - tree.day;
  const branches: TreeState['branches'] = {};
  for (const [id, b] of Object.entries(tree.branches)) branches[id] = { ...b, bornDay: b.bornDay + by };
  const wounds: TreeState['wounds'] = {};
  for (const [id, w] of Object.entries(tree.wounds)) wounds[id] = { ...w, day: w.day + by };
  return {
    ...tree,
    day,
    branches,
    wounds,
    ...(tree.roots ? { roots: { ...tree.roots, day: tree.roots.day + by } } : {}),
    ...(tree.rock ? { rock: { ...tree.rock, day: tree.rock.day + by } } : {}),
  };
}

/** Days the Heirloom has yet to live to reach the present moment. */
export function daysBehind(r: TreeRecord, at = new Date()): number {
  if (!r.heirloom) return 0;
  return Math.max(0, treeDayOf(at, r.heirloom.southern) - r.heirloom.epoch - r.work.tree.day);
}

export function ageYears(r: TreeRecord): number {
  if (r.heirloom) return r.baseAgeYears + Math.floor((r.work.tree.day - r.heirloom.plantedDay) / YEAR_DAYS);
  return r.baseAgeYears + Math.floor((r.work.tree.day - 20) / YEAR_DAYS);
}

/** "Spring · Year 2" – the in-game calendar. */
export function calendarLabel(day: number): string {
  return `${seasonName(day)} · Year ${Math.floor(day / YEAR_DAYS) + 1}`;
}

const seasonName = (day: number) => {
  const season = seasonOf(day);
  return `${season[0]!.toUpperCase()}${season.slice(1)}`;
};

/** When a tree stands at `day`: its own calendar, or the real date for the Heirloom. */
export function whenLabel(r: TreeRecord, day = r.work.tree.day, short = false): string {
  if (!r.heirloom) return calendarLabel(day);
  const date = dateOfTreeDay(day + r.heirloom.epoch, r.heirloom.southern);
  return `${seasonName(day)} · ${date.toLocaleDateString(undefined, short ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'long', year: 'numeric' })}`;
}

/** Leader chain from the base to the apex. */
export function trunkChain(tree: TreeState): string[] {
  const kids = childrenIndex(tree);
  const chain = [tree.rootId];
  for (;;) {
    const cur = chain[chain.length - 1]!;
    const next = (kids.get(cur) ?? []).find((c) => tree.branches[c]!.kind === 'trunk' && !tree.branches[c]!.at);
    if (!next) break;
    chain.push(next);
  }
  return chain;
}

/** Infer the classical style from the tree's actual geometry. */
export function detectStyle(tree: TreeState, layout: TreeLayout = computeLayout(tree)): TreeStyle {
  if (tree.rock) return 'root-over-rock';
  const others = companions(tree).length;
  if (others) return others === 1 ? 'twin-trunk' : 'forest';
  const chain = trunkChain(tree);
  const base = layout.get(chain[0]!)!;
  const apex = layout.get(chain[chain.length - 1]!)!;
  const bounds = layoutBounds(layout);
  const height = bounds.max[1];
  const apexOffset = Math.hypot(apex.end[0], apex.end[2]);
  const lean = Math.acos(Math.min(1, base.frame.t[1]));
  // Lowest foliage point decides cascades.
  let minFoliageY = Infinity;
  let maxFoliageY = 0;
  let mass = 0;
  let massLow = 0;
  let dirX = 0;
  let dirZ = 0;
  let dirAbs = 0;
  for (const b of Object.values(tree.branches)) {
    const l = layout.get(b.id);
    if (!l) continue;
    if (b.foliage > 0.1) {
      const p = bezierPoint(l, 0.8);
      minFoliageY = Math.min(minFoliageY, p[1]);
      maxFoliageY = Math.max(maxFoliageY, p[1]);
      const m = b.foliage * b.length;
      mass += m;
      if (p[1] < height * 0.55) massLow += m;
    }
    if (b.kind === 'branch' && l.depth <= 2) {
      const w = b.length;
      dirX += l.frame.t[0] * w;
      dirZ += l.frame.t[2] * w;
      dirAbs += Math.hypot(l.frame.t[0], l.frame.t[2]) * w;
    }
  }
  const consistency = dirAbs > 0 ? Math.hypot(dirX, dirZ) / dirAbs : 0;
  if (minFoliageY < -0.1) return 'cascade';
  if (consistency > 0.55) return 'windswept';
  if (mass > 0 && massLow / mass < 0.12 && height > 2.2) return 'literati';
  if (lean > 0.35 || apexOffset > height * 0.35) return 'slanting';
  const movement = chain.reduce((s, id) => s + (tree.branches[id]!.shape.divergence || 0), 0) - (tree.branches[chain[0]!]!.shape.divergence || 0);
  if (lean < 0.1 && apexOffset < height * 0.08 && movement < 0.3) return 'formal-upright';
  return 'informal-upright';
}

export function styleOf(r: TreeRecord): TreeStyle {
  return r.styleOverride ?? detectStyle(r.work.tree);
}

export function speciesName(id: SpeciesId): string {
  return SPECIES[id].name;
}

/** Plain-language name for a branch's role in the tree. */
export function branchLabel(tree: TreeState, b: Branch): string {
  if (b.dead) return 'Jin';
  if (b.at) return 'Companion trunk';
  if (b.kind === 'trunk') return b.parentId === null ? 'Trunk base' : 'Trunk (leader)';
  let depth = 0;
  let cur: Branch | undefined = b;
  while (cur && cur.kind !== 'trunk') {
    depth++;
    cur = cur.parentId ? tree.branches[cur.parentId] : undefined;
  }
  return depth <= 1 ? 'Primary branch' : depth === 2 ? 'Secondary branch' : 'Twig';
}

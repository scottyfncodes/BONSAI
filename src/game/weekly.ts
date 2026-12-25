import { type SaplingPreset, generateSapling } from '../tree/generate';
import type { SpeciesId, TreeState } from '../tree/types';
import { companions } from './planting';

/**
 * One tree, everyone: each week the same sapling is on every bench. Players
 * have three of the tree's years to shape it, then show it in the gallery.
 */

const MS_DAY = 86_400_000;
/** Weeks are counted from Monday 1 January 2024, and turn at midnight UTC for everyone at once. */
const FIRST_MONDAY = Date.UTC(2024, 0, 1);

export const weekOf = (now = Date.now()): number => Math.floor((now - FIRST_MONDAY) / (7 * MS_DAY));
export const weekStart = (week: number): number => FIRST_MONDAY + week * 7 * MS_DAY;

/** "3 days left" */
export function timeLeft(week: number, now = Date.now()): string {
  const left = weekStart(week + 1) - now;
  if (left <= 0) return 'This week has ended';
  const days = Math.floor(left / MS_DAY);
  if (days >= 1) return `${days} day${days === 1 ? '' : 's'} left`;
  const hours = Math.max(1, Math.floor(left / 3_600_000));
  return `${hours} hour${hours === 1 ? '' : 's'} left`;
}

/** Days of growth each player has with the week's tree. */
export const WEEKLY_DAYS = 3 * 360;

/** The day every sapling starts on, as createRecord plants it. */
export const START_DAY = 20;

/** A tree on the bench that belongs to a week. */
export interface WeeklyLink {
  week: number;
  /** The name it hangs under, once shown. */
  shown: NamePick | null;
  /** Its place in the gallery, as the server knows it. */
  entry: string | null;
}

export const daysGrown = (day: number): number => Math.max(0, day - START_DAY);

/** Growth left for a tree of the week. Once its week is over it grows as freely as any other. */
export const weeklyDaysLeft = (w: WeeklyLink | undefined, day: number, now = Date.now()): number =>
  w && w.week === weekOf(now) ? Math.max(0, WEEKLY_DAYS - daysGrown(day)) : Infinity;

export interface WeeklyTree {
  week: number;
  species: SpeciesId;
  preset: SaplingPreset;
  seed: number;
  /** What makes this one worth a look, in a few words. */
  character: string;
}

const SPECIES_TURN: SpeciesId[] = ['pine', 'plum', 'maple', 'elm', 'azalea', 'juniper'];
const PRESET_TURN: { preset: SaplingPreset; character: string }[] = [
  { preset: 'nursery', character: 'Bushy nursery stock. The tree is in there somewhere' },
  { preset: 'windswept', character: 'It has been leaning into the wind all its life' },
  { preset: 'collected', character: 'Collected from the wild, old before its time' },
  { preset: 'overgrown', character: 'Nobody has touched it for years' },
];

export function weeklyTree(week: number): WeeklyTree {
  const { preset, character } = PRESET_TURN[week % PRESET_TURN.length]!;
  return { week, species: SPECIES_TURN[week % SPECIES_TURN.length]!, preset, seed: 700_001 + week * 7919, character };
}

export const weeklySapling = (week: number): TreeState => {
  const w = weeklyTree(week);
  return generateSapling(w.species, w.seed, w.preset);
};

// ---------------------------------------------------------------- names

/**
 * Trees in the gallery are named from these words and nothing else, so there
 * is never any text from strangers to read or to moderate.
 */
const FIRST = ['Quiet', 'Patient', 'Morning', 'Evening', 'Northern', 'Lantern', 'Silver', 'Hidden', 'Wandering', 'Gentle', 'Autumn', 'First', 'Distant', 'Moonlit', 'Crooked', 'Weathered', 'Little', 'Old', 'Drifting', 'Listening', 'Amber', 'Rainy', 'Hollow', 'Humble', 'Sleeping', 'Climbing', 'Paper', 'Stone', 'Winter', 'Golden', 'Leaning', 'Folded'] as const;
const SECOND = ['Heron', 'Cloud', 'River', 'Mountain', 'Lantern', 'Dragon', 'Temple', 'Rain', 'Crane', 'Tide', 'Bridge', 'Fox', 'Garden', 'Shore', 'Wind', 'Pilgrim', 'Teahouse', 'Island', 'Moon', 'Sparrow', 'Valley', 'Smoke', 'Ferry', 'Snow', 'Bell', 'Path', 'Harbour', 'Carp', 'Cliff', 'Ember', 'Dancer', 'Monk'] as const;

export type NamePick = [number, number];

export const validName = (n: unknown): n is NamePick =>
  Array.isArray(n) && n.length === 2 && Number.isInteger(n[0]) && Number.isInteger(n[1]) && n[0] >= 0 && n[0] < FIRST.length && n[1] >= 0 && n[1] < SECOND.length && FIRST[n[0]] !== SECOND[n[1]];

export const nameOf = ([a, b]: NamePick): string => `${FIRST[a]} ${SECOND[b]}`;

export function suggestNames(count: number, random = Math.random): NamePick[] {
  const out: NamePick[] = [];
  while (out.length < count) {
    const n: NamePick = [Math.floor(random() * FIRST.length), Math.floor(random() * SECOND.length)];
    if (validName(n) && !out.some((x) => x[0] === n[0] || x[1] === n[1])) out.push(n);
  }
  return out;
}

// ---------------------------------------------------------------- entries

/** Why a tree can't hang in this week's gallery; null if it can. */
export function entryProblem(tree: TreeState, week: number): string | null {
  const w = weeklyTree(week);
  const sapling = weeklySapling(week);
  if (tree.species !== w.species || tree.seed !== w.seed || tree.rootId !== sapling.rootId) return 'This is not the tree of the week.';
  if (tree.rock || companions(tree).length) return 'The tree of the week stands alone in its pot.';
  if (tree.day < sapling.day || tree.day > sapling.day + WEEKLY_DAYS) return 'This tree has grown for more than its three years.';
  const branches = Object.values(tree.branches);
  if (branches.length < 5) return 'There is too little of this tree left to show.';
  for (const b of branches) {
    if (b.length > 4 || b.radius > 0.6 || b.foliage < 0 || b.foliage > 1.5) return 'This tree could not have grown this way.';
    const s = sapling.branches[b.id];
    // What the sapling was born with is still where it was.
    if (s && (s.parentId !== b.parentId || s.kind !== b.kind || Math.abs(s.attachT - b.attachT) > 0.01)) return 'This is not the tree of the week.';
  }
  return null;
}

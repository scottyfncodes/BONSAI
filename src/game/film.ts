import { growthFrame } from '../tree/lapse';
import { lerpShape } from '../tree/ops';
import type { PrunePreview } from '../tree/ops';
import type { Branch, BranchId, TreeState } from '../tree/types';
import { clamp, lerp } from '../tree/vec';
import { variantDef } from './challenges';
import { type TreeRecord, type Workpiece, firstPot, rebaseDay } from './model';
import { refit, startingTree } from './planting';

/**
 * A tree's life on film. Every cut, bend and season leaves a moment behind;
 * the film replays them in order, from the sapling to today, in about
 * fifteen seconds.
 */
export type MomentKind = 'start' | 'cut' | 'work' | 'grow';

export interface MomentInfo {
  seq: number;
  kind: MomentKind;
  day: number;
  /** Cuts made so far in the tree's life. */
  cuts: number;
}

export interface Moment extends MomentInfo {
  treeId: string;
  work: Workpiece;
}

/** More than this and each would flash by too quickly to see. */
export const MAX_MOMENTS = 48;

/** The sapling a tree once was, grown again from its seed. Null if it can't be the same tree. */
export function originOf(r: TreeRecord): Workpiece | null {
  const now = r.work.tree;
  const sapling = refit(startingTree(r.species, now.seed, r.preset, firstPot(r.species, r.preset)), r.work.pot);
  const startDay = r.heirloom?.plantedDay ?? (r.challenge ? variantDef(r.challenge.challengeId, r.challenge.variantId)?.startDay : undefined);
  const tree = startDay === undefined ? sapling : r.heirloom ? rebaseDay(sapling, startDay) : { ...sapling, day: startDay };
  if (tree.rootId !== now.rootId || tree.nextId > now.nextId || tree.day > now.day) return null;
  return { ...r.work, tree };
}

/** What was done between two states of one tree. */
export function kindOf(before: Workpiece, after: Workpiece): MomentKind {
  if (after.tree.day > before.tree.day) return 'grow';
  return cutBetween(before.tree, after.tree) ? 'cut' : 'work';
}

/** What the shears took between two states on the same day, if anything. */
export function cutBetween(before: TreeState, after: TreeState): PrunePreview | null {
  const removed: BranchId[] = [];
  let shortened: PrunePreview['shortened'] = null;
  let foliage = 0;
  let lost = 0;
  for (const [id, a] of Object.entries(before.branches)) {
    const b = after.branches[id];
    foliage += a.foliage;
    if (!b) {
      removed.push(id);
      lost += a.foliage;
    } else if (b.length < a.length * 0.97) shortened ??= { id, t: b.length / a.length };
  }
  return removed.length || shortened ? { removed, shortened, foliageFraction: foliage ? lost / foliage : 0 } : null;
}

/**
 * Which moments to let go of once there are too many: those that sit closest
 * to their neighbours in time, cuts last. The first and the latest always stay.
 */
export function surplus(moments: MomentInfo[], max = MAX_MOMENTS): number[] {
  const kept = [...moments];
  const gone: number[] = [];
  while (kept.length > max) {
    let at = 1;
    let least = Infinity;
    for (let i = 1; i < kept.length - 1; i++) {
      const cost = Math.log1p(kept[i]!.day - kept[i - 1]!.day) + Math.log1p(kept[i + 1]!.day - kept[i]!.day) + (kept[i]!.kind === 'cut' ? 0.4 : 0);
      if (cost < least) {
        least = cost;
        at = i;
      }
    }
    gone.push(kept.splice(at, 1)[0]!.seq);
  }
  return gone;
}

// ---------------------------------------------------------------- the edit

export const FILM_SECONDS = 15;
/** The sapling, before anything happens. */
export const OPENING = 1.3;
/** The tree today, with its name. */
export const ENDING = 2.8;

export interface Shot {
  from: Moment;
  to: Moment;
  start: number;
  seconds: number;
  /** Suns that have crossed the sky before this shot, and during it. */
  sunsBefore: number;
  suns: number;
  /** What falls as the shot begins. */
  cut: PrunePreview | null;
}

export interface Film {
  seconds: number;
  shots: Shot[];
  first: Moment;
  last: Moment;
}

/** Screen time a shot would like: a year is not twelve times as long as a month. */
const wish = (days: number) => (days > 0 ? 0.5 + 3.4 * Math.sqrt(days / 360) : 0.55);

/** Cut the moments together. Null while there is nothing to show yet. */
export function editFilm(moments: Moment[]): Film | null {
  const first = moments[0];
  const last = moments[moments.length - 1];
  if (!first || !last || first === last) return null;
  const pairs = moments.slice(1).map((to, i) => ({ from: moments[i]!, to }));
  const total = pairs.reduce((s, p) => s + wish(p.to.day - p.from.day), 0);
  const scale = Math.min(1, (FILM_SECONDS - OPENING - ENDING) / total);
  let start = OPENING;
  let sunsBefore = 0;
  const shots = pairs.map(({ from, to }): Shot => {
    const days = to.day - from.day;
    const seconds = wish(days) * scale;
    const suns = days > 0 ? Math.round(seconds / 1.6) : 0;
    const shot = { from, to, start, seconds, sunsBefore, suns, cut: days > 0 ? null : cutBetween(from.work.tree, to.work.tree) };
    start += seconds;
    sunsBefore += suns;
    return shot;
  });
  return { seconds: start + ENDING, shots, first, last };
}

export interface FilmFrame {
  tree: TreeState;
  /** The state this stretch is growing towards. */
  grown: TreeState;
  pot: Workpiece['pot'];
  surface: Workpiece['surface'];
  suns: number;
  shot: Shot | null;
}

/** The tree as the film shows it at `t` seconds. */
export function filmAt(film: Film, t: number): FilmFrame {
  const still = (m: Moment, suns: number): FilmFrame => ({ tree: m.work.tree, grown: m.work.tree, pot: m.work.pot, surface: m.work.surface, suns, shot: null });
  if (t < OPENING) return still(film.first, 0);
  const shot = film.shots.find((s) => t < s.start + s.seconds);
  if (!shot) {
    const end = film.shots[film.shots.length - 1]!;
    return still(film.last, end.sunsBefore + end.suns);
  }
  const u = clamp((t - shot.start) / shot.seconds, 0, 1);
  const { from, to } = shot;
  const tree = to.day > from.day ? growthFrame(from.work.tree, to.work.tree, lerp(from.day, to.day, u)) : editFrame(from.work.tree, to.work.tree, u);
  return { tree, grown: to.work.tree, pot: to.work.pot, surface: to.work.surface, suns: shot.sunsBefore + shot.suns * u, shot };
}

/** Between two states of the same day the wood moves, as a hand would move it. */
function editFrame(before: TreeState, after: TreeState, u: number): TreeState {
  if (u >= 1) return after;
  const e = u * u * (3 - 2 * u);
  const branches: Record<BranchId, Branch> = {};
  for (const [id, b] of Object.entries(after.branches)) {
    const a = before.branches[id];
    branches[id] = a && a.shape !== b.shape ? { ...b, shape: lerpShape(a.shape, b.shape, e) } : b;
  }
  return { ...after, branches };
}

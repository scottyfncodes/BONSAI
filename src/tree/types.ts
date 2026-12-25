/**
 * Core tree data model. Plain JSON-serialisable data: no class instances,
 * no renderer types. Every edit produces a new TreeState (structural sharing
 * of untouched branches) so undo/redo is a simple snapshot stack.
 */
export type SpeciesId = 'juniper' | 'maple' | 'pine' | 'elm' | 'plum' | 'azalea';
export type BranchId = string;

/** Branch shape, expressed relative to the parent's frame at the attach point. */
export interface Shape {
  /** Angle between the parent tangent and this branch's chord (radians). */
  divergence: number;
  /** Azimuth of the chord around the parent tangent (radians). */
  roll: number;
  /** Curvature: control-point offset as a fraction of length (0 = straight). */
  bend: number;
  /** Direction of the curvature offset around the chord (radians). */
  bendAngle: number;
}

export interface Wire {
  appliedDay: number;
  /** 0..1 – how far the branch has set into its wired shape. */
  set: number;
  /** 0..1 – wire left on too long starts biting into the bark. */
  bite: number;
  /** Copper holds harder: branches set faster. */
  copper?: boolean;
}

/** How the tree is being looked after – influences growth. */
export interface Care {
  /** Fertiliser in the growing season: more vigour, faster thickening. */
  feed: boolean;
  /** Full sun grows dense and strong; partial shade grows slower and leggier. */
  placement: 'sun' | 'partial';
  /** Take wire off as soon as a branch has set (the Heirloom, while nobody is watching). */
  unwire?: boolean;
}

export const DEFAULT_CARE: Care = { feed: false, placement: 'sun' };

export interface Branch {
  id: BranchId;
  parentId: BranchId | null;
  /** Trunk segments form the leader chain; everything else is a branch. */
  kind: 'trunk' | 'branch';
  /** Position along the parent's curve, 0 = base, 1 = tip. */
  attachT: number;
  length: number;
  /** Radius at the base. */
  radius: number;
  shape: Shape;
  /** The shape the wood "remembers"; unwired bends relax back toward it. */
  rest: Shape;
  bornDay: number;
  /** 0..1 – how much foliage this branch carries. */
  foliage: number;
  /** 0..1 – growth energy this branch receives (light, position, health). */
  vigor: number;
  wire: Wire | null;
  /** Stripped of its bark (jin): silver deadwood that never grows, heals or bends again. */
  dead?: boolean;
  /** The foot of another trunk in the same pot: where it stands on the soil (x, z). */
  at?: [number, number];
  /** A band of bark carved off the trunk (shari). */
  shari?: Shari;
}

export interface Shari {
  /** Direction of its middle around the branch (radians). */
  roll: number;
  /** Share of the way round that is bare, 0..MAX_SHARI. */
  width: number;
}

/** What years of root work have done under the trunk. */
export interface Roots {
  /** Day the tree was last repotted. */
  day: number;
  /** 0..1 how far the surface roots have been combed out… */
  combed: number;
  /** …and 0..1 how far they have since spread. They follow the comb over years. */
  spread: number;
}

/** The boulder a tree stands on, its roots reaching down to the soil. */
export interface Rock {
  seed: number;
  /** 1 = full size; smaller to fit a small pot. */
  size: number;
  /** Day the tree was set on it: its grip thickens from then on. */
  day: number;
}

/** A dormant growth point. */
export interface Bud {
  id: string;
  branchId: BranchId;
  t: number;
  roll: number;
  /** Days since formation. */
  age: number;
}

/** A pruning cut healing on its host branch. */
export interface Wound {
  id: string;
  branchId: BranchId;
  t: number;
  roll: number;
  /** Radius of the removed branch at the cut. */
  size: number;
  day: number;
  /** 0..1 – healing progress. */
  heal: number;
}

export interface TreeStats {
  cuts: number;
  bends: number;
  wiresApplied: number;
  /** Rolling foliage removed (decays over time) – drives pruning stress. */
  recentFoliageLoss: number;
}

export interface TreeState {
  seed: number;
  species: SpeciesId;
  rootId: BranchId;
  branches: Record<BranchId, Branch>;
  buds: Record<string, Bud>;
  wounds: Record<string, Wound>;
  nextId: number;
  /** In-game days since the tree's story began (day 0 = early spring). */
  day: number;
  /** 0.25..1. Never reaches zero – trees in the Studio cannot die. */
  health: number;
  stats: TreeStats;
  roots?: Roots;
  rock?: Rock;
}

export const MIN_HEALTH = 0.25;
export const MAX_BRANCHES = 420;
export const MAX_DEPTH = 7;
/** Sap needs a live vein: this much of a trunk can be bared, no more. */
export const MAX_SHARI = 0.5;

import { type TreeLayout, computeLayout, layoutBounds } from '../tree/layout';
import type { SaplingPreset } from '../tree/generate';
import { YEAR_DAYS } from '../tree/species';
import type { Branch, SpeciesId } from '../tree/types';
import { type V3, dot, norm, sub } from '../tree/vec';
import { type Workpiece, createRecord, trunkChain, type TreeRecord } from './model';
import { companions, refit } from './planting';
import type { PotStyle } from './pots';
import { type Analysis, analyze, viewAxes } from './scoring';

/**
 * The apprenticeship: the classical styles, one tree each. A lesson is a tree
 * to start from and a few things to bring about. They are checked on the live
 * tree, there are no marks and no clock, and the order is only a suggestion.
 */
export interface Step {
  label: string;
  /** How to go about it. */
  how: string;
  met(v: View): boolean;
}

export interface Lesson {
  id: string;
  title: string;
  /** The style's own name. */
  kanji: string;
  romaji: string;
  /** What the style is, and where it comes from. */
  about: string;
  species: SpeciesId;
  preset: SaplingPreset;
  seed: number;
  startDay?: number;
  pot?: PotStyle;
  steps: Step[];
}

interface View {
  work: Workpiece;
  layout: TreeLayout;
  analysis: Analysis;
  /** Screen right, from where the player stands. */
  right: V3;
  /** Days since the lesson began. */
  days: number;
  chain: string[];
  primaries: Branch[];
}

const UP: V3 = [0, 1, 0];
const deg = (d: number) => (d * Math.PI) / 180;
const angle = (a: V3, b: V3) => Math.acos(Math.min(1, Math.max(-1, dot(a, b))));

const apex = (v: View): V3 => v.layout.get(v.chain[v.chain.length - 1]!)!.end;
const foot = (v: View): V3 => v.layout.get(v.chain[0]!)!.start;
/** The line from the roots to the tip. */
const line = (v: View): V3 => sub(apex(v), foot(v));
const lean = (v: View): number => angle(norm(line(v)), UP);
/** Leaning enough for the rest of the slanting style to mean anything. */
const leans = (v: View): boolean => lean(v) > deg(18);
const heights = (v: View): number[] => v.primaries.map((b) => v.layout.get(b.id)!.start[1] - foot(v)[1]);
const treeHeight = (v: View): number => layoutBounds(v.layout).max[1] - foot(v)[1];

const fewBranches = (n: number, how: string): Step => ({ label: `Keep ${n} main branches or fewer`, how, met: (v) => v.analysis.facts.primaries <= n });
const healthy: Step = { label: 'Let it recover its strength', how: 'Every cut costs strength. Under Grow, give it time.', met: (v) => v.work.tree.health >= 0.75 };

export const LESSONS: Lesson[] = [
  {
    id: 'informal-upright',
    title: 'Informal upright',
    kanji: '模様木',
    romaji: 'Moyōgi',
    about: 'The style most trees want to be: a trunk that wanders on its way up, and a tip that comes back over the roots. Learn to choose what stays.',
    species: 'maple',
    preset: 'nursery',
    seed: 19,
    steps: [
      fewBranches(8, 'Tap a branch, then Cut. Take the ones that crowd or repeat each other.'),
      { label: 'No two branches at the same height', how: 'Where two leave the trunk together, one has to go.', met: (v) => v.analysis.facts.barPairs === 0 },
      { label: 'Two crossing branches at most', how: 'Counted from where you stand. Turn the tree to its best side, then cut or bend whatever crosses.', met: (v) => v.analysis.facts.crossings <= 2 },
      { label: 'Let it grow for a season', how: 'Under Grow, tap a season and watch it answer your cuts.', met: (v) => v.days >= 60 },
    ],
  },
  {
    id: 'formal-upright',
    title: 'Formal upright',
    kanji: '直幹',
    romaji: 'Chokkan',
    about: 'A tree that has stood alone in the open, with nothing to bend around. Dead straight, and so the hardest to hide a mistake in.',
    species: 'pine',
    preset: 'whip',
    seed: 31,
    steps: [
      { label: 'Stand every part of the trunk upright', how: 'With Shape, select the trunk from the base up and drag each tip until it stands plumb. Wire makes it stay.', met: (v) => v.chain.every((id) => angle(v.layout.get(id)!.frame.t, UP) < deg(9)) },
      { label: 'Bring the tip over the roots', how: 'Look from the front, then turn a quarter and look again.', met: (v) => Math.hypot(line(v)[0], line(v)[2]) < treeHeight(v) * 0.05 },
      { label: 'Bare the lowest quarter of the trunk', how: 'Cut the low branches away, so the trunk can be seen.', met: (v) => heights(v).every((h) => h > treeHeight(v) * 0.24) },
    ],
  },
  {
    id: 'slanting',
    title: 'Slanting',
    kanji: '斜幹',
    romaji: 'Shakan',
    about: 'Pushed over once by a storm or a slipping bank, and grown on from there. It leans, but it must never look as if it is falling.',
    species: 'juniper',
    preset: 'whip',
    seed: 58,
    steps: [
      { label: 'Lean the whole trunk well over', how: 'About a third of the way to the ground. With Shape, drag the tip of the trunk base to one side. Thick wood gives a little at a time, so pull again.', met: (v) => lean(v) > deg(24) && lean(v) < deg(52) },
      {
        label: 'Balance it with a branch opposite',
        how: 'Aim one long, low branch away from the lean, like an arm held out for balance.',
        met: (v) => {
          const l = line(v);
          const way = norm([l[0], 0, l[2]]);
          return leans(v) && v.primaries.some((b) => b.length > 0.45 && dot(v.layout.get(b.id)!.frame.t, way) < -0.5);
        },
      },
      { label: 'Turn the tip back up to the light', how: 'Bend the last piece of the trunk upward again.', met: (v) => leans(v) && angle(v.layout.get(v.chain[v.chain.length - 1]!)!.frame.t, UP) < deg(28) },
    ],
  },
  {
    id: 'windswept',
    title: 'Windswept',
    kanji: '吹き流し',
    romaji: 'Fukinagashi',
    about: 'A tree on a sea cliff, where the wind has only ever come from one side. Nothing is left that points into it.',
    species: 'pine',
    preset: 'windswept',
    seed: 730,
    steps: [
      {
        label: 'Leave nothing pointing into the wind',
        how: 'Choose the side the wind comes from. Cut every main branch that faces it, or bend it round.',
        met: (v) => v.primaries.length > 2 && v.primaries.every((b) => dot(v.layout.get(b.id)!.frame.t, v.right) * v.analysis.facts.downwind > -0.12),
      },
      { label: 'Let the trunk lean with it', how: 'Shape the trunk so its tip is downwind of its roots.', met: (v) => dot(line(v), v.right) * v.analysis.facts.downwind > treeHeight(v) * 0.12 },
      { label: 'Make everything stream one way', how: 'Sweep the branches and their twigs downwind until you can feel it.', met: (v) => v.analysis.metrics.direction.score >= 62 },
    ],
  },
  {
    id: 'cascade',
    title: 'Cascade',
    kanji: '懸崖',
    romaji: 'Kengai',
    about: 'Rooted in a cliff face and pulled down by snow and its own weight, it falls below its own roots, and still turns to the light.',
    species: 'juniper',
    preset: 'whip',
    seed: 412,
    steps: [
      { label: 'Give it a tall cascade pot', how: 'Under Pot, choose Tall cascade, so there is somewhere to fall.', met: (v) => v.work.pot.shape === 'cascade' },
      { label: 'Bring the trunk down past the rim', how: 'Wire the trunk. Lay the base right over to one side, then send each piece after it further down.', met: (v) => apex(v)[1] < -0.12 },
      {
        label: 'Leave one branch reaching up',
        how: 'Near the top of the bend, keep a branch that still climbs. It is the head of the tree.',
        met: (v) => Object.values(v.work.tree.branches).some((b) => b.kind === 'branch' && b.foliage > 0.2 && v.layout.get(b.id)!.end[1] > 0.45),
      },
    ],
  },
  {
    id: 'literati',
    title: 'Literati',
    kanji: '文人木',
    romaji: 'Bunjingi',
    about: 'Named for the scholars who painted them. A long thin line, a little foliage at the end of it, and nothing that could be left out.',
    species: 'pine',
    preset: 'literati',
    seed: 1603,
    steps: [
      { label: 'Bare the lower half of the trunk', how: 'Cut everything on it. The line of the trunk is the tree.', met: (v) => heights(v).every((h) => h > treeHeight(v) * 0.5) },
      fewBranches(5, 'Keep the few that say the most.'),
      { label: 'Set it in a small, round pot', how: 'Under Pot, choose Round bowl and bring the size down to 90% or less.', met: (v) => v.work.pot.shape === 'round' && v.work.pot.size <= 0.9 },
      healthy,
    ],
  },
  {
    id: 'driftwood',
    title: 'Driftwood',
    kanji: '舎利幹',
    romaji: 'Sharimiki',
    about: 'High on a ridge, lightning and ice have killed half the tree and bleached it silver. The other half lives on. Both are the tree.',
    species: 'juniper',
    preset: 'collected',
    seed: 906,
    steps: [
      { label: 'Strip two branches to jin', how: 'With the Shears, select a branch you would have cut and tap Make jin.', met: (v) => v.primaries.filter((b) => b.dead).length >= 2 },
      { label: 'Carve shari along the trunk', how: 'Select the trunk and tap Carve shari. Do the same one piece further up, so the bare wood runs on.', met: (v) => v.chain.filter((id) => v.work.tree.branches[id]!.shari).length >= 2 },
      healthy,
    ],
  },
  {
    id: 'root-over-rock',
    title: 'Root over rock',
    kanji: '石付き',
    romaji: 'Ishizuki',
    about: 'A seed that fell on a boulder and had to go the long way round to find soil. The roots hold the stone as much as it holds them.',
    species: 'maple',
    preset: 'nursery',
    seed: 77,
    steps: [
      { label: 'Set the tree on a rock', how: 'Under Pot, slide the last row along to Set on a rock. Try others until one suits it.', met: (v) => !!v.work.tree.rock },
      { label: 'Wait a year for the roots to grip', how: 'Under Grow, let a year go by.', met: (v) => !!v.work.tree.rock && v.work.tree.day - v.work.tree.rock.day >= YEAR_DAYS },
      fewBranches(9, 'Thin the crown, so the eye goes down to the stone.'),
    ],
  },
  {
    id: 'forest',
    title: 'Forest',
    kanji: '寄せ植え',
    romaji: 'Yose-ue',
    about: 'Not many trees but one wood, seen from its edge. One leads and the rest lean away from it towards the light.',
    species: 'elm',
    preset: 'forest',
    seed: 1859,
    pot: { shape: 'round', size: 1, colorId: 'celadon' },
    steps: [
      { label: 'Plant it in a wide, shallow tray', how: 'Under Pot, choose Oval or Rectangle, at 110% or more.', met: (v) => ['oval', 'rectangle', 'crescent'].includes(v.work.pot.shape) && v.work.pot.size >= 1.1 },
      { label: 'Seven trunks, or nine', how: 'Plant another beside it until there are seven. An odd number never splits into halves.', met: (v) => companions(v.work.tree).length + 1 >= 7 && companions(v.work.tree).length % 2 === 0 },
      {
        label: 'No trunk hidden behind another',
        how: 'Look from the front. Rearrange the trees, or turn the tray, until you can count them all.',
        met: (v) => {
          const xs = [foot(v), ...companions(v.work.tree).map((b) => v.layout.get(b.id)!.start)].map((p) => dot(p, v.right)).sort((a, b) => a - b);
          return xs.length > 2 && xs.every((x, i) => i === 0 || x - xs[i - 1]! > 0.05);
        },
      },
    ],
  },
];

export const lessonDef = (id: string): Lesson | undefined => LESSONS.find((l) => l.id === id);

/** How finished lessons are kept in the profile. */
export const lessonKey = (id: string): string => `lesson:${id}`;
/** What the whole apprenticeship earns. */
export const MASTERY_REWARD = 'pot:kaki';

/** The first lesson without a seal, or null when all have one. */
export const nextLesson = (claimed: string[], after?: string): Lesson | null => {
  const from = after ? LESSONS.findIndex((l) => l.id === after) + 1 : 0;
  return [...LESSONS.slice(from), ...LESSONS.slice(0, from)].find((l) => !claimed.includes(lessonKey(l.id))) ?? null;
};

export function lessonTree(l: Lesson): TreeRecord {
  const r = createRecord({ species: l.species, preset: l.preset, seed: l.seed, name: l.title });
  const pot = l.pot ?? r.work.pot;
  return { ...r, work: { ...r.work, pot, tree: refit(r.work.tree, pot) }, lesson: { id: l.id, done: false } };
}

/** Every step of a lesson, checked on the tree as it stands and from where the player stands. */
export function checkLesson(l: Lesson, work: Workpiece, yaw: number): { step: Step; met: boolean }[] {
  const layout = computeLayout(work.tree);
  const { tree } = work;
  const v: View = {
    work,
    layout,
    analysis: analyze(work, yaw, layout),
    right: viewAxes(yaw).right,
    days: tree.day - 20,
    chain: trunkChain(tree),
    primaries: Object.values(tree.branches).filter((b) => b.kind === 'branch' && tree.branches[b.parentId!]?.kind === 'trunk'),
  };
  return l.steps.map((step) => ({ step, met: step.met(v) }));
}

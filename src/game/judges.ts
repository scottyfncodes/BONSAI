import { clamp } from '../tree/vec';
import type { Metric, MetricId } from './scoring';

export type JudgeId = 'ishi' | 'kaede' | 'sen';

export interface Judge {
  id: JudgeId;
  name: string;
  /** Seal character: stone, maple, line. */
  seal: string;
  school: string;
  /** What this judge looks for, in one line – shown before you present. */
  taste: string;
  weights: Partial<Record<MetricId, number>>;
  /** What they say about a strong or weak quality. */
  voice: Partial<Record<MetricId, { high: string; low: string }>>;
  /** What they say about a tree with too little left on it. */
  bare: string;
}

/** Three judges, three tastes: what delights one may leave another cold. */
export const JUDGES: Judge[] = [
  {
    id: 'ishi',
    name: 'Ishi',
    seal: '石',
    school: 'The old school',
    taste: 'Clean bones and fine twigs that took years.',
    weights: { ramification: 34, structure: 26, trunk: 16, silhouette: 12, finish: 12 },
    voice: {
      ramification: { high: 'Twigs dividing into twigs. Somebody waited for this.', low: 'Long arms, no fingers. Fine branching takes years; give it years.' },
      structure: { high: 'Every branch has its own place.', low: 'Branches are arguing with each other. Settle it.' },
      trunk: { high: 'The trunk alone would hold my attention.', low: 'The trunk has not yet found its character.' },
      silhouette: { high: 'A proper outline, with a crown that knows where to stop.', low: 'The outline wanders. Where is the apex?' },
      finish: { high: 'Clean work. I had to look for the cuts.', low: 'I can still see where your tools have been.' },
      restraint: { high: 'Few moves, all of them meant.', low: 'Too many moves. Decide first, then cut.' },
      direction: { high: 'The wind has shaped this, not a hand.', low: 'I was promised wind. I see indecision.' },
      pot: { high: 'The pot knows its place.', low: 'The pot is speaking over the tree.' },
      balance: { high: 'It stands as if it always has.', low: 'It would topple if I breathed on it.' },
      space: { high: 'Good distance between the tiers.', low: 'The tiers run together.' },
    },
    bare: 'You have shown me a stick. Discipline is not the same as an empty tree.',
  },
  {
    id: 'kaede',
    name: 'Kaede',
    seal: '楓',
    school: 'The naturalist',
    taste: 'A tree that looks alive, full and unforced.',
    weights: { fullness: 32, finish: 22, ramification: 20, balance: 14, space: 12 },
    voice: {
      fullness: { high: 'Such a generous crown. I want to sit under it.', low: 'So little green. How is it meant to feed itself?' },
      finish: { high: 'It is thriving, and it shows.', low: 'This tree is tired. Let it rest before you ask it to perform.' },
      ramification: { high: 'Look closely and there is a whole forest in there.', low: 'It is still a young tree pretending. Let it grow into itself.' },
      balance: { high: 'Rooted, easy, at home in its pot.', low: 'It leans as if it wants to leave.' },
      space: { high: 'Birds could fly through it.', low: 'No light gets in. The inside will suffer.' },
      direction: { high: 'I can hear the coast.', low: 'Real wind touches every branch, not only a few.' },
      restraint: { high: 'You let the tree do the talking.', low: 'It has been fussed over.' },
      structure: { high: 'It branches the way a tree would.', low: 'Some of these branches would never have survived together.' },
      silhouette: { high: 'You could spot it across a valley.', low: 'I cannot tell its shape from the clouds.' },
      pot: { high: 'The pot could be the ground it grew from.', low: 'It does not look planted. It looks parked.' },
      trunk: { high: 'That trunk has weathered something.', low: 'The trunk has not lived yet.' },
    },
    bare: 'Oh, the poor thing. There is hardly a tree left to love.',
  },
  {
    id: 'sen',
    name: 'Sen',
    seal: '線',
    school: 'The modernist',
    taste: 'A bold outline, open space and the right pot.',
    weights: { silhouette: 30, space: 28, pot: 22, balance: 12, fullness: 8 },
    voice: {
      silhouette: { high: 'One glance and I will remember it.', low: 'Squint. What is left? Not enough of a shape.' },
      space: { high: 'The gaps are as good as the leaves.', low: 'Nothing here is allowed to be empty. Open it up.' },
      pot: { high: 'Pot and tree, one drawing.', low: 'Right tree, wrong pot.' },
      balance: { high: 'Tension, and then rest. Lovely.', low: 'The weight falls off the page.' },
      fullness: { high: 'Confident masses.', low: 'The masses are too thin to draw with.' },
      restraint: { high: 'You stopped in time. Almost nobody does.', low: 'You kept going after it was finished.' },
      direction: { high: 'One brushstroke, start to finish.', low: 'The line starts one way and changes its mind.' },
      structure: { high: 'Clear lines, nothing tangled.', low: 'Crossed lines. I keep getting lost.' },
      trunk: { high: 'The trunk is a line worth following.', low: 'The trunk is a line going nowhere.' },
      finish: { high: 'Immaculate.', low: 'Smudges everywhere. Tidy the drawing.' },
      ramification: { high: 'Beautiful fine line-work at the edges.', low: 'All outline, no detail.' },
    },
    bare: 'Empty space needs something to surround. You have cut the drawing away.',
  },
];

export const judgeDef = (id: JudgeId): Judge => JUDGES.find((j) => j.id === id)!;

export interface Verdict {
  judge: JudgeId;
  score: number;
  comment: string;
}

/** How much a judge's own taste counts beside the challenge's brief. */
const TASTE = 0.5;

/** Below this much crown the tree counts as stripped, and every mark suffers. */
const BARE_BELOW = 60;

/** 1 for a tree with a real crown, falling to 0.5 for one cut to the bone. */
export const crownFactor = (fullness: number): number => 0.5 + 0.5 * clamp(fullness / BARE_BELOW, 0, 1);

type Metrics = Partial<Record<MetricId, Metric>>;
type Weights = Partial<Record<MetricId, number>>;

const share = (w: Weights, metrics: Metrics): Map<MetricId, number> => {
  const used = (Object.entries(w) as [MetricId, number][]).filter(([id]) => metrics[id]);
  const sum = used.reduce((n, [, v]) => n + v, 0) || 1;
  return new Map(used.map(([id, v]) => [id, v / sum]));
};

/** Each judge weighs the brief together with what they care about themselves. */
export function hearJudges(metrics: Metrics, brief: Weights, strictness = 1): Verdict[] {
  const asked = share(brief, metrics);
  const fullness = metrics.fullness?.score ?? 100;
  return JUDGES.map((judge) => {
    const own = share(judge.weights, metrics);
    const parts = [...new Set([...asked.keys(), ...own.keys()])].map((id) => ({
      id,
      score: metrics[id]!.score,
      weight: (asked.get(id) ?? 0) * (1 - TASTE) + (own.get(id) ?? 0) * TASTE,
    }));
    const raw = parts.reduce((n, p) => n + p.score * p.weight, 0);
    return { judge: judge.id, score: Math.round(raw * crownFactor(fullness) * strictness), comment: remark(judge, parts, fullness) };
  });
}

function remark(judge: Judge, parts: { id: MetricId; score: number; weight: number }[], fullness: number): string {
  if (fullness < BARE_BELOW / 2) return judge.bare;
  const spoken = parts.filter((p) => judge.voice[p.id] && p.weight >= 0.04);
  const best = [...spoken].sort((a, b) => b.score * b.weight - a.score * a.weight)[0];
  const worst = [...spoken].sort((a, b) => (100 - b.score) * b.weight - (100 - a.score) * a.weight)[0];
  const praise = best && best.score >= 70 ? judge.voice[best.id]!.high : '';
  const critique = worst && worst.score < 75 && worst.id !== best?.id ? judge.voice[worst.id]!.low : '';
  return [praise, critique].filter(Boolean).join(' ') || (worst ? judge.voice[worst.id]!.low : '');
}

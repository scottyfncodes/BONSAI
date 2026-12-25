import type { SpeciesId } from './types';

export type FoliageKind = 'scale' | 'palmate' | 'oval' | 'needle';
export type Phyllotaxy = 'alternate' | 'opposite' | 'whorl';

export interface Flower {
  petals: string[];
  heart: string;
  size: number;
  /** Per cluster of foliage. */
  each: number;
  /** Days of the year it opens and is over; the second may run into the next year. */
  from: number;
  to: number;
  /** Opens along bare twigs rather than over the leaves. */
  onWood: boolean;
}

export interface SpeciesDef {
  id: SpeciesId;
  name: string;
  /** One word, for names and sentences. */
  short: string;
  latin: string;
  blurb: string;
  /** What changes how you play it – shown in the sapling picker. */
  traits: string[];
  bark: { base: string; dark: string; light: string; young: string; furrow: number; pattern: 'fibrous' | 'smooth' | 'plated' | 'flaking' };
  /** Whether its bared wood silvers and lasts, or rots. */
  deadwood: boolean;
  /** Conifers are shown in unglazed pots. */
  conifer: boolean;
  /** Day of the year it is loveliest on. */
  bestDay?: number;
  foliage: {
    kind: FoliageKind;
    /** Colours by season: spring, summer, autumn, winter. */
    colors: [string, string, string, string];
    accent: string;
    padSize: number;
    deciduous: boolean;
    bud: string;
    /** Single leaves (palmate and oval kinds): size, and the colours they turn through. */
    leaf?: { size: number; flush: string; first: string; turns: string[] };
    flower?: Flower;
  };
  growth: {
    /** Typical new-shoot length per season (world units). */
    shoot: number;
    /** 0..1: how strongly the top and tips out-compete the interior. */
    apical: number;
    /** 0..1: how readily dormant buds break near cuts and on old wood. */
    backBud: number;
    phyllotaxy: Phyllotaxy;
    branchAngle: [number, number];
    thicken: number;
    /** Days for a wound of size 0.05 to close completely. */
    healDays: number;
    /** Days for a wired branch to fully set. */
    wireSetDays: number;
    /** 0..1: how far wood can bend before it risks cracking. */
    flexibility: number;
    /** Health penalty multiplier for removing foliage. */
    foliageSensitivity: number;
  };
}

export const SPECIES: Record<SpeciesId, SpeciesDef> = {
  juniper: {
    id: 'juniper',
    name: 'Shimpaku Juniper',
    short: 'Juniper',
    latin: 'Juniperus chinensis',
    blurb: 'Supple, twisting wood and dense scale foliage. Bends dramatically, heals slowly.',
    traits: ['Most flexible wood', 'Slow to heal cuts', 'Sulks if over-thinned', 'Weak back-budding'],
    bark: { base: '#6e4433', dark: '#3b2219', light: '#a87458', young: '#8a5a40', furrow: 0.85, pattern: 'fibrous' },
    deadwood: true,
    conifer: true,
    foliage: {
      kind: 'scale',
      colors: ['#62843f', '#4b6d34', '#4a6536', '#415a35'],
      accent: '#8fb062',
      padSize: 1,
      deciduous: false,
      bud: '#a9c56e',
    },
    growth: {
      shoot: 0.32,
      apical: 0.55,
      backBud: 0.25,
      phyllotaxy: 'alternate',
      branchAngle: [0.6, 1.25],
      thicken: 0.9,
      healDays: 240,
      wireSetDays: 150,
      flexibility: 0.95,
      foliageSensitivity: 1.5,
    },
  },
  maple: {
    id: 'maple',
    name: 'Japanese Maple',
    short: 'Maple',
    latin: 'Acer palmatum',
    blurb: 'Fine, opposite branching and seasonal colour. Back-buds eagerly, sets wire fast.',
    traits: ['Opposite buds', 'Back-buds vigorously', 'Brittle – bends less', 'Bare in winter'],
    bark: { base: '#7c7464', dark: '#4e483e', light: '#a39b88', young: '#8f8a5a', furrow: 0.2, pattern: 'smooth' },
    deadwood: false,
    conifer: false,
    bestDay: 215,
    foliage: {
      kind: 'palmate',
      colors: ['#93b04a', '#5f8a3a', '#c4462a', '#8b5a3c'],
      accent: '#d9633a',
      padSize: 0.9,
      deciduous: true,
      bud: '#a5462f',
      leaf: { size: 0.128, flush: '#b5673f', first: '#dba233', turns: ['#c4402a', '#d9603a', '#b02f2a', '#d97a2f', '#a83a30', '#cf4a2c'] },
    },
    growth: {
      shoot: 0.42,
      apical: 0.75,
      backBud: 0.9,
      phyllotaxy: 'opposite',
      branchAngle: [0.55, 0.95],
      thicken: 1.25,
      healDays: 110,
      wireSetDays: 70,
      flexibility: 0.55,
      foliageSensitivity: 0.7,
    },
  },
  pine: {
    id: 'pine',
    name: 'Japanese Black Pine',
    short: 'Pine',
    latin: 'Pinus thunbergii',
    blurb: 'Plated bark and candle growth in whorls. Strong at the top, buds only where it has needles.',
    traits: ['Whorled candles', 'Strong apical dominance', 'Buds only near needles', 'Moderate flexibility'],
    bark: { base: '#5a4a3f', dark: '#2e2520', light: '#8a7462', young: '#8a6f52', furrow: 1, pattern: 'plated' },
    deadwood: true,
    conifer: true,
    foliage: {
      kind: 'needle',
      colors: ['#55743f', '#3f5f37', '#3d5a35', '#3a5234'],
      accent: '#c9b778',
      padSize: 1.05,
      deciduous: false,
      bud: '#cdbb83',
    },
    growth: {
      shoot: 0.36,
      apical: 0.9,
      backBud: 0.35,
      phyllotaxy: 'whorl',
      branchAngle: [0.85, 1.45],
      thicken: 1,
      healDays: 170,
      wireSetDays: 110,
      flexibility: 0.72,
      foliageSensitivity: 1.1,
    },
  },
  elm: {
    id: 'elm',
    name: 'Chinese Elm',
    short: 'Elm',
    latin: 'Ulmus parvifolia',
    blurb: 'Tiny leaves and flaking bark. Forgives almost anything and divides into the finest twigs.',
    traits: ['Best first broadleaf', 'Buds from old wood', 'Heals fast', 'Gold in autumn'],
    bark: { base: '#83796a', dark: '#5a5145', light: '#b3a58d', young: '#8d7a5c', furrow: 0.45, pattern: 'flaking' },
    deadwood: false,
    conifer: false,
    bestDay: 215,
    foliage: {
      kind: 'oval',
      colors: ['#8fae45', '#587f33', '#c79a35', '#8a6a3c'],
      accent: '#d9a93a',
      padSize: 0.92,
      deciduous: true,
      bud: '#9a7a4a',
      leaf: { size: 0.054, flush: '#a9c257', first: '#c8b23c', turns: ['#dba62e', '#e0b23c', '#cf8f2c', '#c97f2e', '#d9a02c'] },
    },
    growth: {
      shoot: 0.36,
      apical: 0.5,
      backBud: 0.95,
      phyllotaxy: 'alternate',
      branchAngle: [0.6, 1.15],
      thicken: 1.15,
      healDays: 100,
      wireSetDays: 75,
      flexibility: 0.7,
      foliageSensitivity: 0.55,
    },
  },
  plum: {
    id: 'plum',
    name: 'Flowering Plum',
    short: 'Plum',
    latin: 'Prunus mume',
    blurb: 'The first blossom of the year, on bare wood while snow still lies. Old trunks go hollow and silver.',
    traits: ['Blossoms in late winter', 'Takes deadwood', 'Bends while young', 'Slow to refill'],
    bark: { base: '#574a42', dark: '#2f2824', light: '#8b7a6c', young: '#6d6a45', furrow: 0.8, pattern: 'plated' },
    deadwood: true,
    conifer: false,
    bestDay: 352,
    foliage: {
      kind: 'oval',
      colors: ['#9db557', '#64883c', '#c08a35', '#7d5b3c'],
      accent: '#eeb4c0',
      padSize: 0.88,
      deciduous: true,
      bud: '#b5405a',
      leaf: { size: 0.074, flush: '#b9b45c', first: '#cfae40', turns: ['#d29a35', '#c4742c', '#b8602c', '#d4a640'] },
      flower: { petals: ['#fbe3e6', '#f7cfd6', '#fdeef0', '#f2b9c4'], heart: '#d9a03c', size: 0.052, each: 7, from: 318, to: 398, onWood: true },
    },
    growth: {
      shoot: 0.4,
      apical: 0.6,
      backBud: 0.45,
      phyllotaxy: 'alternate',
      branchAngle: [0.5, 1.05],
      thicken: 1.05,
      healDays: 190,
      wireSetDays: 90,
      flexibility: 0.62,
      foliageSensitivity: 0.9,
    },
  },
  azalea: {
    id: 'azalea',
    name: 'Satsuki Azalea',
    short: 'Azalea',
    latin: 'Rhododendron indicum',
    blurb: 'Evergreen and dense, buried in flower as summer begins. Strongest at the bottom, not the top.',
    traits: ['Flowers in early summer', 'Strongest at its base', 'Buds from bare wood', 'Brittle'],
    bark: { base: '#8a6f5c', dark: '#5b4638', light: '#b79a82', young: '#9b7a55', furrow: 0.25, pattern: 'smooth' },
    deadwood: false,
    conifer: false,
    bestDay: 85,
    foliage: {
      kind: 'oval',
      colors: ['#6f9440', '#4c7434', '#4d6c38', '#50653b'],
      accent: '#e2638f',
      padSize: 0.96,
      deciduous: false,
      bud: '#c2567c',
      leaf: { size: 0.06, flush: '#8fb04e', first: '#6f9440', turns: ['#6f9440'] },
      flower: { petals: ['#e4608f', '#ec7ba3', '#d94c80', '#f3a3bf'], heart: '#f6dbe4', size: 0.082, each: 3, from: 58, to: 118, onWood: false },
    },
    growth: {
      shoot: 0.3,
      apical: 0.15,
      backBud: 0.9,
      phyllotaxy: 'alternate',
      branchAngle: [0.6, 1.2],
      thicken: 0.95,
      healDays: 140,
      wireSetDays: 80,
      flexibility: 0.45,
      foliageSensitivity: 0.7,
    },
  },
};

export const SPECIES_IDS: SpeciesId[] = ['juniper', 'maple', 'pine', 'elm', 'plum', 'azalea'];

export type Season = 'spring' | 'summer' | 'autumn' | 'winter';
export const SEASONS: Season[] = ['spring', 'summer', 'autumn', 'winter'];
export const SEASON_KANJI: Record<Season, string> = { spring: '春', summer: '夏', autumn: '秋', winter: '冬' };
export const YEAR_DAYS = 360;

export function seasonOf(day: number): Season {
  const d = ((day % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS;
  return SEASONS[Math.floor(d / 90)] as Season;
}

/** 0..1 progress within the current season. */
export function seasonProgress(day: number): number {
  const d = ((day % YEAR_DAYS) + YEAR_DAYS) % YEAR_DAYS;
  return (d % 90) / 90;
}

import type { SVGProps } from 'react';

/**
 * Hand-drawn interface art: the studio's hanko seal and sumi-e style
 * illustrations for the challenge cards. Pure SVG, no assets.
 */

const CJK_SERIF = "'Hiragino Mincho ProN', 'Yu Mincho', 'Noto Serif JP', 'Noto Serif CJK JP', 'Songti SC', serif";

/** Vermilion hanko seal reading 盆栽 (bonsai), stacked vertically. */
export function Seal({ size = 30, ...p }: SVGProps<SVGSVGElement> & { size?: number }) {
  return (
    <svg viewBox="0 0 40 40" width={size} height={size} role="img" aria-label="Bonsai seal" {...p}>
      <rect x="2" y="2" width="36" height="36" rx="5" fill="#c2412a" />
      <rect x="5" y="5" width="30" height="30" rx="3" fill="none" stroke="#fbeee0" strokeOpacity="0.55" strokeWidth="1" />
      <text x="20" y="19.2" textAnchor="middle" fontFamily={CJK_SERIF} fontSize="13.5" fontWeight="700" fill="#fbf3e6">
        盆
      </text>
      <text x="20" y="33" textAnchor="middle" fontFamily={CJK_SERIF} fontSize="13.5" fontWeight="700" fill="#fbf3e6">
        栽
      </text>
    </svg>
  );
}

/** Soft brush stroke: a few overlapping translucent strokes read as wet ink. */
function Brush({ d, w, color, o = 1 }: { d: string; w: number; color: string; o?: number }) {
  return (
    <g fill="none" stroke={color} strokeLinecap="round" strokeLinejoin="round">
      <path d={d} strokeWidth={w * 1.25} opacity={0.18 * o} />
      <path d={d} strokeWidth={w} opacity={0.75 * o} />
      <path d={d} strokeWidth={w * 0.45} opacity={0.55 * o} transform="translate(0.6 -0.4)" />
    </g>
  );
}

/** Ink-wash foliage pad. */
function Pad({ cx, cy, rx, ry, color, o = 0.85 }: { cx: number; cy: number; rx: number; ry: number; color: string; o?: number }) {
  return (
    <g fill={color}>
      <ellipse cx={cx} cy={cy + ry * 0.25} rx={rx * 1.06} ry={ry * 0.85} opacity={0.22 * o} />
      <ellipse cx={cx} cy={cy} rx={rx} ry={ry} opacity={0.7 * o} />
      <ellipse cx={cx - rx * 0.25} cy={cy - ry * 0.35} rx={rx * 0.55} ry={ry * 0.55} opacity={0.35 * o} />
    </g>
  );
}

type Variant = 'windswept' | 'less' | 'exhibition';

/** Full-bleed painted scene for a challenge card (text sits on the left). */
export function ChallengeArt({ variant }: { variant: Variant }) {
  if (variant === 'windswept') {
    const ink = '#1f2a15';
    return (
      <svg className="hero-art" viewBox="0 0 360 150" preserveAspectRatio="xMaxYMid slice" aria-hidden>
        <defs>
          <linearGradient id="ws-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#4d6631" />
            <stop offset="1" stopColor="#7d975a" />
          </linearGradient>
        </defs>
        <rect width="360" height="150" fill="url(#ws-sky)" />
        <circle cx="300" cy="38" r="20" fill="#e8ebd2" opacity="0.5" />
        {/* Wind streaks */}
        {[30, 52, 74].map((y, i) => (
          <path key={y} d={`M${150 + i * 14},${y} q40,-6 90,2 t70,-4`} stroke="#e9eed8" strokeWidth="1.4" fill="none" opacity={0.28 - i * 0.05} strokeLinecap="round" />
        ))}
        {/* Cliff */}
        <path d="M150,150 C175,118 200,112 232,110 C262,108 280,116 300,130 L330,150 Z" fill={ink} opacity="0.55" />
        {/* Tree streaming downwind */}
        <Brush d="M226,112 C224,96 230,84 246,76 C262,68 280,66 300,60" w={5} color={ink} />
        <Brush d="M246,77 C262,82 280,86 304,84" w={2.4} color={ink} />
        <Brush d="M236,92 C252,98 268,104 292,104" w={2} color={ink} />
        <Pad cx={306} cy={58} rx={26} ry={8} color={ink} />
        <Pad cx={312} cy={82} rx={20} ry={6.5} color={ink} />
        <Pad cx={296} cy={102} rx={17} ry={5.5} color={ink} />
      </svg>
    );
  }
  if (variant === 'less') {
    const ink = '#f1e9da';
    return (
      <svg className="hero-art" viewBox="0 0 360 150" preserveAspectRatio="xMaxYMid slice" aria-hidden>
        <defs>
          <linearGradient id="lm-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0" stopColor="#24211e" />
            <stop offset="1" stopColor="#474039" />
          </linearGradient>
        </defs>
        <rect width="360" height="150" fill="url(#lm-sky)" />
        <circle cx="282" cy="52" r="30" fill="#efe6d4" opacity="0.92" />
        <circle cx="282" cy="52" r="46" fill="#efe6d4" opacity="0.08" />
        {/* A single, slender literati line */}
        <Brush d="M262,150 C258,128 266,112 262,96 C258,80 266,64 286,54" w={3.4} color="#1b1916" />
        <Brush d="M286,54 C296,50 304,50 312,52" w={1.6} color="#1b1916" />
        <Pad cx={310} cy={49} rx={18} ry={6} color="#1b1916" o={1} />
        <path d="M200,150 C230,138 300,136 360,142 L360,150 Z" fill={ink} opacity="0.06" />
      </svg>
    );
  }
  const ink = '#2a120b';
  return (
    <svg className="hero-art" viewBox="0 0 360 150" preserveAspectRatio="xMaxYMid slice" aria-hidden>
      <defs>
        <linearGradient id="ex-sky" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#9c3a22" />
          <stop offset="1" stopColor="#d6563a" />
        </linearGradient>
      </defs>
      <rect width="360" height="150" fill="url(#ex-sky)" />
      <g transform="translate(332 150) scale(0.82) translate(-332 -150) translate(24 0)">
      <circle cx="276" cy="66" r="44" fill="#f6e3cf" opacity="0.9" />
      {/* Stand and pot */}
      <rect x="226" y="128" width="104" height="6" rx="2" fill={ink} opacity="0.85" />
      <path d="M240,116 L316,116 L310,128 L246,128 Z" fill={ink} opacity="0.8" />
      {/* Tree with tiered pads */}
      <Brush d="M276,116 C270,104 280,96 274,84 C268,72 278,62 276,48" w={5.5} color={ink} />
      <Brush d="M274,96 C262,94 252,96 242,92" w={2.4} color={ink} />
      <Brush d="M276,80 C290,78 300,80 312,76" w={2.2} color={ink} />
      <Pad cx={242} cy={89} rx={20} ry={7} color={ink} />
      <Pad cx={312} cy={73} rx={22} ry={7.5} color={ink} />
      <Pad cx={276} cy={46} rx={24} ry={9} color={ink} />
      <Pad cx={258} cy={64} rx={14} ry={5} color={ink} o={0.7} />
      </g>
    </svg>
  );
}

type Stroke = [d: string, w: number];
type Blot = [cx: number, cy: number, rx: number, ry: number];
interface Drawing {
  wood: Stroke[];
  pads: Blot[];
  /** Bare wood, left as pale line. */
  bone?: Stroke[];
  pot: 'tray' | 'bowl' | 'tall' | 'flat';
  /** Horizontal shift of the pot. */
  at?: number;
  rock?: string;
}

/** The classical styles, each in a few strokes. The soil lies at y = 62. */
const STYLES: Record<string, Drawing> = {
  'informal-upright': {
    wood: [['M38,63 C36,54 46,50 42,41 C38,33 46,28 42,17', 5], ['M43,45 C50,43 55,43 60,41', 2], ['M40,36 C33,35 28,34 22,33', 2]],
    pads: [[61, 39, 11, 4], [22, 31, 11, 4], [54, 27, 8, 3.4], [42, 15, 11, 4.6]],
    pot: 'tray',
  },
  'formal-upright': {
    wood: [['M40,63 L40,11', 5], ['M40,46 L57,45', 1.8], ['M40,38 L23,37', 1.8], ['M40,29 L52,28', 1.5]],
    pads: [[58, 44, 12, 3.8], [22, 36, 11, 3.6], [53, 27, 9, 3.2], [29, 21, 8, 3], [40, 11, 8, 4.2]],
    pot: 'tray',
  },
  slanting: {
    wood: [['M27,63 C34,51 42,40 56,18', 5], ['M36,48 C28,46 22,46 15,44', 2], ['M46,33 C54,34 60,34 66,33', 1.8]],
    pads: [[15, 42, 11, 4], [67, 31, 9, 3.6], [42, 25, 8, 3.2], [58, 15, 11, 4.6]],
    pot: 'tray',
    at: -4,
  },
  windswept: {
    wood: [['M23,63 C24,50 32,40 50,31', 5], ['M27,50 C38,47 50,48 62,46', 2], ['M38,37 C48,38 58,38 70,36', 1.8], ['M50,31 C58,27 64,26 71,25', 2]],
    pads: [[62, 45, 11, 3], [71, 35, 7, 2.6], [70, 24, 9, 3], [52, 28, 8, 2.8]],
    pot: 'flat',
    at: -6,
  },
  cascade: {
    wood: [['M32,29 C33,18 48,15 52,28 C55,40 52,50 60,63', 4.6], ['M36,19 C31,16 27,15 23,14', 1.8], ['M53,38 C58,39 62,40 67,40', 1.6]],
    pads: [[23, 12, 11, 4.2], [47, 13, 8, 3.4], [68, 38, 8, 3.2], [61, 51, 8, 3], [62, 64, 9, 3.6]],
    pot: 'tall',
    at: -8,
  },
  literati: {
    wood: [['M36,63 C30,52 43,46 41,35 C39,26 44,21 54,17', 2.8], ['M41,34 C47,33 51,34 56,35', 1.2]],
    pads: [[57, 15, 11, 3.6], [58, 34, 7, 2.6]],
    pot: 'bowl',
    at: -3,
  },
  driftwood: {
    wood: [['M37,63 C31,52 47,46 41,35 C38,28 44,24 46,18', 7], ['M43,42 C51,41 56,41 61,39', 2]],
    bone: [['M39,62 C34,53 48,46 43,36 C40,29 43,24 41,8', 2.4], ['M39,37 C32,35 27,31 21,30', 1.8]],
    pads: [[62, 37, 11, 4], [57, 25, 9, 3.6], [49, 16, 9, 4]],
    pot: 'tray',
  },
  'root-over-rock': {
    wood: [['M39,43 C36,34 46,30 42,15', 4.6], ['M41,42 C32,44 29,54 26,63', 2.6], ['M41,42 C41,50 37,55 38,63', 2.2], ['M41,42 C50,45 52,54 55,63', 2.6], ['M42,31 C49,30 54,30 59,28', 1.8], ['M40,27 C34,26 30,25 26,24', 1.6]],
    pads: [[60, 26, 10, 3.8], [25, 22, 9, 3.6], [42, 13, 11, 4.6]],
    rock: 'M24,63 C25,50 31,43 41,42 C51,43 57,51 58,63 Z',
    pot: 'flat',
  },
  forest: {
    wood: [['M36,62 C35,46 38,32 36,14', 3.4], ['M26,62 C25,50 24,42 22,30', 2.4], ['M47,62 C47,50 50,40 50,25', 2.6], ['M17,62 C15,55 13,50 11,43', 1.8], ['M57,62 C59,54 61,48 63,39', 2], ['M66,62 C68,57 70,54 71,50', 1.5]],
    pads: [[36, 13, 9, 4.4], [22, 29, 8, 3.8], [50, 24, 9, 4], [11, 42, 7, 3], [63, 38, 8, 3.4], [71, 49, 5, 2.6], [40, 30, 7, 3]],
    pot: 'flat',
  },
};

const POTS: Record<Drawing['pot'], string> = {
  tray: 'M20,62 L60,62 L57,70 L23,70 Z',
  bowl: 'M29,62 L51,62 C50,68 46,71 40,71 C34,71 30,68 29,62 Z',
  tall: 'M26,29 L48,29 L44,71 L30,71 Z',
  flat: 'M10,62 L74,62 L71,67 L13,67 Z',
};

/** A classical style as a small ink drawing. */
export function StyleArt({ id }: { id: string }) {
  const s = STYLES[id];
  if (!s) return null;
  const ink = 'var(--ink)';
  return (
    <svg className="style-art" viewBox="0 0 80 76" aria-hidden>
      {s.rock && <path d={s.rock} fill={ink} opacity="0.2" />}
      {s.wood.map(([d, w]) => (
        <Brush key={d} d={d} w={w} color={ink} />
      ))}
      {s.bone?.map(([d, w]) => (
        <g key={d} fill="none" strokeLinecap="round">
          <path d={d} stroke={ink} strokeWidth={w + 1.2} opacity="0.55" />
          <path d={d} stroke="var(--paper)" strokeWidth={w} />
        </g>
      ))}
      {s.pads.map(([cx, cy, rx, ry]) => (
        <Pad key={`${cx},${cy}`} cx={cx} cy={cy} rx={rx} ry={ry} color="var(--moss-deep)" />
      ))}
      <path d={POTS[s.pot]} fill="var(--vermilion-ink)" opacity="0.82" transform={`translate(${s.at ?? 0} 0)`} />
    </svg>
  );
}

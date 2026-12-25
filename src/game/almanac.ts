import { type Season, SEASONS, YEAR_DAYS, seasonOf } from '../tree/species';

/**
 * The real calendar, as the Heirloom lives it: a tree's day 0 is the first
 * day of spring where the player is, and every real season lasts one of the
 * tree's seasons, whatever its exact length in days.
 */

const MS_DAY = 86_400_000;

/** First month (0-based) of each season in the northern hemisphere: spring starts on 1 March. */
const START_MONTH = 2;

/** Whole days since the epoch for a calendar date, free of clock changes and time zones. */
const dayNumber = (y: number, m: number, d: number) => Math.round(Date.UTC(y, m, d) / MS_DAY);

/** The season's start and length for the `index`-th season since the spring of 2000. */
function seasonSpan(index: number, southern: boolean): { start: number; length: number } {
  const month = START_MONTH + index * 3 + (southern ? 6 : 0);
  const start = dayNumber(2000, month, 1);
  return { start, length: dayNumber(2000, month + 3, 1) - start };
}

/** Tree days since the spring of 2000 for a moment in the player's own time zone. */
export function treeDayOf(at: Date, southern: boolean): number {
  const today = dayNumber(at.getFullYear(), at.getMonth(), at.getDate());
  let i = Math.floor(((at.getFullYear() - 2000) * 12 + at.getMonth() - START_MONTH - (southern ? 6 : 0)) / 3);
  while (seasonSpan(i, southern).start > today) i--;
  const { start, length } = seasonSpan(i, southern);
  return i * 90 + Math.floor(((today - start) / length) * 90);
}

/** The calendar date (at noon, local) that a tree day falls on. */
export function dateOfTreeDay(day: number, southern: boolean): Date {
  const i = Math.floor(day / 90);
  const { start, length } = seasonSpan(i, southern);
  const d = new Date((start + Math.ceil(((day - i * 90) / 90) * length)) * MS_DAY);
  return new Date(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate(), 12);
}

/** Days until the next season begins, and which one it is. */
export function nextSeason(at: Date, southern: boolean): { season: Season; days: number } {
  const day = treeDayOf(at, southern);
  const i = Math.floor(day / 90);
  const { start, length } = seasonSpan(i, southern);
  return {
    season: SEASONS[(SEASONS.indexOf(seasonOf(day)) + 1) % 4]!,
    days: start + length - dayNumber(at.getFullYear(), at.getMonth(), at.getDate()),
  };
}

/** Best guess from the device's time zone – no location is asked for. The player can change it. */
export function guessSouthern(zone = Intl.DateTimeFormat().resolvedOptions().timeZone ?? ''): boolean {
  return /^(Australia|Antarctica)\/|^Pacific\/(Auckland|Fiji|Tongatapu|Noumea|Port_Moresby)|^Africa\/(Johannesburg|Harare|Maputo|Windhoek|Gaborone|Lusaka|Luanda)|^America\/(Sao_Paulo|Argentina|Buenos_Aires|Santiago|Montevideo|Asuncion|La_Paz|Lima|Bahia|Fortaleza|Recife|Campo_Grande|Cuiaba|Porto_Velho|Punta_Arenas)|^Indian\/(Antananarivo|Mauritius|Reunion)/.test(
    zone,
  );
}

/** Tree days already behind a whole number of years: keeps a new tree's day small and its season right. */
export const yearFloor = (day: number): number => Math.floor(day / YEAR_DAYS) * YEAR_DAYS;

/** "3 weeks" – how long someone was away, in words. */
export function spanWords(days: number): string {
  const say = (n: number, unit: string) => `${n} ${unit}${n === 1 ? '' : 's'}`;
  if (days < 14) return say(days, 'day');
  if (days < 60) return say(Math.round(days / 7), 'week');
  if (days < 330) return say(Math.round(days / 30), 'month');
  return say(Math.round(days / YEAR_DAYS), 'year');
}

/**
 * The seventy-two micro-seasons of the old Japanese almanac, about five days
 * each: [month, day, name], from the start of the year.
 */
const MICRO_SEASONS: [number, number, string][] = [
  [1, 1, 'Wheat sprouts under snow'],
  [1, 5, 'Parsley flourishes'],
  [1, 10, 'Springs thaw'],
  [1, 15, 'Pheasants start to call'],
  [1, 20, 'Butterburs bud'],
  [1, 25, 'Ice thickens on streams'],
  [1, 30, 'Hens start laying eggs'],
  [2, 4, 'East wind melts the ice'],
  [2, 9, 'Bush warblers sing in the mountains'],
  [2, 14, 'Fish emerge from the ice'],
  [2, 19, 'Rain moistens the soil'],
  [2, 24, 'Mist starts to linger'],
  [3, 1, 'Grass sprouts, trees bud'],
  [3, 6, 'Hibernating insects surface'],
  [3, 11, 'First peach blossoms'],
  [3, 16, 'Caterpillars become butterflies'],
  [3, 21, 'Sparrows start to nest'],
  [3, 26, 'First cherry blossoms'],
  [3, 31, 'Distant thunder'],
  [4, 5, 'Swallows return'],
  [4, 10, 'Wild geese fly north'],
  [4, 15, 'First rainbows'],
  [4, 20, 'First reeds sprout'],
  [4, 25, 'Last frost, rice seedlings grow'],
  [4, 30, 'Peonies bloom'],
  [5, 5, 'Frogs start singing'],
  [5, 10, 'Worms surface'],
  [5, 15, 'Bamboo shoots sprout'],
  [5, 21, 'Silkworms feast on mulberry leaves'],
  [5, 26, 'Safflowers bloom'],
  [5, 31, 'Wheat ripens and is harvested'],
  [6, 6, 'Praying mantises hatch'],
  [6, 11, 'Rotten grass becomes fireflies'],
  [6, 16, 'Plums turn yellow'],
  [6, 21, 'Self-heal withers'],
  [6, 27, 'Irises bloom'],
  [7, 2, 'Crow-dipper sprouts'],
  [7, 7, 'Warm winds blow'],
  [7, 12, 'First lotus blossoms'],
  [7, 17, 'Hawks learn to fly'],
  [7, 23, 'Paulownia trees produce seeds'],
  [7, 29, 'Earth is damp, air is humid'],
  [8, 3, 'Great rains sometimes fall'],
  [8, 8, 'Cool winds blow'],
  [8, 13, 'Evening cicadas sing'],
  [8, 18, 'Thick fog descends'],
  [8, 23, 'Cotton flowers bloom'],
  [8, 28, 'Heat starts to die down'],
  [9, 2, 'Rice ripens'],
  [9, 8, 'Dew glistens white on grass'],
  [9, 13, 'Wagtails sing'],
  [9, 18, 'Swallows leave'],
  [9, 23, 'Thunder ceases'],
  [9, 28, 'Insects hole up underground'],
  [10, 3, 'Farmers drain fields'],
  [10, 8, 'Wild geese return'],
  [10, 13, 'Chrysanthemums bloom'],
  [10, 18, 'Crickets chirp around the door'],
  [10, 23, 'First frost'],
  [10, 28, 'Light rains sometimes fall'],
  [11, 2, 'Maple leaves and ivy turn yellow'],
  [11, 7, 'Camellias bloom'],
  [11, 12, 'Land starts to freeze'],
  [11, 17, 'Daffodils bloom'],
  [11, 22, 'Rainbows hide'],
  [11, 27, 'North wind blows the leaves from the trees'],
  [12, 2, 'Tachibana leaves start to turn yellow'],
  [12, 7, 'Cold sets in, winter begins'],
  [12, 12, 'Bears start hibernating in their dens'],
  [12, 17, 'Salmon gather and swim upstream'],
  [12, 22, 'Self-heal sprouts'],
  [12, 27, 'Deer shed antlers'],
];
export const MICRO_SEASON_COUNT = MICRO_SEASONS.length;

/** The micro-season a date falls in. In the southern hemisphere the almanac runs half a year ahead. */
export function microSeason(at: Date, southern: boolean): string {
  const month = southern ? ((at.getMonth() + 6) % 12) + 1 : at.getMonth() + 1;
  let name = MICRO_SEASONS[0]![2];
  for (const [m, d, n] of MICRO_SEASONS) if (m < month || (m === month && d <= at.getDate())) name = n;
  return name;
}

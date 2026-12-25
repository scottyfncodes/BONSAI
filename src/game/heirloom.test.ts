import { describe, expect, it } from 'vitest';
import { validateRecord } from '../persist/save';
import { advance } from '../tree/growth';
import { applyWire } from '../tree/ops';
import { seasonOf } from '../tree/species';
import { validateTree } from '../tree/validate';
import { MICRO_SEASON_COUNT, dateOfTreeDay, guessSouthern, microSeason, nextSeason, spanWords, treeDayOf } from './almanac';
import { ageYears, createHeirloom, daysBehind, whenLabel } from './model';

const on = (y: number, m: number, d: number, h = 9) => new Date(y, m - 1, d, h);

describe('the real calendar', () => {
  it('puts every date in its own season, on both halves of the world', () => {
    const expected: [number, number, string, string][] = [
      [3, 1, 'spring', 'autumn'],
      [5, 31, 'spring', 'autumn'],
      [6, 1, 'summer', 'winter'],
      [8, 31, 'summer', 'winter'],
      [9, 1, 'autumn', 'spring'],
      [11, 30, 'autumn', 'spring'],
      [12, 1, 'winter', 'summer'],
      [12, 25, 'winter', 'summer'],
      [2, 28, 'winter', 'summer'],
    ];
    for (const year of [2024, 2026, 2027])
      for (const [m, d, north, south] of expected) {
        expect(seasonOf(treeDayOf(on(year, m, d), false)), `${year}-${m}-${d} north`).toBe(north);
        expect(seasonOf(treeDayOf(on(year, m, d), true)), `${year}-${m}-${d} south`).toBe(south);
      }
    expect(seasonOf(treeDayOf(on(2028, 2, 29), false))).toBe('winter');
  });

  it('never runs backwards, and adds exactly one tree year per real year', () => {
    for (const southern of [false, true]) {
      let last = treeDayOf(on(2026, 1, 1), southern);
      for (let i = 1; i < 365 * 5; i++) {
        const day = treeDayOf(on(2026, 1, 1 + i), southern);
        expect(day - last).toBeGreaterThanOrEqual(0);
        expect(day - last).toBeLessThanOrEqual(2);
        last = day;
      }
      expect(treeDayOf(on(2031, 7, 9), southern) - treeDayOf(on(2030, 7, 9), southern)).toBe(360);
    }
  });

  it('does not depend on the time of day', () => {
    expect(treeDayOf(on(2026, 12, 25, 0), false)).toBe(treeDayOf(on(2026, 12, 25, 23), false));
  });

  it('turns tree days back into dates', () => {
    for (let i = 0; i < 400; i += 7) {
      const day = treeDayOf(on(2026, 3, 1 + i), false);
      const back = dateOfTreeDay(day, false);
      expect(treeDayOf(back, false)).toBe(day);
      expect(Math.abs(back.getTime() - on(2026, 3, 1 + i, 12).getTime())).toBeLessThanOrEqual(86_400_000 * 1.1);
    }
  });

  it('knows what comes next', () => {
    expect(nextSeason(on(2026, 12, 25), false)).toEqual({ season: 'spring', days: 66 });
    expect(nextSeason(on(2026, 2, 28), false)).toEqual({ season: 'spring', days: 1 });
    expect(nextSeason(on(2026, 12, 25), true)).toEqual({ season: 'autumn', days: 66 });
  });

  it('names the micro-season', () => {
    expect(MICRO_SEASON_COUNT).toBe(72);
    expect(microSeason(on(2026, 12, 25), false)).toBe('Self-heal sprouts');
    expect(microSeason(on(2026, 12, 25), true)).toBe('Self-heal withers');
    expect(microSeason(on(2026, 1, 1), false)).toBe('Wheat sprouts under snow');
    expect(microSeason(on(2026, 3, 27), false)).toBe('First cherry blossoms');
  });

  it('guesses the hemisphere from the time zone', () => {
    for (const z of ['Australia/Sydney', 'Pacific/Auckland', 'America/Sao_Paulo', 'Africa/Johannesburg']) expect(guessSouthern(z)).toBe(true);
    for (const z of ['Europe/London', 'America/New_York', 'Asia/Tokyo', 'UTC', 'Pacific/Honolulu']) expect(guessSouthern(z)).toBe(false);
  });

  it('puts time away into words', () => {
    expect([1, 9, 30, 90, 360, 1080].map(spanWords)).toEqual(['1 day', '9 days', '4 weeks', '3 months', '1 year', '3 years']);
  });
});

describe('the Heirloom', () => {
  const planted = on(2026, 12, 25);

  it('stands in today’s season from the first moment, as young as any sapling', () => {
    const r = createHeirloom('maple', 'Aki', false, planted);
    expect(seasonOf(r.work.tree.day)).toBe('winter');
    expect(validateRecord(r)).toEqual([]);
    expect(daysBehind(r, planted)).toBe(0);
    expect(ageYears(r)).toBe(r.baseAgeYears);
    for (const b of Object.values(r.work.tree.branches)) expect(b.bornDay).toBeLessThanOrEqual(r.work.tree.day);
    expect(whenLabel(r)).toMatch(/^Winter · .*2026/);
  });

  it('owes exactly the days that went by, and ages a year in a year', () => {
    const r = createHeirloom('pine', 'Kumo', false, planted);
    // Winter 2027 holds a leap day, so a tree day there is a touch longer.
    expect(daysBehind(r, on(2027, 12, 25))).toBe(359);
    const behind = daysBehind(r, on(2027, 12, 27));
    const { tree } = advance(r.work.tree, behind, { ...r.care, unwire: true });
    const later = { ...r, work: { ...r.work, tree } };
    expect(daysBehind(later, on(2027, 12, 27))).toBe(0);
    expect(ageYears(later)).toBe(r.baseAgeYears + 1);
  });

  it('waits patiently if the clock is turned back', () => {
    const r = createHeirloom('pine', 'Kumo', false, planted);
    expect(daysBehind(r, on(2026, 1, 1))).toBe(0);
  });

  it('survives years alone: alive, sound, and without wire scars', () => {
    const r = createHeirloom('juniper', 'Mori', false, planted);
    let tree = r.work.tree;
    const branch = Object.values(tree.branches).find((b) => b.kind === 'branch')!;
    const wired = applyWire(tree, branch.id);
    if (!wired.ok) throw new Error(wired.reason);
    tree = wired.tree;
    for (let i = 0; i < 4; i++) tree = advance(tree, 720, { ...r.care, unwire: true }).tree;
    expect(tree.health).toBeGreaterThan(0.8);
    expect(validateTree(tree)).toEqual([]);
    expect(tree.branches[branch.id]?.wire ?? null).toBeNull();
    // An ordinary tree's wire is still the player's to remove.
    expect(advance(wired.tree, 720).tree.branches[branch.id]!.wire!.bite).toBeGreaterThan(0);
  });
});

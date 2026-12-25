import { beforeEach, describe, expect, it } from 'vitest';
import { packWork, unpackWork } from '../src/game/exhibit';
import { houseTree, HOUSE_COUNT } from '../src/game/house';
import type { Workpiece } from '../src/game/model';
import { DEFAULT_POT, DEFAULT_SURFACE } from '../src/game/pots';
import { WEEKLY_DAYS, entryProblem, nameOf, suggestNames, timeLeft, validName, weekOf, weekStart, weeklySapling, weeklyTree } from '../src/game/weekly';
import { advance } from '../src/tree/growth';
import { applyWire, prune } from '../src/tree/ops';
import { type Files, REPORTS_TO_HIDE, createGallery } from './gallery';

const NOW = Date.UTC(2026, 11, 25, 12);
const WEEK = weekOf(NOW);

function grown(week = WEEK, days = 180): Workpiece {
  let { tree } = advance(weeklySapling(week), days);
  const b = Object.values(tree.branches).filter((x) => x.kind === 'branch');
  const cut = prune(tree, b[0]!.id, 0);
  if (cut.ok) tree = cut.tree;
  const wired = applyWire(tree, Object.values(tree.branches).find((x) => x.kind === 'branch')!.id);
  if (wired.ok) tree = wired.tree;
  return { tree, pot: { ...DEFAULT_POT }, surface: { ...DEFAULT_SURFACE, stones: [{ id: 'x', kind: 'slate', x: 0.3, z: -0.2, scale: 1, rot: 2 }] } };
}

class MemoryFiles implements Files {
  m = new Map<string, string>();
  async list(p: string) {
    return [...this.m.keys()].filter((k) => k.startsWith(p));
  }
  async read(p: string) {
    return this.m.get(p) ?? null;
  }
  async write(p: string, body: string, once = false) {
    if (!once || !this.m.has(p)) this.m.set(p, body);
  }
  async remove(ps: string[]) {
    ps.forEach((p) => this.m.delete(p));
  }
}

describe('the tree of the week', () => {
  it('turns every Monday, for everyone at once', () => {
    expect(new Date(weekStart(WEEK)).getUTCDay()).toBe(1);
    expect(weekOf(weekStart(WEEK + 1) - 1)).toBe(WEEK);
    expect(weekOf(weekStart(WEEK + 1))).toBe(WEEK + 1);
    expect(timeLeft(WEEK, NOW)).toBe('2 days left');
    expect(timeLeft(WEEK, weekStart(WEEK + 1) - 3 * 3_600_000)).toBe('3 hours left');
  });

  it('is the same sapling for everyone, and a new combination for twelve weeks running', () => {
    expect(weeklySapling(WEEK)).toEqual(weeklySapling(WEEK));
    const kinds = new Set(Array.from({ length: 12 }, (_, i) => `${weeklyTree(WEEK + i).species}/${weeklyTree(WEEK + i).preset}`));
    expect(kinds.size).toBe(12);
  });

  it('suggests names made only of the studio’s words', () => {
    const names = suggestNames(20);
    expect(names.every(validName)).toBe(true);
    expect(new Set(names.map(nameOf)).size).toBe(20);
    for (const bad of [[0], [0, 999], [-1, 0], ['0', 1], [0.5, 1], 'Quiet Heron', null, [5, 4]]) expect(validName(bad)).toBe(false);
  });
});

describe('packing a tree for the gallery', () => {
  it('keeps everything that can be seen', () => {
    const w = grown();
    const back = unpackWork(JSON.parse(JSON.stringify(packWork(w))))!;
    expect(Object.keys(back.tree.branches).sort()).toEqual(Object.keys(w.tree.branches).sort());
    for (const [id, b] of Object.entries(w.tree.branches)) {
      const c = back.tree.branches[id]!;
      expect(c.parentId).toBe(b.parentId);
      expect(c.length).toBeCloseTo(b.length, 3);
      expect(c.shape.roll).toBeCloseTo(b.shape.roll, 3);
      expect(!!c.wire).toBe(!!b.wire);
    }
    expect(Object.keys(back.tree.wounds)).toHaveLength(Object.keys(w.tree.wounds).length);
    expect(back.pot).toEqual(w.pot);
    expect(back.surface.stones[0]).toMatchObject({ kind: 'slate', x: 0.3 });
    expect(entryProblem(back.tree, WEEK)).toBeNull();
    expect(JSON.stringify(packWork(back))).toBe(JSON.stringify(packWork(unpackWork(packWork(back))!)));
  });

  it('refuses anything malformed', () => {
    const good = packWork(grown());
    const bad: unknown[] = [
      null,
      {},
      'tree',
      { ...good, v: 2 },
      { ...good, branches: [] },
      { ...good, branches: [['<b>hi</b>', ...good.branches[0]!.slice(1)]] },
      { ...good, branches: [['__proto__', ...good.branches[0]!.slice(1)]] },
      { ...good, branches: good.branches.map((b, i) => (i === 3 ? [b[0], 99999, ...b.slice(2)] : b)) },
      { ...good, branches: good.branches.map((b, i) => (i === 3 ? [...b.slice(0, 5), null, ...b.slice(6)] : b)) },
      { ...good, branches: [...good.branches, good.branches[1]] },
      { ...good, pot: [99, 1, 0] },
      { ...good, stones: new Array(50).fill([0, 0, 0, 1, 0]) },
      { ...good, species: 'constructor' },
      { ...good, health: 'fine' },
    ];
    for (const x of bad) expect(unpackWork(x)).toBeNull();
  });
});

describe('what may hang in the gallery', () => {
  it('only this week’s sapling, within its three years', () => {
    expect(entryProblem(grown(WEEK - 1).tree, WEEK)).toMatch(/not the tree/);
    const old = { ...grown().tree, day: weeklySapling(WEEK).day + WEEKLY_DAYS + 1 };
    expect(entryProblem(old, WEEK)).toMatch(/three years/);
    const t = grown().tree;
    const id = Object.keys(t.branches)[2]!;
    expect(entryProblem({ ...t, branches: { ...t.branches, [id]: { ...t.branches[id]!, length: 40 } } }, WEEK)).toMatch(/could not have grown/);
  });

  it('includes the studio’s own trees, each its own answer, for every kind of week', { timeout: 30_000 }, () => {
    for (let w = WEEK; w < WEEK + 4; w++) {
      const seen = new Set<number>();
      for (let i = 0; i < HOUSE_COUNT; i++) {
        const h = houseTree(w, i);
        expect(entryProblem(h.work.tree, w), `week ${w}, hand ${i}`).toBeNull();
        expect(validName(h.name)).toBe(true);
        seen.add(Object.keys(h.work.tree.branches).length);
      }
      expect(seen.size).toBeGreaterThan(1);
    }
  });
});

describe('the gallery’s server', () => {
  let files: MemoryFiles;
  let serve: (r: Request) => Promise<Response>;
  const visitor = (n: number) => n.toString(16).padStart(32, '0');
  const send = (body: unknown, ip = '203.0.113.7', headers: Record<string, string> = {}) =>
    serve(new Request('http://x/api/gallery', { method: 'POST', body: typeof body === 'string' ? body : JSON.stringify(body), headers: { 'content-type': 'application/json', 'x-real-ip': ip, ...headers } }));
  const look = async (week?: number) => {
    const r = await serve(new Request(`http://x/api/gallery${week === undefined ? '' : `?week=${week}`}`));
    return (await r.json()) as { total: number; entries: { id: string; name: number[]; bows: number; work: unknown }[] };
  };
  const show = (n: number, ip?: string, extra = {}) => send({ action: 'show', week: WEEK, visitor: visitor(n), name: [0, 1], work: packWork(grown()), ...extra }, ip);

  beforeEach(() => {
    files = new MemoryFiles();
    serve = createGallery(files, () => NOW);
  });

  it('hangs a tree, replaces it when shown again, and takes it back', async () => {
    const r = await show(1);
    expect(r.status).toBe(200);
    const { id } = (await r.json()) as { id: string };
    await show(1, undefined, { name: [2, 3] });
    const on = await look();
    expect(on.total).toBe(1);
    expect(on.entries[0]).toMatchObject({ id, name: [2, 3], bows: 0 });
    expect(unpackWork(on.entries[0]!.work)).not.toBeNull();
    expect((await send({ action: 'withdraw', week: WEEK, visitor: visitor(1) })).status).toBe(200);
    expect((await look()).total).toBe(0);
  });

  it('counts one bow per connection', async () => {
    const { id } = (await (await show(1)).json()) as { id: string };
    for (const ip of ['198.51.100.1', '198.51.100.1', '198.51.100.2']) await send({ action: 'bow', week: WEEK, entry: id }, ip);
    expect((await look()).entries[0]!.bows).toBe(2);
    await send({ action: 'unbow', week: WEEK, entry: id }, '198.51.100.2');
    expect((await look()).entries[0]!.bows).toBe(1);
    // Two addresses in one IPv6 household are one visitor.
    await send({ action: 'bow', week: WEEK, entry: id }, '2001:db8::1');
    await send({ action: 'bow', week: WEEK, entry: id }, '2001:db8:0:0:99::2');
    expect((await look()).entries[0]!.bows).toBe(2);
  });

  it('takes a tree down after enough separate reports, for good', async () => {
    const { id } = (await (await show(1)).json()) as { id: string };
    for (let i = 0; i < 5; i++) await send({ action: 'report', week: WEEK, entry: id }, '198.51.100.1');
    expect((await look()).total).toBe(1);
    for (let i = 2; i <= REPORTS_TO_HIDE; i++) await send({ action: 'report', week: WEEK, entry: id }, `198.51.100.${i}`);
    expect((await look()).total).toBe(0);
    await send({ action: 'withdraw', week: WEEK, visitor: visitor(1) });
    await show(1);
    expect((await look()).total).toBe(0);
  });

  it('limits how many trees one connection can hang', async () => {
    const all = [];
    for (let i = 0; i < 10; i++) all.push((await show(i + 1)).status);
    expect(all.filter((s) => s === 200)).toHaveLength(8);
    expect(all.at(-1)).toBe(429);
    expect((await show(1)).status).toBe(200);
    expect((await show(50, '198.51.100.9')).status).toBe(200);
  });

  it('refuses what it should', async () => {
    const cases: [unknown, number][] = [
      ['{', 400],
      ['null', 400],
      [{}, 400],
      [{ action: 'show', week: WEEK, visitor: 'me', name: [0, 1], work: packWork(grown()) }, 400],
      [{ action: 'show', week: WEEK, visitor: visitor(1), name: ['rude', 'words'], work: packWork(grown()) }, 400],
      [{ action: 'show', week: WEEK - 1, visitor: visitor(1), name: [0, 1], work: packWork(grown(WEEK - 1)) }, 409],
      [{ action: 'show', week: WEEK, visitor: visitor(1), name: [0, 1], work: packWork(grown(WEEK - 1)) }, 422],
      [{ action: 'bow', week: WEEK, entry: '../../salt' }, 404],
      [{ action: 'bow', week: WEEK, entry: 'a'.repeat(20) }, 404],
      [{ action: 'burn', week: WEEK }, 400],
      ['x'.repeat(300_000), 413],
    ];
    for (const [body, status] of cases) expect((await send(body)).status, JSON.stringify(body).slice(0, 80)).toBe(status);
    expect((await send({}, undefined, { 'sec-fetch-site': 'cross-site' })).status).toBe(403);
    expect((await serve(new Request('http://x/api/gallery', { method: 'DELETE' }))).status).toBe(405);
    expect((await serve(new Request('http://x/api/gallery?week=99999'))).status).toBe(400);
    expect([...files.m.keys()].filter((k) => k !== 'salt')).toEqual([]);
  });

  it('keeps no address and nothing that links one week to the next', async () => {
    await show(1, '203.0.113.7');
    const stored = JSON.stringify([...files.m]);
    expect(stored).not.toContain('203.0.113.7');
    expect(stored).not.toContain(visitor(1));
  });
});

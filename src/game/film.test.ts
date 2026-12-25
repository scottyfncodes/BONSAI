import { describe, expect, it } from 'vitest';
import { muxMp4 } from '../render/mp4';
import { advance } from '../tree/growth';
import { prune, setShape } from '../tree/ops';
import { validateTree } from '../tree/validate';
import { type Moment, ENDING, FILM_SECONDS, MAX_MOMENTS, OPENING, cutBetween, editFilm, filmAt, kindOf, originOf, surplus } from './film';
import { type TreeRecord, type Workpiece, createHeirloom, createRecord } from './model';

const branchOf = (w: Workpiece) => Object.values(w.tree.branches).find((b) => b.kind === 'branch')!.id;
const cut = (w: Workpiece, id = branchOf(w)): Workpiece => {
  const r = prune(w.tree, id, 0);
  if (!r.ok) throw new Error(r.reason);
  return { ...w, tree: r.tree };
};
const grow = (w: Workpiece, days: number): Workpiece => ({ ...w, tree: advance(w.tree, days).tree });
const bend = (w: Workpiece): Workpiece => {
  const b = w.tree.branches[branchOf(w)]!;
  const r = setShape(w.tree, b.id, { ...b.shape, roll: b.shape.roll + 0.3 });
  if (!r.ok) throw new Error(r.reason);
  return { ...w, tree: r.tree };
};

function life(r: TreeRecord, steps: ((w: Workpiece) => Workpiece)[]): Moment[] {
  let work = r.work;
  let cuts = 0;
  const out: Moment[] = [{ treeId: r.id, seq: 1, kind: 'start', day: work.tree.day, cuts, work }];
  for (const step of steps) {
    const next = step(work);
    const kind = kindOf(work, next);
    if (kind === 'cut') cuts++;
    work = next;
    out.push({ treeId: r.id, seq: out.length + 1, kind, day: work.tree.day, cuts, work });
  }
  return out;
}

const record = createRecord({ species: 'juniper', seed: 5 });

describe('a life on film', () => {
  it('tells cuts, bends and seasons apart', () => {
    const moments = life(record, [cut, bend, (w) => grow(w, 90)]);
    expect(moments.map((m) => m.kind)).toEqual(['start', 'cut', 'work', 'grow']);
    expect(cutBetween(moments[0]!.work.tree, moments[1]!.work.tree)!.removed).toContain(branchOf(record.work));
    expect(cutBetween(moments[1]!.work.tree, moments[2]!.work.tree)).toBeNull();
  });

  it('has nothing to show before anything has happened', () => {
    expect(editFilm(life(record, []))).toBeNull();
    expect(editFilm([])).toBeNull();
  });

  it('fits a long life into fifteen seconds, and keeps a short one short', () => {
    const year = (w: Workpiece) => grow(w, 360);
    const long = editFilm(life(record, [cut, year, cut, bend, year, cut, year, cut, year]))!;
    expect(long.seconds).toBeCloseTo(FILM_SECONDS, 5);
    const short = editFilm(life(record, [cut]))!;
    expect(short.seconds).toBeLessThan(6);
    expect(short.seconds).toBeGreaterThan(OPENING + ENDING);
  });

  it('runs from the sapling to today without a jump, a gap or a broken tree', () => {
    const film = editFilm(life(record, [cut, (w) => grow(w, 180), bend, cut, (w) => grow(w, 90)]))!;
    expect(filmAt(film, 0).tree).toBe(film.first.work.tree);
    expect(filmAt(film, film.seconds).tree).toBe(film.last.work.tree);
    let day = 0;
    let suns = 0;
    for (let t = 0; t <= film.seconds; t += 1 / 30) {
      const f = filmAt(film, t);
      expect(f.tree.day).toBeGreaterThanOrEqual(day);
      expect(f.suns).toBeGreaterThanOrEqual(suns);
      day = f.tree.day;
      suns = f.suns;
      if (Math.round(t * 30) % 15 === 0) expect(validateTree(f.tree)).toEqual([]);
    }
    expect(Number.isInteger(suns)).toBe(true);
  });

  it('lets go of the least telling moments first, never the first or the latest', () => {
    const moments = Array.from({ length: 80 }, (_, i) => ({ seq: i + 1, kind: i % 10 === 9 ? ('grow' as const) : ('work' as const), day: Math.floor(i / 10) * 90, cuts: 0 }));
    const gone = new Set(surplus(moments));
    expect(moments.length - gone.size).toBe(MAX_MOMENTS);
    expect(gone.has(1)).toBe(false);
    expect(gone.has(80)).toBe(false);
    // Every season is still represented.
    const days = new Set(moments.filter((m) => !gone.has(m.seq)).map((m) => m.day));
    expect(days.size).toBe(8);
  });

  it('finds the sapling again for trees that were never filmed', () => {
    for (const r of [record, createHeirloom('maple', 'Aki', false, new Date(2026, 11, 25))]) {
      expect(originOf(r)!.tree).toEqual(r.work.tree);
      const older = { ...r, work: grow(cut(r.work), 120) };
      expect(originOf(older)!.tree).toEqual(r.work.tree);
    }
    expect(originOf({ ...record, work: { ...record.work, tree: { ...record.work.tree, rootId: 'elsewhere' } } })).toBeNull();
  });
});

describe('the video file', () => {
  it('has a well-formed box tree whose index points at the first frame', () => {
    const samples = [
      { data: new Uint8Array([1, 2, 3, 4, 5]), key: true },
      { data: new Uint8Array([6, 7]), key: false },
    ];
    const file = muxMp4({ width: 1080, height: 1920, fps: 30, config: new Uint8Array([1, 66, 224, 40]), samples });
    const view = new DataView(file.buffer);
    const name = (at: number) => String.fromCharCode(...file.slice(at + 4, at + 8));
    const top: string[] = [];
    for (let at = 0; at < file.length; at += view.getUint32(at)) top.push(name(at));
    expect(top).toEqual(['ftyp', 'moov', 'mdat']);
    const find = (tag: string) => {
      const code = [...tag].map((c) => c.charCodeAt(0));
      return file.findIndex((_, i) => code.every((c, k) => file[i + k] === c)) - 4;
    };
    const offset = view.getUint32(find('stco') + 16);
    expect([...file.slice(offset)]).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });
});

import { type Moment, type MomentInfo, kindOf, originOf, surplus } from '../game/film';
import type { TreeRecord, Workpiece } from '../game/model';
import { deleteMoment, deleteMomentsFrom, listMoments, putMoment } from '../persist/moments';
import type { History } from '../tree/history';
import { activeRecord, getState, subscribe } from './store';

/**
 * Records the life of the tree on the bench for its film. It watches the
 * Studio's history rather than individual tools, so every edit is caught, and
 * what is undone is forgotten.
 */

/** A stored moment; the work itself is only held for what happened in this visit. */
interface Kept extends MomentInfo {
  work: Workpiece | null;
}

let reel: { treeId: string; kept: Kept[] } | null = null;
let queue: Promise<void> = Promise.resolve();
let seen: History<Workpiece> | null = null;
let waiting: { record: TreeRecord; history: History<Workpiece> } | null = null;
let timer = 0;

/** Storage work runs one step at a time. A film is a keepsake: if it can't be stored, the game goes on. */
const enqueue = (job: () => Promise<void>) => {
  queue = queue.then(job).catch((e: unknown) => {
    reel = null;
    console.warn('Could not record this moment', e);
  });
  return queue;
};

export function startRecorder(): void {
  const look = () => {
    const s = getState();
    const record = activeRecord(s);
    if (!s.studio || !record || s.studio.dragging || s.studio.history === seen) return;
    seen = s.studio.history;
    if (waiting && waiting.record.id !== record.id) void flushRecorder();
    waiting = { record, history: seen };
    window.clearTimeout(timer);
    // Give the frame that shows the edit priority over filing it away.
    timer = window.setTimeout(() => void flushRecorder(), 300);
  };
  subscribe(look);
  look();
  window.addEventListener('pagehide', () => void flushRecorder());
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) void flushRecorder();
  });
}

/** Resolves once everything done so far is on film. */
export function flushRecorder(): Promise<void> {
  window.clearTimeout(timer);
  const job = waiting;
  waiting = null;
  return job ? enqueue(() => sync(job.record, job.history)) : queue;
}

export function forgetFilm(treeId: string): void {
  if (waiting?.record.id === treeId) waiting = null;
  void enqueue(async () => {
    if (reel?.treeId === treeId) reel = null;
    await deleteMomentsFrom(treeId);
  });
}

/** Everything recorded of a tree, oldest first. */
export async function readFilm(record: TreeRecord): Promise<Moment[]> {
  await flushRecorder();
  const stored = await listMoments(record.id).catch(() => []);
  return stored.length ? stored : openingOf(record.id, originOf(record), record.work);
}

const same = (a: Workpiece, b: Workpiece) => a === b || JSON.stringify(a) === JSON.stringify(b);

function openingOf(treeId: string, origin: Workpiece | null, present: Workpiece): Moment[] {
  const start: Moment = { treeId, seq: 1, kind: 'start', day: (origin ?? present).tree.day, cuts: 0, work: origin ?? present };
  if (!origin || same(origin, present)) return [start];
  return [start, { treeId, seq: 2, kind: kindOf(origin, present), day: present.tree.day, cuts: 0, work: present }];
}

async function sync(record: TreeRecord, history: History<Workpiece>): Promise<void> {
  const treeId = record.id;
  if (!getState().trees[treeId]) return;
  const chain = [...history.past, history.present];
  if (reel?.treeId !== treeId) {
    const stored = await listMoments(treeId);
    const base = chain[0]!;
    if (!stored.length) {
      stored.push(...openingOf(treeId, originOf(record), base));
      for (const m of stored) await putMoment(m);
    }
    const last = stored.length - 1;
    reel = { treeId, kept: stored.map((m, i) => ({ seq: m.seq, kind: m.kind, day: m.day, cuts: m.cuts, work: i === last ? (same(m.work, base) ? base : m.work) : null })) };
  }
  const { kept } = reel;
  // The latest moment that still belongs to this history: whatever came after it was undone.
  let at = kept.length - 1;
  while (at >= 0 && !(kept[at]!.work && chain.includes(kept[at]!.work!))) at--;
  let steps = [history.present];
  if (at >= 0) {
    steps = chain.slice(chain.indexOf(kept[at]!.work!) + 1);
    if (at < kept.length - 1) {
      await deleteMomentsFrom(treeId, kept[at + 1]!.seq);
      kept.length = at + 1;
    }
  }
  for (const work of steps) {
    const prev = kept[kept.length - 1]!;
    const kind = prev.work ? kindOf(prev.work, work) : 'work';
    const next = { seq: prev.seq + 1, kind, day: work.tree.day, cuts: prev.cuts + (kind === 'cut' ? 1 : 0), work };
    await putMoment({ treeId, ...next });
    kept.push(next);
  }
  for (const seq of surplus(kept)) {
    await deleteMoment(treeId, seq);
    kept.splice(kept.findIndex((k) => k.seq === seq), 1);
  }
}

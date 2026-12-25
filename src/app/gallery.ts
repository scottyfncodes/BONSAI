import { type Packed, packWork, unpackWork } from '../game/exhibit';
import type { Workpiece } from '../game/model';
import { type NamePick, validName, weekOf } from '../game/weekly';
import { browserKV } from '../persist/kv';

/** Talks to the shared gallery (server/gallery.ts). */
const URL_ = '/api/gallery';

export interface Entry {
  id: string;
  name: NamePick;
  bows: number;
  work: Workpiece;
}

export type Visit = { open: true; entries: Entry[] } | { open: false };

export class GalleryError extends Error {}

const kv = browserKV();
const VISITOR = 'bonsai.visitor';
const MARKS = 'bonsai.gallery';

/** A random number that lets this browser replace or remove its own tree. It says nothing about the player. */
function visitor(): string {
  let id = kv.get(VISITOR);
  if (!id || !/^[0-9a-f]{32}$/.test(id)) {
    id = [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
    kv.set(VISITOR, id);
  }
  return id;
}

/** What this browser has bowed to and reported lately. */
export function marks(): { bowed: string[]; reported: string[] } {
  try {
    const m = JSON.parse(kv.get(MARKS) ?? '{}') as { bowed?: unknown; reported?: unknown };
    const ids = (x: unknown) => (Array.isArray(x) ? x.filter((i): i is string => typeof i === 'string').slice(-300) : []);
    return { bowed: ids(m.bowed), reported: ids(m.reported) };
  } catch {
    return { bowed: [], reported: [] };
  }
}

function mark(kind: 'bowed' | 'reported', id: string, on: boolean): void {
  const m = marks();
  m[kind] = [...m[kind].filter((x) => x !== id), ...(on ? [id] : [])];
  try {
    kv.set(MARKS, JSON.stringify(m));
  } catch {
    /* storage full: the mark only lasts for this visit */
  }
}

async function send(body: Record<string, unknown>): Promise<{ id?: string }> {
  let res: Response;
  try {
    res = await fetch(URL_, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), signal: AbortSignal.timeout(20_000) });
  } catch {
    throw new GalleryError('The gallery can’t be reached. Check your connection and try again.');
  }
  const answer = (await res.json().catch(() => ({}))) as { id?: string; error?: string };
  if (!res.ok) throw new GalleryError(answer.error ?? 'The gallery stumbled. Try again in a moment.');
  return answer;
}

export async function visitGallery(week: number): Promise<Visit> {
  const res = await fetch(`${URL_}?week=${week}`, { signal: AbortSignal.timeout(20_000) });
  if (res.status === 503) return { open: false };
  if (!res.ok || !res.headers.get('content-type')?.includes('json')) throw new GalleryError('The gallery can’t be reached.');
  const { entries } = (await res.json()) as { entries: { id: string; name: unknown; bows: number; work: Packed }[] };
  const { reported } = marks();
  return {
    open: true,
    entries: entries.flatMap((e) => {
      const work = unpackWork(e.work);
      return work && validName(e.name) && !reported.includes(e.id) ? [{ id: e.id, name: e.name, bows: Number(e.bows) || 0, work }] : [];
    }),
  };
}

export async function showTree(work: Workpiece, name: NamePick): Promise<string> {
  const { id } = await send({ action: 'show', week: weekOf(), visitor: visitor(), name, work: packWork(work) });
  return id ?? '';
}

export const withdrawTree = (week: number) => send({ action: 'withdraw', week, visitor: visitor() });

export async function bowTo(week: number, entry: string, on: boolean): Promise<void> {
  await send({ action: on ? 'bow' : 'unbow', week, entry });
  mark('bowed', entry, on);
}

export async function report(week: number, entry: string): Promise<void> {
  await send({ action: 'report', week, entry });
  mark('reported', entry, true);
}

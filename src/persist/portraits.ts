import { tx } from './db';

/** Portrait images live in IndexedDB (too large for localStorage). */
export interface Portrait {
  id: string;
  treeId: string;
  treeName: string;
  caption: string;
  background: string;
  createdAt: number;
  blob: Blob;
}

export const putPortrait = (p: Portrait) => tx('portraits', 'readwrite', (s) => s.put(p)).then(() => undefined);
export const deletePortrait = (id: string) => tx('portraits', 'readwrite', (s) => s.delete(id)).then(() => undefined);
export async function listPortraits(): Promise<Portrait[]> {
  const all = await tx<Portrait[]>('portraits', 'readonly', (s) => s.getAll() as IDBRequest<Portrait[]>);
  return all.sort((a, b) => b.createdAt - a.createdAt);
}

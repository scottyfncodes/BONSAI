import type { Moment } from '../game/film';
import { tx } from './db';

const of = (treeId: string, from = 0) => IDBKeyRange.bound([treeId, from], [treeId, Infinity]);

export const listMoments = (treeId: string) => tx<Moment[]>('moments', 'readonly', (s) => s.getAll(of(treeId)) as IDBRequest<Moment[]>);

export const putMoment = (m: Moment) => tx('moments', 'readwrite', (s) => s.put(m));

export const deleteMoment = (treeId: string, seq: number) => tx('moments', 'readwrite', (s) => s.delete([treeId, seq]));

/** Forget a tree's moments from `seq` on; all of them by default. */
export const deleteMomentsFrom = (treeId: string, seq = 0) => tx('moments', 'readwrite', (s) => s.delete(of(treeId, seq)));

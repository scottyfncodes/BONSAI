import { createHmac, randomBytes } from 'node:crypto';
import { packWork, unpackWork } from '../src/game/exhibit';
import { type NamePick, entryProblem, validName, weekOf } from '../src/game/weekly';

/**
 * The gallery's server. Each entry, bow and report is one small private file:
 * writing the same one twice changes nothing, so there are no counters to
 * race on and nothing to inflate.
 *
 *   salt                       secret that the hashes below are made with
 *   e/{week}/{entry}.json      a tree on show
 *   b/{week}/{entry}/{net}     a bow
 *   r/{week}/{entry}/{net}     a report
 *   n/{week}/{net}/{entry}     which entries came from one connection
 *
 * No names, accounts or addresses are kept. A connection's address is only
 * ever stored as a hash that changes every week.
 */
export interface Files {
  list(prefix: string): Promise<string[]>;
  read(path: string): Promise<string | null>;
  /** With `once`, an existing file is left as it is. */
  write(path: string, body: string, once?: boolean): Promise<void>;
  remove(paths: string[]): Promise<void>;
}

/** Trees sent to one visitor at a time. */
const ON_SHOW = 36;
/** This many different connections reporting a tree take it down until someone has looked at it. */
export const REPORTS_TO_HIDE = 3;
const ENTRIES_PER_NET = 8;
const MAX_BODY = 200_000;
/** Past weeks stay open for reading this long; their files are deleted after 60 days. */
const WEEKS_OPEN = 6;

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers } });
const no = (status: number, error: string) => json(status, { error });

const isVisitor = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{32}$/.test(v);
const isEntry = (v: unknown): v is string => typeof v === 'string' && /^[0-9a-f]{20}$/.test(v);

/** One household: the whole address, or the first half of an IPv6 one. */
function networkOf(request: Request): string {
  const ip = request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '';
  if (!ip.includes(':')) return ip;
  const [head = '', tail = ''] = ip.split('::');
  const left = head.split(':').filter(Boolean);
  const right = tail.split(':').filter(Boolean);
  const full = ip.includes('::') ? [...left, ...new Array<string>(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right] : left;
  return full.slice(0, 4).join(':').toLowerCase();
}

const tally = (paths: string[]) => {
  const counts = new Map<string, number>();
  for (const p of paths) {
    const entry = p.split('/').at(-2)!;
    counts.set(entry, (counts.get(entry) ?? 0) + 1);
  }
  return counts;
};

export function createGallery(files: Files, now: () => number = Date.now) {
  let salt: string | null = null;
  const hash = async (text: string) => {
    if (!salt) {
      salt = await files.read('salt');
      if (!salt) {
        await files.write('salt', randomBytes(32).toString('hex'), true);
        // Another instance may have got there first: use whichever was kept.
        salt = await files.read('salt');
      }
      if (!salt) throw new Error('No salt');
    }
    return createHmac('sha256', salt).update(text).digest('hex').slice(0, 20);
  };

  async function get(request: Request): Promise<Response> {
    const current = weekOf(now());
    const asked = new URL(request.url, 'http://localhost').searchParams.get('week');
    const week = asked === null ? current : Number(asked);
    if (!Number.isInteger(week) || week > current || week < current - WEEKS_OPEN) return no(400, 'That week is not on show.');
    const [entries, bows, reports] = await Promise.all([files.list(`e/${week}/`), files.list(`b/${week}/`), files.list(`r/${week}/`)]);
    const bowed = tally(bows);
    const reported = tally(reports);
    const visible = entries.filter((p) => (reported.get(p.split('/').at(-1)!.replace('.json', '')) ?? 0) < REPORTS_TO_HIDE);
    for (let i = visible.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [visible[i], visible[j]] = [visible[j]!, visible[i]!];
    }
    const shown = await Promise.all(
      visible.slice(0, ON_SHOW).map(async (path) => {
        const body = await files.read(path);
        if (!body) return null;
        const id = path.split('/').at(-1)!.replace('.json', '');
        return { id, ...(JSON.parse(body) as { name: NamePick; work: unknown }), bows: bowed.get(id) ?? 0 };
      }),
    );
    // Everyone shares one answer for a minute: a busy gallery costs no more than a quiet one.
    return json(200, { week, total: visible.length, entries: shown.filter(Boolean) }, { 'cache-control': 'public, max-age=0, s-maxage=60, stale-while-revalidate=300' });
  }

  async function post(request: Request): Promise<Response> {
    if (request.headers.get('sec-fetch-site') === 'cross-site') return no(403, 'Not from here.');
    if (!request.headers.get('content-type')?.startsWith('application/json')) return no(415, 'Send JSON.');
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) return no(413, 'That tree is too large to show.');
    const text = await request.text();
    if (text.length > MAX_BODY) return no(413, 'That tree is too large to show.');
    let body: Record<string, unknown>;
    try {
      body = JSON.parse(text) as Record<string, unknown>;
    } catch {
      return no(400, 'That could not be read.');
    }
    if (typeof body !== 'object' || body === null) return no(400, 'That could not be read.');
    const { action, week, visitor, entry } = body;
    const current = weekOf(now());
    if (typeof week !== 'number' || !Number.isInteger(week) || week > current || week < current - WEEKS_OPEN) return no(400, 'That week is not on show.');
    const net = await hash(`net:${week}:${networkOf(request)}`);

    if (action === 'show' || action === 'withdraw') {
      if (!isVisitor(visitor)) return no(400, 'That could not be read.');
      const id = await hash(`visitor:${week}:${visitor}`);
      if (action === 'withdraw') {
        // Reports stay, so a tree that was taken down can't come back by leaving.
        await files.remove([`e/${week}/${id}.json`]);
        return json(200, { id });
      }
      if (week !== current) return no(409, 'This week has ended. The next tree is already waiting.');
      const work = unpackWork(body.work);
      if (!work || !validName(body.name)) return no(400, 'That tree could not be read.');
      const problem = entryProblem(work.tree, week);
      if (problem) return no(422, problem);
      const mine = `n/${week}/${net}/${id}`;
      const near = await files.list(`n/${week}/${net}/`);
      if (!near.includes(mine) && near.length >= ENTRIES_PER_NET) return no(429, 'Many trees have come from this connection already. Try again next week.');
      await files.write(mine, '');
      await files.write(`e/${week}/${id}.json`, JSON.stringify({ name: body.name, work: packWork(work) }));
      return json(200, { id });
    }

    if (action === 'bow' || action === 'unbow' || action === 'report') {
      if (!isEntry(entry) || !(await files.read(`e/${week}/${entry}.json`))) return no(404, 'That tree is no longer on show.');
      const path = `${action === 'report' ? 'r' : 'b'}/${week}/${entry}/${net}`;
      if (action === 'unbow') await files.remove([path]);
      else await files.write(path, '');
      return json(200, {});
    }
    return no(400, 'That could not be read.');
  }

  return async (request: Request): Promise<Response> => {
    try {
      if (request.method === 'GET') return await get(request);
      if (request.method === 'POST') return await post(request);
      return no(405, 'Not that way.');
    } catch (e) {
      console.error('gallery', e);
      return no(500, 'The gallery stumbled. Try again in a moment.');
    }
  };
}

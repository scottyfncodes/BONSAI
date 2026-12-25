import { del, get, list, put } from '@vercel/blob';
import { type Files, createGallery } from './gallery';

/** Preview deployments keep their own gallery, apart from the real one. */
const ROOT = `${process.env.VERCEL_ENV ?? 'development'}/`;
const KEEP_DAYS = 60;

const blobs: Files = {
  async list(prefix) {
    const out: string[] = [];
    let cursor: string | undefined;
    do {
      const page = await list({ prefix: ROOT + prefix, limit: 1000, cursor });
      out.push(...page.blobs.map((b) => b.pathname.slice(ROOT.length)));
      cursor = page.hasMore ? page.cursor : undefined;
    } while (cursor && out.length < 20_000);
    return out;
  },
  async read(path) {
    const file = await get(ROOT + path, { access: 'private', useCache: false });
    return file?.stream ? new Response(file.stream).text() : null;
  },
  async write(path, body, once = false) {
    try {
      await put(ROOT + path, body || '1', { access: 'private', allowOverwrite: !once, contentType: 'application/json', ...(once ? {} : { ttlDays: KEEP_DAYS }) });
    } catch (e) {
      if (once && (await this.read(path))) return;
      throw e;
    }
  },
  async remove(paths) {
    await del(paths.map((p) => ROOT + p));
  },
};

const gallery = createGallery(blobs);
const closed = () => new Response(JSON.stringify({ error: 'The gallery has not opened yet.', closed: true }), { status: 503, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

/** Until a Blob store is connected to the project the gallery is simply not open. */
const serve = (request: Request) => (process.env.BLOB_STORE_ID || process.env.BLOB_READ_WRITE_TOKEN ? gallery(request) : closed());

export const GET = serve;
export const POST = serve;

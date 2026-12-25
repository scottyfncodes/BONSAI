/**
 * The smallest MP4 that every phone and social app will open: one H.264
 * track, constant frame rate, index first so it starts playing at once.
 */
export interface VideoSample {
  data: Uint8Array;
  key: boolean;
}

export interface VideoTrack {
  width: number;
  height: number;
  fps: number;
  /** The encoder's avcC record. */
  config: Uint8Array;
  samples: VideoSample[];
}

type Part = Uint8Array | number[];

const u16 = (n: number) => [(n >>> 8) & 255, n & 255];
const u32 = (n: number) => [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
const zeros = (n: number) => new Array<number>(n).fill(0);
const ascii = (s: string) => [...s].map((c) => c.charCodeAt(0));

function box(type: string, ...parts: Part[]): Uint8Array {
  const size = 8 + parts.reduce((n, p) => n + p.length, 0);
  const out = new Uint8Array(size);
  out.set([...u32(size), ...ascii(type)]);
  let at = 8;
  for (const p of parts) {
    out.set(p, at);
    at += p.length;
  }
  return out;
}

const MATRIX = [0x10000, 0, 0, 0, 0x10000, 0, 0, 0, 0x40000000].flatMap(u32);
/** Ticks per frame; the track's clock runs at fps × this. */
const TICK = 512;

export function muxMp4(track: VideoTrack): Uint8Array<ArrayBuffer> {
  const { width, height, fps, config, samples } = track;
  const n = samples.length;
  const scale = fps * TICK;
  const duration = u32(n * TICK);
  const keys = samples.flatMap((s, i) => (s.key ? [i + 1] : []));

  const avc1 = box('avc1', zeros(6), u16(1), zeros(16), u16(width), u16(height), u32(0x480000), u32(0x480000), zeros(4), u16(1), zeros(32), u16(24), u16(0xffff), box('avcC', config));
  const head = (chunkOffset: number) => {
    const stbl = box(
      'stbl',
      box('stsd', zeros(4), u32(1), avc1),
      box('stts', zeros(4), u32(1), u32(n), u32(TICK)),
      box('stss', zeros(4), u32(keys.length), keys.flatMap(u32)),
      box('stsc', zeros(4), u32(1), u32(1), u32(n), u32(1)),
      box('stsz', zeros(8), u32(n), samples.flatMap((s) => u32(s.data.length))),
      box('stco', zeros(4), u32(1), u32(chunkOffset)),
    );
    const minf = box('minf', box('vmhd', u32(1), zeros(8)), box('dinf', box('dref', zeros(4), u32(1), box('url ', u32(1)))), stbl);
    const mdia = box('mdia', box('mdhd', zeros(12), u32(scale), duration, u16(0x55c4), zeros(2)), box('hdlr', zeros(8), ascii('vide'), zeros(12), ascii('Bonsai'), [0]), minf);
    const tkhd = box('tkhd', u32(3), zeros(8), u32(1), zeros(4), duration, zeros(16), MATRIX, u32(width * 65536), u32(height * 65536));
    const mvhd = box('mvhd', zeros(12), u32(scale), duration, u32(0x10000), u16(0x100), zeros(10), MATRIX, zeros(24), u32(2));
    return [box('ftyp', ascii('isom'), u32(512), ascii('isomiso2avc1mp41')), box('moov', mvhd, box('trak', tkhd, mdia))];
  };
  const length = (parts: Uint8Array[]) => parts.reduce((s, p) => s + p.length, 0);
  const top = head(length(head(0)) + 8);
  const mdat = samples.reduce((s, x) => s + x.data.length, 8);
  const out = new Uint8Array(length(top) + mdat);
  let at = 0;
  const put = (p: Part) => {
    out.set(p, at);
    at += p.length;
  };
  top.forEach(put);
  put(u32(mdat));
  put(ascii('mdat'));
  for (const s of samples) put(s.data);
  return out;
}

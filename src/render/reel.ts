import { ENDING, type Film, OPENING, filmAt } from '../game/film';
import { SEASON_KANJI, type Season, seasonOf } from '../tree/species';
import { clamp, smoothstep } from '../tree/vec';
import { muxMp4, type VideoSample } from './mp4';
import { type PaintedScenery, SEASON_SCENERY, paintedLayers, parallax } from './scenery';
import { skyAt } from './sky';
import { Stage, drawSeal } from './stage';

export interface FilmTitles {
  name: string;
  species: string;
  /** "5 years · 42 cuts" */
  life: string;
  /** Season and year (or date) for a day of the tree's calendar. */
  when: (day: number) => string;
}

const SERIF = '"Fraunces Variable", "Fraunces", Georgia, serif';
const SANS = '"Inter Variable", "Inter", system-ui, sans-serif';
const KANJI = '"Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif';

/**
 * Draws a life film, one frame after another, onto a single canvas:
 * landscape, tree and titles. Watching it and saving it use this same path,
 * so the saved film is exactly the one on screen.
 */
export class FilmReel {
  readonly canvas = document.createElement('canvas');
  private readonly g: CanvasRenderingContext2D;
  /** Seasons on show, the latest on top and still dissolving in. */
  private skies: { season: Season; alpha: number }[] = [];
  private t = 0;
  private shown = -1;

  private constructor(
    private readonly stage: Stage,
    private readonly film: Film,
    private readonly titles: FilmTitles,
    private readonly scenery: Map<Season, PaintedScenery>,
    private readonly host: HTMLElement,
    readonly width: number,
    readonly height: number,
  ) {
    this.canvas.width = width;
    this.canvas.height = height;
    this.g = this.canvas.getContext('2d')!;
  }

  /** Null when this device can't draw it (no WebGL). */
  static async load(film: Film, titles: FilmTitles, width: number): Promise<FilmReel | null> {
    const height = Math.round((width * 16) / 9 / 2) * 2;
    const host = document.createElement('div');
    host.className = 'film-stage';
    host.style.width = `${width}px`;
    host.style.height = `${height}px`;
    document.body.appendChild(host);
    const stage = Stage.create(host);
    if (!stage) {
      host.remove();
      return null;
    }
    stage.beginFilm({ center: 0.45, fill: 0.5 });
    const seasons = new Set<Season>();
    for (let d = film.first.day; d < film.last.day && seasons.size < 4; d += 30) seasons.add(seasonOf(d));
    seasons.add(seasonOf(film.last.day));
    const painted = new Map<Season, PaintedScenery>();
    await Promise.all([
      ...[...seasons].map(async (s) => painted.set(s, await paintedLayers(SEASON_SCENERY[s], width, height))),
      document.fonts?.load(`600 40px ${SERIF}`),
      document.fonts?.load(`500 20px ${SANS}`),
    ]);
    return new FilmReel(stage, film, titles, painted, host, width, height);
  }

  /** The tallest the camera has to stand back for: the tree at the end of the film. */
  private reach = 0;

  /** Advance by `dt` seconds and draw. `onCut` is told when the shears close. */
  step(dt: number, onCut?: () => void): void {
    const { film, stage, g, width: w, height: h } = this;
    this.t = Math.min(film.seconds, this.t + dt);
    const t = this.t;
    const f = filmAt(film, t);
    if (!this.reach) this.reach = stage.filmDistance(film.last.work);
    // A slow turn that ends on the tree's front.
    const left = 1 - smoothstep(0, 1, clamp(t / (film.seconds - ENDING * 0.5), 0, 1));
    const turn = Math.min(Math.PI * 2, film.seconds * 0.4) * left;
    const index = f.shot ? film.shots.indexOf(f.shot) : this.shown;
    if (f.shot && index !== this.shown) {
      this.shown = index;
      if (f.shot.cut) {
        stage.filmCut(f.shot.from.work, f.shot.cut);
        onCut?.();
      }
    }
    const season = seasonOf(f.tree.day);
    const view = stage.filmFrame(f, { turn, dt, floor: SEASON_SCENERY[season].floor, reach: this.reach });

    this.paintSky(season, f.suns, dt, view.yaw);
    g.drawImage(view.canvas, 0, 0, w, h);
    const shade = g.createLinearGradient(0, h * 0.7, 0, h);
    shade.addColorStop(0, 'rgba(255,252,244,0)');
    shade.addColorStop(1, 'rgba(255,252,244,0.55)');
    g.fillStyle = shade;
    g.fillRect(0, h * 0.7, w, h * 0.3);
    this.paintTitles(f.tree.day, season);
  }

  /** Back to the sapling. */
  rewind(): void {
    this.t = 0;
    this.shown = -1;
    this.skies = [];
    this.stage.rewindFilm();
  }

  get done(): boolean {
    return this.t >= this.film.seconds;
  }

  private paintSky(season: Season, suns: number, dt: number, yaw: number): void {
    const { g, width: w, height: h } = this;
    if (this.skies[this.skies.length - 1]?.season !== season) this.skies.push({ season, alpha: this.skies.length ? 0 : 1 });
    const k = 1 - Math.exp(-dt * 8);
    for (const x of this.skies) x.alpha += (1 - x.alpha) * k;
    // Whatever lies under a sky that has fully arrived is out of sight.
    this.skies = this.skies.filter((_, i) => !this.skies.slice(i + 1).some((above) => above.alpha > 0.985));
    const sky = skyAt(suns);
    const px = w / 390;
    const paint = (s: Season, alpha: number) => {
      const p = this.scenery.get(s);
      if (!p || alpha <= 0.004) return;
      g.globalAlpha = alpha;
      g.drawImage(p.sky, 0, 0);
      if (p.sun) {
        g.globalAlpha = alpha * sky.light;
        p.sun(g, sky.disc[0] / 100, sky.disc[1] / 100);
        g.globalAlpha = alpha;
      }
      const shift = parallax(0.5, yaw) * px - p.margin;
      g.drawImage(p.land, shift, 0);
      g.globalAlpha = 1;
    };
    this.skies.forEach((x, i) => paint(x.season, i ? x.alpha : 1));
    g.fillStyle = `rgba(29,35,56,${((1 - sky.light) * 0.3).toFixed(3)})`;
    g.fillRect(0, 0, w, h);
  }

  private paintTitles(day: number, season: Season): void {
    const { g, width: w, height: h, t, film, titles } = this;
    const u = w / 720;
    const pad = 56 * u;
    const base = h - 104 * u;
    const fade = (from: number, to: number) => smoothstep(0, 1, clamp((t - from) / (to - from), 0, 1));
    const end = film.seconds - ENDING;
    g.textBaseline = 'alphabetic';
    g.textAlign = 'left';
    const text = (s: string, x: number, y: number, font: string, colour: string, alpha: number) => {
      if (alpha <= 0) return;
      g.globalAlpha = alpha;
      g.font = font;
      g.fillStyle = colour;
      g.fillText(s, x, y, w - x - pad);
      g.globalAlpha = 1;
    };
    // The sapling is introduced by name, then the seasons take over.
    const opening = 1 - fade(OPENING - 0.35, OPENING + 0.1);
    const titleFont = `600 ${Math.round(62 * u)}px ${SERIF}`;
    text(titles.name, pad, base - 34 * u, titleFont, '#26211c', opening);
    text(titles.species, pad, base + 8 * u, `500 ${Math.round(25 * u)}px ${SANS}`, '#26211c', opening * 0.72);

    const middle = fade(OPENING, OPENING + 0.35) * (1 - fade(end + 0.1, end + 0.45));
    const [name, ...rest] = titles.when(day).split(' · ');
    text(SEASON_KANJI[season], pad, base, `600 ${Math.round(88 * u)}px ${KANJI}`, '#3c4a57', middle);
    text(name!, pad + 112 * u, base - 36 * u, `600 ${Math.round(42 * u)}px ${SERIF}`, '#26211c', middle);
    text(rest.join(' · '), pad + 112 * u, base + 2 * u, `500 ${Math.round(25 * u)}px ${SANS}`, '#26211c', middle * 0.72);

    const ending = fade(end + 0.45, end + 1);
    text(titles.name, pad, base - 34 * u, titleFont, '#26211c', ending);
    text(titles.life, pad, base + 8 * u, `500 ${Math.round(25 * u)}px ${SANS}`, '#26211c', ending * 0.72);
    if (ending > 0) drawSeal(g, w - pad - 66 * u, base - 58 * u, 66 * u, ending);
  }

  dispose(): void {
    this.stage.dispose();
    this.host.remove();
  }
}

const FPS = 30;
/** Constrained Baseline, level 4: plays everywhere, up to 1080 × 1920. */
const encoding = (width: number, height: number): VideoEncoderConfig => ({
  codec: 'avc1.42E028',
  width,
  height,
  bitrate: Math.round(width * height * FPS * 0.1),
  framerate: FPS,
  avc: { format: 'avc' },
});

export async function canSaveFilm(): Promise<boolean> {
  try {
    return typeof VideoEncoder !== 'undefined' && !!(await VideoEncoder.isConfigSupported(encoding(1080, 1920))).supported;
  } catch {
    return false;
  }
}

/** Play a fresh reel through once, as fast as this device can draw it, into an MP4. */
export async function saveFilm(reel: FilmReel, film: Film, onProgress: (p: number) => void, signal: AbortSignal): Promise<Blob> {
  const samples: VideoSample[] = [];
  let config: Uint8Array | null = null;
  let failure: Error | null = null;
  const encoder = new VideoEncoder({
    output: (chunk, meta) => {
      const d = meta?.decoderConfig?.description;
      if (d && !config) config = ArrayBuffer.isView(d) ? new Uint8Array(d.buffer, d.byteOffset, d.byteLength).slice() : new Uint8Array(d as ArrayBuffer).slice();
      const data = new Uint8Array(chunk.byteLength);
      chunk.copyTo(data);
      samples.push({ data, key: chunk.type === 'key' });
    },
    error: (e) => {
      failure = e;
    },
  });
  const check = () => {
    signal.throwIfAborted();
    if (failure) throw failure;
  };
  try {
    encoder.configure(encoding(reel.width, reel.height));
    const frames = Math.ceil(film.seconds * FPS);
    for (let i = 0; i < frames; i++) {
      check();
      reel.step(i ? 1 / FPS : 0);
      const frame = new VideoFrame(reel.canvas, { timestamp: Math.round((i * 1e6) / FPS), duration: Math.round(1e6 / FPS) });
      encoder.encode(frame, { keyFrame: i % (FPS * 2) === 0 });
      frame.close();
      onProgress((i + 1) / frames);
      // Let the page breathe, and never get far ahead of the encoder.
      do await new Promise((r) => setTimeout(r, 0));
      while (encoder.encodeQueueSize > 4 && !failure);
    }
    await encoder.flush();
    check();
  } finally {
    if (encoder.state !== 'closed') encoder.close();
  }
  if (!config || !samples.length) throw new Error('The encoder returned nothing');
  return new Blob([muxMp4({ width: reel.width, height: reel.height, fps: FPS, config, samples })], { type: 'video/mp4' });
}

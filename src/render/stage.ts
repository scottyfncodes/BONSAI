import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { PotStyle, SurfaceStyle } from '../game/pots';
import { potDims } from '../game/pots';
import { type TreeLayout, bezierPoint, computeLayout, frameAt, layoutBounds, radiusAt } from '../tree/layout';
import type { PrunePreview } from '../tree/ops';
import { growthFrame } from '../tree/lapse';
import { SPECIES, seasonOf } from '../tree/species';
import type { BranchId, TreeState } from '../tree/types';
import { type V3, clamp, lerp, smoothstep } from '../tree/vec';
import { buildBarkGeometry, buildWireGeometry } from './barkMesh';
import { CameraRig, DIST_LIMITS } from './camera';
import { type FoliageCluster, type FoliageMesh, type LeafGround, addSnow, buildFoliage, foliageClusters, foliageColor, highlightFoliage, snowAmount, snowOn, windTime } from './foliage';
import { buildMarks } from './marks';
import { SeasonParticles, petalTexture } from './particles';
import { PORTRAIT_SCENERY, type Scenery, paintScenery } from './scenery';
import { buildPot } from './potMesh';
import { barkTexture, benchTexture, fadeTexture, mapleLeafTexture, radialTexture } from './textures';
import { type Sky, lapseSeconds, skyAt } from './sky';

export interface SceneInput {
  tree: TreeState;
  layout: TreeLayout;
  pot: PotStyle;
  surface: SurfaceStyle;
}

export interface Highlight {
  selected: BranchId | null;
  removal: PrunePreview | null;
  /** Visual tone of the selection shell. */
  tone: 'prune' | 'shape' | 'wire' | 'inspect';
}

export interface PickResult {
  branchId: BranchId;
  t: number;
}

export interface Background {
  id: string;
  name: string;
  scenery: Scenery;
  /** CSS preview for the swatch. */
  css: string;
  ink: string;
  unlock?: string;
}

const bg = (id: string, name: string, unlock?: string): Background => {
  const sc = PORTRAIT_SCENERY[id]!;
  const sun = sc.sun ? `radial-gradient(circle at 64% 30%, ${sc.sun.color} 0 14%, transparent 15%), ` : '';
  return { id, name, unlock, scenery: sc, ink: sc.ink, css: `${sun}linear-gradient(180deg, ${sc.sky[0]} 0%, ${sc.sky[1]} 55%, ${sc.sky[2]} 100%)` };
};

export const BACKGROUNDS: Background[] = [
  bg('paper', 'Rice paper'),
  bg('mist', 'Morning mist'),
  bg('dusk', 'Late light'),
  bg('ink', 'Ink night', 'bg:ink'),
  bg('moss', 'Moss garden', 'bg:moss'),
];

const VERMILION = new THREE.Color('#d2492f');
const GOLD = new THREE.Color('#f0cf6e');
const AUTUMN_SKY = new THREE.Color('#ffe9d0');
const AUTUMN_SUN = new THREE.Color('#ffdcb5');
const WINTER_SKY = new THREE.Color('#eef2f7');
const WINTER_SUN = new THREE.Color('#f2f5ff');
const WIRE_COPPER = new THREE.Color('#b0663a');

/** Linear in the middle, with the first and last `edge` of the time eased. */
const easeEnds = (t: number, edge: number): number => {
  const v = 1 / (1 - edge);
  if (t < edge) return (v * t * t) / (2 * edge);
  if (t > 1 - edge) return 1 - (v * (1 - t) ** 2) / (2 * edge);
  return v * (t - edge / 2);
};

/** Time passing on the bench: the tree between two states, played like a film. */
interface Lapse {
  before: TreeState;
  after: SceneInput;
  t: number;
  seconds: number;
  /** Suns that cross the sky while it plays. */
  suns: number;
  frame: TreeState;
  layout: TreeLayout;
  /** Seconds since the tree was last rebuilt, and how long that took. */
  sinceBuild: number;
  buildMs: number;
}

export class Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene = new THREE.Scene();
  readonly rig: CameraRig;
  readonly container: HTMLElement;
  private treeGroup = new THREE.Group();
  private overlayGroup = new THREE.Group();
  private potGroup = new THREE.Group();
  private fxGroup = new THREE.Group();
  private barkMat: THREE.MeshStandardMaterial;
  private wireMat = new THREE.MeshStandardMaterial({ color: WIRE_COPPER, metalness: 0.65, roughness: 0.35 });
  private overlayMat = new THREE.MeshBasicMaterial({ color: VERMILION, transparent: true, opacity: 0.5, depthWrite: false, toneMapped: false });
  private ringMat = new THREE.MeshBasicMaterial({ color: VERMILION });
  private xrayMat = new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.32, depthTest: false, depthWrite: false, toneMapped: false });
  private foliage: FoliageMesh | null = null;
  private clusters: FoliageCluster[] = [];
  private input: SceneInput | null = null;
  private highlight: Highlight = { selected: null, removal: null, tone: 'inspect' };
  private disposeTree: (() => void)[] = [];
  private disposePot: (() => void) | null = null;
  private potKey = '';
  private dirty = true;
  private raf = 0;
  private last = performance.now();
  private frameListeners = new Set<() => void>();
  private effects: { update(dt: number): boolean }[] = [];
  private slowFrames = 0;
  private dpr: number;
  private hemi: THREE.HemisphereLight;
  private sun: THREE.DirectionalLight;
  private ground: THREE.Mesh;
  private contact: THREE.Mesh;
  private floorMat: THREE.MeshStandardMaterial;
  reducedMotion = false;
  cutRing: THREE.Mesh | null = null;
  private silhouette = false;
  /** Gentle wind and seasonal particles; rendered at a capped frame rate. */
  private ambient = false;
  private particles: SeasonParticles | null = null;
  private ambientAccum = 0;
  private silhouetteMats = new Map<string, THREE.Material>();
  private originalMats = new WeakMap<THREE.Mesh, THREE.Material | THREE.Material[]>();

  static create(container: HTMLElement): Stage | null {
    try {
      const probe = document.createElement('canvas');
      const gl = probe.getContext('webgl2') ?? probe.getContext('webgl');
      if (!gl) return null;
      // Release the probe immediately: Safari caps the number of live contexts.
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      return new Stage(container);
    } catch {
      return null;
    }
  }

  private constructor(container: HTMLElement) {
    this.container = container;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: false, powerPreference: 'high-performance' });
    this.dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.renderer.setPixelRatio(this.dpr);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.02;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    // Shadows depend on geometry and the light, not the camera: only redraw
    // the shadow map when the tree or pot changes (not every orbit/wind frame).
    this.renderer.shadowMap.autoUpdate = false;
    this.renderer.shadowMap.needsUpdate = true;
    this.renderer.setClearColor(0x000000, 0);
    const canvas = this.renderer.domElement;
    canvas.style.display = 'block';
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.touchAction = 'none';
    canvas.setAttribute('aria-hidden', 'true');
    container.appendChild(canvas);

    this.rig = new CameraRig(1);
    this.barkMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.93, metalness: 0 });
    addSnow(this.barkMat);

    this.hemi = new THREE.HemisphereLight('#fff6e6', '#5e4c3c', 1.0);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff1dc', 2.3);
    this.sun.position.set(3.5, 7, 4.5);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(1024, 1024);
    const sc = this.sun.shadow.camera;
    sc.left = -3.5;
    sc.right = 3.5;
    sc.top = 4.5;
    sc.bottom = -2;
    sc.near = 1;
    sc.far = 20;
    this.sun.shadow.bias = -0.0008;
    this.sun.shadow.normalBias = 0.02;
    this.sun.shadow.radius = 5;
    this.scene.add(this.sun);
    const fill = new THREE.DirectionalLight('#dfe8ff', 0.55);
    fill.position.set(-5, 3, -2);
    this.scene.add(fill);
    // Soft studio reflections for glazes, polished wood and the shine on leaves.
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    const env = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
    pmrem.dispose();
    this.scene.environment = env;
    this.scene.environmentIntensity = 0.16;
    this.disposers.push(() => env.dispose());
    const rim = new THREE.DirectionalLight('#ffe4c4', 1.1);
    rim.position.set(-1, 4, -6);
    this.scene.add(rim);

    // The bench: soft boards that fade into the painted backdrop and catch shadows.
    this.floorMat = new THREE.MeshStandardMaterial({
      color: '#e6dccb',
      map: benchTexture(),
      alphaMap: fadeTexture(),
      transparent: true,
      depthWrite: false,
      roughness: 0.95,
    });
    this.ground = new THREE.Mesh(new THREE.PlaneGeometry(9, 9), this.floorMat);
    this.ground.rotation.x = -Math.PI / 2;
    this.ground.receiveShadow = true;
    this.scene.add(this.ground);
    this.contact = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({ map: radialTexture(), transparent: true, depthWrite: false }),
    );
    this.contact.rotation.x = -Math.PI / 2;
    this.scene.add(this.contact);

    this.scene.add(this.treeGroup, this.overlayGroup, this.potGroup, this.fxGroup);
    this.resize();
    const ro = new ResizeObserver(() => this.resize());
    ro.observe(container);
    this.disposers.push(() => ro.disconnect());
    canvas.addEventListener('webglcontextlost', this.onContextLost, false);
    canvas.addEventListener('webglcontextrestored', this.onContextRestored, false);
    this.loop();
  }

  private disposers: (() => void)[] = [];
  onContextChange: ((lost: boolean) => void) | null = null;

  private onContextLost = (e: Event) => {
    e.preventDefault();
    cancelAnimationFrame(this.raf);
    this.onContextChange?.(true);
  };

  private onContextRestored = () => {
    this.renderer.shadowMap.needsUpdate = true;
    this.potKey = '';
    if (this.input) this.setScene(this.input, true);
    this.onContextChange?.(false);
    this.loop();
  };

  /** Framing used in landscape on short screens (tools sit on the right). */
  landscapeFraming: { center: number; fill: number; x: number } | null = null;
  private baseFraming: { center: number; fill: number; x?: number } | null = null;
  private wasLandscape = false;

  /**
   * The part of the view the interface leaves open, in CSS pixels from the
   * top of the container. When set (the Studio), the tree is framed
   * inside it instead of at a fixed place, so no panel covers the tree.
   */
  private openWindow: { top: number; bottom: number } | null = null;

  setOpenWindow(top: number, bottom: number): void {
    const prev = this.openWindow;
    if (prev && Math.abs(prev.top - top) < 4 && Math.abs(prev.bottom - bottom) < 4) return;
    this.openWindow = { top, bottom };
    this.resize();
    // The first window arrives with the first frame: no visible glide.
    this.rehome(!prev);
  }

  private windowFraming(h: number): { center: number; fill: number } | null {
    const o = this.openWindow;
    if (!o) return null;
    const top = clamp(o.top, 0, h);
    const open = clamp(o.bottom, top, h) - top;
    if (open < 60) return null;
    return { center: (top + open * 0.5) / h, fill: Math.max(0.16, (open * 0.92) / h) };
  }

  resize(): void {
    const w = Math.max(1, this.container.clientWidth);
    const h = Math.max(1, this.container.clientHeight);
    this.renderer.setSize(w, h, false);
    const cam = this.rig.camera;
    cam.aspect = w / h;
    // Narrow portrait screens need a little more distance to fit the tree.
    cam.fov = w / h < 0.7 ? 34 : 30;
    this.baseFraming ??= this.rig.framing;
    const landscape = !!this.landscapeFraming && w / h > 1.3 && h < 520;
    const open = this.windowFraming(h);
    // In landscape the tools sit beside the tree: keep the sideways shift, fit the height that is free.
    this.rig.framing = landscape ? { ...this.landscapeFraming!, ...open } : (open ?? this.baseFraming);
    // Shift the projection centre sideways so the tree sits in the open area.
    const x = this.rig.framing.x ?? 0.5;
    if (Math.abs(x - 0.5) > 1e-3) cam.setViewOffset(w, h, (0.5 - x) * w, 0, w, h);
    else cam.clearViewOffset();
    cam.updateProjectionMatrix();
    if (landscape !== this.wasLandscape && this.input) this.frameTree(false);
    else if (this.openWindow) this.rehome(false);
    this.wasLandscape = landscape;
    this.invalidate();
  }

  invalidate(): void {
    this.dirty = true;
  }

  onFrame(cb: () => void): () => void {
    this.frameListeners.add(cb);
    return () => {
      this.frameListeners.delete(cb);
    };
  }

  /** Not on screen (another tab, or covered by Portrait mode): render nothing. */
  paused = false;

  setPaused(p: boolean): void {
    if (this.paused === p) return;
    this.paused = p;
    if (p) this.finishLapse();
    else {
      this.last = performance.now();
      // Snow is shared by every stage: another one may have left it at a different season.
      if (this.input) this.applySeason();
      this.invalidate();
    }
  }

  private loop = () => {
    this.raf = requestAnimationFrame(this.loop);
    if (document.hidden || this.paused) return;
    const now = performance.now();
    const dt = Math.min(0.1, (now - this.last) / 1000);
    this.last = now;
    if (this.pendingTree) {
      this.pendingTree = false;
      this.rebuildTree();
      this.applyHighlight();
      if (this.silhouette) this.applySilhouette();
      this.dirty = true;
    }
    if (this.lapse) this.stepLapse(dt);
    let moving = this.rig.update(dt, this.reducedMotion);
    if (this.ambient && !this.reducedMotion) {
      windTime.value += dt;
      this.particles?.update(dt);
      // ~30 fps is plenty for drifting leaves and keeps the battery happy.
      this.ambientAccum += dt;
      if (this.ambientAccum >= 1 / 30) {
        this.ambientAccum = 0;
        this.dirty = true;
      }
    }
    if (this.effects.length) {
      this.effects = this.effects.filter((e) => e.update(dt));
      moving = true;
    }
    if (moving || this.dirty || this.lapse) {
      this.renderer.render(this.scene, this.rig.camera);
      this.dirty = false;
      for (const cb of this.frameListeners) cb();
      this.adaptQuality(dt);
    }
  };

  /** Drop resolution on devices that can't keep up. */
  private adaptQuality(dt: number): void {
    if (dt > 0.034) this.slowFrames++;
    else this.slowFrames = Math.max(0, this.slowFrames - 1);
    if (this.slowFrames > 40 && this.dpr > 1) {
      this.dpr = Math.max(1, this.dpr - 0.25);
      this.renderer.setPixelRatio(this.dpr);
      this.resize();
      this.slowFrames = 0;
    }
  }

  // ---------------------------------------------------------------- scene

  /** Use coarser bark while a branch is being dragged (rebuilds every frame). */
  interactiveQuality = false;
  private pendingTree = false;

  setScene(input: SceneInput, force = false): void {
    const prev = this.input;
    // Anything but the grown tree arriving ends the time-lapse: an undo, a cut, another tree.
    if (this.lapse && input.tree !== this.lapse.after.tree) this.finishLapse();
    this.input = input;
    if (this.armed && prev && prev.tree !== input.tree) this.beginLapse(this.armed, input);
    if (this.lapse) this.lapse.after = input;
    else if (force || !prev) this.rebuildTree();
    else if (prev.tree !== input.tree) {
      // Coalesce: many pointer moves per frame collapse into one rebuild.
      this.pendingTree = true;
    }
    this.syncPot(force);
    this.syncParticles();
    this.applyHighlight();
    if (this.silhouette) this.applySilhouette();
    this.invalidate();
  }

  private syncPot(force = false): void {
    const input = this.input!;
    const potKey = JSON.stringify([input.pot, input.surface, input.tree.seed, seasonOf(this.shownDay) === 'winter']);
    if (!force && potKey === this.potKey) return;
    this.potKey = potKey;
    this.rebuildPot();
  }

  private computeHome(): void {
    if (!this.input) return;
    const layout = this.lapse?.layout ?? this.input.layout;
    const b = layoutBounds(layout);
    // The camera turns about the trunk: a lopsided crown needs room on its longer side.
    const [rx, rz] = [Math.cos(this.rig.home.yaw), -Math.sin(this.rig.home.yaw)];
    let side = 0;
    let reach = 0;
    for (const { end } of layout.values()) {
      side = Math.max(side, Math.abs(end[0] * rx + end[2] * rz));
      reach = Math.max(reach, Math.hypot(end[0], end[2]));
    }
    const width = Math.max(side * 2, reach * 1.6);
    const pot = potDims(this.input.pot);
    // Foliage stands a little proud of the wood that carries it.
    this.rig.setHome(Math.max(b.max[1] + 0.14, 1.5), Math.max(width + 0.16, pot.width), pot.height + 0.15, this.rig.camera.aspect);
  }

  // ---------------------------------------------------------------- time-lapse

  private lapse: Lapse | null = null;
  private armed: { before: TreeState; days: number } | null = null;
  private settledWaiters: (() => void)[] = [];
  /** Called as the calendar turns while time passes; null once it is still again. */
  onLapse: ((day: number | null) => void) | null = null;

  /** The day on show: the tree's own, or wherever the time-lapse has reached. */
  get shownDay(): number {
    return this.lapse?.frame.day ?? this.input?.tree.day ?? 0;
  }

  get lapsing(): boolean {
    return !!this.lapse || !!this.armed;
  }

  /** The next tree handed to setScene has grown out of `before`: show how. */
  playGrowth(before: TreeState, days: number): void {
    this.finishLapse();
    if (this.reducedMotion || this.paused || document.hidden || days <= 0) return;
    this.armed = { before, days };
    this.onLapse?.(before.day);
  }

  /** Resolves when no time-lapse is playing. */
  settled(): Promise<void> {
    if (!this.lapsing) return Promise.resolve();
    return new Promise((resolve) => this.settledWaiters.push(resolve));
  }

  private beginLapse(from: { before: TreeState; days: number }, after: SceneInput): void {
    this.armed = null;
    const seconds = lapseSeconds(from.days);
    this.lapse = {
      before: from.before,
      after,
      t: 0,
      seconds,
      suns: Math.max(1, Math.round(seconds / 1.7)),
      frame: from.before,
      layout: computeLayout(from.before),
      sinceBuild: 1,
      buildMs: 0,
    };
  }

  private stepLapse(dt: number): void {
    const l = this.lapse!;
    l.t += dt / l.seconds;
    if (l.t >= 1) {
      this.finishLapse();
      return;
    }
    // Ease in and out so the days gather pace and then settle.
    const u = clamp(easeEnds(l.t, 0.14), 0, 1);
    this.applySky(skyAt(u * l.suns));
    this.floorMat.color.lerp(this.floorColor, 1 - Math.exp(-dt * 3));
    l.sinceBuild += dt;
    // Rebuild as often as this device can afford, never more than 30 times a second.
    if (l.sinceBuild < Math.max(1 / 30, (l.buildMs * 1.6) / 1000)) return;
    const t0 = performance.now();
    l.sinceBuild = 0;
    l.frame = growthFrame(l.before, l.after.tree, lerp(l.before.day, l.after.tree.day, u));
    l.layout = computeLayout(l.frame);
    this.rebuildTree();
    this.syncPot();
    this.syncParticles();
    if (this.silhouette) this.applySilhouette();
    this.rehome(false);
    l.buildMs = performance.now() - t0;
    this.onLapse?.(l.frame.day);
  }

  /** End the time-lapse on its last frame (it finished, was skipped, or something changed). */
  finishLapse(): void {
    if (!this.lapsing) return;
    this.armed = null;
    if (this.lapse) {
      this.lapse = null;
      this.applySky(null);
      this.floorMat.color.copy(this.floorColor);
      this.rebuildTree();
      this.syncPot();
      this.syncParticles();
      this.applyHighlight();
      if (this.silhouette) this.applySilhouette();
      this.rehome(false);
    }
    this.onLapse?.(null);
    for (const done of this.settledWaiters.splice(0)) done();
  }

  /** Move the sun, and let the painted sky follow it through CSS variables. */
  private applySky(sky: Sky | null): void {
    const style = this.container.style;
    if (!sky) {
      this.sun.position.set(3.5, 7, 4.5);
      this.sun.intensity = 2.3;
      this.hemi.intensity = 1;
      for (const v of ['--sun-x', '--sun-y', '--sun-o', '--night']) style.removeProperty(v);
    } else {
      this.sun.position.set(...sky.sun);
      this.sun.intensity = 2.3 * sky.light;
      this.hemi.intensity = 0.62 + 0.38 * sky.light;
      style.setProperty('--sun-x', `${sky.disc[0].toFixed(1)}vw`);
      style.setProperty('--sun-y', `${sky.disc[1].toFixed(1)}vh`);
      style.setProperty('--sun-o', sky.light.toFixed(2));
      style.setProperty('--night', ((1 - sky.light) * 0.3).toFixed(3));
    }
    this.renderer.shadowMap.needsUpdate = true;
    this.dirty = true;
  }

  private leafGround(): LeafGround {
    const d = potDims(this.input!.pot);
    return { bench: this.ground.position.y, soil: 0.075, rx: d.width / 2 - 0.1, rz: d.depthZ / 2 - 0.1 };
  }

  /**
   * The open window changed (another panel, a resize): move the resting pose
   * with it, and carry the player's own turn, zoom and pan along unchanged.
   */
  private rehome(immediate: boolean): void {
    if (!this.input) return;
    const before = this.rig.home;
    this.computeHome();
    const after = this.rig.home;
    const g = this.rig.goal;
    g.distance = clamp((g.distance * after.distance) / before.distance, DIST_LIMITS[0], this.rig.maxDistance);
    g.target = [g.target[0], g.target[1] + after.target[1] - before.target[1], g.target[2]];
    if (immediate) {
      this.rig.pose = { ...g, target: [...g.target] };
      this.rig.apply();
    }
    this.invalidate();
  }

  /** Frame the camera to the current tree (used when opening a tree). */
  frameTree(immediate = false): void {
    if (!this.input) return;
    this.computeHome();
    this.rig.reset();
    if (immediate) {
      this.rig.pose = { ...this.rig.goal, target: [...this.rig.goal.target] };
      this.rig.apply();
    }
    this.invalidate();
  }

  // ---------------------------------------------------------------- life film

  /** Hand this stage over to a FilmReel: nothing is drawn until it asks. */
  beginFilm(framing: { center: number; fill: number }): void {
    this.paused = true;
    this.dpr = 1;
    this.renderer.setPixelRatio(1);
    this.rig.framing = framing;
    this.baseFraming = framing;
    this.resize();
  }

  rewindFilm(): void {
    this.lapse = null;
    // Let anything still falling finish at once.
    this.effects = this.effects.filter((e) => e.update(10));
  }

  /** How far the camera stands from this tree at rest. */
  filmDistance(work: { tree: TreeState; pot: PotStyle; surface: SurfaceStyle }): number {
    this.input = { ...work, layout: computeLayout(work.tree) };
    this.computeHome();
    return this.rig.home.distance;
  }

  filmCut(work: { tree: TreeState; pot: PotStyle; surface: SurfaceStyle }, cut: PrunePreview): void {
    this.playCut({ ...work, layout: computeLayout(work.tree) }, cut);
  }

  /** Draw one frame of a life film, `dt` seconds after the last. */
  filmFrame(
    f: { tree: TreeState; grown: TreeState; pot: PotStyle; surface: SurfaceStyle; suns: number },
    look: { turn: number; dt: number; floor: string; reach: number },
  ): { canvas: HTMLCanvasElement; yaw: number } {
    const { dt } = look;
    const first = !this.lapse;
    const layout = this.lapse?.frame === f.tree ? this.lapse.layout : computeLayout(f.tree);
    const changed = this.lapse?.frame !== f.tree;
    this.input = { tree: f.grown, layout, pot: f.pot, surface: f.surface };
    this.lapse = { before: f.tree, after: this.input, t: 0, seconds: 1, suns: 0, frame: f.tree, layout, sinceBuild: 0, buildMs: 0 };
    this.applySky(skyAt(f.suns));
    this.floorColor.set(look.floor).multiplyScalar(0.97);
    this.floorMat.color.lerp(this.floorColor, first ? 1 : 1 - Math.exp(-dt * 6));
    this.syncPot();
    if (changed) this.rebuildTree();
    this.ambient = true;
    this.syncParticles();
    windTime.value += dt;
    this.particles?.update(dt);
    this.effects = this.effects.filter((e) => e.update(dt));
    // Stand back far enough for what the tree will become, so its growth is seen as growth.
    this.computeHome();
    const { home, pose } = this.rig;
    const distance = lerp(home.distance, look.reach, 0.55);
    const k = first ? 1 : 1 - Math.exp(-dt * 2.4);
    pose.yaw = home.yaw - look.turn;
    pose.pitch = home.pitch;
    pose.distance += (distance - pose.distance) * k;
    pose.target = [0, pose.target[1] + (home.target[1] - pose.target[1]) * k, 0];
    this.rig.apply();
    this.renderer.render(this.scene, this.rig.camera);
    return { canvas: this.renderer.domElement, yaw: pose.yaw };
  }

  private rebuildTree(): void {
    // Time-lapse frames redraw foliage into the same buffers instead of reallocating them.
    const reuse = this.lapse && this.lapseFoliage ? this.foliage : null;
    if (!reuse) this.foliage?.dispose();
    for (const d of this.disposeTree) d();
    this.disposeTree = [];
    this.treeGroup.clear();
    const input = this.input!;
    const tree = this.lapse?.frame ?? input.tree;
    const layout = this.lapse?.layout ?? input.layout;
    const sp = SPECIES[tree.species];
    const tex = barkTexture(sp);
    if (this.barkMat.map !== tex) {
      this.barkMat.map = tex;
      this.barkMat.bumpMap = tex;
      this.barkMat.bumpScale = sp.bark.furrow * 2.2;
      this.barkMat.color.set('#ffffff').multiplyScalar(1.3);
      this.barkMat.needsUpdate = true;
    }

    this.renderer.shadowMap.needsUpdate = true;
    const coarse = this.interactiveQuality || (this.lapse?.buildMs ?? 0) > 18;
    const barkGeo = buildBarkGeometry(tree, layout, sp, { quality: coarse ? 'low' : 'high' });
    const bark = new THREE.Mesh(barkGeo, this.barkMat);
    bark.castShadow = true;
    bark.receiveShadow = true;
    this.treeGroup.add(bark);
    this.disposeTree.push(() => barkGeo.dispose());

    this.clusters = foliageClusters(tree, layout, sp, this.lapse?.after.tree);
    this.lapseFoliage = !!this.lapse;
    this.foliage = buildFoliage(tree, this.clusters, sp, layout, { reuse, ground: this.leafGround(), falling: this.lapseFoliage });
    this.treeGroup.add(this.foliage.object);

    const wired = Object.values(tree.branches).filter((b) => b.wire).map((b) => b.id);
    const wireGeo = buildWireGeometry(tree, layout, wired);
    if (wireGeo) {
      const w = new THREE.Mesh(wireGeo, this.wireMat);
      w.castShadow = true;
      this.treeGroup.add(w);
      this.disposeTree.push(() => wireGeo.dispose());
    }
    const marks = buildMarks(tree, layout, sp);
    this.treeGroup.add(marks.group);
    this.disposeTree.push(() => marks.dispose());
    this.applySeason();
  }

  /** The current foliage mesh belongs to a running time-lapse and can be redrawn in place. */
  private lapseFoliage = false;

  /** The season tints the light, and in winter snow settles. Continuous, so a time-lapse never jumps. */
  private applySeason(): void {
    const day = this.shownDay;
    snowAmount.value = snowOn(day);
    const year = (((day % 360) + 360) % 360) / 90;
    // How deep into autumn / winter we are: 1 mid-season, 0 a full season away.
    const near = (centre: number) => smoothstep(0, 1, 1 - Math.min(Math.abs(year - centre), 4 - Math.abs(year - centre)) / 1.1);
    const autumn = near(2.5);
    const winter = near(3.5);
    this.hemi.color.set('#fff6e6').lerp(AUTUMN_SKY, autumn).lerp(WINTER_SKY, winter);
    this.sun.color.set('#fff1dc').lerp(AUTUMN_SUN, autumn).lerp(WINTER_SUN, winter);
  }

  private rebuildPot(): void {
    this.disposePot?.();
    this.potGroup.clear();
    const input = this.input!;
    this.renderer.shadowMap.needsUpdate = true;
    const p = buildPot(input.pot, input.surface, input.tree.seed, seasonOf(this.shownDay) === 'winter');
    this.potGroup.add(p.group);
    this.disposePot = p.dispose;
    const d = potDims(input.pot);
    const groundY = p.groundY;
    this.ground.position.y = groundY;
    this.contact.position.y = groundY + 0.002;
    this.contact.scale.set(d.width * 1.9, d.depthZ * 2.1, 1);
  }

  /** Ink-cutout view: judge the outline without colour or light. */
  setSilhouette(on: boolean, ink = '#26221e'): void {
    this.silhouette = on;
    this.applySilhouette(ink);
    this.ground.visible = !on;
    this.contact.visible = !on;
    this.syncParticles();
    this.invalidate();
  }

  private applySilhouette(ink = '#26221e'): void {
    const groups = [this.treeGroup, this.potGroup];
    for (const g of groups) {
      g.traverse((o) => {
        const mesh = o as THREE.Mesh;
        if (!mesh.isMesh) return;
        if (this.silhouette) {
          if (!this.originalMats.has(mesh)) this.originalMats.set(mesh, mesh.material);
          const orig = this.originalMats.get(mesh) as THREE.MeshStandardMaterial;
          // Keyed by what matters for the cut-out, so rebuilt materials reuse entries.
          const key = `${orig.map?.uuid ?? 'plain'}:${orig.alphaTest}:${orig.side}:${ink}`;
          let m = this.silhouetteMats.get(key);
          if (!m) {
            m = new THREE.MeshBasicMaterial({
              color: ink,
              map: orig.map ?? null,
              alphaTest: orig.alphaTest,
              side: orig.side,
            });
            this.silhouetteMats.set(key, m);
          }
          mesh.material = m;
        } else if (this.originalMats.has(mesh)) {
          mesh.material = this.originalMats.get(mesh)!;
        }
      });
    }
  }

  /** Turn living motion (wind, seasonal particles) on or off. */
  setAmbient(on: boolean): void {
    this.ambient = on && !this.reducedMotion;
    this.syncParticles();
    this.invalidate();
  }

  private syncParticles(): void {
    const season = this.input ? seasonOf(this.shownDay) : null;
    const want = this.ambient && !this.silhouette && season ? season : null;
    if (this.particles && (!want || this.particles.season !== want || Math.abs(this.ground.position.y - this.particlesFloor) > 1e-3)) {
      this.fxGroup.remove(this.particles.mesh);
      this.particles.dispose();
      this.particles = null;
    }
    if (want && !this.particles) {
      this.particles = new SeasonParticles(want, this.ground.position.y);
      this.particlesFloor = this.ground.position.y;
      this.fxGroup.add(this.particles.mesh);
    }
  }

  private particlesFloor = 0;

  /** Tint the bench to sit naturally in the current scenery. */
  setFloorColor(color: string): void {
    this.floorColor.set(color).multiplyScalar(0.97);
    // While time passes the bench drifts to its new season with the backdrop.
    if (!this.lapse) this.floorMat.color.copy(this.floorColor);
    this.invalidate();
  }

  private floorColor = new THREE.Color('#e6dccb');

  setTurntable(on: boolean): void {
    this.rig.autoOrbit = on && !this.reducedMotion ? 0.32 : 0;
    this.invalidate();
  }

  setHighlight(h: Highlight): void {
    this.highlight = h;
    if (h.selected) this.finishLapse();
    this.applyHighlight();
    this.invalidate();
  }

  private overlayDispose: (() => void)[] = [];

  private applyHighlight(): void {
    for (const d of this.overlayDispose) d();
    this.overlayDispose = [];
    this.overlayGroup.clear();
    this.cutRing = null;
    const input = this.input;
    if (!input || this.lapse) return;
    const { selected, removal, tone } = this.highlight;
    const sp = SPECIES[input.tree.species];
    const ids = new Set<BranchId>();
    const range = new Map<BranchId, [number, number]>();
    if (removal) {
      for (const id of removal.removed) ids.add(id);
      if (removal.shortened) {
        ids.add(removal.shortened.id);
        range.set(removal.shortened.id, [removal.shortened.t, 1]);
      }
    } else if (selected) {
      ids.add(selected);
    }
    if (this.foliage) {
      if (removal) highlightFoliage(this.foliage, new Set(removal.removed), VERMILION, 0.6);
      else highlightFoliage(this.foliage, selected ? new Set([selected]) : null, GOLD, 0.55);
    }
    if (!ids.size) return;
    const geo = buildBarkGeometry(input.tree, input.layout, sp, {
      include: (id) => ids.has(id),
      range,
      // Thin twigs need a proportionally fatter shell to be seen at all.
      inflate: removal ? [1.12, 0.007] : [1.25, 0.012],
      quality: 'low',
      plain: true,
    });
    this.overlayMat.color.copy(removal ? VERMILION : tone === 'wire' ? WIRE_COPPER : GOLD);
    this.overlayMat.opacity = removal ? 0.55 : 0.72;
    const mesh = new THREE.Mesh(geo, this.overlayMat);
    mesh.renderOrder = 2;
    this.overlayGroup.add(mesh);
    // A faint x-ray pass keeps the selection readable inside dense foliage.
    this.xrayMat.color.copy(this.overlayMat.color);
    const xray = new THREE.Mesh(geo, this.xrayMat);
    xray.renderOrder = 4;
    this.overlayGroup.add(xray);
    this.overlayDispose.push(() => geo.dispose());

    // A ring marks exactly where the blade will close.
    const cutId = removal?.shortened?.id ?? (removal && selected ? selected : null);
    if (cutId && input.layout.has(cutId)) {
      const l = input.layout.get(cutId)!;
      const t = removal?.shortened?.t ?? 0.02;
      const r = radiusAt(l, t);
      const ringGeo = new THREE.TorusGeometry(r * 1.35 + 0.008, Math.max(0.004, r * 0.16), 8, 28);
      const ring = new THREE.Mesh(ringGeo, this.ringMat);
      const f = frameAt(l, t);
      ring.position.set(...bezierPoint(l, t));
      ring.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, 1), new THREE.Vector3(...f.t));
      ring.renderOrder = 3;
      this.overlayGroup.add(ring);
      this.cutRing = ring;
      this.overlayDispose.push(() => ringGeo.dispose());
    }
  }

  // ---------------------------------------------------------------- effects

  /** The cut piece drops away and fades – the satisfying part of a snip. */
  playCut(before: SceneInput, preview: PrunePreview): void {
    if (this.reducedMotion) return;
    const sp = SPECIES[before.tree.species];
    const ids = new Set(preview.removed);
    const range = new Map<BranchId, [number, number]>();
    if (preview.shortened) {
      ids.add(preview.shortened.id);
      range.set(preview.shortened.id, [preview.shortened.t, 1]);
    }
    if (!ids.size) return;
    const geo = buildBarkGeometry(before.tree, before.layout, sp, { include: (id) => ids.has(id), range, quality: 'low' });
    const mat = this.barkMat.clone();
    mat.transparent = true;
    const group = new THREE.Group();
    group.add(new THREE.Mesh(geo, mat));
    const clusters = foliageClusters(before.tree, before.layout, sp).filter((c) => preview.removed.includes(c.branchId));
    let fol: FoliageMesh | null = null;
    if (clusters.length) {
      fol = buildFoliage(before.tree, clusters, sp, before.layout);
      group.add(fol.object);
    }
    // Pivot around the cut point.
    const cutId = preview.shortened?.id ?? preview.removed[0]!;
    const l = before.layout.get(cutId);
    const pivot = l ? bezierPoint(l, preview.shortened?.t ?? 0) : ([0, 1, 0] as V3);
    const holder = new THREE.Group();
    holder.position.set(...pivot);
    group.position.set(-pivot[0], -pivot[1], -pivot[2]);
    holder.add(group);
    this.fxGroup.add(holder);
    if (preview.foliageFraction > 0.003 && clusters.length) this.snipBurst(pivot, sp);
    const out = new THREE.Vector3(pivot[0], 0, pivot[2]).normalize().multiplyScalar(0.6);
    const vel = new THREE.Vector3(out.x, 0.6, out.z);
    const spinAxis = new THREE.Vector3(-out.z, 0, out.x).normalize();
    let age = 0;
    const floorY = this.ground.position.y + 0.1;
    const foliageMats = fol ? fol.meshes.map((m) => m.material as THREE.Material) : [];
    this.effects.push({
      update: (dt) => {
        age += dt;
        vel.y -= 6.5 * dt;
        holder.position.addScaledVector(vel, dt);
        if (holder.position.y < floorY) {
          holder.position.y = floorY;
          vel.multiplyScalar(0.3);
        }
        holder.rotateOnWorldAxis(spinAxis, dt * 2.2);
        const fade = Math.max(0, 1 - Math.max(0, age - 0.35) / 0.55);
        mat.opacity = fade;
        holder.scale.setScalar(0.9 + 0.1 * fade);
        if (age > 0.9) {
          this.fxGroup.remove(holder);
          geo.dispose();
          mat.dispose();
          fol?.dispose();
          void foliageMats;
          return false;
        }
        return true;
      },
    });
    this.invalidate();
  }

  /** A few leaves or needles knocked loose by the blades, fluttering down. */
  private snipBurst(at: V3, sp: (typeof SPECIES)[keyof typeof SPECIES]): void {
    const n = 9;
    const geo = new THREE.PlaneGeometry(1, 1);
    const mat = new THREE.MeshBasicMaterial({
      map: sp.foliage.kind === 'palmate' ? mapleLeafTexture() : petalTexture(),
      transparent: true,
      alphaTest: 0.3,
      side: THREE.DoubleSide,
      depthWrite: false,
      toneMapped: false,
    });
    const mesh = new THREE.InstancedMesh(geo, mat, n);
    mesh.frustumCulled = false;
    const base = foliageColor(sp, this.input?.tree.day ?? 0);
    const parts = Array.from({ length: n }, (_, i) => {
      const a = (i / n) * Math.PI * 2 + Math.random() * 0.6;
      mesh.setColorAt(i, base.clone().multiplyScalar(0.8 + Math.random() * 0.4));
      return {
        p: new THREE.Vector3(...at),
        v: new THREE.Vector3(Math.cos(a) * (0.5 + Math.random() * 0.6), 0.4 + Math.random() * 0.9, Math.sin(a) * (0.5 + Math.random() * 0.6)),
        r: new THREE.Euler(Math.random() * 6, Math.random() * 6, Math.random() * 6),
        s: (sp.foliage.kind === 'palmate' ? 0.06 : 0.035) * (0.7 + Math.random() * 0.6),
      };
    });
    this.fxGroup.add(mesh);
    const dummy = new THREE.Object3D();
    let age = 0;
    this.effects.push({
      update: (dt) => {
        age += dt;
        parts.forEach((q, i) => {
          q.v.y -= 2.4 * dt;
          q.v.multiplyScalar(1 - dt * 1.6);
          q.p.addScaledVector(q.v, dt);
          q.r.x += dt * 6;
          q.r.z += dt * 4;
          dummy.position.copy(q.p);
          dummy.rotation.copy(q.r);
          dummy.scale.setScalar(q.s * Math.max(0, 1 - Math.max(0, age - 0.9) / 0.5));
          dummy.updateMatrix();
          mesh.setMatrixAt(i, dummy.matrix);
        });
        mesh.instanceMatrix.needsUpdate = true;
        if (age > 1.4) {
          this.fxGroup.remove(mesh);
          geo.dispose();
          mat.dispose();
          return false;
        }
        return true;
      },
    });
  }

  /** Brief pulse on a branch – feedback for wire/shape confirmation. */
  pulse(id: BranchId): void {
    if (this.reducedMotion || !this.input) return;
    const input = this.input;
    const sp = SPECIES[input.tree.species];
    const geo = buildBarkGeometry(input.tree, input.layout, sp, { include: (x) => x === id, inflate: [1.2, 0.01], quality: 'low', plain: true });
    const mat = new THREE.MeshBasicMaterial({ color: GOLD, transparent: true, opacity: 0.6, depthWrite: false });
    const mesh = new THREE.Mesh(geo, mat);
    this.fxGroup.add(mesh);
    let age = 0;
    this.effects.push({
      update: (dt) => {
        age += dt;
        mat.opacity = 0.6 * Math.max(0, 1 - age / 0.5);
        if (age >= 0.5) {
          this.fxGroup.remove(mesh);
          geo.dispose();
          mat.dispose();
          return false;
        }
        return true;
      },
    });
  }

  // ---------------------------------------------------------------- projection & picking

  project(p: V3): { x: number; y: number; depth: number; visible: boolean } {
    const v = new THREE.Vector3(...p).project(this.rig.camera);
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const camPos = this.rig.camera.position;
    const depth = camPos.distanceTo(new THREE.Vector3(...p));
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, depth, visible: v.z < 1 && v.z > -1 };
  }

  /** Screen y (CSS px from the top of the view) of the underside of the pot and stand. */
  treeBottomY(): number {
    if (!this.input) return 0;
    return this.project([0, -(potDims(this.input.pot).height + 0.15), 0]).y;
  }

  private pxPerWorld(depth: number): number {
    const h = this.container.clientHeight;
    return h / (2 * Math.tan((this.rig.camera.fov * Math.PI) / 360) * Math.max(depth, 0.01));
  }

  /**
   * Screen-space picking: generous on touch, prefers the nearest surface, and
   * treats a tap on a foliage pad as a tap on the branch that carries it.
   */
  pick(x: number, y: number, tolerance: number): PickResult | null {
    const input = this.input;
    if (!input) return null;
    type Cand = { id: BranchId; t: number; eff: number; depth: number };
    const cands: Cand[] = [];
    const N = 12;
    for (const [id, l] of input.layout) {
      let prev = this.project(bezierPoint(l, 0));
      for (let i = 1; i <= N; i++) {
        const t = i / N;
        const cur = this.project(bezierPoint(l, t));
        if (!prev.visible || !cur.visible) {
          prev = cur;
          continue;
        }
        const dx = cur.x - prev.x;
        const dy = cur.y - prev.y;
        const len2 = dx * dx + dy * dy;
        const u = len2 > 1e-6 ? Math.max(0, Math.min(1, ((x - prev.x) * dx + (y - prev.y) * dy) / len2)) : 0;
        const px = prev.x + dx * u;
        const py = prev.y + dy * u;
        const d = Math.hypot(x - px, y - py);
        const tt = (i - 1 + u) / N;
        const depth = prev.depth + (cur.depth - prev.depth) * u;
        const rpx = radiusAt(l, tt) * this.pxPerWorld(depth);
        const eff = Math.max(0, d - rpx);
        if (eff <= tolerance) cands.push({ id, t: tt, eff, depth });
        prev = cur;
      }
    }
    for (const c of this.clusters) {
      const s = this.project(c.pos);
      if (!s.visible) continue;
      const rpx = c.size * 1.2 * this.pxPerWorld(s.depth);
      const d = Math.hypot(x - s.x, y - s.y);
      if (d <= rpx) cands.push({ id: c.branchId, t: 1, eff: 2 + (d / rpx) * 2, depth: s.depth });
    }
    if (!cands.length) return null;
    const direct = cands.filter((c) => c.eff <= 4);
    const pool = direct.length ? direct : cands;
    pool.sort((a, b) => (direct.length ? a.depth - b.depth : a.eff - b.eff || a.depth - b.depth));
    const best = pool[0]!;
    return { branchId: best.id, t: best.t };
  }

  /** Closest curve parameter on one branch to a screen point (for dragging the cut marker). */
  nearestT(id: BranchId, x: number, y: number): number {
    const l = this.input?.layout.get(id);
    if (!l) return 0;
    let best = 0;
    let bestD = Infinity;
    for (let i = 0; i <= 48; i++) {
      const t = i / 48;
      const s = this.project(bezierPoint(l, t));
      const d = Math.hypot(s.x - x, s.y - y);
      if (d < bestD) {
        bestD = d;
        best = t;
      }
    }
    return best;
  }

  /** Convert a screen point to a world point on the camera-facing plane through `anchor`. */
  unproject(x: number, y: number, anchor: V3): V3 {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const ndc = new THREE.Vector2((x / w) * 2 - 1, -(y / h) * 2 + 1);
    const ray = new THREE.Raycaster();
    ray.setFromCamera(ndc, this.rig.camera);
    const normal = new THREE.Vector3();
    this.rig.camera.getWorldDirection(normal);
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, new THREE.Vector3(...anchor));
    const hit = new THREE.Vector3();
    if (!ray.ray.intersectPlane(plane, hit)) return anchor;
    return [hit.x, hit.y, hit.z];
  }

  // ---------------------------------------------------------------- capture

  /**
   * Render a clean portrait (no UI, no selection) onto a painted background
   * with a small typographic caption.
   */
  async capture(opts: {
    width: number;
    height: number;
    background: Background;
    caption?: { title: string; lines: string[] };
    framing?: { center: number; fill: number };
    type?: 'image/png' | 'image/jpeg';
  }): Promise<Blob | null> {
    const out = await this.captureCanvas(opts);
    return new Promise<Blob | null>((resolve) => out.toBlob((b) => resolve(b), opts.type ?? 'image/png', 0.9));
  }

  /** Paint the backdrop, then render the tree at export size on top (UI never included). */
  async captureCanvas(opts: {
    width: number;
    height: number;
    background: Background;
    caption?: { title: string; lines: string[] };
    /** Where the tree sits in the picture; default: as it sits on screen. */
    framing?: { center: number; fill: number };
  }): Promise<HTMLCanvasElement> {
    const { width, height, background, caption } = opts;
    const out = document.createElement('canvas');
    out.width = width;
    out.height = height;
    const g = out.getContext('2d')!;
    // Paint the scenery on a scratch canvas first: if this browser taints a
    // canvas that has SVG drawn into it, fall back to a plain sky gradient.
    const scratch = document.createElement('canvas');
    scratch.width = width;
    scratch.height = height;
    const sg = scratch.getContext('2d')!;
    await paintScenery(sg, background.scenery, width, height, this.rig.goal.yaw);
    let clean = true;
    try {
      sg.getImageData(0, 0, 1, 1);
    } catch {
      clean = false;
    }
    if (clean) g.drawImage(scratch, 0, 0);
    else {
      const [top, mid, bottom] = background.scenery.sky;
      const grad = g.createLinearGradient(0, 0, 0, height);
      grad.addColorStop(0, top);
      grad.addColorStop(0.55, mid);
      grad.addColorStop(1, bottom);
      g.fillStyle = grad;
      g.fillRect(0, 0, width, height);
    }
    // Everything below is synchronous so the WebGL buffer is still valid when copied.
    this.overlayGroup.visible = false;
    this.fxGroup.visible = false;
    if (this.foliage) highlightFoliage(this.foliage, null, GOLD, 0);
    const oldSize = new THREE.Vector2();
    this.renderer.getSize(oldSize);
    const oldDpr = this.renderer.getPixelRatio();
    const oldAspect = this.rig.camera.aspect;
    const oldPose = { ...this.rig.pose, target: [...this.rig.pose.target] as [number, number, number] };
    try {
      this.renderer.setPixelRatio(1);
      this.renderer.setSize(width, height, false);
      this.rig.camera.aspect = width / height;
      this.rig.camera.updateProjectionMatrix();
      const pose = { ...this.rig.goal, target: [...this.rig.goal.target] as [number, number, number] };
      if (opts.framing) {
        // Compose for the picture, not for whichever panel is open: swap the
        // resting pose for the picture's, keeping the player's turn, zoom and pan.
        const home = this.rig.home;
        const framing = this.rig.framing;
        this.rig.framing = opts.framing;
        this.computeHome();
        pose.distance *= this.rig.home.distance / home.distance;
        pose.target[1] += this.rig.home.target[1] - home.target[1];
        this.rig.framing = framing;
        this.rig.home = home;
      }
      this.rig.pose = pose;
      this.rig.apply();
      this.renderer.render(this.scene, this.rig.camera);
      g.drawImage(this.renderer.domElement, 0, 0, width, height);
      const vig = g.createRadialGradient(width / 2, height * 0.42, height * 0.2, width / 2, height * 0.5, height * 0.8);
      vig.addColorStop(0, 'rgba(0,0,0,0)');
      vig.addColorStop(1, 'rgba(0,0,0,0.12)');
      g.fillStyle = vig;
      g.fillRect(0, 0, width, height);
      if (caption) {
        const pad = Math.round(width * 0.07);
        const lineH = Math.round(width * 0.042);
        g.fillStyle = background.ink;
        g.textBaseline = 'alphabetic';
        g.font = `600 ${Math.round(width * 0.058)}px "Fraunces Variable", "Fraunces", Georgia, serif`;
        const titleY = height - pad - lineH * caption.lines.length - Math.round(width * 0.01);
        g.fillText(caption.title, pad, titleY);
        g.font = `500 ${Math.round(width * 0.026)}px "Inter Variable", "Inter", system-ui, sans-serif`;
        g.globalAlpha = 0.72;
        caption.lines.forEach((line, i) => g.fillText(line, pad, titleY + lineH * (i + 1)));
        g.globalAlpha = 1;
        // The studio's seal, pressed into the corner like a print.
        drawSeal(g, width - pad - Math.round(width * 0.075), pad, Math.round(width * 0.075));
        g.globalAlpha = 1;
      }
    } finally {
      this.renderer.setPixelRatio(oldDpr);
      this.renderer.setSize(oldSize.x, oldSize.y, false);
      this.rig.camera.aspect = oldAspect;
      this.rig.camera.updateProjectionMatrix();
      // Don't let a background thumbnail snap a camera that is still easing.
      this.rig.pose = oldPose;
      this.rig.apply();
      this.overlayGroup.visible = true;
      this.fxGroup.visible = true;
      this.applyHighlight();
      this.renderer.render(this.scene, this.rig.camera);
      this.invalidate();
    }
    return out;
  }

  /** Small JPEG thumbnail of the current view for collection cards. */
  async thumbnail(scenery: Scenery, size = 320): Promise<string> {
    const c = await this.captureCanvas({
      width: size,
      height: Math.round(size * 1.25),
      background: { ...BACKGROUNDS[0]!, scenery },
      framing: { center: 0.52, fill: 0.62 },
    });
    return c.toDataURL('image/jpeg', 0.78);
  }

  dispose(): void {
    cancelAnimationFrame(this.raf);
    this.settledWaiters.splice(0).forEach((done) => done());
    this.foliage?.dispose();
    for (const d of this.disposeTree) d();
    for (const d of this.overlayDispose) d();
    for (const d of this.disposers) d();
    this.disposePot?.();
    this.renderer.domElement.removeEventListener('webglcontextlost', this.onContextLost);
    this.renderer.domElement.removeEventListener('webglcontextrestored', this.onContextRestored);
    for (const m of this.silhouetteMats.values()) m.dispose();
    this.silhouetteMats.clear();
    this.particles?.dispose();
    this.renderer.dispose();
    // Free the GPU context now rather than whenever GC gets to it.
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}

/** Paint the vermilion 盆栽 hanko seal onto a 2D canvas. */
export function drawSeal(g: CanvasRenderingContext2D, x: number, y: number, size: number, alpha = 1): void {
  const r = size * 0.13;
  g.save();
  g.globalAlpha = 0.92 * alpha;
  g.fillStyle = '#c2412a';
  g.beginPath();
  g.roundRect(x, y, size, size, r);
  g.fill();
  g.strokeStyle = 'rgba(251,238,224,0.55)';
  g.lineWidth = Math.max(1, size * 0.025);
  g.beginPath();
  g.roundRect(x + size * 0.08, y + size * 0.08, size * 0.84, size * 0.84, r * 0.6);
  g.stroke();
  g.fillStyle = '#fbf3e6';
  g.textAlign = 'center';
  g.font = `700 ${Math.round(size * 0.34)}px "Hiragino Mincho ProN", "Yu Mincho", "Noto Serif JP", serif`;
  g.fillText('盆', x + size / 2, y + size * 0.47);
  g.fillText('栽', x + size / 2, y + size * 0.83);
  g.restore();
}

import * as THREE from 'three';
import { mergeVertices } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { type TreeLayout, bezierTangent } from '../tree/layout';
import { mulberry32, rngFor } from '../tree/rng';
import { type SpeciesDef, seasonOf, seasonProgress } from '../tree/species';
import type { BranchId, TreeState } from '../tree/types';
import { type V3, clamp, smoothstep } from '../tree/vec';
import { type FoliageCluster } from '../tree/foliage';

export { foliageClusters, type FoliageCluster } from '../tree/foliage';

/** Hard cap on instances to protect mobile GPUs. */
const MAX_INSTANCES = 9000;

/** Seasonal foliage colour, drifting continuously from each season into the next. */
export function foliageColor(sp: SpeciesDef, day: number): THREE.Color {
  const idx = { spring: 0, summer: 1, autumn: 2, winter: 3 }[seasonOf(day)];
  const prog = seasonProgress(day);
  const c = new THREE.Color(sp.foliage.colors[idx]);
  // Deciduous leaves turn one by one (see `leafLife`), so autumn's colour doesn't bleed into summer.
  if (sp.foliage.deciduous) return idx === 0 ? c.lerp(new THREE.Color(sp.foliage.colors[1]), smoothstep(0.35, 1, prog)) : c;
  if (prog > 0.7) c.lerp(new THREE.Color(sp.foliage.colors[(idx + 1) % 4]), ((prog - 0.7) / 0.3) * 0.5);
  else if (prog < 0.3) c.lerp(new THREE.Color(sp.foliage.colors[(idx + 3) % 4]), ((0.3 - prog) / 0.3) * 0.5);
  return c;
}

/** Where deciduous leaves are in their year: unfolding, turning, falling. */
export interface LeafLife {
  /** 0..1 fraction still on the tree. Runs below 0 once the last leaf has let go, while it is still on its way down. */
  presence: number;
  /** 0..1 how far new leaves have opened. */
  size: number;
  /** 0..1 how far the crown has turned to autumn colour. */
  turn: number;
  /** 0..1 how many of the fallen leaves still lie on the ground. */
  litter: number;
}

export function leafLife(sp: SpeciesDef, day: number): LeafLife {
  if (!sp.foliage.deciduous) return { presence: 1, size: 1, turn: 0, litter: 0 };
  const p = seasonProgress(day);
  switch (seasonOf(day)) {
    case 'spring':
      return { presence: 1, size: smoothstep(0, 0.4, p), turn: 0, litter: 0 };
    case 'summer':
      return { presence: 1, size: 1, turn: smoothstep(0.88, 1.6, p), litter: 0 };
    case 'autumn':
      return { presence: Math.min(1, 1 - (p - 0.5) / 0.42), size: 1, turn: Math.max(smoothstep(0.88, 1.6, 1 + p), smoothstep(0, 0.42, p)), litter: 1 };
    default:
      return { presence: -1, size: 1, turn: 1, litter: 1 - smoothstep(0, 0.18, p) };
  }
}

/** 0..1 snow lying on the tree. */
export function snowOn(day: number): number {
  if (seasonOf(day) !== 'winter') return 0;
  const p = seasonProgress(day);
  return 0.85 * smoothstep(0, 0.22, p) * (1 - smoothstep(0.78, 1, p));
}

// --------------------------------------------------------------- geometries

let blobGeo: THREE.BufferGeometry | null = null;
/** A soft, lumpy cloud used for juniper foliage pads; top lighter than bottom. */
function juniperBlob(): THREE.BufferGeometry {
  if (blobGeo) return blobGeo;
  const g = mergeVertices(new THREE.IcosahedronGeometry(1, 3).deleteAttribute('normal').deleteAttribute('uv'));
  const pos = g.getAttribute('position');
  const colors: number[] = [];
  const r = mulberry32(17);
  // Broad lobes give the pad its cloud outline; many small ones read as foliage sprays.
  const lobes = Array.from({ length: 12 }, () => [r() * 2 - 1, r() * 1.2 - 0.2, r() * 2 - 1, 0.1 + r() * 0.16, 6]);
  const sprays = Array.from({ length: 46 }, () => [r() * 2 - 1, r() * 1.6 - 0.4, r() * 2 - 1, 0.035 + r() * 0.05, 28]);
  const tmp = new THREE.Vector3();
  for (let i = 0; i < pos.count; i++) {
    const v = new THREE.Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).normalize();
    let d = 1;
    let spray = 0;
    for (const [bx, by, bz, h, k] of lobes) {
      const dd = v.distanceTo(tmp.set(bx!, by!, bz!).normalize());
      d += h! * Math.exp(-dd * dd * k!);
    }
    for (const [bx, by, bz, h, k] of sprays) {
      const dd = v.distanceTo(tmp.set(bx!, by!, bz!).normalize());
      const e = h! * Math.exp(-dd * dd * k!);
      d += e;
      spray += e;
    }
    // Classic pad: flat, shadowed underside; soft dome on top.
    const y = v.y < 0 ? v.y * 0.3 : v.y * 0.72;
    pos.setXYZ(i, v.x * d, y * d, v.z * d);
    // Baked occlusion: dark underside, lit crown, bright spray tips.
    const up = clamp((v.y + 1) / 2, 0, 1);
    const shade = 0.42 + 0.5 * up * up + spray * 3.2;
    colors.push(shade, shade * 1.02, shade * 0.96);
  }
  g.setAttribute('color', new THREE.Float32BufferAttribute(colors, 3));
  g.computeVertexNormals();
  blobGeo = g;
  return g;
}

let tuftGeo: THREE.BufferGeometry | null = null;
/** A pine needle tuft: thin blades radiating up and outward. */
function pineTuft(): THREE.BufferGeometry {
  if (tuftGeo) return tuftGeo;
  const pos: number[] = [];
  const col: number[] = [];
  const r = mulberry32(31);
  const N = 58;
  for (let i = 0; i < N; i++) {
    const az = r() * Math.PI * 2;
    const el = 0.15 + r() * 1.25;
    const len = 0.85 + r() * 0.45;
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(el), Math.sin(el), Math.sin(az) * Math.cos(el));
    const side = new THREE.Vector3(-Math.sin(az), 0, Math.cos(az)).multiplyScalar(0.035);
    const tip = dir.clone().multiplyScalar(len);
    pos.push(-side.x, -side.y, -side.z, side.x, side.y, side.z, tip.x, tip.y, tip.z);
    col.push(0.55, 0.55, 0.55, 0.55, 0.55, 0.55, 1.15, 1.15, 1.05);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  // Needles read best lit from "up": bias normals so tufts don't go black when back-lit.
  const n = g.getAttribute('normal');
  for (let i = 0; i < n.count; i++) {
    const v = new THREE.Vector3(n.getX(i), n.getY(i), n.getZ(i)).multiplyScalar(0.4).add(new THREE.Vector3(0, 0.6, 0)).normalize();
    n.setXYZ(i, v.x, v.y, v.z);
  }
  tuftGeo = g;
  return g;
}

let leafGeo: THREE.BufferGeometry | null = null;
/**
 * One Japanese maple leaf, cut as real geometry: seven slender lobes that
 * droop at the tips. The stalk is at the origin and the leaf points along +X.
 */
function mapleLeaf(): THREE.BufferGeometry {
  if (leafGeo) return leafGeo;
  const lobes: [angle: number, length: number][] = [
    [-2.15, 0.42],
    [-1.4, 0.68],
    [-0.68, 0.92],
    [0, 1],
    [0.68, 0.92],
    [1.4, 0.68],
    [2.15, 0.42],
  ];
  const heart = 0.3;
  const pos: number[] = [];
  const col: number[] = [];
  const idx: number[] = [];
  const push = (angle: number, r: number, shade: number) => {
    // Tips arch down, the blade folds a little along each vein.
    pos.push(heart + Math.cos(angle) * r, -0.32 * r * r, Math.sin(angle) * r);
    col.push(shade, shade, shade);
    return pos.length / 3 - 1;
  };
  const centre = push(0, 0, 0.8);
  let prev = push(-2.7, 0.1, 0.8);
  lobes.forEach(([a, len], i) => {
    const next = lobes[i + 1];
    const left = push(a - 0.16, len * 0.56, 0.96);
    const tip = push(a, len * 0.8, 1.16);
    const right = push(a + 0.16, len * 0.56, 0.96);
    const notch = next ? push((a + next[0]) / 2, 0.24 * Math.min(1, len + 0.25), 0.82) : push(2.7, 0.1, 0.8);
    idx.push(centre, left, prev, centre, tip, left, centre, right, tip, centre, notch, right);
    prev = notch;
  });
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  leafGeo = g;
  return g;
}

// --------------------------------------------------------------- meshes

export interface FoliageMesh {
  object: THREE.Object3D;
  /** Instance → branch mapping, for highlighting. */
  owners: BranchId[];
  meshes: THREE.InstancedMesh[];
  /** r, g, b per instance. */
  baseColors: Float32Array;
  dispose(): void;
}

/** Shared clock for foliage sway (seconds). Advanced by the stage while ambient motion runs. */
export const windTime = { value: 0 };
/** 0..1 snow lying on upward-facing foliage (winter). */
export const snowAmount = { value: 0 };

/**
 * Sway foliage in the wind, after instancing, in world units: taller foliage
 * moves more, neighbouring pads move together, the canopy never "swims".
 */
function addWind(
  m: THREE.Material,
  amp: number,
  extraFragment?: (shader: { fragmentShader: string }) => void,
  snowScale = 1,
  /** Fine world-space grain that breaks up smooth surfaces into foliage sprays (0 = none). */
  grain = 0,
): void {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uWindTime = windTime;
    shader.uniforms.uSnow = snowAmount;
    shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vFolPos;');
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
uniform float uSnow;
varying vec3 vFolPos;
float folHash( vec3 p ) { p = fract( p * 0.3183099 + 0.1 ); p *= 17.0; return fract( p.x * p.y * p.z * ( p.x + p.y + p.z ) ); }
float folNoise( vec3 x ) {
  vec3 i = floor( x ); vec3 f = fract( x ); f = f * f * ( 3.0 - 2.0 * f );
  return mix( mix( mix( folHash( i ), folHash( i + vec3( 1, 0, 0 ) ), f.x ), mix( folHash( i + vec3( 0, 1, 0 ) ), folHash( i + vec3( 1, 1, 0 ) ), f.x ), f.y ),
              mix( mix( folHash( i + vec3( 0, 0, 1 ) ), folHash( i + vec3( 1, 0, 1 ) ), f.x ), mix( folHash( i + vec3( 0, 1, 1 ) ), folHash( i + 1.0 ), f.x ), f.y ), f.z );
}`,
      )
      .replace(
        '#include <color_fragment>',
        `#include <color_fragment>
  // Foliage sprays: crevices fall dark, tips catch the light.
  float g1 = folNoise( vFolPos * 38.0 );
  float g2 = folNoise( vFolPos * 95.0 );
  diffuseColor.rgb *= mix( 1.0, 0.62 + 0.5 * g1 + 0.22 * g2, ${grain.toFixed(2)} );
  // Snow settles on whatever faces the sky.
  float upness = dot( normalize( vNormal ), normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.93, 0.95, 0.97 ), uSnow * ${snowScale.toFixed(2)} * smoothstep( 0.35, 0.8, upness ) );`,
      );
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nuniform float uWindTime;')
      .replace(
        '#include <project_vertex>',
        `vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
  {
    vec3 ip = mvPosition.xyz;
    float h = clamp( ip.y / 3.0, 0.0, 1.3 );
    float gust = 0.65 + 0.35 * sin( uWindTime * 0.31 );
    float sx = sin( uWindTime * 1.15 + ip.x * 1.7 + ip.z * 1.1 ) * 0.7 + sin( uWindTime * 2.9 + ip.z * 3.3 ) * 0.3;
    float sz = cos( uWindTime * 0.95 + ip.z * 1.9 - ip.x * 0.8 ) * 0.6;
    mvPosition.xyz += vec3( sx, sx * 0.25, sz ) * ${amp.toFixed(4)} * h * gust;
  }
  vFolPos = mvPosition.xyz;
  mvPosition = modelViewMatrix * mvPosition;
  gl_Position = projectionMatrix * mvPosition;`,
      );
    extraFragment?.(shader);
  };
}

/** Let snow settle on the upper side of wood too (bark, not foliage). */
export function addSnow(m: THREE.Material): void {
  m.onBeforeCompile = (shader) => {
    shader.uniforms.uSnow = snowAmount;
    shader.fragmentShader = shader.fragmentShader.replace('#include <common>', '#include <common>\nuniform float uSnow;').replace(
      '#include <roughnessmap_fragment>',
      `#include <roughnessmap_fragment>
  float upness = dot( normalize( vNormal ), normalize( ( viewMatrix * vec4( 0.0, 1.0, 0.0, 0.0 ) ).xyz ) );
  diffuseColor.rgb = mix( diffuseColor.rgb, vec3( 0.72, 0.74, 0.77 ), uSnow * smoothstep( 0.45, 0.85, upness ) );`,
    );
  };
}

const materials = new Map<string, THREE.Material>();
function foliageMaterial(sp: SpeciesDef): THREE.Material {
  let m = materials.get(sp.id);
  if (m) return m;
  if (sp.foliage.kind === 'palmate') {
    m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.62, metalness: 0 });
    // Thin leaves transmit light: shade both faces with the upward normal
    // instead of letting back faces go black, and let the sun glow through.
    addWind(
      m,
      0.03,
      (shader) => {
        shader.fragmentShader = shader.fragmentShader
          .replace('#include <normal_fragment_begin>', '#include <normal_fragment_begin>\n  normal = normalize( vNormal );')
          .replace('#include <emissivemap_fragment>', '#include <emissivemap_fragment>\n  totalEmissiveRadiance += diffuseColor.rgb * 0.16;');
      },
      0.6,
    );
  } else if (sp.foliage.kind === 'needle') {
    m = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.8 });
    addWind(m, 0.018, undefined, 0.22, 0.35);
  } else {
    m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.92 });
    addWind(m, 0.012, undefined, 1, 1);
  }
  materials.set(sp.id, m);
  return m;
}

/** Where leaves come to rest: the bench, or the soil inside the pot's rim. */
export interface LeafGround {
  bench: number;
  soil: number;
  /** Half-axes of the soil surface. */
  rx: number;
  rz: number;
}

export interface FoliageOptions {
  /** Draw into this mesh again if it is big enough (time-lapse frames). */
  reuse?: FoliageMesh | null;
  ground?: LeafGround;
  /** Time is moving: show leaves on their way down, not only on the tree or the ground. */
  falling?: boolean;
}

/** Autumn: gold first, then each leaf's own red. */
const GOLD_LEAF = new THREE.Color('#dba233');
const RED_LEAVES = ['#c4402a', '#d9603a', '#b02f2a', '#d97a2f', '#a83a30', '#cf4a2c'].map((c) => new THREE.Color(c));
const BRONZE = new THREE.Color('#b5673f');
const LEAVES_PER_CLUSTER = 24;

export function buildFoliage(
  tree: TreeState,
  clusters: FoliageCluster[],
  sp: SpeciesDef,
  layout: TreeLayout,
  opts: FoliageOptions = {},
): FoliageMesh {
  const day = tree.day;
  const base = foliageColor(sp, day);
  const life = leafLife(sp, day);
  const kind = sp.foliage.kind;
  const perCluster = kind === 'palmate' ? LEAVES_PER_CLUSTER : 3;
  const each = clamp(Math.floor(MAX_INSTANCES / Math.max(1, clusters.length)), 1, perCluster);
  const need = Math.max(1, clusters.length * each);
  const reuse = opts.reuse && opts.reuse.meshes[0]!.instanceMatrix.count >= need ? opts.reuse : null;
  if (opts.reuse && !reuse) opts.reuse.dispose();
  let mesh: THREE.InstancedMesh;
  if (reuse) mesh = reuse.meshes[0]!;
  else {
    const geo = kind === 'scale' ? juniperBlob() : kind === 'palmate' ? mapleLeaf() : pineTuft();
    // A time-lapse grows into its mesh: leave headroom so it is allocated once.
    const capacity = opts.falling ? Math.max(need, Math.min(MAX_INSTANCES, Math.ceil(need * 1.25))) : need;
    mesh = new THREE.InstancedMesh(geo, foliageMaterial(sp), capacity);
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 3), 3);
    mesh.castShadow = true;
    // Upper pads shade the ones beneath: the depth that makes tiers read.
    mesh.receiveShadow = true;
  }
  const colors = mesh.instanceColor!.array as Float32Array;
  const owners: BranchId[] = [];
  const m = new THREE.Matrix4();
  const q = new THREE.Quaternion();
  const e = new THREE.Euler();
  const s = new THREE.Vector3();
  const p = new THREE.Vector3();
  const col = new THREE.Color();
  let n = 0;
  const put = (branch: BranchId) => {
    q.setFromEuler(e);
    m.compose(p, q, s);
    mesh.setMatrixAt(n, m);
    colors[n * 3] = col.r;
    colors[n * 3 + 1] = col.g;
    colors[n * 3 + 2] = col.b;
    owners.push(branch);
    n++;
  };
  let maxY = 0.5;
  if (kind === 'palmate') for (const c of clusters) maxY = Math.max(maxY, c.pos[1]);
  for (const c of clusters) {
    const r = rngFor(tree.seed, c.branchId, c.index, 'leaf');
    const owner = tree.branches[c.branchId];
    const vigorTint = owner ? 0.85 + 0.25 * owner.vigor : 1;
    if (kind === 'palmate') {
      const reach = c.size * 1.45;
      const open = clamp(c.size / 0.085, 0.35, 1.15);
      for (let k = 0; k < each; k++) {
        // Every leaf draws the same amount of luck whatever the season, so it keeps its place all year.
        const a = r() * Math.PI * 2;
        const rad = Math.sqrt(r()) * reach;
        const lift = r();
        const droop = r();
        const roll = r() - 0.5;
        const scale = r();
        const tone = r();
        const holds = r();
        const lands = r();
        const early = r();
        const edge = rad / reach;
        const sc = 0.128 * (0.72 + 0.5 * scale) * open * life.size;
        if (sc < 0.002) continue;
        const cx = Math.cos(a);
        const cz = Math.sin(a);
        p.set(c.pos[0] + cx * rad, c.pos[1] + reach * (0.38 * (1 - edge * edge) + (lift - 0.5) * 0.5 - 0.12), c.pos[2] + cz * rad);
        s.setScalar(sc);
        // Leaves shingle outward and hang from their stalks.
        e.set(roll * 0.9, -a + (scale - 0.5) * 1.1, -(0.28 + droop * 0.75 + edge * 0.25), 'YZX');

        // Colour: the sunlit top and the tips turn first.
        const height = clamp(p.y / maxY, 0, 1);
        const turned = clamp(life.turn * 2.1 - early * 0.75 - (1 - height) * 0.35, 0, 1);
        col.copy(base);
        if (life.size < 1 || day % 360 < 60) col.lerp(BRONZE, (0.08 + 0.3 * early * early) * (1 - smoothstep(20, 60, day % 360)));
        if (turned > 0) {
          if (turned < 0.5) col.lerp(GOLD_LEAF, turned * 2);
          else col.copy(GOLD_LEAF).lerp(RED_LEAVES[Math.floor(tone * RED_LEAVES.length)]!, (turned - 0.5) * 2);
        }
        col.multiplyScalar((0.74 + tone * 0.34) * vigorTint * (0.86 + 0.18 * (1 - edge) + 0.1 * lift));

        // Leaf fall: each leaf lets go at its own moment.
        if (holds > life.presence) {
          const down = opts.falling ? (holds - life.presence) / 0.13 : 1;
          const g = opts.ground;
          if (!g) continue;
          const drop = Math.min(1, down);
          const drift = drop * (0.25 + lands * 0.7);
          p.x += drift + Math.sin(drop * 8 + tone * 6) * 0.1 * (1 - drop) * drop * 4;
          p.z += Math.cos(drop * 6 + early * 6) * 0.16 * drop + (early - 0.5) * 0.5 * drop;
          const inPot = (p.x / g.rx) ** 2 + (p.z / g.rz) ** 2 < 1;
          const rest = (inPot ? g.soil : g.bench) + 0.012 + lands * 0.012;
          if (down >= 1) {
            // Most of the carpet is swept away by the wind; a scatter stays.
            if (lift > (inPot ? 0.3 : 0.2) * life.litter) continue;
            p.y = rest;
            e.set(roll * 0.5, a * 3, (droop - 0.5) * 0.35, 'YZX');
          } else {
            p.y += (rest - p.y) * drop;
            e.set(e.x + drop * 7 * (roll + 0.7), e.y + drop * 5, e.z + drop * 4, 'YZX');
          }
          s.setScalar(sc * 0.92);
        }
        put(c.branchId);
      }
      continue;
    }
    for (let k = 0; k < each; k++) {
      if (kind === 'scale') {
        p.set(c.pos[0] + (r() - 0.5) * c.size * 1.3, c.pos[1] + (r() - 0.5) * c.size * 0.35, c.pos[2] + (r() - 0.5) * c.size * 1.3);
        const sc = c.size * (0.7 + r() * 0.45);
        s.set(sc * (1.05 + r() * 0.3), sc, sc * (1.05 + r() * 0.3));
        e.set(0, r() * Math.PI * 2, 0, 'XYZ');
      } else {
        const l = layout.get(c.branchId);
        const tan = l ? bezierTangent(l, 1) : ([0, 1, 0] as V3);
        p.set(c.pos[0] + (r() - 0.5) * c.size * 0.8, c.pos[1] - c.size * 0.15, c.pos[2] + (r() - 0.5) * c.size * 0.8);
        const sc = c.size * (1.15 + r() * 0.35);
        s.set(sc, sc * 0.85, sc);
        e.set(tan[2] * 0.4 + (r() - 0.5) * 0.4, r() * Math.PI * 2, -tan[0] * 0.4 + (r() - 0.5) * 0.4, 'XYZ');
      }
      col.copy(base);
      // Inner and lower parts of a pad sit in its own shade.
      if (kind === 'scale') col.multiplyScalar(0.82 + 0.3 * clamp((p.y - c.pos[1]) / c.size + 0.5, 0, 1));
      col.multiplyScalar((0.82 + r() * 0.3) * vigorTint);
      put(c.branchId);
    }
  }
  mesh.count = n;
  mesh.instanceColor!.needsUpdate = true;
  mesh.instanceMatrix.needsUpdate = true;
  if (opts.falling) mesh.frustumCulled = false;
  else mesh.computeBoundingSphere();
  return {
    object: mesh,
    owners,
    meshes: [mesh],
    baseColors: opts.falling ? colors : colors.slice(0, n * 3),
    dispose() {
      mesh.dispose();
    },
  };
}

/** Recolour instances owned by highlighted branches. */
export function highlightFoliage(f: FoliageMesh, ids: Set<BranchId> | null, color: THREE.Color, mix: number): void {
  const attr = f.meshes[0]?.instanceColor;
  if (!attr) return;
  const out = attr.array as Float32Array;
  for (let i = 0; i < f.owners.length; i++) {
    const k = ids && ids.has(f.owners[i]!) ? mix : 0;
    const j = i * 3;
    out[j] = f.baseColors[j]! * (1 - k) + color.r * k;
    out[j + 1] = f.baseColors[j + 1]! * (1 - k) + color.g * k;
    out[j + 2] = f.baseColors[j + 2]! * (1 - k) + color.b * k;
  }
  attr.needsUpdate = true;
}

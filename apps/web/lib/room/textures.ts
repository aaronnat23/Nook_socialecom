import {
  DataArrayTexture,
  LinearFilter,
  LinearMipmapLinearFilter,
  RepeatWrapping,
  RGBAFormat,
  UnsignedByteType,
} from 'three';

/**
 * Every surface pattern in the room is generated here, so nothing has to be downloaded.
 * Each layer stores: R = shade, G = how much of the second colour, B = height (for relief).
 */
export const LAYERS = [
  'plain',
  'wood',
  'linen',
  'plaster',
  'boucle',
  'planks',
  'brick',
  'tile',
  'checker',
  'stripes',
  'ornament',
  'knit',
  'waves',
  'plaid',
] as const;
export type Layer = (typeof LAYERS)[number];
/** How many metres one repeat of the pattern covers. 0 means "stretch once over the piece". */
export const TILE: Record<Layer, number> = {
  plain: 1.2,
  wood: 1.1,
  linen: 0.22,
  plaster: 1.6,
  boucle: 0.34,
  planks: 1.5,
  brick: 0.86,
  tile: 0.8,
  checker: 0.44,
  stripes: 0.36,
  ornament: 0,
  knit: 0.16,
  waves: 0,
  plaid: 0.5,
};
/** Average share of the second colour, used when light bounces off a pattern. */
export const AVG_MIX: Record<Layer, number> = {
  plain: 0,
  wood: 0.4,
  linen: 0.1,
  plaster: 0,
  boucle: 0.15,
  planks: 0.4,
  brick: 0.18,
  tile: 0.1,
  checker: 0.5,
  stripes: 0.5,
  ornament: 0.45,
  knit: 0.2,
  waves: 0.5,
  plaid: 0.35,
};

const S = 512;

function hash(x: number, y: number, s: number) {
  let h = Math.imul(x, 374761393) + Math.imul(y, 668265263) + Math.imul(s, 1442695041);
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
/** Value noise that repeats every (px, py) cells so textures tile without a seam. */
function noise(x: number, y: number, px: number, py: number, seed: number) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const x0 = ((xi % px) + px) % px;
  const y0 = ((yi % py) + py) % py;
  const x1 = (x0 + 1) % px;
  const y1 = (y0 + 1) % py;
  const a = hash(x0, y0, seed);
  const b = hash(x1, y0, seed);
  const c = hash(x0, y1, seed);
  const d = hash(x1, y1, seed);
  return a + (b - a) * fx + (c - a + (a - b - c + d) * fx) * fy;
}
function fbm(u: number, v: number, px: number, py: number, seed: number, octaves: number) {
  let sum = 0;
  let amp = 0.5;
  for (let i = 0; i < octaves; i++) {
    sum += amp * noise(u * px, v * py, px, py, seed + i);
    px *= 2;
    py *= 2;
    amp *= 0.5;
  }
  return sum / (1 - amp * 2);
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const tri = (x: number) => Math.abs((((x % 1) + 1) % 1) * 2 - 1);

type Texel = [shade: number, mix: number, height: number];

function woodAt(u: number, v: number, seed: number): Texel {
  const warp = fbm(u, v, 2, 5, seed, 3);
  const rings = 0.5 + 0.5 * Math.sin((v * 9 + warp * 3.2) * Math.PI * 2);
  const fibre = noise(u * 6, v * 220, 6, 220, seed + 9);
  const pores = noise(u * 24, v * 256, 24, 256, seed + 11);
  const mix = Math.min(1, rings * 0.55 + fibre * 0.4 + (pores > 0.86 ? 0.25 : 0));
  return [0.93 + fibre * 0.1, mix, 0.5 + fibre * 0.22 - (pores > 0.86 ? 0.18 : 0)];
}

const painters: Record<Layer, (u: number, v: number) => Texel> = {
  plain: (u, v) => [0.975 + fbm(u, v, 5, 5, 3, 3) * 0.04, 0, 0.5],
  wood: (u, v) => woodAt(u, v, 21),
  linen: (u, v) => {
    const a = tri(u * 44);
    const b = tri(v * 44);
    const over = (Math.floor(u * 44) + Math.floor(v * 44)) % 2 ? a : b;
    const slub = noise(u * 12, v * 88, 12, 88, 5) * 0.5 + noise(u * 88, v * 12, 88, 12, 6) * 0.5;
    return [0.86 + over * 0.09 + slub * 0.09, slub * 0.25, 0.25 + over * 0.45 + slub * 0.2];
  },
  plaster: (u, v) => {
    const n = fbm(u, v, 6, 6, 41, 5);
    const soft = fbm(u, v, 2, 2, 47, 2);
    return [0.95 + soft * 0.06, 0, 0.35 + n * 0.3];
  },
  boucle: (u, v) => {
    const n = fbm(u, v, 34, 34, 51, 2);
    const curl = 0.5 + 0.5 * Math.sin((n * 5 + noise(u * 60, v * 60, 60, 60, 53) * 2) * Math.PI);
    return [0.82 + curl * 0.2, n * 0.35, curl * 0.8];
  },
  planks: (u, v) => {
    const rows = 10;
    const row = Math.floor(v * rows);
    const shift = hash(row, 3, 61);
    const across = v * rows - row;
    const along = u + shift;
    const half = Math.floor(along * 2);
    const id = hash(row, ((half % 2) + 2) % 2, 67);
    const w = woodAt((u + id) % 1, (v / 1.7 + id * 0.73) % 1, 71);
    const gapV = Math.min(across, 1 - across) / rows;
    const gu = along * 2 - half;
    const gapU = Math.min(gu, 1 - gu) / 2;
    const gap = Math.min(smooth(0, 0.0028, gapV), smooth(0, 0.0022, gapU));
    return [
      w[0] * (0.84 + id * 0.24) * (0.42 + 0.58 * gap),
      w[1] * 0.75 + id * 0.2,
      w[2] * 0.35 + gap * 0.55,
    ];
  },
  brick: (u, v) => {
    const rows = 12;
    const row = Math.floor(v * rows);
    const cols = 4;
    const uu = u * cols + (row % 2) * 0.5;
    const col = Math.floor(uu);
    const fx = uu - col;
    const fy = v * rows - row;
    const ex = Math.min(fx, 1 - fx) / cols;
    const ey = Math.min(fy, 1 - fy) / rows;
    const rough = fbm(u, v, 24, 24, 81, 3);
    const edge = smooth(0.0035, 0.0085, Math.min(ex, ey) + (rough - 0.5) * 0.004);
    const id = hash(((col % cols) + cols) % cols, row, 83);
    return [0.72 + id * 0.3 + rough * 0.1, 1 - edge, edge * 0.75 + rough * 0.2];
  },
  tile: (u, v) => {
    const n = 4;
    const fx = (u * n) % 1;
    const fy = (v * n) % 1;
    const e = Math.min(fx, 1 - fx, fy, 1 - fy) / n;
    const edge = smooth(0.002, 0.006, e);
    const id = hash(Math.floor(u * n), Math.floor(v * n), 91);
    return [0.92 + id * 0.08 + fbm(u, v, 8, 8, 93, 2) * 0.03, 1 - edge, edge * 0.8];
  },
  checker: (u, v) => {
    const c = (Math.floor(u * 4) + Math.floor(v * 4)) % 2;
    const l = painters.linen(u * 2, v * 2);
    return [l[0], c, l[2]];
  },
  stripes: (u, v) => {
    const l = painters.linen(u * 2, v * 2);
    return [l[0], (v * 3) % 1 < 0.5 ? 0 : 1, l[2]];
  },
  ornament: (u, v) => {
    // A border, a field of little diamonds and a medallion, softened like a worn rug.
    const n = painters.boucle((u * 5) % 1, (v * 5) % 1);
    const x = Math.abs(u - 0.5) * 2;
    const y = Math.abs(v - 0.5) * 2;
    const m = Math.max(x, y);
    let mix = 0;
    if (m > 0.93) mix = 1;
    else if (m > 0.88) mix = 0;
    else if (m > 0.74) mix = (tri(u * 12) + tri(v * 12)) / 2 > 0.5 ? 0.85 : 0.1;
    else if (m > 0.7) mix = 1;
    else {
      const r = x + y;
      if (r < 0.26) mix = 0.15;
      else if (r < 0.34) mix = 1;
      else if (r < 0.5) mix = 0.3;
      else if (r < 0.55) mix = 1;
      else mix = tri(u * 14) + tri(v * 14) < 0.55 ? 1 : 0.08;
    }
    return [n[0], mix * (0.75 + 0.25 * fbm(u, v, 9, 9, 101, 3)), n[2]];
  },
  knit: (u, v) => {
    const rows = 14;
    const cols = 10;
    const x = (u * cols) % 1;
    const y = (v * rows + Math.abs(x - 0.5) * 1.1) % 1;
    const strand = Math.sin(y * Math.PI) * (0.4 + 0.6 * Math.sin(((x * 2) % 1) * Math.PI));
    return [0.72 + strand * 0.3, (1 - strand) * 0.35, strand];
  },
  waves: (u, v) => {
    const n = painters.boucle((u * 5) % 1, (v * 5) % 1);
    const x = u - 0.5;
    const y = v - 0.5;
    const a = Math.sin(x * 9 + Math.sin(y * 8) * 1.4) + Math.cos(y * 10 - Math.sin(x * 7) * 1.3);
    return [n[0], smooth(-0.05, 0.05, a), n[2]];
  },
  plaid: (u, v) => {
    const l = painters.linen(u * 2, v * 2);
    const a = tri(u * 2) > 0.55 ? 0.42 : 0;
    const b = tri(v * 2) > 0.55 ? 0.42 : 0;
    const c = tri(u * 2 + 0.5) > 0.94 || tri(v * 2 + 0.5) > 0.94 ? 0.3 : 0;
    return [l[0], Math.min(1, a + b + c), l[2]];
  },
};

let cached: DataArrayTexture | null = null;
let painted: { data: Uint8Array<ArrayBuffer>; size: number } | null = null;

/** Paints every pattern, a few rows at a time. */
function* painting(size: number) {
  const data = new Uint8Array(size * size * 4 * LAYERS.length);
  let o = 0;
  for (const layer of LAYERS)
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const [shade, mix, height] = painters[layer](x / size, y / size);
        data[o++] = Math.max(0, Math.min(255, shade * 215));
        data[o++] = Math.max(0, Math.min(255, mix * 255));
        data[o++] = Math.max(0, Math.min(255, height * 255));
        data[o++] = 255;
      }
      yield;
    }
  painted = { data, size };
}
let preparing: Promise<void> | null = null;
/** Paints the patterns ahead of time without holding up the page. Phones get a smaller set. */
export function preparePatterns(size: number = S): Promise<void> {
  return (preparing ??= (async () => {
    if (painted) return;
    let from = performance.now();
    for (const _row of painting(size)) {
      if (performance.now() - from < 8) continue;
      await breathe();
      from = performance.now();
    }
  })());
}
/** Lets the page handle taps and draw before carrying on. */
export const breathe = () => new Promise<void>((done) => setTimeout(done, 0));

export function patternTexture(): DataArrayTexture {
  if (cached) return cached;
  if (!painted) for (const _row of painting(S));
  const { data, size } = painted!;
  const tex = new DataArrayTexture(data, size, size, LAYERS.length);
  tex.format = RGBAFormat;
  tex.type = UnsignedByteType;
  tex.wrapS = tex.wrapT = RepeatWrapping;
  tex.minFilter = LinearMipmapLinearFilter;
  tex.magFilter = LinearFilter;
  tex.generateMipmaps = true;
  tex.anisotropy = 8;
  tex.needsUpdate = true;
  cached = tex;
  return tex;
}

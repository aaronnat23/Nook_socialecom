import {
  BoxGeometry,
  BufferAttribute,
  BufferGeometry,
  CatmullRomCurve3,
  Color,
  Euler,
  ExtrudeGeometry,
  LatheGeometry,
  Matrix4,
  Quaternion,
  Shape,
  SphereGeometry,
  SRGBColorSpace,
  TorusGeometry,
  TubeGeometry,
  Vector2,
  Vector3,
} from 'three';
import { AVG_MIX, LAYERS, TILE, type Layer } from './textures';

/** A surface finish. Colours are baked into vertices, so the whole room shares one material. */
export interface Finish {
  color: string;
  color2?: string;
  layer?: Layer;
  rough?: number;
  metal?: number;
  /** Light given off, as a multiple of the colour. */
  glow?: number;
  /** The glow is already represented by a light, so bounced rays must not count it twice. */
  lit?: boolean;
}

const shade = (hex: string, amount: number) => {
  const c = new Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl, SRGBColorSpace);
  c.setHSL(
    hsl.h,
    Math.min(1, hsl.s * (amount < 0 ? 1.08 : 0.96)),
    Math.max(0, Math.min(1, hsl.l * (1 + amount))),
    SRGBColorSpace,
  );
  return `#${c.getHexString()}`;
};
export { shade };

export const M = {
  wood: (color: string, rough = 0.52): Finish => ({
    color,
    color2: shade(color, -0.32),
    layer: 'wood',
    rough,
  }),
  paint: (color: string, rough = 0.5): Finish => ({ color, layer: 'plain', rough }),
  gloss: (color: string, rough = 0.16): Finish => ({ color, layer: 'plain', rough }),
  matte: (color: string): Finish => ({ color, layer: 'plaster', rough: 0.9 }),
  fabric: (color: string, layer: Layer = 'linen', color2?: string): Finish => ({
    color,
    color2: color2 ?? shade(color, 0.14),
    layer,
    rough: 0.97,
  }),
  metal: (color: string, rough = 0.32): Finish => ({ color, layer: 'plain', rough, metal: 1 }),
  glow: (color: string, glow = 3, lit = true): Finish => ({
    color,
    layer: 'plain',
    rough: 0.6,
    glow,
    lit,
  }),
  leaf: (color: string): Finish => ({
    color,
    color2: shade(color, 0.25),
    layer: 'plain',
    rough: 0.55,
  }),
  glaze: (color: string): Finish => ({ color, layer: 'plain', rough: 0.24 }),
};

export interface Placement {
  at?: [number, number, number];
  rot?: [number, number, number];
  /** Axis the wood grain or stripes run along; the longest side by default. */
  grain?: 'x' | 'y' | 'z';
  /** Leave this part out of the bounced-light model (tiny or see-through parts). */
  noGI?: boolean;
  /** Shrinks the stand-in box used for bounced light, for airy shapes such as foliage. */
  gi?: number;
}

/** A simplified box used to bounce light around the room in real time. */
export interface GiBox {
  matrix: Matrix4;
  color: [number, number, number];
  glow: [number, number, number];
  area: number;
}
export interface LampSpec {
  at: Vector3;
  color: string;
  /** Candela. */
  power: number;
  radius: number;
  shadow: boolean;
}
/** A flat place that things can stand on, in the piece's own space. */
export interface Surface {
  x: number;
  z: number;
  y: number;
  w: number;
  d: number;
}
export interface Picture {
  url: string;
  matrix: Matrix4;
  w: number;
  h: number;
  rough: number;
  glow: number;
  /** Cut-outs keep their transparency. */
  cut: boolean;
}
export interface Model {
  geometry: BufferGeometry;
  boxes: GiBox[];
  lamps: LampSpec[];
  surfaces: Surface[];
  pictures: Picture[];
}

export function rng(seed: string | number) {
  let a = 2166136261;
  for (const ch of String(seed)) a = Math.imul(a ^ ch.charCodeAt(0), 16777619);
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Softly rounded box. `mid` adds divisions along the flat parts so it can be wrinkled afterwards. */
export function roundedBox(w: number, h: number, d: number, r: number, corner = 3, mid = 1) {
  r = Math.max(0.0004, Math.min(r, w / 2 - 1e-5, h / 2 - 1e-5, d / 2 - 1e-5));
  const n = corner * 2 + mid;
  const g = new BoxGeometry(2, 2, 2, n, n, n);
  const pos = g.attributes.position as BufferAttribute;
  const nor = g.attributes.normal as BufferAttribute;
  const half = [w / 2, h / 2, d / 2];
  const place = (t: number, H: number) => {
    // t runs -1..1 over n equal steps; hand `corner` steps to each rounded end.
    const i = Math.round(((t + 1) / 2) * n);
    const end = (k: number) => r * (1 - Math.tan((Math.PI / 4) * (1 - k / corner)));
    if (i <= corner) return -H + end(i);
    if (i >= n - corner) return H - end(n - i);
    return -H + r + ((i - corner) / mid) * (2 * H - 2 * r);
  };
  const p = [0, 0, 0];
  const v = new Vector3();
  for (let i = 0; i < pos.count; i++) {
    p[0] = place(pos.getX(i), half[0]!);
    p[1] = place(pos.getY(i), half[1]!);
    p[2] = place(pos.getZ(i), half[2]!);
    const inner = p.map((c, k) => Math.max(-half[k]! + r, Math.min(half[k]! - r, c)));
    v.set(p[0] - inner[0]!, p[1] - inner[1]!, p[2] - inner[2]!);
    if (v.lengthSq() < 1e-14) v.set(nor.getX(i), nor.getY(i), nor.getZ(i));
    v.normalize();
    pos.setXYZ(i, inner[0]! + v.x * r, inner[1]! + v.y * r, inner[2]! + v.z * r);
    nor.setXYZ(i, v.x, v.y, v.z);
  }
  return g;
}

/** A plump pillow: thick in the middle, pinched at the corners. Lies flat, thickness along y. */
export function pillowGeometry(w: number, t: number, d: number, n = 12) {
  const g = new SphereGeometry(1, n * 2, n);
  const pos = g.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i);
    const y = pos.getY(i);
    const z = pos.getZ(i);
    const len = Math.max(Math.abs(x), Math.abs(z));
    const round = Math.hypot(x, z);
    const k = len > 1e-5 ? Math.pow(round / len, 0.82) : 1; // square the circle, keeping soft corners
    const u = x * k;
    const v = z * k;
    pos.setXYZ(i, u * 0.5 * w, Math.sign(y) * Math.pow(Math.abs(y), 0.72) * 0.5 * t, v * 0.5 * d);
  }
  g.computeVertexNormals();
  fitGeometry(g, w, t, d);
  return g;
}

/** Scales a geometry so it measures exactly w × h × d, centred. */
export function fitGeometry(g: BufferGeometry, w: number, h: number, d: number) {
  g.computeBoundingBox();
  const b = g.boundingBox!;
  const s = b.getSize(new Vector3());
  const c = b.getCenter(new Vector3());
  g.translate(-c.x, -c.y, -c.z);
  g.scale(w / (s.x || 1), h / (s.y || 1), d / (s.z || 1));
  g.computeBoundingBox();
  return g;
}

function wobble(g: BufferGeometry, amount: number, scale: number, seed: number) {
  const pos = g.attributes.position as BufferAttribute;
  const nor = g.attributes.normal as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i) * scale + seed;
    const y = pos.getY(i) * scale;
    const z = pos.getZ(i) * scale - seed;
    const n =
      Math.sin(x * 2.1 + Math.sin(z * 1.7) * 1.3) * 0.5 +
      Math.sin(z * 2.7 + y * 1.9 + Math.sin(x * 1.3) * 1.6) * 0.35 +
      Math.sin((x + z) * 4.3 + y * 3) * 0.15;
    const k = n * amount;
    pos.setXYZ(
      i,
      pos.getX(i) + nor.getX(i) * k,
      pos.getY(i) + nor.getY(i) * k,
      pos.getZ(i) + nor.getZ(i) * k,
    );
  }
  weldedNormals(g);
}
/** Recomputes smooth normals across seams (vertices that share a position share a normal). */
function weldedNormals(g: BufferGeometry) {
  g.computeVertexNormals();
  const pos = g.attributes.position as BufferAttribute;
  const nor = g.attributes.normal as BufferAttribute;
  const map = new Map<string, Vector3>();
  const key = (i: number) =>
    `${Math.round(pos.getX(i) * 5e3)},${Math.round(pos.getY(i) * 5e3)},${Math.round(pos.getZ(i) * 5e3)}`;
  for (let i = 0; i < pos.count; i++) {
    const k = key(i);
    const v = map.get(k) ?? new Vector3();
    v.x += nor.getX(i);
    v.y += nor.getY(i);
    v.z += nor.getZ(i);
    map.set(k, v);
  }
  for (const v of map.values()) v.normalize();
  for (let i = 0; i < pos.count; i++) {
    const v = map.get(key(i))!;
    nor.setXYZ(i, v.x, v.y, v.z);
  }
}

/** Sides needed for something to look round at its size. Always a multiple of four, so widths stay exact. */
const roundness = (radius: number, most: number) =>
  radius < 0.03 ? 16 : radius < 0.07 ? 24 : most;

interface Part {
  geometry: BufferGeometry;
  finish: Finish;
}

/** Collects simple shapes and turns them into one mesh plus everything the lighting needs to know. */
export class Kit {
  private parts: Part[] = [];
  private boxes: GiBox[] = [];
  private lamps: LampSpec[] = [];
  private surfaces: Surface[] = [];
  private pictures: Picture[] = [];
  private stack: Matrix4[] = [new Matrix4()];

  /** Runs `fn` with everything it adds moved and turned as a group. */
  group(p: Placement, fn: () => void) {
    this.stack.push(this.top.clone().multiply(matrixOf(p)));
    fn();
    this.stack.pop();
  }
  private get top() {
    return this.stack[this.stack.length - 1]!;
  }

  add(geometry: BufferGeometry, finish: Finish, p: Placement = {}) {
    const g = geometry.index ? geometry.toNonIndexed() : geometry;
    g.computeBoundingBox();
    const box = g.boundingBox!;
    const size = box.getSize(new Vector3());
    const centre = box.getCenter(new Vector3());
    const layer = finish.layer ?? 'plain';
    projectUVs(g, layer, size, box.min, p.grain);
    const m = this.top.clone().multiply(matrixOf(p));
    g.applyMatrix4(m);
    this.parts.push({ geometry: g, finish });
    if (!p.noGI) {
      const k = p.gi ?? 1;
      const a = new Color(finish.color);
      const b = new Color(finish.color2 ?? finish.color);
      a.lerp(b, AVG_MIX[layer]);
      const glow = finish.glow && !finish.lit ? finish.glow : 0;
      const c = new Color(finish.color);
      const s = [size.x, size.y, size.z].map((x) => Math.max(0.004, x * k));
      this.boxes.push({
        matrix: m
          .clone()
          .multiply(new Matrix4().makeTranslation(centre.x, centre.y, centre.z))
          .multiply(new Matrix4().makeScale(s[0]!, s[1]!, s[2]!)),
        color: [a.r, a.g, a.b],
        glow: [c.r * glow, c.g * glow, c.b * glow],
        area: s[0]! * s[1]! + s[1]! * s[2]! + s[0]! * s[2]!,
      });
    }
    return this;
  }
  box(
    w: number,
    h: number,
    d: number,
    finish: Finish,
    p: Placement & { r?: number; wrinkle?: number } = {},
  ) {
    const r = p.r ?? Math.min(0.012, Math.min(w, h, d) * 0.22);
    // An edge rounded by a few millimetres looks the same with a single step, at a third of the triangles.
    const steps = r > 0.03 ? 4 : r > 0.006 || p.wrinkle ? 2 : 1;
    const g = roundedBox(w, h, d, r, steps, p.wrinkle ? 14 : 1);
    if (p.wrinkle) wobble(g, p.wrinkle, 7, w * 3 + d);
    return this.add(g, finish, p);
  }
  /** Turned shape from a list of [radius, height] points. */
  lathe(points: [number, number][], finish: Finish, p: Placement & { seg?: number } = {}) {
    const widest = Math.max(...points.map(([x]) => x));
    const g = new LatheGeometry(
      points.map(([x, y]) => new Vector2(Math.max(x, 0.00001), y)),
      p.seg ?? roundness(widest, 32),
    );
    return this.add(g, finish, p);
  }
  /** Cylinder or cone with softened rims, standing on its base. */
  cyl(
    rBottom: number,
    rTop: number,
    h: number,
    finish: Finish,
    p: Placement & { seg?: number; bevel?: number } = {},
  ) {
    const b = Math.min(p.bevel ?? 0.006, h * 0.3, Math.max(rBottom, rTop) * 0.5);
    const s = 0.7071;
    const pts: [number, number][] = [
      [0, 0],
      [Math.max(0, rBottom - b), 0],
      [Math.max(0, rBottom - b * (1 - s)), b * (1 - s)],
      [rBottom, b],
      [rTop, h - b],
      [Math.max(0, rTop - b * (1 - s)), h - b * (1 - s)],
      [Math.max(0, rTop - b), h],
      [0, h],
    ];
    return this.lathe(pts, finish, p);
  }
  ball(rx: number, ry: number, rz: number, finish: Finish, p: Placement & { seg?: number } = {}) {
    const seg = p.seg ?? roundness(Math.max(rx, ry, rz), 24);
    const g = new SphereGeometry(1, seg, Math.round(seg * 0.7));
    g.scale(rx, ry, rz);
    return this.add(g, finish, p);
  }
  pillow(w: number, t: number, d: number, finish: Finish, p: Placement = {}) {
    return this.add(pillowGeometry(w, t, d), finish, p);
  }
  tube(
    points: [number, number, number][],
    r: number,
    finish: Finish,
    p: Placement & { seg?: number; closed?: boolean } = {},
  ) {
    const curve = new CatmullRomCurve3(
      points.map((q) => new Vector3(...q)),
      p.closed ?? false,
      'catmullrom',
      0.4,
    );
    return this.add(
      new TubeGeometry(curve, p.seg ?? points.length * 8, r, 8, p.closed ?? false),
      finish,
      p,
    );
  }
  /** Straight rod between two points. */
  rod(a: [number, number, number], b: [number, number, number], r: number, finish: Finish, r2 = r) {
    const from = new Vector3(...a);
    const to = new Vector3(...b);
    const dir = to.clone().sub(from);
    const len = dir.length();
    const q = new Quaternion().setFromUnitVectors(new Vector3(0, 1, 0), dir.normalize());
    const e = new Euler().setFromQuaternion(q);
    return this.cyl(r, r2, len, finish, {
      at: a,
      rot: [e.x, e.y, e.z],
      seg: 12,
      bevel: Math.min(0.003, r * 0.4),
      grain: 'y',
      noGI: r < 0.02,
    });
  }
  torus(R: number, r: number, finish: Finish, p: Placement & { arc?: number } = {}) {
    return this.add(new TorusGeometry(R, r, 10, 40, p.arc ?? Math.PI * 2), finish, p);
  }
  /** Flat outline with thickness (along z), rounded over the edge. */
  slab(
    shape: Shape,
    depth: number,
    finish: Finish,
    p: Placement & { bevel?: number; curve?: number } = {},
  ) {
    const b = p.bevel ?? Math.min(0.006, depth * 0.3);
    const g = new ExtrudeGeometry(shape, {
      depth: Math.max(1e-4, depth - b * 2),
      bevelEnabled: b > 0,
      bevelSize: b,
      bevelThickness: b,
      bevelOffset: -b,
      bevelSegments: 2,
      curveSegments: p.curve ?? 16,
    });
    g.translate(0, 0, b);
    return this.add(g, finish, p);
  }
  /** A photo or print on a flat rectangle facing +z. */
  picture(
    url: string,
    w: number,
    h: number,
    p: Placement & { rough?: number; glow?: number; cut?: boolean } = {},
  ) {
    this.pictures.push({
      url,
      w,
      h,
      matrix: this.top.clone().multiply(matrixOf(p)),
      rough: p.rough ?? 0.7,
      glow: p.glow ?? 0,
      cut: p.cut ?? false,
    });
    return this;
  }
  lamp(at: [number, number, number], color: string, power: number, radius = 0.05, shadow = true) {
    this.lamps.push({
      at: new Vector3(...at).applyMatrix4(this.top),
      color,
      power,
      radius,
      shadow,
    });
    return this;
  }
  surface(y: number, w: number, d: number, x = 0, z = 0) {
    const v = new Vector3(x, y, z).applyMatrix4(this.top);
    this.surfaces.push({ x: v.x, y: v.y, z: v.z, w, d });
    return this;
  }

  /**
   * Merges everything and scales it to exactly the requested size, so a 14 cm vase is a 14 cm vase.
   * Floor and table pieces are centred on their footprint; wall pieces have their back at z = 0.
   * Pass null to keep everything where it was drawn.
   */
  finish(size: [number, number, number] | null, wall = false): Model {
    const count = this.parts.reduce((n, p) => n + p.geometry.attributes.position!.count, 0);
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    const uv = new Float32Array(count * 2);
    const color = new Float32Array(count * 3);
    const color2 = new Float32Array(count * 3);
    const surf = new Float32Array(count * 4);
    let o = 0;
    for (const { geometry: g, finish: f } of this.parts) {
      const n = g.attributes.position!.count;
      position.set(g.attributes.position!.array, o * 3);
      normal.set(g.attributes.normal!.array, o * 3);
      uv.set(g.attributes.uv!.array, o * 2);
      const a = new Color(f.color);
      const b = new Color(f.color2 ?? f.color);
      const layer = LAYERS.indexOf(f.layer ?? 'plain');
      // A negative glow marks light that a lamp already accounts for.
      const glow = (f.glow ?? 0) * (f.lit ? -1 : 1);
      for (let i = o; i < o + n; i++) {
        color.set([a.r, a.g, a.b], i * 3);
        color2.set([b.r, b.g, b.b], i * 3);
        surf.set([f.rough ?? 0.6, f.metal ?? 0, glow, layer], i * 4);
      }
      o += n;
      g.dispose();
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    geometry.setAttribute('normal', new BufferAttribute(normal, 3));
    geometry.setAttribute('uv', new BufferAttribute(uv, 2));
    geometry.setAttribute('color', new BufferAttribute(color, 3));
    geometry.setAttribute('color2', new BufferAttribute(color2, 3));
    geometry.setAttribute('surf', new BufferAttribute(surf, 4));

    const bounds = {
      min: new Vector3(Infinity, Infinity, Infinity),
      max: new Vector3(-Infinity, -Infinity, -Infinity),
    };
    const v = new Vector3();
    for (let i = 0; i < count; i++) {
      v.fromArray(position, i * 3);
      bounds.min.min(v);
      bounds.max.max(v);
    }
    for (const p of this.pictures)
      for (const sx of [-0.5, 0.5])
        for (const sy of [-0.5, 0.5]) {
          v.set(p.w * sx, p.h * sy, 0).applyMatrix4(p.matrix);
          bounds.min.min(v);
          bounds.max.max(v);
        }
    const ext = bounds.max.clone().sub(bounds.min);
    const s = new Vector3(1, 1, 1);
    const fit = new Matrix4();
    if (size) {
      s.set(size[0] / (ext.x || 1), size[1] / (ext.y || 1), size[2] / (ext.z || 1));
      fit
        .makeTranslation(-size[0] / 2, 0, wall ? 0 : -size[2] / 2)
        .multiply(new Matrix4().makeScale(s.x, s.y, s.z))
        .multiply(new Matrix4().makeTranslation(-bounds.min.x, -bounds.min.y, -bounds.min.z));
    }
    geometry.applyMatrix4(fit);
    geometry.computeBoundingBox();
    geometry.computeBoundingSphere();
    for (const b of this.boxes) b.matrix.premultiply(fit);
    for (const l of this.lamps) l.at.applyMatrix4(fit);
    for (const p of this.pictures) p.matrix.premultiply(fit);
    for (const q of this.surfaces) {
      v.set(q.x, q.y, q.z).applyMatrix4(fit);
      q.x = v.x;
      q.y = v.y;
      q.z = v.z;
      q.w *= s.x;
      q.d *= s.z;
    }
    return {
      geometry,
      boxes: this.boxes,
      lamps: this.lamps,
      surfaces: this.surfaces,
      pictures: this.pictures,
    };
  }
}

function matrixOf(p: Placement) {
  return new Matrix4().compose(
    new Vector3(...(p.at ?? [0, 0, 0])),
    new Quaternion().setFromEuler(new Euler(...(p.rot ?? [0, 0, 0]))),
    new Vector3(1, 1, 1),
  );
}

/** Lays the pattern over a shape in real-world metres, with the grain along its longest side. */
export function projectUVs(
  g: BufferGeometry,
  layer: Layer,
  size: Vector3,
  min: Vector3,
  grain?: 'x' | 'y' | 'z',
) {
  const pos = g.attributes.position as BufferAttribute;
  const nor = g.attributes.normal as BufferAttribute;
  const uv = new Float32Array(pos.count * 2);
  const axes = ['x', 'y', 'z'] as const;
  const dims = [size.x, size.y, size.z];
  const along = grain ? axes.indexOf(grain) : dims.indexOf(Math.max(...dims));
  const tile = TILE[layer];
  const off = [size.x * 1.37 + 0.11, size.z * 2.11 + size.y * 0.7];
  const mins = [min.x, min.y, min.z];
  // Fitted patterns stretch once across the two widest sides.
  const thin = dims.indexOf(Math.min(...dims));
  const [fu, fv] = [0, 1, 2].filter((k) => k !== thin) as [number, number];
  for (let t = 0; t < pos.count; t += 3) {
    // One projection per triangle keeps the pattern from smearing over rounded corners.
    const n = [0, 1, 2].map((k) =>
      Math.abs(
        (nor.array[t * 3 + k] ?? 0) +
          (nor.array[(t + 1) * 3 + k] ?? 0) +
          (nor.array[(t + 2) * 3 + k] ?? 0),
      ),
    );
    const drop = n.indexOf(Math.max(...n));
    const rest = [0, 1, 2].filter((k) => k !== drop) as [number, number];
    const [a, b] = rest[1] === along ? [rest[1], rest[0]] : rest;
    for (let i = t; i < Math.min(t + 3, pos.count); i++) {
      const p = [pos.getX(i), pos.getY(i), pos.getZ(i)];
      if (tile > 0) {
        uv[i * 2] = p[a]! / tile + off[0]!;
        uv[i * 2 + 1] = p[b]! / tile + off[1]!;
      } else {
        uv[i * 2] = (p[fu]! - mins[fu]!) / (dims[fu] || 1);
        uv[i * 2 + 1] = (p[fv]! - mins[fv]!) / (dims[fv] || 1);
      }
    }
  }
  g.setAttribute('uv', new BufferAttribute(uv, 2));
}

/** Rounded-rectangle outline centred on the origin. */
export function roundRect(w: number, h: number, r: number) {
  const s = new Shape();
  const x = -w / 2;
  const y = -h / 2;
  r = Math.min(r, w / 2, h / 2);
  s.moveTo(x + r, y);
  s.lineTo(x + w - r, y);
  s.quadraticCurveTo(x + w, y, x + w, y + r);
  s.lineTo(x + w, y + h - r);
  s.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  s.lineTo(x + r, y + h);
  s.quadraticCurveTo(x, y + h, x, y + h - r);
  s.lineTo(x, y + r);
  s.quadraticCurveTo(x, y, x + r, y);
  return s;
}
export function outline(points: [number, number][]) {
  const s = new Shape();
  points.forEach(([x, y], i) => (i ? s.lineTo(x, y) : s.moveTo(x, y)));
  s.closePath();
  return s;
}

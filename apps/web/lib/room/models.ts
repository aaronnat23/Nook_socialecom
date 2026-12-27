import {
  BufferAttribute,
  BufferGeometry,
  Color,
  LatheGeometry,
  Shape,
  SplineCurve,
  Vector2,
} from 'three';
import { Kit, M, outline, rng, roundRect, shade, type Finish, type Model } from './kit';
import type { Mount } from './types';

export interface BuildInfo {
  /** Real size in metres. */
  w: number;
  h: number;
  d: number;
  colors: string[];
  on: boolean;
  image?: string;
  seed: string;
}
type Builder = (k: Kit, b: BuildInfo) => void;

export interface KindInfo {
  label: string;
  group:
    | 'Seating'
    | 'Beds'
    | 'Tables'
    | 'Storage'
    | 'Lights'
    | 'Plants'
    | 'Rugs'
    | 'Walls'
    | 'Little things';
  mount: Mount;
  /** Everyday size in metres. */
  size: [number, number, number];
  colors: string[];
  build: Builder;
  light?: boolean;
  /** Not offered in the "basics" drawer (product-only shapes). */
  hidden?: boolean;
}

const BRASS = '#c9a25e';
const BLACK = '#26242a';
const STEEL = '#b9bcc2';
const INK = '#2c2833';
const PI = Math.PI;

/* ───────────── shared pieces ───────────── */

/** One soft sack: a slumped teardrop with a hollow to sit in and a hint of its seams. */
function beanbagShape(w: number, h: number, d: number) {
  const profile = new SplineCurve(
    [
      [0, 0],
      [0.34, 0],
      [0.47, 0.07],
      [0.5, 0.2],
      [0.47, 0.36],
      [0.39, 0.54],
      [0.28, 0.72],
      [0.16, 0.88],
      [0.07, 0.97],
      [0, 1],
    ].map(([x, y]) => new Vector2(x, y)),
  );
  const g = new LatheGeometry(
    profile.getPoints(44).map((p) => new Vector2(Math.max(p.x, 0.00001), Math.max(p.y, 0))),
    72,
  );
  const pos = g.attributes.position as BufferAttribute;
  for (let i = 0; i < pos.count; i++) {
    let x = pos.getX(i);
    let y = pos.getY(i);
    let z = pos.getZ(i);
    const a = Math.atan2(x, z);
    const seam =
      1 - 0.035 * Math.pow(Math.abs(Math.cos(a * 3)), 14) * Math.sin(Math.min(1, y * 1.1) * PI);
    x *= seam;
    z *= seam;
    const sat =
      Math.exp(-((x * x) / 0.075 + ((z - 0.2) * (z - 0.2)) / 0.05)) *
      Math.max(0, Math.min(1, (y - 0.25) / 0.3));
    y -= sat * 0.34 * y;
    z -= 0.17 * Math.pow(y, 1.6) + sat * 0.05;
    y += 0.012 * Math.sin(x * 21 + z * 9) * Math.sin(z * 17) * Math.min(1, y * 5);
    pos.setXYZ(i, x * w, y * h, z * d);
  }
  g.computeVertexNormals();
  return g;
}

/** A rug outline with a slow ripple all the way round. */
function wavyShape(w: number, d: number) {
  const pts: [number, number][] = [];
  const r = 0.2;
  const amp = 0.035;
  const base = roundRect(w - amp * 2, d - amp * 2, r).getSpacedPoints(260);
  const waves = Math.round((w + d) / 0.21);
  base.forEach((p, i) => {
    const q = base[(i + 1) % base.length]!;
    const o = base[(i + base.length - 1) % base.length]!;
    const len = Math.hypot(q.x - o.x, q.y - o.y) || 1;
    const k = Math.sin((i / (base.length - 1)) * PI * 2 * waves) * amp;
    pts.push([p.x + ((q.y - o.y) / len) * k, p.y - ((q.x - o.x) / len) * k]);
  });
  return outline(pts.slice(0, -1));
}

/** What is on television tonight: a sunset over the hills. */
function film(k: Kit, w: number, h: number, y: number, z: number) {
  const sky = ['#3d3f8f', '#6d55a8', '#b0629f', '#ea7d7c', '#ffab66', '#ffd58a'];
  sky.forEach((c, i) =>
    k.box(w, h / sky.length, 0.0006, M.glow(c, 1.25, false), {
      at: [0, y + h / 2 - (h * (i + 0.5)) / sky.length, z],
      r: 0.0001,
      noGI: true,
    }),
  );
  k.cyl(h * 0.17, h * 0.17, 0.0006, M.glow('#fff0b8', 2.6, false), {
    at: [w * 0.16, y - h * 0.06, z + 0.0007],
    rot: [PI / 2, 0, 0],
    noGI: true,
    seg: 48,
    bevel: 0.0001,
  });
  const hill = (c: string, lift: number, phase: number, dz: number) => {
    const s = new Shape();
    s.moveTo(-w / 2, 0);
    for (let i = 0; i <= 40; i++) {
      const u = i / 40;
      s.lineTo(
        -w / 2 + w * u,
        h * (lift + 0.07 * Math.sin(u * 6 + phase) + 0.035 * Math.sin(u * 15 + phase * 2)),
      );
    }
    s.lineTo(w / 2, 0);
    k.slab(s, 0.0006, M.glow(c, 0.7, false), { at: [0, y - h / 2, z + dz], bevel: 0, noGI: true });
  };
  hill('#8a4a8f', 0.3, 0.6, 0.0014);
  hill('#432c66', 0.17, 2.6, 0.0021);
}

function legs(
  k: Kit,
  w: number,
  d: number,
  h: number,
  f: Finish,
  r = 0.02,
  inset = 0.05,
  splay = 0,
) {
  for (const sx of [-1, 1])
    for (const sz of [-1, 1]) {
      const x = sx * (w / 2 - inset);
      const z = sz * (d / 2 - inset);
      k.rod([x + sx * splay, 0, z + sz * splay], [x, h, z], r * 0.72, f, r);
    }
}

/** One leaf: a gently arched blade starting at the origin and growing along +y. */
function leaf(w: number, l: number, bend: number, fold = 0.25, tip = 1.2): BufferGeometry {
  const rows = 6;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++) {
    const t = i / rows;
    const half =
      (Math.pow(Math.sin(PI * Math.pow(t, 0.75)), 0.85) * w) / 2 / Math.max(1, tip * 0.8);
    const a = bend * t;
    const y = (Math.sin(a) / (bend || 1)) * l;
    const z = ((1 - Math.cos(a)) / (bend || 1)) * l;
    pos.push(-half, y, z + half * fold, 0, y, z, half, y, z + half * fold);
    if (i < rows) {
      const o = i * 3;
      idx.push(o, o + 1, o + 3, o + 1, o + 4, o + 3, o + 1, o + 2, o + 4, o + 2, o + 5, o + 4);
    }
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

function pot(k: Kit, r: number, h: number, color: string, y = 0) {
  k.lathe(
    [
      [0, 0],
      [r * 0.7, 0],
      [r * 0.76, h * 0.04],
      [r * 0.98, h * 0.86],
      [r, h * 0.94],
      [r * 0.98, h],
      [r * 0.88, h],
      [r * 0.86, h * 0.88],
      [0, h * 0.86],
    ],
    { ...M.matte(color), rough: 0.72 },
    { at: [0, y, 0] },
  );
  k.cyl(r * 0.85, r * 0.85, 0.01, M.matte('#4a3527'), { at: [0, y + h * 0.86, 0], noGI: true });
}

function books(
  k: Kit,
  x0: number,
  x1: number,
  y: number,
  z: number,
  maxH: number,
  depth: number,
  rand: () => number,
) {
  const tones = [
    '#b5533c',
    '#d9a441',
    '#3f5e5a',
    '#ece0c8',
    '#6d7fa3',
    '#8d5a74',
    '#2f3b52',
    '#c98b6b',
    '#a3b18a',
    '#e8c9b0',
  ];
  let x = x0;
  while (x < x1 - 0.015) {
    const t = 0.016 + rand() * 0.024;
    if (x + t > x1) break;
    if (rand() < 0.1) {
      x += 0.03 + rand() * 0.05;
      continue;
    }
    const h = maxH * (0.66 + rand() * 0.3);
    const dd = depth * (0.72 + rand() * 0.2);
    const color = tones[Math.floor(rand() * tones.length)]!;
    k.box(
      t * 0.94,
      h,
      dd,
      { ...M.paint(color, 0.78) },
      { at: [x + t / 2, y + h / 2, z], r: 0.003, noGI: true },
    );
    k.box(t * 0.96, h * 0.05, dd * 1.002, M.paint(shade(color, 0.5), 0.6), {
      at: [x + t / 2, y + h * 0.78, z],
      r: 0.001,
      noGI: true,
    });
    x += t;
  }
}

/** Trinkets that make a shelf look lived in. */
function trinket(k: Kit, x: number, y: number, z: number, s: number, rand: () => number) {
  const pick = Math.floor(rand() * 5);
  const tones = ['#e7b7a3', '#9db7a5', '#e8d8bd', '#b99ac4', '#d98d5f', '#7f9bb3'];
  const c = tones[Math.floor(rand() * tones.length)]!;
  k.group({ at: [x, y, z] }, () => {
    if (pick === 0) vase(k, s * 0.34, s, c);
    else if (pick === 1) {
      pot(k, s * 0.34, s * 0.5, c);
      for (let i = 0; i < 9; i++)
        k.add(leaf(s * 0.2, s * (0.5 + rand() * 0.3), 1.1), M.leaf('#6b8f5a'), {
          at: [0, s * 0.42, 0],
          rot: [0.25 + rand() * 0.5, (i / 9) * PI * 2, 0],
          noGI: true,
        });
    } else if (pick === 2) {
      k.box(s * 0.7, s * 0.9, 0.012, M.wood('#b98a5c'), {
        at: [0, s * 0.45, 0],
        rot: [-0.16, 0, 0],
      });
      k.box(s * 0.54, s * 0.74, 0.004, M.paint(c), {
        at: [0, s * 0.45, 0.008],
        rot: [-0.16, 0, 0],
        noGI: true,
      });
    } else if (pick === 3) {
      k.ball(s * 0.3, s * 0.3, s * 0.3, M.glaze(c), { at: [0, s * 0.3, 0] });
    } else {
      for (let i = 0; i < 3; i++)
        k.box(s * 0.95, 0.028, s * 0.66, M.paint(tones[(i + pick) % 6]!, 0.75), {
          at: [0, 0.014 + i * 0.029, 0],
          rot: [0, (rand() - 0.5) * 0.3, 0],
          r: 0.003,
        });
    }
  });
}

function vase(k: Kit, r: number, h: number, color: string, lipColor?: string) {
  k.lathe(
    [
      [0, 0],
      [r * 0.6, 0],
      [r * 0.66, h * 0.015],
      [r * 0.9, h * 0.16],
      [r, h * 0.34],
      [r * 0.92, h * 0.52],
      [r * 0.55, h * 0.74],
      [r * 0.4, h * 0.86],
      [r * 0.42, h * 0.94],
      [r * 0.52, h],
      [r * 0.45, h],
      [r * 0.33, h * 0.9],
      [r * 0.33, h * 0.8],
      [0, h * 0.76],
    ],
    M.glaze(color),
    { seg: 40 },
  );
  if (lipColor)
    k.torus(r * 0.48, r * 0.045, M.glaze(lipColor), {
      at: [0, h * 0.995, 0],
      rot: [PI / 2, 0, 0],
      noGI: true,
    });
}

function cup(k: Kit, r: number, h: number, outer: Finish, inner: Finish, base?: Finish) {
  const split = base ? 0.34 : 0;
  if (base)
    k.lathe(
      [
        [0, 0],
        [r * 0.84, 0],
        [r * 0.92, h * 0.05],
        [r * 0.99, h * split],
      ],
      base,
      { seg: 28 },
    );
  k.lathe(
    [
      ...((base
        ? [[r * 0.99, h * split]]
        : [
            [0, 0],
            [r * 0.7, 0],
            [r * 0.86, h * 0.08],
          ]) as [number, number][]),
      [r, h * 0.55],
      [r, h * 0.97],
      [r * 0.97, h],
      [r * 0.92, h * 0.985],
    ],
    outer,
    { seg: 28 },
  );
  k.lathe(
    [
      [r * 0.92, h * 0.985],
      [r * 0.9, h * 0.5],
      [r * 0.7, h * 0.14],
      [0, h * 0.1],
    ],
    inner,
    { seg: 28, noGI: true },
  );
}

function plate(k: Kit, r: number, h: number, face: Finish, rim: Finish) {
  k.lathe(
    [
      [0, 0],
      [r * 0.55, 0],
      [r * 0.62, h * 0.12],
      [r * 0.95, h * 0.8],
      [r, h * 0.96],
      [r * 0.985, h],
    ],
    rim,
    { seg: 40 },
  );
  k.lathe(
    [
      [r * 0.985, h],
      [r * 0.93, h * 0.86],
      [r * 0.6, h * 0.3],
      [0, h * 0.24],
    ],
    face,
    { seg: 40, noGI: true },
  );
}

function bulb(k: Kit, r: number, at: [number, number, number], color = '#ffd9a0', on = true) {
  k.ball(r, r, r, on ? M.glow(color, 7) : M.gloss('#f3efe4'), { at, seg: 16, noGI: true });
}

/** A blanket or duvet: a soft slab that drapes over the sides of a mattress. */
function drape(
  k: Kit,
  w: number,
  t: number,
  d: number,
  f: Finish,
  at: [number, number, number],
  wrinkle = 0.008,
) {
  k.box(w, t, d, f, { at, r: Math.min(t * 0.42, 0.07), wrinkle });
}

function sofa(k: Kit, b: BuildInfo, seats: number, arm = 0.18) {
  const { w, h, d } = b;
  const base = M.fabric(b.colors[0]!, 'linen');
  const wood = M.wood('#8a5f3e');
  const legH = Math.min(0.12, h * 0.16);
  const seatY = h * 0.36;
  const backT = d * 0.25;
  arm = Math.min(arm, w * 0.16);
  for (const sx of [-1, 1])
    for (const sz of [-1, 1])
      k.cyl(0.018, 0.026, legH + 0.02, wood, {
        at: [sx * (w / 2 - 0.09), 0, sz * (d / 2 - 0.09)],
        noGI: true,
      });
  k.box(w - 0.02, seatY - legH, d - 0.03, base, { at: [0, legH + (seatY - legH) / 2, 0], r: 0.04 });
  k.box(w - 0.02, h - legH - 0.02, backT, base, {
    at: [0, legH + (h - legH - 0.02) / 2, -d / 2 + backT / 2],
    r: 0.07,
  });
  for (const s of [-1, 1])
    k.box(arm, h * 0.64 - legH, d, base, {
      at: [s * (w / 2 - arm / 2), legH + (h * 0.64 - legH) / 2, 0],
      r: arm * 0.42,
    });
  const inner = w - arm * 2 - 0.01;
  const each = inner / seats;
  const cushion = M.fabric(shade(b.colors[0]!, 0.05), 'linen');
  for (let i = 0; i < seats; i++) {
    const x = -inner / 2 + each * (i + 0.5);
    k.box(each - 0.008, h * 0.18, d - backT + 0.01, cushion, {
      at: [x, seatY + h * 0.08, backT / 2],
      r: 0.05,
      wrinkle: 0.005,
    });
    k.box(each - 0.014, h * 0.46, backT * 0.72, cushion, {
      at: [x, seatY + h * 0.36, -d / 2 + backT * 1.12],
      rot: [-0.16, 0, 0],
      r: 0.065,
      wrinkle: 0.007,
    });
  }
  const accents = [
    b.colors[1] ?? shade(b.colors[0]!, 0.3),
    b.colors[2] ?? b.colors[1] ?? '#f1e4cf',
  ];
  const p = Math.min(0.44, h * 0.56);
  if (w > 1.1)
    for (const s of [-1, 1])
      k.pillow(p, 0.15, p, M.fabric(accents[s < 0 ? 0 : 1]!, s < 0 ? 'knit' : 'linen'), {
        at: [s * (inner / 2 - p * 0.5), seatY + h * 0.17 + p * 0.45, -d / 2 + backT * 1.75],
        rot: [PI / 2 - 0.34, 0, s * 0.16],
      });
  k.surface(seatY + h * 0.17, inner, d - backT * 1.5, 0, backT * 0.5);
}

function shelfBoard(
  k: Kit,
  w: number,
  t: number,
  d: number,
  f: Finish,
  x: number,
  y: number,
  z: number,
) {
  k.box(w, t, d, f, { at: [x, y, z], r: Math.min(0.006, t * 0.3) });
  k.surface(y + t / 2, w, d, x, z);
}

function hanger(k: Kit, w: number, y: number, z: number) {
  const f = M.metal(BRASS, 0.3);
  k.rod([0, y, z], [-w * 0.5, y - w * 0.2, z], 0.006, M.wood('#a97b50'));
  k.rod([0, y, z], [w * 0.5, y - w * 0.2, z], 0.006, M.wood('#a97b50'));
  k.tube(
    [
      [0, y, z],
      [0, y + 0.04, z],
      [0.025, y + 0.06, z],
      [0.02, y + 0.09, z],
      [-0.012, y + 0.085, z],
    ],
    0.0025,
    f,
    { noGI: true },
  );
  k.cyl(0.014, 0.014, 0.05, f, { at: [0, y + 0.082, 0], rot: [PI / 2, 0, 0], noGI: true });
}

function garment(
  k: Kit,
  b: BuildInfo,
  long: boolean,
  extra: (w: number, h: number, z: number) => void = () => {},
) {
  const { w, h, d } = b;
  const color = M.fabric(b.colors[0]!, 'linen');
  const top = h - 0.09;
  const body = w * 0.6;
  const s = new Shape();
  const slv = long ? h * 0.72 : h * 0.32;
  s.moveTo(-0.075, top);
  s.quadraticCurveTo(0, top - 0.07, 0.075, top);
  s.lineTo(body / 2, top - 0.045);
  s.lineTo(w / 2, top - slv);
  s.lineTo(w / 2 - 0.12, top - slv - 0.03);
  s.lineTo(body / 2 - 0.005, top - 0.27);
  s.quadraticCurveTo(body / 2 - 0.02, h * 0.3, body / 2 + 0.01, 0);
  s.lineTo(-body / 2 - 0.01, 0);
  s.quadraticCurveTo(-body / 2 + 0.02, h * 0.3, -body / 2 + 0.005, top - 0.27);
  s.lineTo(-w / 2 + 0.12, top - slv - 0.03);
  s.lineTo(-w / 2, top - slv);
  s.lineTo(-body / 2, top - 0.045);
  s.closePath();
  k.slab(s, d * 0.8, color, { bevel: d * 0.3, at: [0, 0, d * 0.1] });
  hanger(k, body * 0.9, top - 0.01, d * 0.4);
  extra(body, top, d * 0.92);
}

const palettes = {
  posters: [
    ['#1f2a44', '#f2b84b', '#e8593b'],
    ['#efe3cf', '#d9694a', '#2f4858'],
    ['#26232b', '#e9e1d3', '#c8563b'],
    ['#cfe0dc', '#355f5a', '#eda26b'],
    ['#f3c9b5', '#7b4a5e', '#fff3e2'],
  ],
};

/** Simple original artwork: suns, hills, shapes and lines. */
function artwork(k: Kit, w: number, h: number, z: number, b: BuildInfo) {
  const rand = rng(b.seed + 'art');
  const set = palettes.posters[Math.floor(rand() * palettes.posters.length)]!;
  const bg = b.colors[1] ?? set[0]!;
  const a = b.colors[2] ?? set[1]!;
  const c = b.colors[3] ?? set[2]!;
  k.box(w, h, 0.002, M.paint(bg, 0.8), { at: [0, h / 2, z], r: 0.0008 });
  const t = 0.0012;
  const style = Math.floor(rand() * 4);
  const disc = (x: number, y: number, r: number, col: string, dz: number) =>
    k.cyl(r, r, t, M.paint(col, 0.8), {
      at: [x, y, z + dz],
      rot: [PI / 2, 0, 0],
      noGI: true,
      seg: 48,
      bevel: 0.0002,
    });
  if (style === 0) {
    disc(0, h * 0.62, w * 0.27, c, 0.001);
    for (let i = 0; i < 3; i++) {
      const s = new Shape();
      const y = h * (0.4 - i * 0.12);
      s.moveTo(-w / 2, 0);
      s.lineTo(-w / 2, y * (0.8 + rand() * 0.2));
      s.bezierCurveTo(-w * 0.2, y * 1.25, w * 0.1, y * 0.6, w / 2, y);
      s.lineTo(w / 2, 0);
      k.slab(s, t, M.paint(i % 2 ? shade(a, -0.12) : a, 0.8), {
        at: [0, 0.001, z + 0.002 + i * 0.001],
        bevel: 0,
        noGI: true,
      });
    }
  } else if (style === 1) {
    for (let i = 4; i > 0; i--)
      disc(0, h * 0.4, (w * 0.42 * i) / 4, i % 2 ? c : a, 0.001 + (4 - i) * 0.001);
    k.box(w * 0.6, h * 0.05, t, M.paint(a, 0.8), {
      at: [0, h * 0.86, z + 0.002],
      noGI: true,
      r: 0.0003,
    });
    k.box(w * 0.36, h * 0.022, t, M.paint(c, 0.8), {
      at: [0, h * 0.78, z + 0.002],
      noGI: true,
      r: 0.0003,
    });
  } else if (style === 2) {
    for (let i = 0; i < 5; i++)
      k.add(leaf(w * 0.24, h * (0.34 + rand() * 0.18), 0.05, 0), M.paint(i % 2 ? a : c, 0.8), {
        at: [0, h * (0.16 + i * 0.1), z + 0.003 + i * 0.0006],
        rot: [0, 0, (i % 2 ? 1 : -1) * (0.5 + rand() * 0.35)],
        noGI: true,
      });
    k.box(w * 0.014, h * 0.72, t, M.paint(a, 0.8), {
      at: [0, h * 0.44, z + 0.002],
      noGI: true,
      r: 0.0002,
    });
  } else {
    k.box(w * 0.42, h * 0.42, t, M.paint(a, 0.8), {
      at: [-w * 0.14, h * 0.62, z + 0.0015],
      noGI: true,
      r: 0.0003,
    });
    disc(w * 0.12, h * 0.4, w * 0.24, c, 0.002);
    k.box(w * 0.7, h * 0.014, t, M.paint(shade(bg, bg > '#888888' ? -0.6 : 1.4), 0.8), {
      at: [0, h * 0.14, z + 0.002],
      noGI: true,
      r: 0.0003,
    });
  }
}

function foliage(
  k: Kit,
  n: number,
  y: number,
  reach: number,
  w: number,
  l: number,
  colors: string[],
  rand: () => number,
  droop = 1.1,
) {
  for (let i = 0; i < n; i++) {
    const a = i * 2.39996 + rand() * 0.5;
    const up = i / n;
    k.add(
      leaf(w * (0.75 + rand() * 0.5), l * (0.75 + rand() * 0.45), droop * (0.7 + rand() * 0.6)),
      M.leaf(colors[i % colors.length]!),
      {
        at: [Math.sin(a) * reach * 0.12, y, Math.cos(a) * reach * 0.12],
        rot: [0.95 - up * 0.8, a, 0] as [number, number, number],
        gi: 0.45,
        noGI: i % 3 > 0,
      },
    );
  }
}

function monitor(k: Kit, w: number, h: number, on: boolean, tone: string, stand = true) {
  k.group({ at: [0, stand ? 0.12 : 0, 0] }, () => {
    k.box(w, h, 0.028, M.paint(BLACK, 0.35), { at: [0, h / 2, 0], r: 0.008 });
    k.box(
      w - 0.022,
      h - 0.024,
      0.002,
      on ? { ...M.glow(tone, 1.5, false), color2: tone } : M.gloss('#15151a'),
      {
        at: [0, h / 2 + 0.002, 0.0145],
        r: 0.0008,
      },
    );
    if (on)
      for (let i = 0; i < 5; i++)
        k.box(
          w * (0.2 + ((i * 37) % 40) / 100),
          h * 0.035,
          0.001,
          M.glow(i % 2 ? '#ffffff' : '#ffb36b', 1.6),
          {
            at: [-w * 0.18 + ((i * 53) % 30) * 0.002, h * (0.24 + i * 0.13), 0.0162],
            r: 0.0003,
            noGI: true,
          },
        );
  });
  if (stand) {
    k.cyl(0.018, 0.018, 0.17, M.metal('#55555e'), { at: [0, 0.01, -0.03], noGI: true });
    k.cyl(0.1, 0.095, 0.012, M.metal('#55555e'), { at: [0, 0, -0.02] });
  }
}

/* ───────────── the catalogue ───────────── */

export const KINDS: Record<string, KindInfo> = {
  /* Beds */
  bed: {
    label: 'Bed',
    group: 'Beds',
    mount: 'floor',
    size: [1.6, 1.05, 2.1],
    colors: ['#a8744a', '#f1e6d3', '#c98a62', '#f6efe2'],
    build(k, { w, h, d, colors }) {
      const wood = M.wood(colors[0]!);
      const cover = M.fabric(colors[1]!, 'checker', colors[2]!);
      const linen = M.fabric(colors[3] ?? '#f6efe2');
      k.box(w, h, 0.06, wood, { at: [0, h / 2, -d / 2 + 0.03], r: 0.02 });
      for (let i = 0; i < 5; i++)
        k.box(w * 0.17, h * 0.36, 0.02, M.wood(shade(colors[0]!, 0.08)), {
          at: [(i - 2) * w * 0.19, h * 0.76, -d / 2 + 0.066],
          r: 0.008,
          grain: 'y',
          noGI: true,
        });
      k.box(w, 0.2, d - 0.06, wood, { at: [0, 0.2, 0.03], r: 0.015 });
      k.box(w, 0.4, 0.05, wood, { at: [0, 0.2, d / 2 - 0.025], r: 0.018 });
      legs(k, w, d, 0.12, wood, 0.03, 0.05);
      k.box(w - 0.06, 0.24, d - 0.14, linen, { at: [0, 0.39, 0], r: 0.07 });
      drape(k, w + 0.02, 0.2, d * 0.64, cover, [0, 0.475, d * 0.145], 0.012);
      drape(k, w + 0.03, 0.09, d * 0.13, linen, [0, 0.575, -d * 0.17], 0.008);
      const pw = (w - 0.14) / 2;
      if (w > 1.2)
        for (const s of [-1, 1])
          k.pillow(pw, 0.19, 0.44, linen, {
            at: [(s * pw) / 2 + s * 0.02, 0.64, -d / 2 + 0.32],
            rot: [0.5, 0, s * 0.03],
          });
      else
        k.pillow(w * 0.78, 0.19, 0.42, linen, { at: [0, 0.63, -d / 2 + 0.31], rot: [0.5, 0, 0] });
      k.pillow(0.42, 0.15, 0.42, M.fabric(colors[2]!, 'knit'), {
        at: [w * 0.16, 0.74, -d / 2 + 0.52],
        rot: [1.0, 0.1, 0.12],
      });
      k.pillow(0.36, 0.14, 0.36, M.fabric(shade(colors[2]!, 0.22)), {
        at: [-w * 0.14, 0.7, -d / 2 + 0.56],
        rot: [1.0, -0.2, -0.1],
      });
      k.surface(0.575, w * 0.86, d * 0.55, 0, d * 0.17);
    },
  },
  daybed: {
    label: 'Low platform bed',
    group: 'Beds',
    mount: 'floor',
    size: [1.6, 0.8, 2.1],
    colors: ['#9a6b45', '#6f7a4d', '#8c9767', '#f2ead9'],
    build(k, { w, h, d, colors }) {
      const wood = M.wood(colors[0]!);
      k.box(w, 0.09, d, wood, { at: [0, 0.16, 0], r: 0.012 });
      k.box(w * 0.86, 0.12, d * 0.86, M.paint(BLACK), { at: [0, 0.06, 0] });
      k.box(w, h - 0.16, 0.05, M.wood(shade(colors[0]!, 0.05)), {
        at: [0, 0.16 + (h - 0.16) / 2, -d / 2 + 0.025],
        r: 0.012,
      });
      k.box(w - 0.1, 0.22, d - 0.14, M.fabric(colors[3] ?? '#f2ead9'), {
        at: [0, 0.31, 0.02],
        r: 0.07,
      });
      drape(k, w + 0.0, 0.22, d * 0.66, M.fabric(colors[1]!), [0, 0.385, d * 0.15], 0.016);
      drape(k, w + 0.01, 0.1, d * 0.12, M.fabric(colors[2]!), [0, 0.495, -d * 0.18], 0.01);
      const pw = (w - 0.16) / 2;
      for (const s of [-1, 1]) {
        k.pillow(pw, 0.18, 0.46, M.fabric(s < 0 ? colors[2]! : colors[1]!), {
          at: [(s * pw) / 2 + s * 0.02, 0.58, -d / 2 + 0.28],
          rot: [0.75, 0, s * 0.04],
        });
        k.pillow(pw * 0.7, 0.15, 0.36, M.fabric('#f4ecdc', 'knit'), {
          at: [(s * pw) / 2, 0.58, -d / 2 + 0.52],
          rot: [0.72, 0, s * -0.05],
        });
      }
      k.surface(0.5, w * 0.85, d * 0.5, 0, d * 0.2);
    },
  },

  /* Seating */
  sofa: {
    label: 'Sofa',
    group: 'Seating',
    mount: 'floor',
    size: [2, 0.82, 0.92],
    colors: ['#7f9bc4', '#f2b6b0', '#f4e7cf'],
    build: (k, b) => sofa(k, b, b.w > 2.05 ? 3 : 2),
  },
  loveseat: {
    label: 'Loveseat',
    group: 'Seating',
    mount: 'floor',
    size: [1.45, 0.8, 0.86],
    colors: ['#c79ad0', '#f3d9ec', '#f6e6cf'],
    build: (k, b) => sofa(k, b, 2, 0.16),
  },
  armchair: {
    label: 'Armchair',
    group: 'Seating',
    mount: 'floor',
    size: [0.84, 0.84, 0.82],
    colors: ['#d98e5b', '#f3e3c8'],
    build: (k, b) => sofa(k, b, 1, 0.15),
  },
  beanbag: {
    label: 'Bean bag',
    group: 'Seating',
    mount: 'floor',
    size: [0.88, 0.72, 0.92],
    colors: ['#f3c05a'],
    build(k, { w, h, d, colors }) {
      k.add(beanbagShape(w, h, d), M.fabric(colors[0]!, 'linen'));
      k.surface(h * 0.42, w * 0.4, d * 0.34, 0, d * 0.16);
    },
  },
  'office-chair': {
    label: 'Desk chair',
    group: 'Seating',
    mount: 'floor',
    size: [0.62, 0.95, 0.62],
    colors: ['#f0e7d8', '#c9a27c'],
    build(k, { w, h, d, colors }) {
      const f = M.fabric(colors[0]!, 'boucle');
      const metal = M.metal('#8b8c93');
      for (let i = 0; i < 5; i++) {
        const a = (i / 5) * PI * 2;
        const x = Math.sin(a) * w * 0.44;
        const z = Math.cos(a) * d * 0.44;
        k.rod([0, 0.1, 0], [x, 0.06, z], 0.014, metal);
        k.ball(0.026, 0.026, 0.026, M.paint(BLACK), { at: [x, 0.026, z], noGI: true, seg: 12 });
      }
      k.cyl(0.024, 0.02, h * 0.36, metal, { at: [0, 0.08, 0] });
      k.box(w * 0.8, 0.085, d * 0.78, f, { at: [0, h * 0.5, 0.02], r: 0.04 });
      k.box(w * 0.72, h * 0.44, 0.075, f, {
        at: [0, h * 0.78, -d * 0.36],
        rot: [-0.12, 0, 0],
        r: 0.036,
      });
      k.tube(
        [
          [0, h * 0.45, -d * 0.1],
          [0, h * 0.47, -d * 0.42],
          [0, h * 0.7, -d * 0.44],
        ],
        0.014,
        metal,
        { noGI: true },
      );
      for (const s of [-1, 1]) {
        k.tube(
          [
            [s * w * 0.36, h * 0.48, 0],
            [s * w * 0.46, h * 0.55, 0],
            [s * w * 0.46, h * 0.68, 0],
          ],
          0.012,
          metal,
          { noGI: true },
        );
        k.box(0.05, 0.028, d * 0.38, M.wood(colors[1] ?? '#c9a27c'), {
          at: [s * w * 0.46, h * 0.7, 0],
          r: 0.012,
        });
      }
      k.surface(h * 0.545, w * 0.6, d * 0.5, 0, 0.05);
    },
  },
  chair: {
    label: 'Dining chair',
    group: 'Seating',
    mount: 'floor',
    size: [0.46, 0.84, 0.5],
    colors: ['#b98455', '#efe2cc'],
    build(k, { w, h, d, colors }) {
      const wood = M.wood(colors[0]!);
      legs(k, w, d, h * 0.52, wood, 0.017, 0.045, 0.02);
      k.box(w, 0.035, d * 0.92, wood, { at: [0, h * 0.53, 0.01], r: 0.015 });
      k.box(w * 0.88, 0.035, d * 0.8, M.fabric(colors[1]!), {
        at: [0, h * 0.565, 0.015],
        r: 0.016,
      });
      for (const s of [-1, 1])
        k.rod(
          [s * w * 0.42, h * 0.52, -d * 0.42],
          [s * w * 0.44, h * 0.98, -d * 0.48],
          0.014,
          wood,
        );
      k.box(w * 0.98, h * 0.13, 0.022, wood, { at: [0, h * 0.93, -d * 0.475], r: 0.01 });
      k.box(w * 0.9, h * 0.06, 0.018, wood, {
        at: [0, h * 0.75, -d * 0.455],
        r: 0.008,
        noGI: true,
      });
      k.surface(h * 0.585, w * 0.8, d * 0.7);
    },
  },
  stool: {
    label: 'Stool',
    group: 'Seating',
    mount: 'floor',
    size: [0.38, 0.46, 0.38],
    colors: ['#c7935f'],
    build(k, { w, h, d, colors }) {
      const wood = M.wood(colors[0]!);
      legs(k, w * 0.8, d * 0.8, h - 0.03, wood, 0.016, 0.03, 0.035);
      k.cyl(w / 2, w / 2, 0.035, wood, { at: [0, h - 0.035, 0], bevel: 0.012 });
      k.surface(h, w * 0.85, d * 0.85);
    },
  },
  pouf: {
    label: 'Knitted pouf',
    group: 'Seating',
    mount: 'floor',
    size: [0.5, 0.36, 0.5],
    colors: ['#59633c'],
    build(k, { w, h, colors }) {
      k.lathe(
        [
          [0, 0],
          [w * 0.36, 0],
          [w * 0.47, h * 0.18],
          [w * 0.5, h * 0.5],
          [w * 0.46, h * 0.82],
          [w * 0.34, h * 0.98],
          [w * 0.05, h * 0.96],
          [0, h * 0.94],
        ],
        M.fabric(colors[0]!, 'knit'),
      );
      k.surface(h * 0.97, w * 0.6, w * 0.6);
    },
  },

  /* Tables */
  desk: {
    label: 'Desk',
    group: 'Tables',
    mount: 'floor',
    size: [1.4, 0.74, 0.65],
    colors: ['#b27c4d', '#efe6d6'],
    build(k, { w, h, d, colors }) {
      const top = M.wood(colors[0]!);
      const body = colors[1] === colors[0] ? top : M.paint(colors[1]!, 0.45);
      shelfBoard(k, w, 0.036, d, top, 0, h - 0.018, 0);
      const cw = Math.min(0.42, w * 0.32);
      k.box(cw, h - 0.1, d * 0.88, body, {
        at: [w / 2 - cw / 2 - 0.02, 0.06 + (h - 0.1) / 2, -0.01],
        r: 0.008,
      });
      for (let i = 0; i < 3; i++) {
        const dh = (h - 0.14) / 3;
        const y = 0.08 + dh * (i + 0.5);
        k.box(cw - 0.03, dh - 0.014, 0.016, M.paint(shade(colors[1]!, 0.05), 0.42), {
          at: [w / 2 - cw / 2 - 0.02, y, d * 0.43],
          r: 0.005,
          noGI: true,
        });
        k.ball(0.012, 0.012, 0.012, M.metal(BRASS), {
          at: [w / 2 - cw / 2 - 0.02, y + dh * 0.15, d * 0.43 + 0.016],
          seg: 10,
          noGI: true,
        });
      }
      for (const z of [-1, 1])
        k.box(0.045, h - 0.036, 0.045, top, {
          at: [-w / 2 + 0.05, (h - 0.036) / 2, z * (d / 2 - 0.05)],
          grain: 'y',
        });
      k.box(w - cw - 0.1, 0.06, 0.02, top, { at: [-cw / 2, h - 0.08, -d / 2 + 0.05], noGI: true });
    },
  },
  'coffee-table': {
    label: 'Coffee table',
    group: 'Tables',
    mount: 'floor',
    size: [0.95, 0.38, 0.55],
    colors: ['#a46f45'],
    build(k, { w, h, d, colors }) {
      const f = M.wood(colors[0]!);
      shelfBoard(k, w, 0.04, d, f, 0, h - 0.02, 0);
      legs(k, w, d, h - 0.04, f, 0.022, 0.07, 0.02);
      shelfBoard(k, w * 0.8, 0.018, d * 0.72, f, 0, h * 0.4, 0);
    },
  },
  'arch-table': {
    label: 'Chunky low table',
    group: 'Tables',
    mount: 'floor',
    size: [0.95, 0.36, 0.52],
    colors: ['#8fd3b6'],
    build(k, { w, h, d, colors }) {
      const s = new Shape();
      const r = 0.05;
      s.moveTo(-w / 2, 0);
      s.lineTo(-w / 2, h - r);
      s.quadraticCurveTo(-w / 2, h, -w / 2 + r, h);
      s.lineTo(w / 2 - r, h);
      s.quadraticCurveTo(w / 2, h, w / 2, h - r);
      s.lineTo(w / 2, 0);
      s.lineTo(w * 0.27, 0);
      s.lineTo(w * 0.27, h * 0.4);
      s.quadraticCurveTo(w * 0.27, h * 0.72, w * 0.16, h * 0.72);
      s.lineTo(-w * 0.16, h * 0.72);
      s.quadraticCurveTo(-w * 0.27, h * 0.72, -w * 0.27, h * 0.4);
      s.lineTo(-w * 0.27, 0);
      s.closePath();
      k.slab(s, d, M.paint(colors[0]!, 0.42), { at: [0, 0, -d / 2], bevel: 0.022, noGI: true });
      // Three plain boxes describe the arch better than one solid block would.
      const g = M.paint(colors[0]!, 0.42);
      k.box(w - 0.02, h * 0.24, d - 0.02, g, { at: [0, h * 0.87, 0], r: 0.004 });
      for (const q of [-1, 1])
        k.box(w * 0.2, h * 0.6, d - 0.03, g, { at: [q * w * 0.385, h * 0.4, 0], r: 0.004 });
      k.surface(h, w * 0.94, d * 0.92);
    },
  },
  'side-table': {
    label: 'Side table',
    group: 'Tables',
    mount: 'floor',
    size: [0.42, 0.5, 0.42],
    colors: ['#c39061'],
    build(k, { w, h, colors }) {
      const f = M.wood(colors[0]!);
      k.cyl(w / 2, w / 2, 0.026, f, { at: [0, h - 0.026, 0], bevel: 0.009 });
      k.surface(h, w * 0.86, w * 0.86);
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * PI * 2 + 0.4;
        k.rod(
          [Math.sin(a) * w * 0.44, 0, Math.cos(a) * w * 0.44],
          [Math.sin(a) * w * 0.24, h - 0.02, Math.cos(a) * w * 0.24],
          0.013,
          f,
          0.018,
        );
      }
    },
  },
  'dining-table': {
    label: 'Dining table',
    group: 'Tables',
    mount: 'floor',
    size: [1.4, 0.74, 0.8],
    colors: ['#a9744a'],
    build(k, { w, h, d, colors }) {
      const f = M.wood(colors[0]!);
      shelfBoard(k, w, 0.04, d, f, 0, h - 0.02, 0);
      k.box(w * 0.86, 0.07, d * 0.76, f, { at: [0, h - 0.075, 0], noGI: true });
      legs(k, w, d, h - 0.04, f, 0.034, 0.08, 0.02);
    },
  },
  nightstand: {
    label: 'Nightstand',
    group: 'Tables',
    mount: 'floor',
    size: [0.45, 0.52, 0.38],
    colors: ['#a8744a'],
    build(k, { w, h, d, colors }) {
      const f = M.wood(colors[0]!);
      shelfBoard(k, w, 0.024, d, f, 0, h - 0.012, 0);
      legs(k, w, d, 0.13, f, 0.016, 0.035);
      k.box(w - 0.02, h - 0.15, d - 0.02, f, { at: [0, 0.125 + (h - 0.15) / 2, -0.004], r: 0.006 });
      for (const i of [0, 1]) {
        const dh = (h - 0.18) / 2;
        k.box(w - 0.06, dh - 0.012, 0.014, M.wood(shade(colors[0]!, 0.1)), {
          at: [0, 0.145 + dh * (i + 0.5), d / 2 - 0.008],
          r: 0.005,
          noGI: true,
        });
        k.ball(0.012, 0.012, 0.012, M.metal(BRASS), {
          at: [0, 0.145 + dh * (i + 0.5), d / 2 + 0.006],
          seg: 10,
          noGI: true,
        });
      }
    },
  },

  /* Storage */
  bookcase: {
    label: 'Bookcase',
    group: 'Storage',
    mount: 'floor',
    size: [0.8, 1.7, 0.3],
    colors: ['#9a6a43'],
    build(k, { w, h, d, colors, seed }) {
      const f = M.wood(colors[0]!);
      const rand = rng(seed);
      const t = 0.022;
      for (const s of [-1, 1])
        k.box(t, h, d, f, { at: [s * (w / 2 - t / 2), h / 2, 0], grain: 'y' });
      k.box(w - t, h - 0.02, 0.01, M.wood(shade(colors[0]!, -0.15)), {
        at: [0, h / 2, -d / 2 + 0.006],
        grain: 'y',
      });
      const n = Math.max(2, Math.round(h / 0.36));
      const gap = (h - t) / n;
      for (let i = 0; i <= n; i++) {
        const y = t / 2 + gap * i;
        shelfBoard(k, w - t * 2, t, d - 0.012, f, 0, y, 0.004);
        if (i === n) break;
        const base = y + t / 2;
        const a = -w / 2 + t + 0.01;
        const b = w / 2 - t - 0.01;
        const cut = a + (b - a) * (0.4 + rand() * 0.35);
        if (i % 2) {
          books(k, a, cut, base, 0.01, gap - t - 0.02, d * 0.75, rand);
          trinket(k, (cut + b) / 2, base, 0.02, Math.min(gap * 0.62, (b - cut) * 0.8), rand);
        } else {
          books(k, cut, b, base, 0.01, gap - t - 0.02, d * 0.75, rand);
          trinket(k, (cut + a) / 2, base, 0.02, Math.min(gap * 0.62, (cut - a) * 0.8), rand);
        }
      }
    },
  },
  'cube-shelf': {
    label: 'Cube shelf',
    group: 'Storage',
    mount: 'floor',
    size: [0.8, 0.8, 0.34],
    colors: ['#b98455'],
    build(k, { w, h, d, colors, seed }) {
      const f = M.wood(colors[0]!);
      const rand = rng(seed);
      const t = 0.024;
      const cols = Math.max(1, Math.round(w / 0.4));
      const rows = Math.max(1, Math.round(h / 0.4));
      k.box(w - 0.01, h - 0.01, 0.01, M.wood(shade(colors[0]!, -0.18)), {
        at: [0, h / 2, -d / 2 + 0.006],
      });
      for (let i = 0; i <= cols; i++)
        k.box(t, h, d, f, { at: [-w / 2 + t / 2 + ((w - t) * i) / cols, h / 2, 0], grain: 'y' });
      for (let j = 0; j <= rows; j++) shelfBoard(k, w, t, d, f, 0, t / 2 + ((h - t) * j) / rows, 0);
      const cw = (w - t) / cols;
      const ch = (h - t) / rows;
      for (let i = 0; i < cols; i++)
        for (let j = 0; j < rows; j++) {
          const x = -w / 2 + t / 2 + cw * (i + 0.5);
          const y = t + ch * j;
          if ((i + j) % 2 === 0)
            books(k, x - cw / 2 + t, x + cw / 2 - t, y, 0.02, ch - t - 0.03, d * 0.75, rand);
          else trinket(k, x, y, 0.02, Math.min(cw, ch) * 0.6, rand);
        }
    },
  },
  'ladder-shelf': {
    label: 'Ladder shelf',
    group: 'Storage',
    mount: 'floor',
    size: [0.6, 1.65, 0.42],
    colors: ['#c58a55'],
    build(k, { w, h, d, colors, seed }) {
      const f = M.wood(colors[0]!);
      const rand = rng(seed);
      for (const s of [-1, 1]) {
        k.rod(
          [s * (w / 2 - 0.018), 0, d / 2 - 0.02],
          [s * (w / 2 - 0.018), h, -d / 2 + 0.02],
          0.018,
          f,
        );
        k.rod(
          [s * (w / 2 - 0.018), 0, -d / 2 + 0.03],
          [s * (w / 2 - 0.018), h * 0.96, -d / 2 + 0.02],
          0.014,
          f,
        );
      }
      for (let i = 0; i < 4; i++) {
        const t = 0.12 + i * 0.255;
        const dep = d * (0.92 - t * 0.72);
        const y = h * t;
        shelfBoard(k, w - 0.05, 0.022, dep, f, 0, y, -d / 2 + dep / 2 + 0.02);
        if (i !== 2) trinket(k, -w * 0.2, y + 0.011, -d / 2 + dep / 2 + 0.02, 0.17, rand);
        if (i !== 3) trinket(k, w * 0.18, y + 0.011, -d / 2 + dep / 2 + 0.02, 0.15, rand);
      }
    },
  },
  'low-cabinet': {
    label: 'Low book cabinet',
    group: 'Storage',
    mount: 'floor',
    size: [1.8, 0.62, 0.34],
    colors: ['#6d4a33'],
    build(k, { w, h, d, colors, seed }) {
      const f = M.wood(colors[0]!);
      const rand = rng(seed);
      const t = 0.026;
      shelfBoard(k, w, t, d, f, 0, h - t / 2, 0);
      k.box(w - 0.02, t, d - 0.01, f, { at: [0, t / 2 + 0.03, 0] });
      k.box(w - 0.02, h - 0.03, 0.01, M.wood(shade(colors[0]!, -0.2)), {
        at: [0, h / 2, -d / 2 + 0.006],
      });
      const n = Math.max(1, Math.round(w / 0.45));
      const cw = (w - t) / n;
      for (let i = 0; i <= n; i++)
        k.box(t, h - t, d - 0.01, f, { at: [-w / 2 + t / 2 + cw * i, (h - t) / 2, 0], grain: 'y' });
      for (let i = 0; i < n; i++) {
        const x = -w / 2 + t / 2 + cw * (i + 0.5);
        const mid = h * 0.52;
        k.box(cw - t, 0.016, d - 0.03, f, { at: [x, mid, 0] });
        books(k, x - cw / 2 + t, x + cw / 2 - t * 1.4, 0.03 + t, 0.01, mid - 0.08, d * 0.72, rand);
        if (i % 2)
          books(k, x - cw / 2 + t, x + cw * 0.2, mid + 0.008, 0.01, h - mid - 0.06, d * 0.7, rand);
        else trinket(k, x, mid + 0.008, 0.03, (h - mid) * 0.6, rand);
      }
    },
  },
  'tv-stand': {
    label: 'Media unit',
    group: 'Storage',
    mount: 'floor',
    size: [1.6, 0.42, 0.38],
    colors: ['#7a5138'],
    build(k, { w, h, d, colors, seed }) {
      const f = M.wood(colors[0]!);
      const rand = rng(seed);
      shelfBoard(k, w, 0.03, d, f, 0, h - 0.015, 0);
      k.box(w, 0.028, d, f, { at: [0, 0.11, 0] });
      k.box(w - 0.01, h - 0.12, 0.012, M.wood(shade(colors[0]!, -0.2)), {
        at: [0, 0.11 + (h - 0.12) / 2, -d / 2 + 0.007],
      });
      for (const x of [-1, -0.33, 0.33, 1])
        k.box(0.026, h - 0.12, d, f, {
          at: [x * (w / 2 - 0.013), 0.11 + (h - 0.12) / 2, 0],
          grain: 'y',
        });
      legs(k, w, d, 0.1, M.metal(BLACK), 0.013, 0.07);
      books(k, -w * 0.31, -w * 0.05, 0.125, 0, h - 0.2, d * 0.7, rand);
      for (const s of [-1, 1])
        k.box(w * 0.3, h - 0.18, 0.014, M.wood(shade(colors[0]!, 0.14)), {
          at: [s * w * 0.33, 0.12 + (h - 0.16) / 2, d / 2 - 0.006],
          noGI: true,
        });
    },
  },
  dresser: {
    label: 'Chest of drawers',
    group: 'Storage',
    mount: 'floor',
    size: [0.9, 0.82, 0.45],
    colors: ['#c49468'],
    build(k, { w, h, d, colors }) {
      const f = M.wood(colors[0]!);
      shelfBoard(k, w, 0.028, d, f, 0, h - 0.014, 0);
      legs(k, w, d, 0.12, f, 0.02, 0.05);
      k.box(w - 0.02, h - 0.13, d - 0.03, f, { at: [0, 0.1 + (h - 0.13) / 2, -0.006] });
      const dh = (h - 0.16) / 3;
      for (let i = 0; i < 3; i++)
        for (const s of [-1, 1]) {
          k.box(w / 2 - 0.03, dh - 0.016, 0.018, M.wood(shade(colors[0]!, 0.09)), {
            at: [(s * w) / 4, 0.115 + dh * (i + 0.5), d / 2 - 0.014],
            r: 0.006,
            noGI: true,
          });
          k.ball(0.013, 0.013, 0.013, M.metal(BRASS), {
            at: [(s * w) / 4, 0.115 + dh * (i + 0.5), d / 2 + 0.004],
            seg: 10,
            noGI: true,
          });
        }
    },
  },
  wardrobe: {
    label: 'Wardrobe',
    group: 'Storage',
    mount: 'floor',
    size: [1, 1.95, 0.58],
    colors: ['#d9c3a3'],
    build(k, { w, h, d, colors }) {
      const f = M.wood(colors[0]!);
      k.box(w, h - 0.08, d - 0.02, f, { at: [0, 0.08 + (h - 0.08) / 2, -0.01], grain: 'y' });
      k.box(w - 0.06, 0.08, d - 0.08, M.wood(shade(colors[0]!, -0.3)), { at: [0, 0.04, 0] });
      for (const s of [-1, 1]) {
        k.box(w / 2 - 0.014, h - 0.13, 0.02, M.wood(shade(colors[0]!, 0.06)), {
          at: [(s * w) / 4, 0.1 + (h - 0.13) / 2, d / 2 - 0.012],
          grain: 'y',
          r: 0.006,
          noGI: true,
        });
        k.rod(
          [s * 0.035, h * 0.48, d / 2 + 0.012],
          [s * 0.035, h * 0.58, d / 2 + 0.012],
          0.006,
          M.metal(BRASS),
        );
      }
      k.surface(h, w * 0.94, d * 0.9);
    },
  },
  basket: {
    label: 'Woven basket',
    group: 'Storage',
    mount: 'floor',
    size: [0.4, 0.34, 0.4],
    colors: ['#c79a62', '#efe3cd'],
    build(k, { w, h, colors }) {
      const f = M.fabric(colors[0]!, 'knit', shade(colors[0]!, -0.35));
      k.lathe(
        [
          [0, 0],
          [w * 0.4, 0],
          [w * 0.47, h * 0.3],
          [w * 0.5, h * 0.7],
          [w * 0.47, h * 0.9],
          [w * 0.43, h * 0.9],
          [w * 0.42, h * 0.55],
          [0, h * 0.5],
        ],
        f,
      );
      k.pillow(w * 0.8, h * 0.4, w * 0.74, M.fabric(colors[1]!, 'boucle'), { at: [0, h * 0.8, 0] });
    },
  },

  /* Lights */
  'floor-lamp': {
    label: 'Shaded floor lamp',
    group: 'Lights',
    mount: 'floor',
    size: [0.42, 1.5, 0.42],
    colors: ['#f7e3bf', '#b98455'],
    light: true,
    build(k, { w, h, colors, on }) {
      const wood = M.wood(colors[1]!);
      const sh = 0.3;
      for (let i = 0; i < 3; i++) {
        const a = (i / 3) * PI * 2;
        k.rod(
          [Math.sin(a) * w * 0.42, 0, Math.cos(a) * w * 0.42],
          [Math.sin(a) * 0.02, h - sh * 0.8, Math.cos(a) * 0.02],
          0.011,
          wood,
          0.013,
        );
      }
      k.lathe(
        [
          [w * 0.5, h - sh],
          [w * 0.36, h],
          [w * 0.352, h],
          [w * 0.492, h - sh],
        ],
        on ? { ...M.glow(colors[0]!, 1.7), layer: 'linen' } : M.fabric(colors[0]!),
        { noGI: on },
      );
      bulb(k, 0.04, [0, h - sh * 0.55, 0], '#ffd59a', on);
      if (on) k.lamp([0, h - sh * 0.62, 0], '#ffb469', 3.1, 0.09);
    },
  },
  'reading-lamp': {
    label: 'Reading lamp',
    group: 'Lights',
    mount: 'floor',
    size: [0.42, 1.4, 0.3],
    colors: ['#2b2a2e', '#f4dfb8'],
    light: true,
    build(k, { w, h, d, colors, on }) {
      const f = M.paint(colors[0]!, 0.42);
      const r = d / 2;
      k.cyl(r * 0.92, r * 0.9, 0.024, f, { at: [-w / 2 + r, 0, 0] });
      const x = -w / 2 + r;
      k.tube(
        [
          [x, 0.02, 0],
          [x, h * 0.5, 0],
          [x, h * 0.86, 0],
          [x + 0.03, h * 0.95, 0],
          [x + 0.1, h * 0.965, 0],
        ],
        0.0095,
        f,
        { seg: 40, noGI: true },
      );
      k.group({ at: [x + 0.1, h * 0.965, 0], rot: [0, 0, 0.62] }, () => {
        k.lathe(
          [
            [0.022, 0.04],
            [0.04, 0.02],
            [0.05, -0.03],
            [0.092, -0.14],
            [0.088, -0.14],
            [0.046, -0.03],
            [0, -0.01],
          ],
          f,
          { noGI: true },
        );
        bulb(k, 0.036, [0, -0.1, 0], '#ffe0ac', on);
        if (on) k.lamp([0.0, -0.2, 0], '#ffbd78', 2.6, 0.05);
      });
    },
  },
  'table-lamp': {
    label: 'Table lamp',
    group: 'Lights',
    mount: 'surface',
    size: [0.26, 0.4, 0.26],
    colors: ['#fbe6c4', '#d98e6a'],
    light: true,
    build(k, { w, h, colors, on }) {
      k.group({}, () => vase(k, w * 0.3, h * 0.6, colors[1]!));
      k.lathe(
        [
          [w * 0.5, h * 0.52],
          [w * 0.3, h],
          [w * 0.29, h],
          [w * 0.488, h * 0.52],
        ],
        on ? { ...M.glow(colors[0]!, 1.8), layer: 'linen' } : M.fabric(colors[0]!),
        { noGI: on },
      );
      bulb(k, 0.026, [0, h * 0.72, 0], '#ffd59a', on);
      if (on) k.lamp([0, h * 0.7, 0], '#ffae62', 1.5, 0.05);
    },
  },
  'desk-lamp': {
    label: 'Desk lamp',
    group: 'Lights',
    mount: 'surface',
    size: [0.32, 0.42, 0.18],
    colors: ['#f4efe5', '#c9a25e'],
    light: true,
    build(k, { w, h, colors, on }) {
      const f = M.paint(colors[0]!, 0.35);
      const x = -w * 0.3;
      k.cyl(0.075, 0.07, 0.018, f, { at: [x, 0, 0] });
      k.rod([x, 0.015, 0], [x - 0.03, h * 0.55, 0], 0.007, M.metal(colors[1]!));
      k.rod([x - 0.03, h * 0.55, 0], [w * 0.16, h * 0.93, 0], 0.007, M.metal(colors[1]!));
      k.group({ at: [w * 0.18, h * 0.93, 0], rot: [0, 0, 0.35] }, () => {
        k.lathe(
          [
            [0.014, 0.03],
            [0.026, 0.02],
            [0.075, -0.075],
            [0.071, -0.075],
            [0.02, 0.01],
            [0, 0.012],
          ],
          f,
          { noGI: true },
        );
        bulb(k, 0.022, [0, -0.045, 0], '#ffe0ac', on);
        if (on) k.lamp([0, -0.1, 0], '#ffbd78', 0.9, 0.035);
      });
    },
  },
  pendant: {
    label: 'Pendant lamp',
    group: 'Lights',
    mount: 'ceiling',
    size: [0.38, 0.95, 0.38],
    colors: ['#b9b9bb'],
    light: true,
    build(k, { w, h, colors, on }) {
      const f = M.paint(colors[0]!, 0.38);
      const r = w / 2;
      const s = r * 1.05;
      k.lathe(
        [
          [r, 0],
          [r * 0.985, 0.012],
          [r * 0.7, s * 0.42],
          [r * 0.36, s * 0.66],
          [r * 0.2, s * 0.74],
          [r * 0.19, s * 1.02],
          [r * 0.1, s * 1.08],
          [0, s * 1.08],
        ],
        f,
        { noGI: true },
      );
      k.lathe(
        [
          [0, s * 0.7],
          [r * 0.33, s * 0.63],
          [r * 0.67, s * 0.4],
          [r * 0.95, 0.012],
          [r, 0],
        ],
        on ? M.glow('#ffe7c2', 0.9) : M.paint('#f7f2e8'),
        { noGI: true },
      );
      bulb(k, 0.042, [0, s * 0.34, 0], '#ffdca8', on);
      k.rod([0, s, 0], [0, h - 0.02, 0], 0.0035, M.paint(INK));
      k.cyl(0.05, 0.05, 0.025, f, { at: [0, h - 0.025, 0], noGI: true });
      if (on) k.lamp([0, -0.03, 0], '#ffb96f', 3.4, 0.09);
    },
  },
  'paper-lantern': {
    label: 'Paper lantern',
    group: 'Lights',
    mount: 'ceiling',
    size: [0.46, 0.85, 0.46],
    colors: ['#fff1d8'],
    light: true,
    build(k, { w, h, colors, on }) {
      const r = w / 2;
      k.ball(
        r,
        r * 0.92,
        r,
        on ? { ...M.glow(colors[0]!, 1.6), layer: 'linen' } : M.fabric(colors[0]!),
        { at: [0, r * 0.92, 0], noGI: on, seg: 36 },
      );
      for (let i = 1; i < 8; i++) {
        const t = -1 + (i / 8) * 2;
        k.torus(r * Math.sqrt(1 - t * t) * 1.002, 0.0022, M.paint(shade(colors[0]!, -0.2)), {
          at: [0, r * 0.92 * (1 + t), 0],
          rot: [PI / 2, 0, 0],
          noGI: true,
        });
      }
      k.rod([0, r * 1.8, 0], [0, h, 0], 0.003, M.paint(INK));
      if (on) k.lamp([0, r * 0.92, 0], '#ffc182', 3.0, r * 0.8);
    },
  },
  'string-lights': {
    label: 'String lights',
    group: 'Lights',
    mount: 'wall',
    size: [2, 0.42, 0.05],
    colors: ['#ffd48a'],
    light: true,
    build(k, { w, h, d, colors, on }) {
      const swags = Math.max(1, Math.round(w / 0.75));
      const pts: [number, number, number][] = [];
      for (let i = 0; i <= swags * 8; i++) {
        const t = i / (swags * 8);
        const local = (t * swags) % 1;
        const sag = 4 * local * (1 - local);
        pts.push([-w / 2 + w * t, h - 0.02 - sag * h * 0.72, d * 0.4]);
      }
      k.tube(pts, 0.0026, M.paint('#5b4a3a'), { seg: pts.length * 3, noGI: true });
      pts.forEach(([x, y, z], i) => {
        if (i % 2 || i === 0) return;
        k.ball(0.014, 0.019, 0.014, on ? M.glow(colors[0]!, 8) : M.gloss('#efe6d3'), {
          at: [x, y - 0.026, z],
          seg: 10,
          noGI: true,
        });
      });
      if (on)
        for (let i = 0; i < Math.min(2, swags); i++)
          k.lamp(
            [(-0.25 + 0.5 * i) * w * (swags > 1 ? 1 : 0), h * 0.45, 0.12],
            '#ffae5a',
            0.55,
            0.16,
            false,
          );
    },
  },
  'neon-strip': {
    label: 'LED strip',
    group: 'Lights',
    mount: 'wall',
    size: [2.4, 0.5, 0.03],
    colors: ['#b45cff'],
    light: true,
    build(k, { w, h, d, colors, on }) {
      const pts: [number, number, number][] = [];
      const n = 26;
      for (let i = 0; i <= n; i++) {
        const t = i / n;
        pts.push([
          -w / 2 + w * t,
          h * (0.5 + 0.42 * Math.sin(t * PI * 2 * Math.max(1, Math.round(w / 1.5)))),
          d * 0.5,
        ]);
      }
      const core = `#${new Color(colors[0]!).lerp(new Color('#ffffff'), 0.35).getHexString()}`;
      k.tube(pts, 0.011, on ? M.glow(core, 6) : M.gloss('#efeaf4'), { seg: 160, noGI: true });
      if (on)
        for (const s of [-0.3, 0.3]) k.lamp([w * s, h * 0.5, 0.16], colors[0]!, 1.5, 0.22, false);
    },
  },
  'wall-lamp': {
    label: 'Wall lantern',
    group: 'Lights',
    mount: 'wall',
    size: [0.18, 0.34, 0.24],
    colors: ['#2b2a2e', '#ffdc9f'],
    light: true,
    build(k, { w, h, d, colors, on }) {
      const f = M.metal(colors[0]!, 0.45);
      k.cyl(0.045, 0.045, 0.014, f, { at: [0, h * 0.8, 0], rot: [PI / 2, 0, 0], noGI: true });
      k.tube(
        [
          [0, h * 0.8, 0.01],
          [0, h * 0.93, d * 0.35],
          [0, h * 0.92, d * 0.6],
        ],
        0.007,
        f,
        { noGI: true },
      );
      k.lathe(
        [
          [w * 0.26, 0],
          [w * 0.42, h * 0.1],
          [w * 0.5, h * 0.42],
          [w * 0.36, h * 0.72],
          [w * 0.12, h * 0.86],
          [0, h * 0.88],
        ],
        on ? M.glow(colors[1]!, 1.9) : M.gloss('#f5ecd9'),
        { at: [0, 0, d - w / 2], noGI: true },
      );
      if (on) k.lamp([0, h * 0.36, d - w / 2], '#ffb265', 1.7, 0.07);
    },
  },
  candle: {
    label: 'Candle in glass',
    group: 'Lights',
    mount: 'surface',
    size: [0.08, 0.1, 0.08],
    colors: ['#8c7f78', '#f6ead6'],
    light: true,
    build(k, { w, h, colors, on }) {
      const r = w / 2;
      k.lathe(
        [
          [0, 0],
          [r * 0.94, 0],
          [r, h * 0.05],
          [r, h * 0.98],
          [r * 0.94, h],
          [r * 0.9, h * 0.97],
          [r * 0.9, h * 0.68],
          [0, h * 0.68],
        ],
        M.gloss(colors[0]!, 0.12),
      );
      k.cyl(
        r * 0.89,
        r * 0.89,
        h * 0.02,
        on ? { ...M.glow(colors[1]!, 0.5) } : M.paint(colors[1]!),
        { at: [0, h * 0.67, 0], noGI: true },
      );
      k.rod([0, h * 0.68, 0], [0, h * 0.78, 0], 0.0012, M.paint('#2a2420'));
      if (on) {
        k.lathe(
          [
            [0, 0],
            [0.0042, 0.004],
            [0.0048, 0.009],
            [0.002, 0.019],
            [0, 0.025],
          ],
          M.glow('#ffb347', 14),
          { at: [0, h * 0.77, 0], noGI: true, seg: 12 },
        );
        k.lamp([0, h + 0.03, 0], '#ff9a45', 0.22, 0.025, false);
      }
    },
  },

  /* Plants */
  monstera: {
    label: 'Monstera',
    group: 'Plants',
    mount: 'floor',
    size: [0.75, 1.05, 0.75],
    colors: ['#4f7d4a', '#e8dcc8'],
    build(k, { w, h, colors, seed }) {
      const rand = rng(seed);
      pot(k, w * 0.24, h * 0.28, colors[1]!);
      for (let i = 0; i < 13; i++) {
        const a = i * 2.4;
        const up = 0.34 + (i / 13) * 0.6;
        const reach = w * (0.42 - up * 0.2) * (0.8 + rand() * 0.4);
        const tip: [number, number, number] = [
          Math.sin(a) * reach,
          h * (0.24 + up * 0.62),
          Math.cos(a) * reach,
        ];
        k.tube(
          [[0, h * 0.24, 0], [tip[0] * 0.35, h * (0.24 + up * 0.4), tip[2] * 0.35], tip],
          0.0055,
          M.leaf(shade(colors[0]!, -0.1)),
          { noGI: true },
        );
        const s = 0.24 + rand() * 0.1;
        const g = leafCut(s, s * 1.15, rand);
        k.add(g, M.leaf(i % 3 ? colors[0]! : shade(colors[0]!, 0.18)), {
          at: tip,
          rot: [1.05 + rand() * 0.4, a, 0],
          gi: 0.55,
          noGI: i % 2 > 0,
        });
      }
    },
  },
  'snake-plant': {
    label: 'Snake plant',
    group: 'Plants',
    mount: 'floor',
    size: [0.36, 0.8, 0.36],
    colors: ['#57784a', '#d8896a'],
    build(k, { w, h, colors, seed }) {
      const rand = rng(seed);
      pot(k, w * 0.4, h * 0.3, colors[1]!);
      for (let i = 0; i < 13; i++) {
        const a = i * 2.4;
        const r = w * 0.2 * Math.sqrt(i / 13);
        k.add(
          leaf(0.062, h * (0.48 + rand() * 0.26), 0.16 + rand() * 0.15, 0.5),
          M.leaf(i % 2 ? colors[0]! : '#8da25d'),
          {
            at: [Math.sin(a) * r, h * 0.24, Math.cos(a) * r],
            rot: [0.05 + rand() * 0.16, a, 0],
            gi: 0.7,
            noGI: i % 3 > 0,
          },
        );
      }
    },
  },
  'olive-tree': {
    label: 'Little olive tree',
    group: 'Plants',
    mount: 'floor',
    size: [0.8, 1.55, 0.8],
    colors: ['#7d8f62', '#e6d6c1'],
    build(k, { w, h, colors, seed }) {
      const rand = rng(seed);
      pot(k, w * 0.23, h * 0.2, colors[1]!);
      const bark = M.wood('#8c6c50');
      k.tube(
        [
          [0, h * 0.16, 0],
          [0.02, h * 0.38, 0.01],
          [-0.015, h * 0.56, 0],
          [0.01, h * 0.75, 0],
        ],
        0.016,
        bark,
        { grain: 'y', noGI: true },
      );
      for (let i = 0; i < 15; i++) {
        const a = i * 2.4;
        const y = h * (0.46 + (i / 15) * 0.42);
        const reach = w * 0.42 * Math.sin(PI * (0.25 + (i / 15) * 0.65)) * (0.75 + rand() * 0.35);
        const tip: [number, number, number] = [
          Math.sin(a) * reach,
          y + h * 0.11,
          Math.cos(a) * reach,
        ];
        k.tube([[0, y - 0.02, 0], [tip[0] * 0.5, y + h * 0.075, tip[2] * 0.5], tip], 0.0038, bark, {
          noGI: true,
        });
        for (let j = 0; j < 13; j++) {
          const t = 0.3 + (j / 13) * 0.75;
          k.add(leaf(0.03, 0.1 + rand() * 0.03, 0.4, 0.2), M.leaf(j % 3 ? colors[0]! : '#a5b288'), {
            at: [tip[0] * t, y + h * 0.105 * Math.min(1, t * 1.1), tip[2] * t],
            rot: [0.5 + rand() * 0.9, a + (j % 2 ? 1.1 : -1.1) + rand() * 0.5, 0],
            noGI: true,
          });
        }
      }
      k.surface(0, 0, 0);
    },
  },
  fern: {
    label: 'Potted fern',
    group: 'Plants',
    mount: 'surface',
    size: [0.36, 0.32, 0.36],
    colors: ['#5f8f4e', '#e2a07c'],
    build(k, { w, h, colors, seed }) {
      const rand = rng(seed);
      pot(k, w * 0.23, h * 0.44, colors[1]!);
      foliage(
        k,
        26,
        h * 0.38,
        w,
        w * 0.17,
        h * 0.72,
        [colors[0]!, shade(colors[0]!, 0.18), shade(colors[0]!, -0.12)],
        rand,
        1.4,
      );
    },
  },
  'trailing-plant': {
    label: 'Trailing ivy',
    group: 'Plants',
    mount: 'surface',
    size: [0.34, 0.34, 0.3],
    colors: ['#6f9a58', '#efe4d2'],
    build(k, { w, h, colors, seed }) {
      const rand = rng(seed);
      pot(k, w * 0.24, h * 0.42, colors[1]!);
      foliage(
        k,
        34,
        h * 0.36,
        w,
        w * 0.2,
        h * 0.5,
        [colors[0]!, shade(colors[0]!, 0.2)],
        rand,
        1.9,
      );
    },
  },
  'hanging-plant': {
    label: 'Hanging ivy',
    group: 'Plants',
    mount: 'wall',
    size: [0.4, 0.75, 0.24],
    colors: ['#6d9856', '#e9ddc9', '#a9764b'],
    build(k, { w, h, d, colors, seed }) {
      const rand = rng(seed);
      k.box(w * 0.7, 0.02, d * 0.8, M.wood(colors[2]!), { at: [0, h * 0.66, d * 0.4] });
      k.group({ at: [0, h * 0.67, d * 0.42] }, () => {
        pot(k, d * 0.3, h * 0.17, colors[1]!);
        foliage(
          k,
          20,
          h * 0.14,
          w,
          0.07,
          h * 0.19,
          [colors[0]!, shade(colors[0]!, 0.2)],
          rand,
          1.6,
        );
      });
      for (let i = 0; i < 8; i++) {
        const x = (i / 7 - 0.5) * w * 0.75;
        const len = h * (0.3 + rand() * 0.36);
        const z = d * (0.62 + rand() * 0.25);
        const y0 = h * 0.8;
        k.tube(
          [
            [x * 0.4, y0, d * 0.45],
            [x * 0.8, y0 - 0.02, z],
            [x, y0 - len * 0.5, z + 0.01],
            [x + (rand() - 0.5) * 0.05, y0 - len, z],
          ],
          0.0022,
          M.leaf(shade(colors[0]!, -0.15)),
          { noGI: true },
        );
        const n = Math.round(len / 0.035);
        for (let j = 0; j < n; j++)
          k.add(
            leaf(0.042, 0.052, 0.4, 0.1),
            M.leaf(j % 3 ? colors[0]! : shade(colors[0]!, 0.24)),
            {
              at: [x + (j % 2 ? 0.012 : -0.012), y0 - 0.02 - (j / n) * len, z + 0.004],
              rot: [2.3 + rand() * 0.4, (j % 2 ? 0.9 : -0.9) + rand() * 0.4, 0],
              noGI: true,
            },
          );
      }
    },
  },
  cactus: {
    label: 'Little cactus',
    group: 'Plants',
    mount: 'surface',
    size: [0.14, 0.2, 0.14],
    colors: ['#6f9a6b', '#f0b9a0'],
    build(k, { w, h, colors }) {
      pot(k, w * 0.42, h * 0.42, colors[1]!);
      k.ball(
        w * 0.24,
        h * 0.34,
        w * 0.24,
        M.fabric(colors[0]!, 'stripes', shade(colors[0]!, 0.12)),
        { at: [0, h * 0.64, 0] },
      );
      k.ball(w * 0.12, h * 0.15, w * 0.12, M.leaf(colors[0]!), {
        at: [w * 0.27, h * 0.68, 0],
        noGI: true,
      });
      for (let i = 0; i < 6; i++)
        k.ball(w * 0.05, w * 0.045, w * 0.05, M.paint('#f48aa0'), {
          at: [Math.sin(i) * w * 0.05, h * 0.97, Math.cos(i) * w * 0.05],
          noGI: true,
          seg: 8,
        });
    },
  },

  /* Rugs */
  rug: {
    label: 'Patterned rug',
    group: 'Rugs',
    mount: 'rug',
    size: [2, 0.014, 1.4],
    colors: ['#efe2cb', '#b7694a'],
    build(k, { w, h, d, colors }) {
      k.box(w, h, d, M.fabric(colors[0]!, 'ornament', colors[1]!), { at: [0, h / 2, 0], r: 0.006 });
    },
  },
  'plain-rug': {
    label: 'Woven rug',
    group: 'Rugs',
    mount: 'rug',
    size: [1.9, 0.018, 1.3],
    colors: ['#d8cbb4'],
    build(k, { w, h, d, colors }) {
      k.box(w - 0.08, h, d, M.fabric(colors[0]!, 'boucle'), { at: [0, h / 2, 0], r: 0.008 });
      for (let i = 0; i < Math.round(d / 0.028); i++)
        for (const s of [-1, 1])
          k.box(0.04, 0.004, 0.009, M.fabric(shade(colors[0]!, 0.15)), {
            at: [s * (w / 2 - 0.02), 0.003, -d / 2 + 0.02 + i * 0.028],
            noGI: true,
            r: 0.0015,
          });
    },
  },
  'wavy-rug': {
    label: 'Wavy rug',
    group: 'Rugs',
    mount: 'rug',
    size: [1.8, 0.018, 1.25],
    colors: ['#cdb8ff', '#f4ecff'],
    build(k, { w, h, d, colors }) {
      k.slab(wavyShape(w, d), h, M.fabric(colors[0]!, 'waves', colors[1]!), {
        rot: [-PI / 2, 0, 0],
        bevel: 0.006,
        noGI: true,
      });
      k.box(w * 0.9, h * 0.5, d * 0.88, M.fabric(colors[0]!, 'waves', colors[1]!), {
        at: [0, h * 0.3, 0],
        r: 0.004,
      });
    },
  },
  'round-rug': {
    label: 'Round rug',
    group: 'Rugs',
    mount: 'rug',
    size: [1.2, 0.02, 1.2],
    colors: ['#f0dcc8', '#e3b8a0'],
    build(k, { w, h, colors }) {
      k.cyl(w / 2, w / 2, h, M.fabric(colors[0]!, 'boucle'), { seg: 64, bevel: 0.008 });
      for (const t of [0.44, 0.3, 0.16])
        k.torus(w * t, 0.007, M.fabric(colors[1]!, 'boucle'), {
          at: [0, h * 0.8, 0],
          rot: [PI / 2, 0, 0],
          noGI: true,
        });
    },
  },

  /* Walls */
  poster: {
    label: 'Art poster',
    group: 'Walls',
    mount: 'wall',
    size: [0.42, 0.59, 0.02],
    colors: ['#2b2a2e'],
    build(k, b) {
      const { w, h, d } = b;
      k.box(w, h, d * 0.85, M.wood(b.colors[0]!), { at: [0, h / 2, d * 0.42], r: 0.004 });
      k.group({ at: [0, h * 0.035, 0] }, () => artwork(k, w * 0.92, h * 0.93, d * 0.86, b));
    },
  },
  'photo-wall': {
    label: 'Little gallery',
    group: 'Walls',
    mount: 'wall',
    size: [0.9, 0.7, 0.025],
    colors: ['#c39061'],
    build(k, b) {
      const { w, h, d } = b;
      const cells: [number, number, number, number][] = [
        [-0.3, 0.52, 0.36, 0.46],
        [0.12, 0.62, 0.4, 0.38],
        [-0.3, 0.02, 0.4, 0.42],
        [0.06, 0.1, 0.26, 0.44],
        [0.36, 0.06, 0.28, 0.46],
      ];
      cells.forEach(([x, y, fw, fh], i) =>
        k.group({ at: [x * w, y * h, 0] }, () => {
          k.box(fw * w, fh * h, d * 0.8, M.wood(i % 2 ? '#efe6d6' : b.colors[0]!), {
            at: [0, (fh * h) / 2, d * 0.4],
            r: 0.004,
          });
          k.group({ at: [0, fh * h * 0.1, 0] }, () =>
            artwork(k, fw * w * 0.8, fh * h * 0.8, d * 0.82, {
              ...b,
              colors: [],
              seed: b.seed + i,
            }),
          );
        }),
      );
    },
  },
  'wall-shelf': {
    label: 'Wall shelf',
    group: 'Walls',
    mount: 'wall',
    size: [0.9, 0.2, 0.22],
    colors: ['#a9764b'],
    build(k, { w, h, d, colors }) {
      const f = M.wood(colors[0]!);
      shelfBoard(k, w, 0.028, d, f, 0, h - 0.014, d / 2);
      for (const s of [-1, 1])
        k.slab(
          outline([
            [0, 0],
            [0, h - 0.028],
            [d * 0.8, h - 0.028],
          ]),
          0.02,
          f,
          { at: [s * w * 0.36 + 0.01, 0, 0], rot: [0, -PI / 2, 0], bevel: 0.003, noGI: true },
        );
    },
  },
  'book-shelf-wall': {
    label: 'Shelf of books',
    group: 'Walls',
    mount: 'wall',
    size: [1, 0.36, 0.22],
    colors: ['#a9764b'],
    build(k, { w, h, d, colors, seed }) {
      const f = M.wood(colors[0]!);
      const rand = rng(seed);
      k.box(w, 0.026, d, f, { at: [0, 0.013, d / 2] });
      books(k, -w / 2 + 0.03, -w * 0.06, 0.026, d * 0.5, h - 0.03, d * 0.8, rand);
      trinket(k, w * 0.06, 0.026, d * 0.5, h * 0.55, rand);
      trinket(k, w * 0.24, 0.026, d * 0.5, h * 0.45, rand);
      trinket(k, w * 0.4, 0.026, d * 0.5, h * 0.6, rand);
    },
  },
  mirror: {
    label: 'Arched mirror',
    group: 'Walls',
    mount: 'wall',
    size: [0.55, 1.1, 0.03],
    colors: ['#c9a25e'],
    build(k, { w, h, d, colors }) {
      const arch = (r: number) => {
        const s = new Shape();
        s.moveTo(-r, 0);
        s.lineTo(-r, h - w / 2);
        s.absarc(0, h - w / 2, r, PI, 0, true);
        s.lineTo(r, 0);
        s.closePath();
        return s;
      };
      const outer = arch(w / 2);
      k.slab(outer, d * 0.8, M.metal(colors[0]!, 0.35), { curve: 32 });
      k.slab(
        arch(w / 2 - 0.018),
        d * 0.3,
        { ...M.metal('#eef1f3', 0.04) },
        { at: [0, 0.018, d * 0.7], curve: 32, noGI: true, bevel: 0.002 },
      );
    },
  },
  clock: {
    label: 'Wall clock',
    group: 'Walls',
    mount: 'wall',
    size: [0.3, 0.3, 0.035],
    colors: ['#3c3430', '#f7efe0'],
    build(k, { w, d, colors }) {
      const r = w / 2;
      k.group({ at: [0, r, 0] }, () => {
        k.cyl(r, r, d * 0.8, M.wood(colors[0]!), { rot: [PI / 2, 0, 0], seg: 48 });
        k.cyl(r * 0.88, r * 0.88, 0.004, M.paint(colors[1]!), {
          at: [0, 0, d * 0.78],
          rot: [PI / 2, 0, 0],
          seg: 48,
          noGI: true,
        });
        for (let i = 0; i < 12; i++) {
          const a = (i / 12) * PI * 2;
          k.box(0.006, i % 3 ? 0.014 : 0.026, 0.002, M.paint(INK), {
            at: [Math.sin(a) * r * 0.74, Math.cos(a) * r * 0.74, d * 0.93],
            rot: [0, 0, -a],
            noGI: true,
            r: 0.0005,
          });
        }
        k.box(0.008, r * 0.5, 0.003, M.paint(INK), {
          at: [-r * 0.2, r * 0.13, d * 0.95],
          rot: [0, 0, 1],
          noGI: true,
          r: 0.001,
        });
        k.box(0.006, r * 0.68, 0.003, M.paint('#c8563b'), {
          at: [r * 0.1, r * 0.3, d * 0.97],
          rot: [0, 0, -0.32],
          noGI: true,
          r: 0.001,
        });
      });
    },
  },
  door: {
    label: 'Door',
    group: 'Walls',
    mount: 'wall',
    size: [0.86, 2.02, 0.07],
    colors: ['#a97243', '#8a5a36'],
    build(k, { w, h, d, colors }) {
      const frame = M.wood(colors[1]!);
      const leafF = M.wood(colors[0]!);
      for (const s of [-1, 1])
        k.box(0.06, h, d * 0.7, frame, { at: [s * (w / 2 - 0.03), h / 2, d * 0.35], grain: 'y' });
      k.box(w, 0.06, d * 0.7, frame, { at: [0, h - 0.03, d * 0.35] });
      k.box(w - 0.11, h - 0.06, d * 0.5, leafF, { at: [0, (h - 0.06) / 2, d * 0.25], grain: 'y' });
      for (const [y, ph] of [
        [0.28, 0.4],
        [0.74, 0.38],
      ] as const)
        k.box(w * 0.6, h * ph, 0.014, M.wood(shade(colors[0]!, 0.08)), {
          at: [0, h * y, d * 0.52],
          grain: 'y',
          r: 0.006,
          noGI: true,
        });
      k.ball(0.026, 0.026, 0.026, M.metal(BRASS), {
        at: [w * 0.34, h * 0.48, d - 0.026],
        noGI: true,
      });
    },
  },
  pinboard: {
    label: 'Photo string',
    group: 'Walls',
    mount: 'wall',
    size: [0.9, 0.5, 0.02],
    colors: ['#f6efe2'],
    build(k, b) {
      const { w, h, d } = b;
      const rand = rng(b.seed);
      const rows = 2;
      for (let j = 0; j < rows; j++) {
        const y = h * (1 - j / rows) - 0.01;
        k.tube(
          [
            [-w / 2, y, d * 0.3],
            [0, y - 0.03, d * 0.3],
            [w / 2, y, d * 0.3],
          ],
          0.0015,
          M.paint('#8d7458'),
          { noGI: true },
        );
        const n = Math.round(w / 0.17);
        for (let i = 0; i < n; i++)
          k.group(
            {
              at: [-w / 2 + (w * (i + 0.5)) / n, y - h * 0.44, 0],
              rot: [0, 0, (rand() - 0.5) * 0.14],
            },
            () => {
              k.box(0.1, h * 0.36, 0.002, M.paint(b.colors[0]!), {
                at: [0, h * 0.2, d * 0.35],
                r: 0.0008,
              });
              k.group({ at: [0, h * 0.09, 0] }, () =>
                artwork(k, 0.082, h * 0.26, d * 0.42, {
                  ...b,
                  colors: [],
                  seed: b.seed + i + j * 9,
                }),
              );
            },
          );
      }
    },
  },

  /* Little things */
  tv: {
    label: 'Television',
    group: 'Little things',
    mount: 'surface',
    size: [1.22, 0.74, 0.22],
    colors: ['#cfe6ff'],
    light: true,
    build(k, { w, h, d, colors, on }) {
      k.box(w, h - 0.05, 0.03, M.paint('#17171b', 0.3), {
        at: [0, 0.05 + (h - 0.05) / 2, 0],
        r: 0.008,
      });
      k.box(
        w - 0.026,
        h - 0.078,
        0.002,
        on ? M.glow('#f0a36a', 0.9, false) : M.gloss('#101014', 0.08),
        { at: [0, 0.052 + (h - 0.05) / 2, 0.0158], r: 0.0008 },
      );
      if (on) film(k, w - 0.03, h - 0.082, 0.052 + (h - 0.05) / 2, 0.0172);
      for (const s of [-1, 1]) {
        k.rod([s * w * 0.32, 0.055, 0], [s * w * 0.36, 0.004, d * 0.48], 0.006, M.paint(BLACK));
        k.rod([s * w * 0.32, 0.055, 0], [s * w * 0.36, 0.004, -d * 0.48], 0.006, M.paint(BLACK));
      }
    },
  },
  monitor: {
    label: 'Computer screen',
    group: 'Little things',
    mount: 'surface',
    size: [0.62, 0.48, 0.2],
    colors: ['#ffd9b8'],
    light: true,
    build: (k, { w, h, colors, on }) => monitor(k, w, h - 0.12, on, colors[0]!),
  },
  'triple-monitor': {
    label: 'Three-screen setup',
    group: 'Little things',
    mount: 'surface',
    size: [1.35, 0.42, 0.34],
    colors: ['#59e0ff'],
    light: true,
    build(k, { w, h, colors, on }) {
      const each = w * 0.37;
      monitor(k, each, h - 0.12, on, colors[0]!);
      for (const s of [-1, 1])
        k.group({ at: [s * each * 0.95, 0, 0.09], rot: [0, -s * 0.5, 0] }, () =>
          monitor(k, each, h - 0.12, on, colors[0]!),
        );
    },
  },
  keyboard: {
    label: 'Keyboard and mouse',
    group: 'Little things',
    mount: 'surface',
    size: [0.52, 0.03, 0.15],
    colors: ['#f2ebdf', '#d98e6a'],
    build(k, { w, h, d, colors }) {
      const kw = w * 0.74;
      k.box(kw, h * 0.6, d, M.paint(shade(colors[0]!, -0.1)), {
        at: [-w / 2 + kw / 2, h * 0.3, 0],
        r: 0.005,
      });
      for (let r = 0; r < 4; r++)
        for (let c = 0; c < 13; c++)
          k.box(
            (kw / 13) * 0.84,
            h * 0.4,
            (d / 4) * 0.78,
            M.paint((r * 13 + c) % 17 === 3 || (r === 0 && c === 0) ? colors[1]! : colors[0]!),
            {
              at: [-w / 2 + (kw / 13) * (c + 0.5), h * 0.75, -d / 2 + (d / 4) * (r + 0.5)],
              r: 0.002,
              noGI: true,
            },
          );
      k.ball(0.03, h * 0.55, 0.045, M.paint(colors[0]!, 0.3), {
        at: [w / 2 - 0.035, h * 0.45, 0],
        noGI: true,
      });
    },
  },
  tower: {
    label: 'Computer tower',
    group: 'Little things',
    mount: 'surface',
    size: [0.2, 0.42, 0.4],
    colors: ['#ff4fd0', '#59e0ff'],
    light: true,
    build(k, { w, h, d, colors, on }) {
      k.box(w, h, d, M.paint('#1d1b26', 0.35), { at: [0, h / 2, 0], r: 0.01 });
      for (let i = 0; i < 3; i++) {
        const c = colors[i % 2]!;
        k.torus(w * 0.32, 0.007, on ? M.glow(c, 5) : M.gloss('#bbb'), {
          at: [0, h * (0.2 + i * 0.3), d / 2 + 0.002],
          noGI: true,
        });
        k.cyl(w * 0.27, w * 0.27, 0.004, on ? M.glow(shade(c, -0.4), 0.7) : M.paint('#333'), {
          at: [0, h * (0.2 + i * 0.3), d / 2 - 0.001],
          rot: [PI / 2, 0, 0],
          noGI: true,
        });
      }
      if (on) k.lamp([0, h * 0.5, d / 2 + 0.1], colors[0]!, 0.3, 0.1, false);
    },
  },
  laptop: {
    label: 'Laptop',
    group: 'Little things',
    mount: 'surface',
    size: [0.33, 0.22, 0.29],
    colors: ['#c9ccd2', '#dfe9ff'],
    light: true,
    build(k, { w, h, d, colors, on }) {
      k.box(w, 0.014, d * 0.78, M.metal(colors[0]!, 0.42), { at: [0, 0.007, d * 0.11], r: 0.005 });
      k.box(w * 0.86, 0.002, d * 0.34, M.paint('#3a3b42'), {
        at: [0, 0.015, d * 0.02],
        noGI: true,
        r: 0.0008,
      });
      k.group({ at: [0, 0.014, -d * 0.28], rot: [-0.28, 0, 0] }, () => {
        k.box(w, h, 0.008, M.metal(colors[0]!, 0.42), { at: [0, h / 2, 0], r: 0.003 });
        k.box(w * 0.95, h * 0.9, 0.002, on ? M.glow(colors[1]!, 1.5, false) : M.gloss('#15151a'), {
          at: [0, h / 2, 0.0045],
          r: 0.0008,
        });
      });
    },
  },
  'record-player': {
    label: 'Record player',
    group: 'Little things',
    mount: 'surface',
    size: [0.42, 0.36, 0.36],
    colors: ['#a86c42'],
    build(k, { w, h, d, colors }) {
      k.box(w, 0.09, d, M.wood(colors[0]!), { at: [0, 0.055, 0], r: 0.012 });
      k.box(w * 0.94, 0.006, d * 0.92, M.paint('#e9dfcd'), { at: [0, 0.102, 0], noGI: true });
      const r = d * 0.4;
      k.cyl(r, r, 0.008, M.gloss('#1b1a1e', 0.28), {
        at: [-w * 0.09, 0.106, 0],
        seg: 48,
        bevel: 0.002,
      });
      k.cyl(r * 0.33, r * 0.33, 0.002, M.paint('#e8593b'), {
        at: [-w * 0.09, 0.114, 0],
        noGI: true,
        bevel: 0.0004,
      });
      k.tube(
        [
          [w * 0.4, 0.13, -d * 0.34],
          [w * 0.38, 0.135, d * 0.02],
          [w * 0.2, 0.125, d * 0.2],
        ],
        0.0045,
        M.metal(STEEL),
        { noGI: true },
      );
      k.cyl(0.024, 0.024, 0.03, M.metal(STEEL), { at: [w * 0.4, 0.105, -d * 0.34], noGI: true });
      // A record sleeve propped up behind it.
      k.group({ at: [w * 0.02, 0.105, -d * 0.42], rot: [-0.18, 0, 0] }, () => {
        k.box(w * 0.62, h - 0.12, 0.006, M.paint('#26232b'), {
          at: [0, (h - 0.12) / 2, 0],
          r: 0.0015,
        });
        k.cyl(r * 0.62, r * 0.62, 0.003, M.paint('#f2b84b'), {
          at: [0, (h - 0.12) / 2, 0.003],
          rot: [PI / 2, 0, 0],
          noGI: true,
          bevel: 0.0005,
        });
      });
      for (const s of [-1, 1])
        for (const z of [-1, 1])
          k.cyl(0.016, 0.018, 0.012, M.paint(BLACK), {
            at: [s * w * 0.42, 0, z * d * 0.4],
            noGI: true,
          });
    },
  },
  guitar: {
    label: 'Acoustic guitar',
    group: 'Little things',
    mount: 'floor',
    size: [0.4, 1.02, 0.36],
    colors: ['#d48f4e', '#6b3f27'],
    build(k, { w, h, d, colors }) {
      k.group({ at: [0, 0.09, 0.03], rot: [-0.18, 0, 0] }, () => {
        const s = new Shape();
        const b = h * 0.44;
        s.moveTo(0, 0);
        s.bezierCurveTo(w * 0.34, 0, w * 0.52, b * 0.12, w * 0.5, b * 0.32);
        s.bezierCurveTo(w * 0.48, b * 0.5, w * 0.31, b * 0.54, w * 0.32, b * 0.64);
        s.bezierCurveTo(w * 0.36, b * 0.74, w * 0.4, b * 0.8, w * 0.36, b * 0.9);
        s.bezierCurveTo(w * 0.3, b, w * 0.1, b, 0, b);
        s.bezierCurveTo(-w * 0.1, b, -w * 0.3, b, -w * 0.36, b * 0.9);
        s.bezierCurveTo(-w * 0.4, b * 0.8, -w * 0.36, b * 0.74, -w * 0.32, b * 0.64);
        s.bezierCurveTo(-w * 0.31, b * 0.54, -w * 0.48, b * 0.5, -w * 0.5, b * 0.32);
        s.bezierCurveTo(-w * 0.52, b * 0.12, -w * 0.34, 0, 0, 0);
        k.slab(s, 0.09, { ...M.wood(colors[0]!, 0.24) }, { grain: 'y', bevel: 0.006, curve: 20 });
        k.cyl(0.05, 0.05, 0.002, M.paint('#1d1512'), {
          at: [0, b * 0.6, 0.09],
          rot: [PI / 2, 0, 0],
          noGI: true,
          bevel: 0.0004,
        });
        k.torus(0.056, 0.004, M.paint(colors[1]!), { at: [0, b * 0.6, 0.091], noGI: true });
        k.box(0.15, 0.022, 0.012, M.wood(colors[1]!), { at: [0, b * 0.26, 0.094], noGI: true });
        k.box(0.05, h * 0.48, 0.022, M.wood(colors[1]!), {
          at: [0, b * 0.66 + h * 0.24, 0.096],
          grain: 'y',
        });
        k.box(0.066, 0.13, 0.018, M.wood(colors[1]!), {
          at: [0, b * 0.66 + h * 0.48 + 0.06, 0.09],
          rot: [-0.16, 0, 0],
          grain: 'y',
          noGI: true,
        });
        for (let i = 0; i < 6; i++)
          k.rod(
            [-0.018 + i * 0.0072, b * 0.26, 0.103],
            [-0.018 + i * 0.0072, b * 0.66 + h * 0.48, 0.11],
            0.0007,
            M.metal('#e8dfc8'),
          );
        for (let i = 0; i < 3; i++)
          for (const q of [-1, 1])
            k.cyl(0.007, 0.007, 0.022, M.metal(STEEL), {
              at: [q * 0.036, b * 0.66 + h * 0.5 + i * 0.036, 0.086],
              rot: [0, 0, (q * PI) / 2],
              noGI: true,
            });
      });
      const stand = M.paint(BLACK, 0.4);
      k.rod([-w * 0.3, 0, d * 0.42], [0, 0.42, -d * 0.12], 0.008, stand);
      k.rod([w * 0.3, 0, d * 0.42], [0, 0.42, -d * 0.12], 0.008, stand);
      k.rod([0, 0, -d * 0.48], [0, 0.44, -d * 0.12], 0.008, stand);
      for (const s of [-1, 1])
        k.rod([s * w * 0.2, 0.1, d * 0.12], [s * w * 0.2, 0.085, d * 0.42], 0.008, stand);
    },
  },
  'book-stack': {
    label: 'Stack of books',
    group: 'Little things',
    mount: 'surface',
    size: [0.24, 0.14, 0.18],
    colors: ['#c8563b', '#e8c37a', '#3f5e5a', '#efe3cf'],
    build(k, { w, h, d, colors, seed }) {
      const rand = rng(seed);
      const n = 4;
      for (let i = 0; i < n; i++) {
        const t = h / n;
        const a = (rand() - 0.5) * 0.3;
        k.box(
          w * (0.98 - i * 0.05),
          t * 0.94,
          d * (0.98 - i * 0.04),
          M.paint(colors[i % colors.length]!, 0.7),
          { at: [0, t * (i + 0.5), 0], rot: [0, a, 0], r: 0.003 },
        );
        k.box(w * (0.985 - i * 0.05), t * 0.66, d * (0.9 - i * 0.04), M.paint('#f3ead8'), {
          at: [0.004, t * (i + 0.5), 0.004],
          rot: [0, a, 0],
          r: 0.001,
          noGI: true,
        });
      }
      k.surface(h, w * 0.8, d * 0.8);
    },
  },
  mug: {
    label: 'Mug of tea',
    group: 'Little things',
    mount: 'surface',
    size: [0.115, 0.095, 0.085],
    colors: ['#ef9d86'],
    build(k, { h, d, colors }) {
      const r = d / 2;
      const f = M.glaze(colors[0]!);
      cup(k, r, h, f, M.glaze('#fbf3e6'));
      k.cyl(r * 0.88, r * 0.88, 0.002, M.gloss('#8a4b26'), {
        at: [0, h * 0.8, 0],
        noGI: true,
        bevel: 0.0004,
      });
      k.torus(h * 0.29, 0.0065, f, {
        at: [r + 0.004, h * 0.52, 0],
        arc: PI,
        rot: [0, 0, -PI / 2],
        noGI: true,
      });
    },
  },
  vase: {
    label: 'Vase',
    group: 'Little things',
    mount: 'surface',
    size: [0.16, 0.3, 0.16],
    colors: ['#e2a58a'],
    build: (k, { w, h, colors }) => vase(k, w / 2, h, colors[0]!, colors[1]),
  },
  'flower-vase': {
    label: 'Vase of flowers',
    group: 'Little things',
    mount: 'surface',
    size: [0.3, 0.44, 0.3],
    colors: ['#f3ece0', '#f4a7a0', '#f6d57e'],
    build(k, { w, h, colors, seed }) {
      const rand = rng(seed);
      vase(k, w * 0.24, h * 0.48, colors[0]!);
      for (let i = 0; i < 11; i++) {
        const a = i * 2.4;
        const r = w * 0.4 * Math.sqrt((i + 0.5) / 11);
        const y = h * (0.93 - (r / w) * 0.45 - rand() * 0.06);
        const tip: [number, number, number] = [Math.sin(a) * r, y, Math.cos(a) * r];
        k.tube(
          [[0, h * 0.42, 0], [tip[0] * 0.4, h * 0.66, tip[2] * 0.4], tip],
          0.0022,
          M.leaf('#6f8f5a'),
          { noGI: true },
        );
        flower(k, tip, 0.028 + rand() * 0.014, i % 3 ? colors[1]! : colors[2]!, a);
        if (i % 2)
          k.add(leaf(0.03, 0.1, 0.8), M.leaf('#7d9a63'), {
            at: [tip[0] * 0.5, h * 0.6, tip[2] * 0.5],
            rot: [0.9, a + 0.6, 0],
            noGI: true,
          });
      }
    },
  },
  cushion: {
    label: 'Floor cushion',
    group: 'Little things',
    mount: 'surface',
    size: [0.5, 0.16, 0.5],
    colors: ['#e4a084'],
    build: (k, { w, h, d, colors }) => {
      k.pillow(w, h, d, M.fabric(colors[0]!, 'knit'), { at: [0, h / 2, 0] });
    },
  },
  whale: {
    label: 'Plush whale',
    group: 'Little things',
    mount: 'surface',
    size: [0.42, 0.24, 0.24],
    colors: ['#8fc7c9', '#f6efe3'],
    build(k, { w, h, d, colors }) {
      const f = M.fabric(colors[0]!, 'boucle');
      k.ball(w * 0.36, h * 0.44, d * 0.46, f, { at: [-w * 0.12, h * 0.44, 0] });
      k.ball(w * 0.3, h * 0.26, d * 0.4, M.fabric(colors[1]!, 'boucle'), {
        at: [-w * 0.15, h * 0.27, 0],
        noGI: true,
      });
      k.tube(
        [
          [w * 0.1, h * 0.42, 0],
          [w * 0.28, h * 0.5, 0],
          [w * 0.36, h * 0.78, 0],
        ],
        h * 0.12,
        f,
        { noGI: true },
      );
      for (const s of [-1, 1]) {
        k.ball(w * 0.085, h * 0.07, d * 0.22, f, {
          at: [w * 0.38, h * 0.9, s * d * 0.18],
          rot: [s * 0.4, 0, 0],
          noGI: true,
        });
        k.ball(0.009, 0.009, 0.006, M.gloss('#26232b'), {
          at: [-w * 0.33, h * 0.5, s * d * 0.34],
          noGI: true,
          seg: 10,
        });
        k.ball(w * 0.1, h * 0.05, d * 0.12, f, {
          at: [-w * 0.05, h * 0.26, s * d * 0.46],
          rot: [s * 0.5, 0, 0],
          noGI: true,
        });
      }
    },
  },
  teddy: {
    label: 'Teddy bear',
    group: 'Little things',
    mount: 'surface',
    size: [0.26, 0.34, 0.24],
    colors: ['#c58c5a', '#f0d9b8'],
    build(k, { w, h, d, colors }) {
      const f = M.fabric(colors[0]!, 'boucle');
      const c = M.fabric(colors[1]!, 'boucle');
      k.ball(w * 0.3, h * 0.27, d * 0.32, f, { at: [0, h * 0.28, 0] });
      k.ball(w * 0.29, h * 0.22, d * 0.3, f, { at: [0, h * 0.67, 0.01] });
      k.ball(w * 0.13, h * 0.09, d * 0.14, c, { at: [0, h * 0.62, d * 0.27], noGI: true });
      k.ball(0.011, 0.008, 0.007, M.gloss('#2b2020'), {
        at: [0, h * 0.65, d * 0.41],
        noGI: true,
        seg: 10,
      });
      for (const s of [-1, 1]) {
        k.ball(w * 0.12, h * 0.1, d * 0.07, f, { at: [s * w * 0.23, h * 0.88, 0], noGI: true });
        k.ball(0.007, 0.007, 0.005, M.gloss('#1f1818'), {
          at: [s * w * 0.11, h * 0.71, d * 0.29],
          noGI: true,
          seg: 8,
        });
        k.ball(w * 0.12, h * 0.17, d * 0.14, f, {
          at: [s * w * 0.36, h * 0.36, d * 0.08],
          rot: [0, 0, s * 0.5],
          noGI: true,
        });
        k.ball(w * 0.15, h * 0.12, d * 0.27, f, {
          at: [s * w * 0.22, h * 0.12, d * 0.22],
          noGI: true,
        });
        k.ball(w * 0.09, h * 0.075, 0.008, c, {
          at: [s * w * 0.22, h * 0.12, d * 0.48],
          noGI: true,
        });
      }
    },
  },
  popcorn: {
    label: 'Popcorn bucket',
    group: 'Little things',
    mount: 'surface',
    size: [0.2, 0.28, 0.2],
    colors: ['#d9493b', '#fbf3e3'],
    build(k, { w, h, colors, seed }) {
      const rand = rng(seed);
      k.cyl(w * 0.36, w * 0.48, h * 0.8, M.paint(colors[1]!));
      for (let i = 0; i < 8; i++) {
        const a = (i / 8) * PI * 2;
        k.box(w * 0.17, h * 0.78, 0.004, M.paint(colors[0]!), {
          at: [Math.sin(a) * w * 0.42, h * 0.4, Math.cos(a) * w * 0.42],
          rot: [0.15, a, 0],
          noGI: true,
          r: 0.001,
        });
      }
      for (let i = 0; i < 40; i++) {
        const a = i * 2.4;
        const r = w * 0.42 * Math.sqrt(i / 40);
        k.ball(0.016, 0.014, 0.016, M.paint(i % 3 ? '#fff4d6' : '#f7dc9a', 0.9), {
          at: [Math.sin(a) * r, h * (0.88 - (r / w) * 0.18 + rand() * 0.05), Math.cos(a) * r],
          seg: 8,
          noGI: true,
        });
      }
    },
  },
  pumpkin: {
    label: 'Pumpkin',
    group: 'Little things',
    mount: 'surface',
    size: [0.28, 0.25, 0.28],
    colors: ['#dd7a33'],
    build(k, { w, h, colors }) {
      for (let i = 0; i < 9; i++) {
        const a = (i / 9) * PI * 2;
        k.ball(
          w * 0.2,
          h * 0.42,
          w * 0.2,
          M.paint(i % 2 ? colors[0]! : shade(colors[0]!, -0.05), 0.55),
          {
            at: [Math.sin(a) * w * 0.27, h * 0.42, Math.cos(a) * w * 0.27],
            noGI: i % 3 > 0,
            seg: 16,
          },
        );
      }
      k.tube(
        [
          [0, h * 0.75, 0],
          [0.005, h * 0.9, 0],
          [0.028, h, 0.01],
        ],
        0.011,
        M.wood('#7d6a3c'),
        { noGI: true },
      );
    },
  },
  leaves: {
    label: 'Fallen leaves',
    group: 'Little things',
    mount: 'rug',
    size: [0.8, 0.05, 0.5],
    colors: ['#c8622f', '#dd9a3c', '#9c3f27'],
    build(k, { w, d, colors, seed }) {
      const rand = rng(seed);
      for (let i = 0; i < 46; i++)
        k.add(leaf(0.045, 0.075, 0.7, 0.3), M.leaf(colors[i % colors.length]!), {
          at: [(rand() - 0.5) * w * 0.9, 0.004 + rand() * 0.02, (rand() - 0.5) * d * 0.86],
          rot: [1.3 + rand() * 0.35, rand() * 6.28, 0],
          noGI: true,
        });
    },
  },

  /* Shapes for things that shops sell */
  cups: {
    label: 'Set of cups',
    group: 'Little things',
    mount: 'surface',
    size: [0.26, 0.09, 0.2],
    colors: ['#efe6d4', '#c98a4b'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      const r = Math.min(w * 0.16, d * 0.23);
      const spots: [number, number, number][] = [
        [-0.33, -0.2, 1],
        [0.03, -0.25, 0.86],
        [0.34, -0.12, 0.92],
        [0.06, 0.26, 0.82],
      ];
      for (const [x, z, s] of spots)
        k.group({ at: [x * w, 0, z * d] }, () =>
          cup(
            k,
            r,
            h * s,
            { ...M.glaze(colors[0]!), layer: 'plaster', rough: 0.35 },
            M.glaze(shade(colors[0]!, 0.05)),
            { ...M.matte(colors[1]!), rough: 0.6 },
          ),
        );
    },
  },
  'cup-saucer': {
    label: 'Cup and saucer',
    group: 'Little things',
    mount: 'surface',
    size: [0.15, 0.075, 0.15],
    colors: ['#f6b9c4', '#fff6ef'],
    hidden: true,
    build(k, { w, h, colors }) {
      const g = M.glaze(colors[0]!);
      const top = M.glaze(colors[1]!);
      plate(k, w / 2, h * 0.2, g, g);
      k.group({ at: [0, h * 0.09, 0] }, () => {
        const r = w * 0.3;
        cup(k, r, h * 0.9, top, top);
        const wave: [number, number, number][] = [];
        for (let i = 0; i < 24; i++) {
          const a = (i / 24) * PI * 2;
          wave.push([
            Math.sin(a) * r * 1.0,
            h * (0.4 + 0.07 * Math.sin(a * 5)),
            Math.cos(a) * r * 1.0,
          ]);
        }
        k.tube(wave, h * 0.055, g, { closed: true, seg: 96, noGI: true });
        k.lathe(
          [
            [r * 0.66, 0.0],
            [r * 0.9, h * 0.09],
            [r * 1.015, h * 0.38],
          ],
          g,
          { noGI: true },
        );
        k.torus(h * 0.25, 0.0048, top, {
          at: [r + 0.003, h * 0.5, 0],
          arc: PI,
          rot: [0, 0, -PI / 2],
          noGI: true,
        });
      });
    },
  },
  'bud-vases': {
    label: 'Pair of bud vases',
    group: 'Little things',
    mount: 'surface',
    size: [0.32, 0.42, 0.16],
    colors: ['#f7f4ee', '#c79a66', '#f3b6c6'],
    hidden: true,
    build(k, { w, h, d, colors, seed }) {
      const rand = rng(seed);
      const tray = colors[1] !== 'none';
      if (tray)
        k.slab(roundRect(w, d, d * 0.46), 0.016, M.wood(colors[1]!), {
          rot: [-PI / 2, 0, 0],
          at: [0, 0, 0],
          bevel: 0.005,
        });
      for (const s of [-1, 1])
        k.group({ at: [s * w * 0.13, tray ? 0.016 : 0, s * d * 0.08] }, () => {
          const vh = h * (s < 0 ? 0.42 : 0.46);
          k.lathe(
            [
              [0, 0],
              [0.026, 0],
              [0.031, 0.006],
              [0.032, vh * 0.5],
              [0.024, vh * 0.7],
              [0.0125, vh * 0.86],
              [0.0125, vh * 0.97],
              [0.015, vh],
              [0.011, vh],
              [0.009, vh * 0.8],
              [0, vh * 0.8],
            ],
            M.glaze(colors[0]!),
          );
          const tip: [number, number, number] = [s * w * 0.27, h * (s < 0 ? 0.74 : 0.9), 0.01];
          const stem: [number, number, number][] = [
            [0, vh * 0.85, 0],
            [tip[0] * 0.25, h * 0.6, 0],
            [tip[0] * 0.7, tip[1] * 0.92, 0.004],
            tip,
          ];
          k.tube(stem, 0.0022, M.wood('#7a5a43'), { noGI: true });
          for (let i = 0; i < 12; i++) {
            const t = 0.35 + (i / 12) * 0.65;
            const at: [number, number, number] = [
              tip[0] * t * t + (rand() - 0.5) * 0.02,
              h * 0.55 + (tip[1] - h * 0.55) * t + (rand() - 0.5) * 0.024,
              (rand() - 0.5) * 0.034,
            ];
            flower(k, at, 0.0105, colors[2] ?? '#f3b6c6', i);
          }
        });
    },
  },
  'bowl-set': {
    label: 'Bowls and vase',
    group: 'Little things',
    mount: 'surface',
    size: [0.36, 0.22, 0.24],
    colors: ['#ddcdb6', '#33489a'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      const out = { ...M.matte(colors[0]!), rough: 0.6 };
      const inn = M.glaze(colors[1]!);
      const bowl = (r: number, bh: number, at: [number, number, number]) =>
        k.group({ at }, () => {
          k.lathe(
            [
              [0, 0],
              [r * 0.45, 0],
              [r * 0.5, bh * 0.05],
              [r * 0.86, bh * 0.45],
              [r, bh * 0.96],
              [r * 0.97, bh],
            ],
            out,
          );
          k.lathe(
            [
              [r * 0.97, bh],
              [r * 0.92, bh * 0.9],
              [r * 0.78, bh * 0.45],
              [r * 0.4, bh * 0.14],
              [0, bh * 0.1],
            ],
            inn,
            { noGI: true },
          );
        });
      const R = d * 0.48;
      bowl(R, h * 0.36, [-w / 2 + R, 0, 0]);
      bowl(R * 0.76, h * 0.33, [-w / 2 + R, h * 0.08, 0]);
      if (h > 0.12)
        k.group({ at: [w * 0.33, 0, -d * 0.1] }, () => {
          k.lathe(
            [
              [0, 0],
              [0.034, 0],
              [0.04, 0.008],
              [0.04, h * 0.66],
              [0.033, h * 0.84],
              [0.034, h * 0.96],
              [0.037, h],
            ],
            out,
          );
          k.lathe(
            [
              [0.037, h],
              [0.03, h * 0.95],
              [0.029, h * 0.7],
              [0, h * 0.7],
            ],
            inn,
            { noGI: true },
          );
        });
    },
  },
  dishes: {
    label: 'Little dishes',
    group: 'Little things',
    mount: 'surface',
    size: [0.24, 0.035, 0.2],
    colors: ['#d98a4a', '#9fb9ab', '#e9a38c'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      const r = Math.min(w, d) * 0.24;
      const spots: [number, number][] = [
        [-w / 2 + r, -d / 2 + r],
        [w / 2 - r, -d * 0.12],
        [-w * 0.1, d / 2 - r],
      ];
      spots.forEach(([x, z], i) =>
        k.group({ at: [x, 0, z] }, () => {
          k.lathe(
            [
              [0, 0],
              [r * 0.6, 0],
              [r * 0.92, h * 0.5],
              [r, h * 0.97],
              [r * 0.96, h],
            ],
            { ...M.matte('#b9a48a'), rough: 0.55 },
            { seg: 28 },
          );
          k.lathe(
            [
              [r * 0.96, h],
              [r * 0.86, h * 0.55],
              [r * 0.5, h * 0.24],
              [0, h * 0.2],
            ],
            M.glaze(colors[i % colors.length]!),
            { seg: 28, noGI: true },
          );
        }),
      );
    },
  },
  plates: {
    label: 'Stack of plates',
    group: 'Little things',
    mount: 'surface',
    size: [0.2, 0.06, 0.2],
    colors: ['#a9cfe4', '#3b3f45'],
    hidden: true,
    build(k, { w, h, colors }) {
      for (let i = 0; i < 4; i++)
        k.group({ at: [(i % 2 ? 1 : -1) * w * 0.006, (h * 0.72 * i) / 3, 0], rot: [0, i, 0] }, () =>
          plate(
            k,
            w * 0.49,
            h * 0.28,
            { ...M.glaze(colors[0]!), layer: 'plaster' },
            M.glaze(i === 3 ? shade(colors[0]!, -0.12) : colors[1]!),
          ),
        );
    },
  },
  dropper: {
    label: 'Dropper bottle',
    group: 'Little things',
    mount: 'surface',
    size: [0.034, 0.1, 0.034],
    colors: ['#9a4f12', '#2a2624'],
    hidden: true,
    build(k, { w, h, colors }) {
      const r = w / 2;
      k.lathe(
        [
          [0, 0],
          [r * 0.92, 0],
          [r, h * 0.02],
          [r, h * 0.46],
          [r * 0.86, h * 0.54],
          [r * 0.46, h * 0.58],
          [r * 0.46, h * 0.62],
          [0, h * 0.62],
        ],
        M.gloss(colors[0]!, 0.08),
      );
      k.cyl(r * 0.995, r * 0.995, h * 0.24, M.paint('#f3ead9'), {
        at: [0, h * 0.13, 0],
        bevel: 0.0004,
        noGI: true,
      });
      k.cyl(r * 0.56, r * 0.54, h * 0.14, M.paint(colors[1]!), { at: [0, h * 0.6, 0], noGI: true });
      k.lathe(
        [
          [0, 0],
          [r * 0.38, 0],
          [r * 0.38, h * 0.14],
          [r * 0.24, h * 0.25],
          [0, h * 0.26],
        ],
        M.paint(colors[1]!, 0.7),
        { at: [0, h * 0.74, 0], noGI: true },
      );
    },
  },
  soap: {
    label: 'Soap bars',
    group: 'Little things',
    mount: 'surface',
    size: [0.085, 0.03, 0.055],
    colors: ['#f0b7a0', '#f6e6cf'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      const n = Math.max(1, Math.round(h / 0.03));
      for (let i = 0; i < n; i++)
        k.box(
          w * 0.98,
          (h / n) * 0.97,
          d * 0.98,
          { ...M.paint(colors[i % 2]!, 0.42) },
          { at: [0, (h / n) * (i + 0.5), 0], rot: [0, i ? (i % 2 ? 0.16 : -0.1) : 0, 0], r: 0.007 },
        );
      k.torus(w * 0.17, 0.0012, M.paint(shade(colors[(n - 1) % 2]!, -0.12)), {
        at: [0, h * 0.995, 0],
        rot: [PI / 2, 0, 0],
        noGI: true,
      });
    },
  },
  print: {
    label: 'Framed print',
    group: 'Walls',
    mount: 'wall',
    size: [0.33, 0.45, 0.02],
    colors: ['#3a2a20', '#f6efe2'],
    hidden: true,
    build(k, { w, h, d, colors, image }) {
      const t = 0.016;
      const f = M.wood(colors[0]!);
      k.box(w - 0.004, h - 0.004, d * 0.5, M.paint(colors[1]!), {
        at: [0, h / 2, d * 0.25],
        r: 0.001,
      });
      for (const s of [-1, 1]) {
        k.box(t, h, d, f, {
          at: [s * (w / 2 - t / 2), h / 2, d / 2],
          grain: 'y',
          r: 0.003,
          noGI: true,
        });
        k.box(w, t, d, f, { at: [0, h / 2 + s * (h / 2 - t / 2), d / 2], r: 0.003, noGI: true });
      }
      if (image) k.picture(image, w - t * 2, h - t * 2, { at: [0, h / 2, d * 0.52], rough: 0.62 });
    },
  },
  sheet: {
    label: 'Stickers or paper',
    group: 'Walls',
    mount: 'wall',
    size: [0.21, 0.148, 0.004],
    colors: ['#f5d90a'],
    hidden: true,
    build(k, { w, h, d, colors, image }) {
      k.box(w, h, d * 0.6, M.paint(colors[0]!), { at: [0, h / 2, d * 0.3], r: 0.0008 });
      if (image) k.picture(image, w * 0.985, h * 0.98, { at: [0, h / 2, d * 0.65], rough: 0.45 });
      for (const s of [-1, 1])
        k.box(w * 0.14, h * 0.09, d * 0.3, M.paint('#f3e4c4'), {
          at: [s * w * 0.4, h * 0.94, d * 0.84],
          rot: [0, 0, s * -0.5],
          r: 0.0004,
          noGI: true,
        });
    },
  },
  postcards: {
    label: 'Postcards',
    group: 'Walls',
    mount: 'wall',
    size: [0.52, 0.36, 0.006],
    colors: ['#f7f0e1'],
    hidden: true,
    build(k, { w, h, d, colors, image, seed }) {
      const rand = rng(seed);
      const cols = 3;
      const cw = Math.min(0.148, (w / cols) * 0.86);
      const ch = cw * 0.71;
      for (let i = 0; i < 6; i++) {
        const x = -w / 2 + (w / cols) * ((i % cols) + 0.5);
        const y = h * (i < 3 ? 0.74 : 0.27);
        k.group({ at: [x, y, 0], rot: [0, 0, (rand() - 0.5) * 0.22] }, () => {
          k.box(cw, ch, 0.0015, M.paint(colors[0]!), { at: [0, 0, 0.002], r: 0.0005 });
          k.group({ at: [0, -ch * 0.44, 0] }, () =>
            artwork(k, cw * 0.9, ch * 0.88, 0.003, {
              w,
              h,
              d,
              colors: [],
              on: true,
              seed: seed + i,
              image,
            }),
          );
        });
      }
    },
  },
  tote: {
    label: 'Tote bag',
    group: 'Little things',
    mount: 'surface',
    size: [0.36, 0.62, 0.12],
    colors: ['#b98a55', '#8a6238'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      const bh = h * 0.6;
      const f = M.fabric(colors[0]!, 'linen');
      k.box(w, bh, d, f, { at: [0, bh / 2, 0], r: 0.02, wrinkle: 0.004 });
      k.box(w * 0.9, 0.004, d * 0.66, M.fabric(shade(colors[0]!, -0.45)), {
        at: [0, bh + 0.001, 0],
        noGI: true,
        r: 0.0015,
      });
      for (const s of [-1, 1])
        k.tube(
          [
            [-w * 0.24, bh * 0.92, s * d * 0.42],
            [-w * 0.22, h * 0.86, s * d * 0.28],
            [0, h * 0.985, s * d * 0.2],
            [w * 0.22, h * 0.86, s * d * 0.28],
            [w * 0.24, bh * 0.92, s * d * 0.42],
          ],
          0.0075,
          M.fabric(colors[1]!, 'knit'),
          { seg: 48, noGI: true },
        );
    },
  },
  backpack: {
    label: 'Backpack',
    group: 'Little things',
    mount: 'surface',
    size: [0.3, 0.45, 0.17],
    colors: ['#27304a', '#e8c34a'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      const f = M.fabric(colors[0]!, 'linen');
      const dark = M.fabric(shade(colors[0]!, -0.25), 'linen');
      k.box(w, h * 0.93, d * 0.72, f, { at: [0, h * 0.465, -d * 0.12], r: 0.055, wrinkle: 0.003 });
      k.box(w * 0.84, h * 0.5, d * 0.34, f, {
        at: [0, h * 0.28, d * 0.32],
        r: 0.035,
        wrinkle: 0.003,
      });
      k.tube(
        [
          [-w * 0.4, h * 0.3, d * 0.25],
          [-w * 0.4, h * 0.84, d * 0.24],
          [0, h * 0.9, d * 0.24],
          [w * 0.4, h * 0.84, d * 0.24],
          [w * 0.4, h * 0.3, d * 0.25],
        ],
        0.003,
        M.metal('#777b86'),
        { noGI: true, seg: 50 },
      );
      k.tube(
        [
          [-0.04, h * 0.91, -d * 0.12],
          [-0.035, h * 0.985, -d * 0.12],
          [0.035, h * 0.985, -d * 0.12],
          [0.04, h * 0.91, -d * 0.12],
        ],
        0.007,
        dark,
        { noGI: true },
      );
      k.box(0.028, 0.036, 0.003, M.paint(colors[1]!), {
        at: [0, h * 0.2, d * 0.495],
        noGI: true,
        r: 0.001,
      });
      for (const s of [-1, 1])
        k.tube(
          [
            [s * w * 0.24, h * 0.88, -d * 0.44],
            [s * w * 0.3, h * 0.5, -d * 0.5],
            [s * w * 0.32, h * 0.1, -d * 0.44],
          ],
          0.013,
          dark,
          { noGI: true },
        );
    },
  },
  tee: {
    label: 'T-shirt on a hanger',
    group: 'Walls',
    mount: 'wall',
    size: [0.76, 0.82, 0.07],
    colors: ['#f4f2ee'],
    hidden: true,
    build: (k, b) => garment(k, b, false),
  },
  shirt: {
    label: 'Shirt on a hanger',
    group: 'Walls',
    mount: 'wall',
    size: [0.78, 0.88, 0.08],
    colors: ['#fbfaf7', '#e9e4da'],
    hidden: true,
    build(k, b) {
      garment(k, b, true, (_w, top, z) => {
        k.box(0.03, top * 0.9, 0.003, M.fabric(b.colors[1] ?? '#e9e4da'), {
          at: [0, top * 0.46, z],
          noGI: true,
          r: 0.001,
        });
        for (let i = 0; i < 7; i++)
          k.ball(0.005, 0.005, 0.0025, M.gloss('#d8cfbf'), {
            at: [0, top * (0.1 + i * 0.125), z + 0.003],
            seg: 8,
            noGI: true,
          });
        for (const s of [-1, 1])
          k.slab(
            outline([
              [0, 0],
              [s * 0.075, 0.035],
              [s * 0.05, -0.05],
            ]),
            0.006,
            M.fabric(b.colors[0]!),
            { at: [0, top - 0.045, z - 0.002], noGI: true, bevel: 0.001 },
          );
      });
    },
  },
  jacket: {
    label: 'Jacket on a hanger',
    group: 'Walls',
    mount: 'wall',
    size: [0.8, 0.84, 0.1],
    colors: ['#f0582a', '#2b2a2e'],
    hidden: true,
    build(k, b) {
      garment(k, b, true, (w, top, z) => {
        k.box(0.012, top * 0.92, 0.004, M.metal('#c7c7cc'), {
          at: [0, top * 0.46, z],
          noGI: true,
          r: 0.001,
        });
        k.box(0.17, 0.075, b.d * 0.7, M.fabric(shade(b.colors[0]!, -0.08)), {
          at: [0, top - 0.02, b.d * 0.5],
          r: 0.025,
          noGI: true,
        });
        k.box(w * 0.98, 0.035, b.d * 0.86, M.fabric(shade(b.colors[0]!, -0.18), 'knit'), {
          at: [0, 0.018, b.d * 0.5],
          r: 0.014,
          noGI: true,
        });
        for (const s of [-1, 1])
          k.box(0.13, 0.008, 0.004, M.paint(b.colors[1]!), {
            at: [s * w * 0.27, top * 0.32, z],
            rot: [0, 0, s * 0.5],
            noGI: true,
            r: 0.001,
          });
      });
    },
  },
  cap: {
    label: 'Cap',
    group: 'Little things',
    mount: 'surface',
    size: [0.19, 0.12, 0.28],
    colors: ['#4d4f55'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      const f = M.fabric(colors[0]!, 'linen');
      const r = w / 2;
      k.lathe(
        [
          [r, 0],
          [r * 1.0, h * 0.3],
          [r * 0.86, h * 0.68],
          [r * 0.52, h * 0.93],
          [0, h * 0.97],
          [0, h * 0.94],
          [r * 0.5, h * 0.9],
          [r * 0.96, h * 0.28],
          [r * 0.96, 0],
        ],
        f,
        { at: [0, 0, -d / 2 + r] },
      );
      const s = new Shape();
      s.moveTo(-r * 0.94, 0);
      s.bezierCurveTo(-r * 0.95, d * 0.42, r * 0.95, d * 0.42, r * 0.94, 0);
      s.quadraticCurveTo(0, r * 0.62, -r * 0.94, 0);
      k.slab(s, 0.006, f, {
        rot: [PI / 2 - 0.1, 0, 0],
        at: [0, h * 0.14, -d / 2 + r + r * 0.24],
        bevel: 0.002,
        curve: 24,
        noGI: true,
      });
      k.ball(0.007, 0.004, 0.007, f, { at: [0, h * 0.985, -d / 2 + r], noGI: true, seg: 10 });
    },
  },
  earrings: {
    label: 'Earrings on a stand',
    group: 'Little things',
    mount: 'surface',
    size: [0.1, 0.12, 0.05],
    colors: ['#dfe3ea', '#1f4fb0'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      k.cyl(d * 0.48, d * 0.46, 0.012, M.matte('#e9ddca'));
      const metal = M.metal(colors[0]!, 0.18);
      k.rod([0, 0.01, 0], [0, h * 0.96, 0], 0.0025, M.metal(BRASS));
      k.rod([-w * 0.46, h * 0.95, 0], [w * 0.46, h * 0.95, 0], 0.0025, M.metal(BRASS));
      for (const s of [-1, 1])
        k.group({ at: [s * w * 0.32, h * 0.93, 0] }, () => {
          k.ball(0.0045, 0.0055, 0.003, metal, { at: [0, -0.008, 0.002], noGI: true, seg: 10 });
          k.group({ at: [0, -h * 0.34, 0] }, () => {
            k.ball(0.0075, 0.0085, 0.005, M.gloss(colors[1]!, 0.05), { noGI: true, seg: 12 });
            for (let i = 0; i < 10; i++) {
              const a = (i / 10) * PI * 2;
              k.ball(0.0028, 0.0028, 0.0028, M.gloss('#f4f7ff', 0.05), {
                at: [Math.sin(a) * 0.0125, Math.cos(a) * 0.0135, 0],
                noGI: true,
                seg: 8,
              });
            }
            k.torus(0.0125, 0.0014, metal, { noGI: true });
            k.rod([0, 0.013, 0], [0, h * 0.27, 0.002], 0.0008, metal);
          });
        });
    },
  },
  necklace: {
    label: 'Necklace on a bust',
    group: 'Little things',
    mount: 'surface',
    size: [0.16, 0.24, 0.11],
    colors: ['#d9b565', '#efe4d3'],
    hidden: true,
    build(k, { w, h, d, colors }) {
      const f = M.fabric(colors[1]!, 'linen');
      k.lathe(
        [
          [0, 0],
          [w * 0.36, 0],
          [w * 0.38, 0.01],
          [w * 0.47, h * 0.3],
          [w * 0.48, h * 0.46],
          [w * 0.38, h * 0.62],
          [w * 0.2, h * 0.72],
          [w * 0.17, h * 0.96],
          [w * 0.14, h],
          [0, h],
        ],
        f,
      );
      const metal = M.metal(colors[0]!, 0.2);
      const pts: [number, number, number][] = [];
      for (let i = 0; i <= 20; i++) {
        const a = (i / 20) * PI * 2;
        const front = 0.5 + 0.5 * Math.cos(a);
        const rr = w * (0.2 + 0.24 * Math.pow(front, 1.2));
        pts.push([
          Math.sin(a) * rr * 0.92,
          h * (0.78 - 0.3 * Math.pow(front, 1.5)),
          Math.cos(a) * rr * 1.03,
        ]);
      }
      k.tube(pts.slice(0, 20), 0.0011, metal, { closed: true, seg: 90, noGI: true });
      k.ball(0.0045, 0.007, 0.0035, metal, { at: [0, h * 0.45, w * 0.47], noGI: true, seg: 12 });
      void d;
    },
  },
  bracelet: {
    label: 'Bracelet on a dish',
    group: 'Little things',
    mount: 'surface',
    size: [0.1, 0.025, 0.1],
    colors: ['#dba83f', '#f3e9dc'],
    hidden: true,
    build(k, { w, h, colors }) {
      plate(k, w / 2, h * 0.5, M.glaze(colors[1]!), M.glaze(colors[1]!));
      const n = 18;
      const metal = M.metal(colors[0]!, 0.18);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * PI * 2;
        k.torus(0.0058, 0.0017, metal, {
          at: [Math.sin(a) * w * 0.29, h * 0.62, Math.cos(a) * w * 0.29],
          rot: [i % 2 ? 0.5 : PI / 2 - 0.3, a + PI / 2, 0],
          noGI: true,
        });
      }
    },
  },
  standee: {
    label: 'Photo stand-up',
    group: 'Little things',
    mount: 'surface',
    size: [0.3, 0.4, 0.1],
    colors: ['#d8b98e'],
    hidden: true,
    build(k, { w, h, d, colors, image }) {
      k.box(w * 0.7, 0.014, d, M.wood(colors[0]!), { at: [0, 0.007, 0], r: 0.005 });
      if (image)
        k.picture(image, w, h - 0.012, {
          at: [0, 0.012 + (h - 0.012) / 2, 0],
          cut: true,
          rough: 0.6,
        });
      else k.box(w, h - 0.014, 0.008, M.paint('#f3ead9'), { at: [0, 0.014 + (h - 0.014) / 2, 0] });
    },
  },
  box: {
    label: 'Simple box',
    group: 'Little things',
    mount: 'surface',
    size: [0.2, 0.12, 0.14],
    colors: ['#d8b98e'],
    hidden: true,
    build: (k, { w, h, d, colors }) => {
      k.box(w, h, d, M.paint(colors[0]!), { at: [0, h / 2, 0], r: 0.006 });
      k.surface(h, w, d);
    },
  },
};

function flower(k: Kit, at: [number, number, number], r: number, color: string, turn: number) {
  k.group({ at, rot: [0.5 * Math.sin(turn), turn, 0.5 * Math.cos(turn)] }, () => {
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * PI * 2;
      k.ball(r * 0.52, r * 0.2, r * 0.36, M.paint(i % 2 ? color : shade(color, 0.08), 0.75), {
        at: [Math.sin(a) * r * 0.55, 0, Math.cos(a) * r * 0.55],
        rot: [0, a - PI / 2, 0.35],
        seg: 8,
        noGI: true,
      });
    }
    k.ball(r * 0.24, r * 0.2, r * 0.24, M.paint('#f3c14b', 0.8), {
      at: [0, r * 0.12, 0],
      seg: 8,
      noGI: true,
    });
  });
}

/** A monstera leaf: heart-shaped with cuts along the edge. */
function leafCut(w: number, l: number, rand: () => number) {
  const n = 30;
  const pos: number[] = [0, 0, 0];
  const idx: number[] = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const a = -PI * 0.93 + t * PI * 1.86;
    const heart = 0.62 + 0.38 * Math.cos(a * 0.5);
    const cut = Math.abs(a) < 2.3 && Math.abs(a) > 0.35 && i % 4 === 2 ? 0.55 + rand() * 0.14 : 1;
    const r = heart * cut;
    const x = Math.sin(a) * r * w * 0.56;
    const y = (Math.cos(a) * r + 0.28) * l * 0.72;
    pos.push(x, y, (-0.5 * (x * x)) / w + 0.22 * ((y * y) / l));
    if (i < n) idx.push(0, i + 2, i + 1);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

const cache = new Map<string, Model>();
/** Builds (or reuses) the model for a piece at an exact size. */
export function buildModel(kind: string, info: BuildInfo): Model {
  const def = KINDS[kind] ?? KINDS.box!;
  const key = [
    kind,
    info.w,
    info.h,
    info.d,
    info.colors.join(),
    info.on,
    info.image ?? '',
    info.seed,
  ].join('|');
  const hit = cache.get(key);
  if (hit) return hit;
  const k = new Kit();
  def.build(k, { ...info, colors: def.colors.map((c, i) => info.colors[i] ?? c) });
  const model = k.finish([info.w, info.h, info.d], def.mount === 'wall');
  if (cache.size > 220) {
    const [oldest, old] = cache.entries().next().value!;
    old.geometry.dispose();
    cache.delete(oldest);
  }
  cache.set(key, model);
  return model;
}

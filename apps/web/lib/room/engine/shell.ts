import { Path, Shape } from 'three';
import { Kit, M, shade, type Finish, type Model } from '../kit';
import type { Opening, RoomDoc, Wall } from '../types';
import { WALL_T } from '../types';
import { WALL_ROT, wallLength } from '../layout';

const T = WALL_T;

export function wallFinish(doc: RoomDoc, wall: Wall): Finish {
  const color = wall === 'w' || wall === 'e' ? doc.style.wall2 : doc.style.wall;
  return doc.style.wallKind === 'brick'
    ? { color, color2: shade(color, 0.45), layer: 'brick', rough: 0.92 }
    : { color, layer: 'plaster', rough: 0.93 };
}
export function floorFinish(doc: RoomDoc): Finish {
  const { floor, floorKind } = doc.style;
  if (floorKind === 'tile')
    return { color: floor, color2: shade(floor, -0.28), layer: 'tile', rough: 0.34 };
  if (floorKind === 'carpet')
    return { color: floor, color2: shade(floor, 0.12), layer: 'boucle', rough: 1 };
  if (floorKind === 'plain') return { color: floor, layer: 'plain', rough: 0.55 };
  return { color: floor, color2: shade(floor, -0.3), layer: 'planks', rough: 0.44 };
}

export function buildFloor(doc: RoomDoc): Model {
  const k = new Kit();
  const w = doc.w + T * 2;
  const d = doc.d + T * 2;
  k.box(w, 0.05, d, floorFinish(doc), {
    at: [0, -0.025, 0],
    r: 0.004,
    grain: doc.w > doc.d ? 'x' : 'z',
    noGI: true,
  });
  k.box(w + 0.02, 0.17, d + 0.02, M.paint(doc.style.trim, 0.6), {
    at: [0, -0.135, 0],
    r: 0.014,
    noGI: true,
  });
  return k.finish(null);
}

function hole(o: Opening, u: number) {
  const p = new Path();
  const x0 = u - o.w / 2;
  const x1 = u + o.w / 2;
  if (o.arch) {
    const spring = o.sill + o.h - o.w / 2;
    p.moveTo(x0, o.sill);
    p.lineTo(x1, o.sill);
    p.lineTo(x1, spring);
    p.absarc(u, spring, o.w / 2, 0, Math.PI, false);
    p.lineTo(x0, o.sill);
  } else {
    p.moveTo(x0, o.sill);
    p.lineTo(x1, o.sill);
    p.lineTo(x1, o.sill + o.h);
    p.lineTo(x0, o.sill + o.h);
    p.closePath();
  }
  return p;
}

/** One wall in its own space: x runs along it, z points into the room, the inner face is at z = 0. */
export function buildWall(doc: RoomDoc, wall: Wall): Model {
  const k = new Kit();
  const len = wallLength(doc, wall) + T * 2 - (wall === 'w' || wall === 'e' ? 0.002 : 0);
  // Along the left and right walls the local x axis runs against world z.
  const flip = wall === 'w' || wall === 's' ? -1 : 1;
  const openings = doc.openings.filter((o) => o.wall === wall);
  const s = new Shape();
  s.moveTo(-len / 2, -0.05);
  s.lineTo(len / 2, -0.05);
  s.lineTo(len / 2, doc.h);
  s.lineTo(-len / 2, doc.h);
  s.closePath();
  for (const o of openings) s.holes.push(hole(o, o.u * flip));
  k.slab(s, T, wallFinish(doc, wall), {
    at: [0, 0, -T],
    bevel: 0,
    grain: 'x',
    noGI: true,
    curve: 28,
  });

  const trim = M.paint(doc.style.trim, 0.58);
  k.box(len + 0.05, 0.055, T + 0.05, trim, {
    at: [0, doc.h + 0.0275, -T / 2],
    r: 0.012,
    noGI: true,
  });
  // The skirting board stops at the inside corners.
  const inner = wallLength(doc, wall);
  if (doc.style.wallKind !== 'brick')
    k.box(inner, 0.085, 0.014, M.paint(shade(doc.style.frame, -0.04), 0.5), {
      at: [0, 0.0425, 0.007],
      r: 0.004,
      noGI: true,
    });
  if (doc.style.wallKind === 'panel') {
    const h = 0.95;
    const face = M.paint(shade(wallFinish(doc, wall).color, 0.12), 0.6);
    k.box(inner, 0.035, 0.026, face, { at: [0, h, 0.013], r: 0.006, noGI: true });
    const n = Math.max(2, Math.round(inner / 0.55));
    for (let i = 0; i < n; i++) {
      const c = -inner / 2 + (inner * (i + 0.5)) / n;
      const w = inner / n - 0.12;
      const clash = openings.some((o) => Math.abs(o.u * flip - c) < o.w / 2 + w / 2 && o.sill < h);
      if (clash) continue;
      for (const q of [-1, 1]) {
        k.box(0.018, h - 0.3, 0.01, face, {
          at: [c + (q * w) / 2, 0.12 + (h - 0.2) / 2, 0.004],
          r: 0.003,
          noGI: true,
        });
        k.box(w, 0.018, 0.01, face, {
          at: [c, 0.12 + (h - 0.2) / 2 + (q * (h - 0.3)) / 2, 0.004],
          r: 0.003,
          noGI: true,
        });
      }
    }
  }

  const frame = M.paint(doc.style.frame, 0.42);
  for (const o of openings) {
    const u = o.u * flip;
    const f = 0.045;
    const depth = 0.07;
    const z = -T * 0.55;
    const spring = o.arch ? o.sill + o.h - o.w / 2 : o.sill + o.h;
    for (const q of [-1, 1])
      k.box(f, spring - o.sill, depth, frame, {
        at: [u + q * (o.w / 2 - f / 2), (o.sill + spring) / 2, z],
        grain: 'y',
        noGI: true,
      });
    if (o.arch)
      k.torus(o.w / 2 - f / 2, f / 2, frame, { at: [u, spring, z], arc: Math.PI, noGI: true });
    else k.box(o.w, f, depth, frame, { at: [u, o.sill + o.h - f / 2, z], noGI: true });
    k.box(o.w, f, depth, frame, { at: [u, o.sill + f / 2, z], noGI: true });
    // Glazing bars: they are what draws the pane pattern on the floor.
    const bar = 0.022;
    const cols = Math.max(2, Math.round(o.w / 0.5));
    for (let i = 1; i < cols; i++) {
      const x = -o.w / 2 + (o.w * i) / cols;
      const top = o.arch ? spring + Math.sqrt(Math.max(0, (o.w / 2) ** 2 - x * x)) : o.sill + o.h;
      k.box(bar, top - o.sill, 0.03, frame, {
        at: [u + x, (top + o.sill) / 2, z],
        grain: 'y',
        noGI: true,
      });
    }
    const rows = Math.max(2, Math.round((spring - o.sill) / 0.55));
    for (let i = 1; i <= rows - (o.arch ? 0 : 1); i++)
      k.box(o.w, bar, 0.03, frame, {
        at: [u, o.sill + ((spring - o.sill) * i) / rows, z],
        noGI: true,
      });
    k.box(o.w + 0.14, 0.03, 0.15, M.paint(shade(doc.style.frame, 0.03), 0.38), {
      at: [u, o.sill - 0.012, 0.045],
      r: 0.01,
    });
    if (o.curtain) curtains(k, u, o, doc.h);
  }
  return k.finish(null);
}

function curtains(k: Kit, u: number, o: Opening, ceiling: number) {
  const top = Math.min(o.sill + o.h + 0.14, ceiling - 0.06);
  const bottom = o.sill > 0.6 ? Math.max(0.12, o.sill - 0.42) : 0.04;
  const half = o.w / 2 + 0.26;
  const cloth = M.fabric(o.curtain!, 'linen');
  k.rod([u - half - 0.04, top, 0.085], [u + half + 0.04, top, 0.085], 0.009, M.wood('#a9764b'));
  for (const q of [-1, 1]) {
    k.ball(0.018, 0.018, 0.018, M.wood('#a9764b'), {
      at: [u + q * (half + 0.05), top, 0.085],
      noGI: true,
      seg: 12,
    });
    const w = 0.34;
    const s = new Shape();
    const folds = 5;
    const steps = folds * 8;
    const wave = (i: number) => Math.sin((i / steps) * folds * Math.PI * 2) * 0.024;
    for (let i = 0; i <= steps; i++) {
      const x = -w / 2 + (w * i) / steps;
      if (i) s.lineTo(x, wave(i));
      else s.moveTo(x, wave(i));
    }
    for (let i = steps; i >= 0; i--) s.lineTo(-w / 2 + (w * i) / steps, wave(i) + 0.006);
    s.closePath();
    k.slab(s, top - bottom, cloth, {
      at: [u + q * (half - w / 2 + 0.02), bottom, 0.085],
      rot: [-Math.PI / 2, 0, 0],
      bevel: 0,
      grain: 'y',
      gi: 0.9,
    });
  }
}
export { WALL_ROT };

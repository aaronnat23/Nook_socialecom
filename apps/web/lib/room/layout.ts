import { buildModel, KINDS } from './models';
import type { Opening, RoomDoc, RoomItem, Wall } from './types';

export const WALL_ROT: Record<Wall, number> = { n: 0, e: -Math.PI / 2, s: Math.PI, w: Math.PI / 2 };
export const wallLength = (doc: Pick<RoomDoc, 'w' | 'd'>, wall: Wall) =>
  wall === 'n' || wall === 's' ? doc.w : doc.d;

/** Half extents of a piece's shadow on the floor once it has been turned. */
export function halfExtents(item: Pick<RoomItem, 'size' | 'rot'>): [number, number] {
  const c = Math.abs(Math.cos(item.rot));
  const s = Math.abs(Math.sin(item.rot));
  const [w, , d] = item.size;
  return [(w * c + d * s) / 2, (w * s + d * c) / 2];
}

/** Position along a wall, measured from its middle. */
export const wallU = (item: Pick<RoomItem, 'x' | 'z' | 'wall'>) =>
  item.wall === 'n' || item.wall === 's' ? item.x : item.z;

export function onWall(
  doc: Pick<RoomDoc, 'w' | 'd'>,
  wall: Wall,
  u: number,
): { x: number; z: number; rot: number } {
  const x = wall === 'w' ? -doc.w / 2 : wall === 'e' ? doc.w / 2 : u;
  const z = wall === 'n' ? -doc.d / 2 : wall === 's' ? doc.d / 2 : u;
  return { x, z, rot: WALL_ROT[wall] };
}

const clamp = (v: number, lo: number, hi: number) =>
  lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v));

/** Keeps a piece inside the walls, below the ceiling and off the floor. */
export function keepInside(doc: Pick<RoomDoc, 'w' | 'd' | 'h'>, item: RoomItem): RoomItem {
  const next = { ...item };
  if (item.mount === 'wall' && item.wall) {
    const half = wallLength(doc, item.wall) / 2 - item.size[0] / 2;
    Object.assign(next, onWall(doc, item.wall, clamp(wallU(item), -half, half)));
    next.y = clamp(item.y, 0, doc.h - item.size[1]);
    return next;
  }
  const [hx, hz] = halfExtents(item);
  next.x = clamp(item.x, -doc.w / 2 + hx, doc.w / 2 - hx);
  next.z = clamp(item.z, -doc.d / 2 + hz, doc.d / 2 - hz);
  if (item.mount === 'ceiling') next.y = Math.max(0, doc.h - item.size[1]);
  else if (item.mount === 'floor' || item.mount === 'rug') next.y = 0;
  else next.y = clamp(item.y, 0, doc.h - item.size[1]);
  return next;
}

/** Turns a footprint into its four corners. */
function corners(i: RoomItem): [number, number][] {
  const c = Math.cos(i.rot);
  const s = Math.sin(i.rot);
  const [w, , d] = i.size;
  // Wall pieces grow out from their back edge; everything else is centred.
  const z0 = i.mount === 'wall' ? 0 : -d / 2;
  return (
    [
      [-w / 2, z0],
      [w / 2, z0],
      [w / 2, z0 + d],
      [-w / 2, z0 + d],
    ] as [number, number][]
  ).map(([x, z]) => [i.x + x * c + z * s, i.z - x * s + z * c]);
}

/** Do two pieces occupy the same space? A small tolerance lets things touch. */
export function collides(a: RoomItem, b: RoomItem, slack = 0.015): boolean {
  if (a.mount === 'rug' || b.mount === 'rug') return false;
  if (a.y + slack >= b.y + b.size[1] || b.y + slack >= a.y + a.size[1]) return false;
  const A = corners(a);
  const B = corners(b);
  for (const rot of [a.rot, a.rot + Math.PI / 2, b.rot, b.rot + Math.PI / 2]) {
    const ax = Math.cos(rot);
    const az = -Math.sin(rot);
    const span = (p: [number, number][]) => {
      const v = p.map(([x, z]) => x * ax + z * az);
      return [Math.min(...v), Math.max(...v)] as const;
    };
    const [a0, a1] = span(A);
    const [b0, b1] = span(B);
    if (a1 - slack <= b0 || b1 - slack <= a0) return false;
  }
  return true;
}

export interface Fit {
  ok: boolean;
  /** Pieces it bumps into. */
  bumps: RoomItem[];
  tooBig: boolean;
  /** Free space from the piece to each wall, metres. */
  gaps: Record<Wall, number>;
}

/** Answers "will it fit?" using real measurements. */
export function checkFit(doc: Pick<RoomDoc, 'w' | 'd' | 'h' | 'items'>, item: RoomItem): Fit {
  const [hx, hz] = halfExtents(item);
  const related = new Set([
    item.id,
    item.parent,
    ...doc.items.filter((o) => o.parent === item.id).map((o) => o.id),
  ]);
  const bumps = doc.items.filter(
    (o) => !related.has(o.id) && o.mount !== 'rug' && collides(item, o),
  );
  const tooBig =
    item.size[1] > doc.h + 0.001 ||
    (item.mount === 'wall' && item.wall
      ? item.size[0] > wallLength(doc, item.wall) + 0.001
      : hx * 2 > doc.w + 0.001 || hz * 2 > doc.d + 0.001);
  return {
    ok: !tooBig && bumps.length === 0,
    bumps,
    tooBig,
    gaps: {
      n: Math.max(0, item.z - hz + doc.d / 2),
      s: Math.max(0, doc.d / 2 - item.z - hz),
      w: Math.max(0, item.x - hx + doc.w / 2),
      e: Math.max(0, doc.w / 2 - item.x - hx),
    },
  };
}

/** Everything standing on a piece, and on those, and so on. */
export function dependants(items: RoomItem[], id: string): RoomItem[] {
  const direct = items.filter((i) => i.parent === id);
  return direct.flatMap((i) => [i, ...dependants(items, i.id)]);
}

/** Moves a piece and carries along whatever stands on it. */
export function moveWith(items: RoomItem[], next: RoomItem): RoomItem[] {
  const before = items.find((i) => i.id === next.id);
  if (!before) return items;
  const riders = new Set(dependants(items, next.id).map((i) => i.id));
  const turn = next.rot - before.rot;
  const c = Math.cos(turn);
  const s = Math.sin(turn);
  return items.map((i) => {
    if (i.id === next.id) return next;
    if (!riders.has(i.id)) return i;
    const dx = i.x - before.x;
    const dz = i.z - before.z;
    return {
      ...i,
      x: next.x + dx * c + dz * s,
      z: next.z - dx * s + dz * c,
      y: i.y + next.y - before.y,
      rot: i.rot + turn,
    };
  });
}

/** Finds an empty spot for a new piece, starting from the middle of the room and working outwards. */
export function findSpot(doc: RoomDoc, item: RoomItem): RoomItem {
  if (item.mount === 'wall') {
    for (const wall of ['n', 'w'] as Wall[]) {
      const len = wallLength(doc, wall);
      const blocked = doc.openings
        .filter((o) => o.wall === wall)
        .map((o) => [o.u - o.w / 2 - 0.05, o.u + o.w / 2 + 0.05, o.sill, o.sill + o.h] as const);
      for (const y of [1.35, 1.05, 1.65, 0.8])
        for (let k = 0; k <= len / 0.15; k++) {
          const u = (k % 2 ? 1 : -1) * Math.ceil(k / 2) * 0.15;
          const trial = keepInside(doc, {
            ...item,
            wall,
            y: Math.max(0, y),
            ...onWall(doc, wall, u),
          });
          const at = wallU(trial);
          const hit = blocked.some(
            ([a, b, lo, hi]) =>
              at + item.size[0] / 2 > a &&
              at - item.size[0] / 2 < b &&
              trial.y + item.size[1] > lo &&
              trial.y < hi,
          );
          if (!hit && !doc.items.some((o) => collides(trial, o, 0))) return trial;
        }
    }
    return keepInside(doc, { ...item, wall: 'n', y: 1.2, ...onWall(doc, 'n', 0) });
  }
  if (item.mount === 'ceiling' || item.mount === 'rug')
    return keepInside(doc, { ...item, x: 0, z: 0 });
  for (let r = 0; r < Math.max(doc.w, doc.d); r += 0.2)
    for (let a = 0; a < (r ? 16 : 1); a++) {
      const t = Math.PI / 4 + (a / 16) * Math.PI * 2;
      const x = Math.sin(t) * r;
      const z = Math.cos(t) * r;
      const trial = keepInside(doc, { ...item, x, z, y: 0 });
      if (Math.abs(trial.x - x) + Math.abs(trial.z - z) > 0.01 && r > 0) continue;
      if (!doc.items.some((o) => collides(trial, o, 0.0))) return trial;
    }
  return keepInside(doc, { ...item, x: 0, z: 0, y: 0 });
}

let n = 0;
export const newId = () =>
  `i${Date.now().toString(36)}${(n++).toString(36)}${Math.random().toString(36).slice(2, 5)}`;

export function makeItem(kind: string, over: Partial<RoomItem> = {}): RoomItem {
  const def = KINDS[kind] ?? KINDS.box!;
  return {
    id: newId(),
    kind,
    mount: def.mount,
    x: 0,
    y: 0,
    z: 0,
    rot: 0,
    size: [...def.size],
    colors: [...def.colors],
    ...(def.light ? { on: true } : {}),
    ...over,
  };
}
/** Puts a new piece somewhere sensible: small things go on the nearest free table top, the rest on open floor. */
export function placeNew(doc: RoomDoc, item: RoomItem): RoomItem {
  if (item.mount !== 'surface') return findSpot(doc, item);
  const score = (i: RoomItem) => {
    const group = KINDS[i.kind]?.group;
    return (group === 'Tables' ? 0 : group === 'Storage' ? 1 : 9) + Math.hypot(i.x, i.z) * 0.1;
  };
  const hosts = doc.items
    .filter((i) => i.mount === 'floor' && !i.parent && score(i) < 9)
    .sort((a, b) => score(a) - score(b));
  for (const host of hosts) {
    const [w, h, d] = host.size;
    const tops = buildModel(host.kind, { w, h, d, colors: host.colors, on: true, seed: host.id })
      .surfaces.filter((t) => t.y <= 1.7 && t.w >= item.size[0] && t.d >= item.size[2])
      .sort((a, b) => b.y - a.y);
    const c = Math.cos(host.rot);
    const s = Math.sin(host.rot);
    for (const top of tops) {
      // Inside a shelf there is only so much height before the next board.
      const above = tops.filter((t) => t.y > top.y + 0.02).at(-1);
      if (above && above.y - top.y < item.size[1] + 0.03) continue;
      const [fu, fv] = [(top.w - item.size[0]) / 2, (top.d - item.size[2]) / 2];
      const steps = Math.ceil(fu / 0.04);
      for (let k = 0; k <= steps * 2; k++)
        for (const v of [0.3, -0.3, 0, 0.9, -0.9]) {
          const u = top.x + ((k % 2 ? 1 : -1) * Math.ceil(k / 2) * fu) / (steps || 1);
          const q = top.z + v * fv;
          const trial = keepInside(doc, {
            ...item,
            x: host.x + u * c + q * s,
            z: host.z - u * s + q * c,
            y: host.y + top.y,
            rot: host.rot,
            parent: host.id,
          });
          if (!doc.items.some((o) => o.id !== host.id && collides(trial, o, 0))) return trial;
        }
    }
  }
  return findSpot(doc, item);
}

/** Changes the size of a room: whatever stood by a wall stays by that wall, the rest keeps its proportions. */
export function resizeRoom(doc: RoomDoc, size: { w: number; d: number; h: number }): RoomDoc {
  const next: RoomDoc = {
    ...doc,
    ...size,
    shape: Math.abs(size.w - size.d) < 0.005 ? 'square' : 'rectangle',
  };
  const along = (v: number, half: number, was: number, now: number) => {
    const low = v - half + was / 2;
    const high = was / 2 - v - half;
    if (low < 0.35 && low <= high) return -now / 2 + low + half;
    if (high < 0.35) return now / 2 - high - half;
    return (v / was) * now;
  };
  let items = doc.items;
  for (const { id, parent } of doc.items) {
    if (parent) continue;
    const item = items.find((i) => i.id === id)!;
    if (item.mount === 'wall' && item.wall) {
      const was = wallLength(doc, item.wall);
      const u = along(wallU(item), item.size[0] / 2, was, wallLength(next, item.wall));
      items = moveWith(items, keepInside(next, { ...item, ...onWall(next, item.wall, u) }));
      continue;
    }
    const [hx, hz] = halfExtents(item);
    items = moveWith(
      items,
      keepInside(next, {
        ...item,
        x: along(item.x, hx, doc.w, size.w),
        z: along(item.z, hz, doc.d, size.d),
      }),
    );
  }
  next.items = items;
  next.openings = doc.openings.map((o) => fitOpening(next, o));
  return next;
}

/** Keeps a window clear of the corners, the floor and the ceiling. */
export function fitOpening(doc: Pick<RoomDoc, 'w' | 'd' | 'h'>, o: Opening): Opening {
  const len = wallLength(doc, o.wall);
  const w = clamp(o.w, 0.4, Math.max(0.4, len - 0.4));
  const sill = clamp(o.sill, 0.1, doc.h - 0.7);
  const h = clamp(o.h, 0.4, doc.h - sill - 0.15);
  const reach = (len - w) / 2 - 0.12;
  return { ...o, w, sill, h, u: clamp(o.u, -reach, reach) };
}

export const cm = (m: number) => Math.round(m * 100);

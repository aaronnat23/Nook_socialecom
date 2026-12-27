import { KINDS, buildModel } from './models';
import { collides, halfExtents, keepInside, moveWith, onWall, wallLength, wallU } from './layout';
import {
  LIMITS,
  type Mood,
  type Opening,
  type RoomDoc,
  type RoomItem,
  type RoomStyle,
  type Wall,
} from './types';

/** What each linked shop product looks like, until the shop's own measurements have loaded. */
const SHOP: Record<string, { kind: string; size: [number, number, number]; colors?: string[] }> = {
  'speckled-stoneware-cups-set-of-four': { kind: 'cups', size: [0.24, 0.08, 0.18] },
  'studio-pendant-lamp': { kind: 'pendant', size: [0.36, 0.95, 0.36] },
  'reading-floor-lamp': { kind: 'reading-lamp', size: [0.42, 1.4, 0.3] },
  'natural-kraft-tote': { kind: 'tote', size: [0.36, 0.62, 0.12] },
  'pre-loved-navy-backpack-18-l': { kind: 'backpack', size: [0.3, 0.45, 0.17] },
  'crisp-white-dress-shirt': { kind: 'shirt', size: [0.78, 0.88, 0.08] },
  'wavy-glaze-cup-and-saucer': { kind: 'cup-saucer', size: [0.15, 0.075, 0.15] },
  'space-doodle-sticker-sheet': { kind: 'sheet', size: [0.21, 0.148, 0.004] },
  'spring-bud-vase-pair': { kind: 'bud-vases', size: [0.32, 0.42, 0.16] },
  'sapphire-drop-earrings': { kind: 'earrings', size: [0.1, 0.12, 0.05] },
  'fine-chain-pendant-necklace': { kind: 'necklace', size: [0.16, 0.24, 0.11] },
  'blue-glaze-bowl-and-vase-set': { kind: 'bowl-set', size: [0.36, 0.22, 0.24] },
  'glaze-test-trinket-dishes-set-of-three': { kind: 'dishes', size: [0.24, 0.035, 0.2] },
  'sky-blue-stoneware-plates-set-of-four': { kind: 'plates', size: [0.2, 0.06, 0.2] },
  'off-duty-heavyweight-tee': { kind: 'tee', size: [0.76, 0.82, 0.07] },
  'washed-dad-cap-charcoal': { kind: 'cap', size: [0.19, 0.12, 0.28] },
  'coastal-windbreaker': { kind: 'jacket', size: [0.8, 0.84, 0.1] },
  'botanical-face-oil-30-ml': { kind: 'dropper', size: [0.034, 0.1, 0.034] },
  'slow-morning-candle': { kind: 'candle', size: [0.08, 0.1, 0.08] },
  'pastoral-landscape-a3-print': { kind: 'print', size: [0.297, 0.42, 0.02] },
  'still-life-with-tulips-a3-print': { kind: 'print', size: [0.297, 0.42, 0.02] },
  'vintage-style-postcard-set': { kind: 'postcards', size: [0.52, 0.36, 0.006] },
};

type Extra = Partial<Pick<RoomItem, 'colors' | 'size' | 'on' | 'rot'>>;

/**
 * Lays out a room by saying where things stand relative to its walls, so one design suits any size of room.
 * Earlier pieces matter most: when a small room runs out of floor, the later ones are left out.
 */
class Plan {
  readonly items: RoomItem[] = [];
  readonly L: number;
  readonly R: number;
  readonly B: number;
  readonly F: number;
  constructor(readonly doc: RoomDoc) {
    this.L = -doc.w / 2;
    this.R = doc.w / 2;
    this.B = -doc.d / 2;
    this.F = doc.d / 2;
  }
  private make(what: string, over: Partial<RoomItem>): RoomItem {
    const shop = SHOP[what];
    const kind = shop?.kind ?? what;
    const def = KINDS[kind]!;
    const item: RoomItem = {
      id: `t${this.items.length}`,
      kind,
      mount: def.mount,
      x: 0,
      y: 0,
      z: 0,
      rot: 0,
      size: [...(shop?.size ?? def.size)],
      colors: [...(shop?.colors ?? def.colors)],
      ...(def.light ? { on: true } : {}),
      ...(shop ? { product: { slug: what } } : {}),
      ...over,
    };
    this.items.push(item);
    return item;
  }
  /** Anywhere on the floor. */
  floor(what: string, x: number, z: number, rot = 0, o: Extra = {}) {
    return this.make(what, { x, z, rot, ...o });
  }
  /** With its back to the far wall. */
  back(what: string, x: number, o: Extra & { gap?: number } = {}) {
    const { gap = 0.02, ...rest } = o;
    const item = this.make(what, { x, ...rest });
    item.z = this.B + halfExtents(item)[1] + gap;
    return item;
  }
  /** With its back to the left wall. */
  left(what: string, z: number, o: Extra & { gap?: number } = {}) {
    const { gap = 0.02, ...rest } = o;
    const item = this.make(what, { z, rot: Math.PI / 2, ...rest });
    item.x = this.L + halfExtents(item)[0] + gap;
    return item;
  }
  /** Standing on another piece. `u` runs along its width, `v` towards its front, `level` picks a shelf. */
  on(base: RoomItem, what: string, u: number, v = 0, o: Extra & { level?: number } = {}) {
    const { level = 99, rot = 0, ...rest } = o;
    const [w, h, d] = base.size;
    const { surfaces } = buildModel(base.kind, {
      w,
      h,
      d,
      colors: base.colors,
      on: true,
      seed: 'plan',
    });
    const ys = surfaces.map((s) => s.y).sort((a, b) => a - b);
    const y = ys[Math.min(level, ys.length - 1)] ?? h;
    const c = Math.cos(base.rot);
    const s = Math.sin(base.rot);
    return this.make(what, {
      x: base.x + u * c + v * s,
      z: base.z - u * s + v * c,
      y: base.y + y,
      rot: base.rot + rot,
      mount: 'surface',
      parent: base.id,
      ...rest,
    });
  }
  hang(wall: Wall, what: string, u: number, y: number, o: Extra = {}) {
    return this.make(what, { wall, y, ...o, ...onWall(this.doc, wall, u) });
  }
  ceiling(what: string, x: number, z: number, o: Extra = {}) {
    const item = this.make(what, { x, z, ...o });
    item.y = this.doc.h - item.size[1];
    return item;
  }

  /** Keeps everything inside the room and apart, nudging or leaving out what does not fit. */
  settle(): RoomItem[] {
    const { doc } = this;
    let all = this.items;
    const kept = new Set<string>();
    const gone = new Set<string>();
    const blocked = (i: RoomItem) => {
      if (i.mount !== 'wall' || !i.wall) return false;
      const u = wallU(i);
      return doc.openings.some(
        (o) =>
          o.wall === i.wall &&
          Math.abs(o.u - u) < (o.w + i.size[0]) / 2 + 0.06 &&
          i.y < o.sill + o.h + 0.06 &&
          i.y + i.size[1] > o.sill - 0.06,
      );
    };
    for (const { id } of this.items) {
      const item = all.find((i) => i.id === id)!;
      if (item.parent) {
        if (gone.has(item.parent) || item.y + item.size[1] > doc.h) gone.add(id);
        else kept.add(id);
        continue;
      }
      const others = all.filter((o) => kept.has(o.id));
      const ok = (i: RoomItem) => !blocked(i) && !others.some((o) => collides(i, o, 0.02));
      const [hx, hz] = halfExtents(item);
      let spot: RoomItem | null = null;
      if (item.mount === 'rug') {
        const f = Math.min(1, (doc.w - 0.1) / (hx * 2), (doc.d - 0.1) / (hz * 2));
        spot = keepInside(doc, {
          ...item,
          size: [item.size[0] * f, item.size[1], item.size[2] * f],
        });
      } else if (
        item.mount === 'wall'
          ? item.size[0] <= wallLength(doc, item.wall!)
          : hx * 2 <= doc.w && hz * 2 <= doc.d
      ) {
        search: for (let r = 0; r <= 0.7; r += 0.1)
          for (let a = 0; a < (r ? 8 : 1); a++) {
            const dx = Math.sin((a * Math.PI) / 4) * r;
            const dz = Math.cos((a * Math.PI) / 4) * r;
            const trial = keepInside(doc, { ...item, x: item.x + dx, z: item.z + dz });
            if (ok(trial)) {
              spot = trial;
              break search;
            }
          }
      }
      if (spot) {
        all = moveWith(all, spot);
        kept.add(id);
      } else gone.add(id);
    }
    return all.filter((i) => kept.has(i.id)).slice(0, LIMITS.items);
  }
}

export interface Template {
  id: string;
  name: string;
  blurb: string;
  w: number;
  d: number;
  h: number;
  mood: Mood;
  style: RoomStyle;
  windows: (w: number, d: number, h: number) => Opening[];
  furnish: (p: Plan) => void;
}

const win = (
  wall: Wall,
  u: number,
  sill: number,
  w: number,
  h: number,
  arch = false,
  curtain?: string,
): Opening => ({
  wall,
  u,
  sill,
  w,
  h,
  arch,
  ...(curtain ? { curtain } : {}),
});

export const TEMPLATES: Template[] = [
  {
    id: 'autumn',
    name: 'Pumpkin season',
    blurb: 'Checked quilt, low sun and a candle that never quite goes out.',
    w: 3.6,
    d: 3.6,
    h: 2.6,
    mood: 'golden',
    style: {
      wall: '#ecd0a8',
      wall2: '#e3b98a',
      wallKind: 'panel',
      floor: '#a8703f',
      floorKind: 'planks',
      trim: '#f4e6cd',
      frame: '#8a5a35',
    },
    windows: (_w, d) => [win('w', -d * 0.06, 0.92, 1.3, 1.3, false, '#f6e6c8')],
    furnish: (p) => {
      const bed = p.back('bed', p.R - 1.5, {
        size: [1.45, 1.05, 2.05],
        colors: ['#9c6338', '#f3e4c8', '#c9713d', '#f7eedd'],
      });
      p.floor('rug', bed.x - 0.35, bed.z + 0.55, 0, {
        size: [2.5, 0.014, 1.7],
        colors: ['#f0dfc2', '#c9804e'],
      });
      const stand = p.back('nightstand', bed.x - 1.0);
      const chest = p.left('dresser', -p.doc.d * 0.02, {
        size: [1.1, 0.82, 0.45],
        colors: ['#b27a49'],
      });
      const books = p.left('bookcase', p.F - 0.52, { size: [0.8, 1.55, 0.3], colors: ['#94602f'] });
      p.back('olive-tree', p.R - 0.38, { size: [0.68, 1.5, 0.68], colors: ['#b5743a', '#e6d6c1'] });
      p.hang('n', 'string-lights', bed.x, 2.0, { size: [2.0, 0.36, 0.05] });
      p.hang('n', 'pastoral-landscape-a3-print', bed.x - 0.25, 1.38);
      p.hang('n', 'poster', bed.x + 0.22, 1.42, {
        size: [0.3, 0.4, 0.02],
        colors: ['#8a5a35', '#f3dcb4', '#c8622f', '#7a4a2a'],
      });
      p.on(stand, 'table-lamp', -0.06, -0.04, {
        size: [0.24, 0.36, 0.24],
        colors: ['#ffe2b4', '#b5602f'],
      });
      p.on(stand, 'slow-morning-candle', 0.14, 0.08);
      p.on(chest, 'speckled-stoneware-cups-set-of-four', -0.38, 0.05);
      p.on(chest, 'pumpkin', 0.38, 0, { size: [0.24, 0.21, 0.24] });
      p.on(books, 'trailing-plant', 0.16, 0, { size: [0.3, 0.34, 0.26] });
      p.on(books, 'blue-glaze-bowl-and-vase-set', -0.18, 0);
      p.floor('pouf', p.R - 0.55, p.F - 0.55, 0, { colors: ['#c26a3a'] });
      p.floor('natural-kraft-tote', p.L + 0.24, p.B + 0.36, 0.7);
      p.floor('pumpkin', p.L + 0.9, p.F - 0.42, 0.4, { size: [0.32, 0.29, 0.32] });
      p.floor('pumpkin', p.L + 1.2, p.F - 0.26, 1.2, {
        size: [0.21, 0.18, 0.21],
        colors: ['#e8b77a'],
      });
      p.floor('leaves', p.R - 1.3, p.F - 0.36);
    },
  },
  {
    id: 'study',
    name: 'The quiet study',
    blurb: 'Brick, tall shelves and one good patch of window light.',
    w: 4,
    d: 3.6,
    h: 2.8,
    mood: 'morning',
    style: {
      wall: '#efe4d3',
      wall2: '#c9805f',
      wallKind: 'brick',
      floor: '#b98a5c',
      floorKind: 'planks',
      trim: '#f6eee0',
      frame: '#f6efe2',
    },
    windows: (_w, d) => [win('w', d * 0.02, 0.86, 1.7, 1.55, false, '#f7efe0')],
    furnish: (p) => {
      const desk = p.left('desk', p.doc.d * 0.02, {
        size: [1.5, 0.74, 0.68],
        colors: ['#a9743f', '#f3ead9'],
      });
      const c1 = p.back('bookcase', p.R - 0.5, { size: [0.9, 2.15, 0.32], colors: ['#8d5d38'] });
      const c2 = p.back('bookcase', p.R - 1.41, { size: [0.9, 2.15, 0.32], colors: ['#8d5d38'] });
      p.floor('office-chair', desk.x + 0.78, desk.z + 0.1, -Math.PI / 2 - 0.35, {
        colors: ['#f1e6d3', '#b98455'],
      });
      p.floor('rug', 0.2, 0.35, 0, { size: [2.4, 0.014, 1.65], colors: ['#eadcc3', '#a8583c'] });
      const chair = p.floor('armchair', p.R - 0.72, p.F - 1.0, -Math.PI / 2 - 0.35, {
        colors: ['#c27a4e', '#f3e3c8'],
      });
      const side = p.floor('side-table', chair.x + 0.02, chair.z - 0.8, 0, {
        size: [0.4, 0.5, 0.4],
      });
      p.back('reading-floor-lamp', p.R - 2.2, { rot: 0.5 });
      p.floor('snake-plant', p.L + 0.28, p.B + 0.3, 0, { size: [0.42, 0.95, 0.42] });
      p.ceiling('studio-pendant-lamp', 0.3, 0.1);
      p.on(desk, 'desk-lamp', -0.55, -0.12, { rot: 0.3 });
      p.on(desk, 'laptop', 0.02, 0.02);
      p.on(desk, 'book-stack', 0.52, -0.12, { rot: 0.2 });
      p.on(desk, 'mug', 0.36, 0.16, { colors: ['#5f7f86'] });
      p.on(desk, 'glaze-test-trinket-dishes-set-of-three', -0.32, 0.16);
      p.on(side, 'speckled-stoneware-cups-set-of-four', 0, 0);
      p.on(c1, 'trailing-plant', 0.18, 0);
      p.on(c2, 'basket', -0.18, 0, { size: [0.34, 0.24, 0.28] });
      p.hang('n', 'still-life-with-tulips-a3-print', p.R - 2.2, 1.55);
      p.hang('n', 'vintage-style-postcard-set', p.R - 2.88, 1.45);
      p.floor('pre-loved-navy-backpack-18-l', p.L + 0.3, p.F - 0.36, Math.PI / 2 - 0.4);
      p.hang('w', 'clock', p.B + 0.45, 1.85);
      p.floor('book-stack', p.R - 0.3, p.F - 0.3, 0.6, { size: [0.28, 0.24, 0.2] });
    },
  },
  {
    id: 'movie',
    name: 'Movie night in',
    blurb: 'Fairy lights up, popcorn on, nobody is answering the door.',
    w: 4.2,
    d: 3.6,
    h: 2.6,
    mood: 'night',
    style: {
      wall: '#d9a47c',
      wall2: '#c98d68',
      wallKind: 'plaster',
      floor: '#8f5f3d',
      floorKind: 'planks',
      trim: '#f0dcc0',
      frame: '#70472c',
    },
    windows: (w) => [win('n', w * 0.27, 1.0, 1.05, 1.15, false, '#e9c9a0')],
    furnish: (p) => {
      const sofa = p.back('sofa', p.R - 1.7, {
        size: [2.1, 0.82, 0.95],
        colors: ['#c9784f', '#f1d3a0', '#8a4f39'],
        gap: 0.06,
      });
      const unit = p.left('tv-stand', 0.15, { size: [1.7, 0.42, 0.38], colors: ['#6f4529'] });
      p.on(unit, 'tv', 0, -0.03, { size: [1.23, 0.74, 0.22] });
      p.floor('plain-rug', sofa.x - 0.2, sofa.z + 1.2, 0, {
        size: [2.5, 0.02, 1.7],
        colors: ['#ead5b4'],
      });
      const table = p.floor('coffee-table', sofa.x - 0.2, sofa.z + 1.05, 0, {
        colors: ['#8d5a35'],
      });
      p.on(table, 'popcorn', -0.28, 0.02);
      p.on(table, 'slow-morning-candle', 0.05, -0.1);
      p.on(table, 'sky-blue-stoneware-plates-set-of-four', 0.3, 0.06);
      p.floor('beanbag', p.R - 0.75, p.F - 0.75, -0.5, { colors: ['#e2a24f'] });
      p.hang('n', 'string-lights', p.L + 1.45, 1.98, { size: [2.1, 0.42, 0.05] });
      p.hang('w', 'string-lights', 0.15, 2.02, { size: [2.4, 0.38, 0.05] });
      p.hang('n', 'pastoral-landscape-a3-print', p.R - 2.45, 1.32);
      p.back('floor-lamp', p.L + 0.42, { size: [0.42, 1.5, 0.42] });
      p.floor('monstera', p.R - 0.42, p.B + 0.42, 0, { size: [0.7, 1.0, 0.7] });
      const shelf = p.left('cube-shelf', p.F - 0.48, {
        size: [0.8, 0.8, 0.34],
        colors: ['#7f5232'],
      });
      p.on(shelf, 'speckled-stoneware-cups-set-of-four', -0.18, 0);
      p.on(shelf, 'table-lamp', 0.2, 0, { size: [0.24, 0.38, 0.24] });
      p.hang('w', 'coastal-windbreaker', p.F - 0.5, 1.18);
      p.floor('pouf', p.L + 1.45, p.F - 0.5, 0, { colors: ['#7a4a3a'] });
      p.floor('teddy', p.R - 1.6, p.F - 0.4, 0.6);
    },
  },
  {
    id: 'neon',
    name: 'Neon hours',
    blurb: 'Purple glow, three screens and one more round.',
    w: 3.6,
    d: 3.4,
    h: 2.6,
    mood: 'neon',
    style: {
      wall: '#8d74c9',
      wall2: '#7c63bb',
      wallKind: 'plaster',
      floor: '#6b5490',
      floorKind: 'planks',
      trim: '#c4b2ee',
      frame: '#e6dcff',
    },
    windows: (_w, d) => [win('w', d * 0.16, 0.95, 1.2, 1.2, false, '#a98be0')],
    furnish: (p) => {
      const desk = p.back('desk', p.R - 1.2, {
        size: [1.7, 0.74, 0.7],
        colors: ['#f0e8ff', '#c9b6f2'],
      });
      p.on(desk, 'triple-monitor', -0.05, -0.12);
      p.on(desk, 'keyboard', -0.08, 0.18, { colors: ['#efe6ff', '#ff7fd0'] });
      p.on(desk, 'tower', 0.72, -0.06);
      p.on(desk, 'washed-dad-cap-charcoal', -0.68, 0.19, { rot: 0.15 });
      p.floor('office-chair', desk.x - 0.1, desk.z + 0.82, Math.PI + 0.45, {
        colors: ['#f3ecff', '#ff8fcf'],
      });
      p.hang('n', 'neon-strip', desk.x, 1.72, { size: [1.8, 0.42, 0.03], colors: ['#c05cff'] });
      p.floor('wavy-rug', desk.x - 0.3, 0.45, 0, {
        size: [2.1, 0.018, 1.45],
        colors: ['#b79cf5', '#f3eaff'],
      });
      const bed = p.left('daybed', p.F - 1.02, {
        size: [1.0, 0.78, 1.95],
        rot: 0,
        colors: ['#e9deff', '#8a63d8', '#ff9ad4', '#f6efff'],
      });
      const shelf = p.left('cube-shelf', bed.z - 1.45, {
        size: [0.8, 0.8, 0.34],
        colors: ['#e9deff'],
      });
      p.on(shelf, 'whale', -0.12, 0, { colors: ['#7fd6e8', '#f6efff'] });
      p.on(shelf, 'cactus', 0.24, 0);
      p.floor('beanbag', p.R - 0.62, p.F - 0.62, -0.5, { colors: ['#ff8fcf'] });
      p.hang('w', 'neon-strip', p.F - 2.9, 1.75, { size: [0.8, 0.34, 0.03], colors: ['#49d8ff'] });
      p.hang('n', 'off-duty-heavyweight-tee', p.L + 0.5, 1.2);
      p.hang('n', 'space-doodle-sticker-sheet', desk.x + 0.62, 1.36);
      p.hang('n', 'poster', desk.x - 0.62, 1.32, {
        size: [0.26, 0.34, 0.02],
        colors: ['#f3ecff', '#2b1d4d', '#ff7fd0', '#59e0ff'],
      });
      p.floor('floor-lamp', p.R - 0.26, p.B + 1.05, 0, {
        size: [0.32, 1.35, 0.32],
        colors: ['#ff8fdc', '#efe6ff'],
      });
      p.floor('pre-loved-navy-backpack-18-l', p.L + 1.45, p.B + 0.28, 0.2);
    },
  },
  {
    id: 'vinyl',
    name: 'Side B',
    blurb: 'A lilac corner for records, a guitar and doing nothing well.',
    w: 3.6,
    d: 3.4,
    h: 2.6,
    mood: 'dusk',
    style: {
      wall: '#d3bbea',
      wall2: '#c4a8e2',
      wallKind: 'plaster',
      floor: '#c79a72',
      floorKind: 'planks',
      trim: '#f2e8fb',
      frame: '#f6effc',
    },
    windows: (_w, d) => [win('w', d * 0.08, 0.9, 1.25, 1.35, true, '#f1e2f7')],
    furnish: (p) => {
      const unit = p.back('low-cabinet', p.R - 1.35, {
        size: [1.9, 0.62, 0.36],
        colors: ['#7d5236'],
      });
      p.on(unit, 'record-player', -0.45, 0);
      p.on(unit, 'table-lamp', 0.72, -0.02, { colors: ['#ffe0ba', '#c79ad0'] });
      p.on(unit, 'spring-bud-vase-pair', 0.25, -0.02);
      p.on(unit, 'washed-dad-cap-charcoal', -0.83, 0.02, { rot: 0.35 });
      const seat = p.left('loveseat', p.F - 0.95, {
        size: [1.45, 0.8, 0.86],
        colors: ['#b98ad0', '#f3d9ec', '#ffd9a0'],
      });
      p.floor('round-rug', 0.2, 0.3, 0, { size: [1.9, 0.02, 1.9], colors: ['#f3e4f2', '#c79ad0'] });
      const table = p.floor('arch-table', seat.x + 1.05, seat.z - 0.05, Math.PI / 2, {
        size: [0.85, 0.36, 0.5],
        colors: ['#f0d9f2'],
      });
      p.on(table, 'wavy-glaze-cup-and-saucer', -0.2, 0.05);
      p.on(table, 'glaze-test-trinket-dishes-set-of-three', 0.2, 0);
      p.floor('guitar', p.L + 0.38, p.B + 0.36, Math.PI / 4);
      p.hang('n', 'still-life-with-tulips-a3-print', p.R - 1.72, 1.3);
      p.hang('n', 'poster', p.R - 1.18, 1.22, {
        size: [0.42, 0.56, 0.02],
        colors: ['#f6effc', '#f4c6a8', '#8a5fc0', '#ff8f6b'],
      });
      p.hang('n', 'poster', p.R - 0.66, 1.3, {
        size: [0.32, 0.42, 0.02],
        colors: ['#7d5236', '#fbf1df', '#5f7fc0', '#e8a0c0'],
      });
      p.hang('w', 'hanging-plant', p.B + 0.42, 1.35);
      p.hang('n', 'string-lights', p.R - 1.5, 2.0, { size: [2.4, 0.38, 0.05] });
      p.floor('pouf', p.R - 0.65, p.F - 0.6, 0, { colors: ['#e8a0c0'] });
      p.floor('monstera', p.R - 0.42, p.B + 0.95, 0, {
        size: [0.66, 0.98, 0.66],
        colors: ['#5f8f5a', '#f1e2f7'],
      });
      p.floor('natural-kraft-tote', p.R - 0.34, p.B + 1.62, 0.25);
    },
  },
  {
    id: 'peach',
    name: 'Peach lounge',
    blurb: 'Arched windows, a blue sofa and a mint table with opinions.',
    w: 4.2,
    d: 3.8,
    h: 2.8,
    mood: 'day',
    style: {
      wall: '#f9bd9c',
      wall2: '#f6a987',
      wallKind: 'plaster',
      floor: '#eccaa6',
      floorKind: 'tile',
      trim: '#fff3e6',
      frame: '#fff8ee',
    },
    windows: (w, d) => [
      win('w', -d * 0.17, 0.62, 0.95, 1.75, true),
      win('w', d * 0.17, 0.62, 0.95, 1.75, true),
      win('n', w * 0.31, 0.75, 0.9, 1.6, true),
    ],
    furnish: (p) => {
      const sofa = p.back('sofa', p.R - 2.25, {
        size: [2.0, 0.82, 0.92],
        colors: ['#7ea6d8', '#ffc2b4', '#fff0c9'],
        gap: 0.06,
      });
      p.floor('wavy-rug', sofa.x + 0.05, sofa.z + 1.2, 0, {
        size: [2.3, 0.018, 1.6],
        colors: ['#ffe39a', '#fff6df'],
      });
      const table = p.floor('arch-table', sofa.x, sofa.z + 1.08, 0, { colors: ['#8fd9bd'] });
      p.on(table, 'wavy-glaze-cup-and-saucer', -0.26, 0.06);
      p.on(table, 'spring-bud-vase-pair', 0.2, 0);
      p.floor('beanbag', p.R - 0.78, p.F - 1.1, -0.55, { colors: ['#ff9f86'] });
      const ladder = p.left('ladder-shelf', p.F - 0.42, { colors: ['#e6b483'] });
      p.on(ladder, 'sky-blue-stoneware-plates-set-of-four', -0.14, 0.0, { level: 1 });
      p.on(ladder, 'book-stack', 0.16, 0, { level: 0, size: [0.2, 0.14, 0.16] });
      p.on(ladder, 'cactus', 0.12, -0.02, { level: 2 });
      p.on(ladder, 'whale', -0.13, 0.02, { level: 0, size: [0.26, 0.15, 0.15] });
      p.back('monstera', p.R - 0.5, { size: [0.8, 1.15, 0.8], colors: ['#5c9a62', '#fff3e0'] });
      p.floor('floor-lamp', p.L + 0.3, p.B + 0.32, 0, {
        size: [0.42, 1.55, 0.42],
        colors: ['#fff0c9', '#f6b9a0'],
      });
      p.hang('n', 'still-life-with-tulips-a3-print', sofa.x - 0.42, 1.42);
      p.hang('n', 'poster', sofa.x + 0.05, 1.36, {
        size: [0.42, 0.56, 0.02],
        colors: ['#fff8ee', '#cfe6f6', '#ff8f6b', '#ffd15c'],
      });
      p.hang('n', 'space-doodle-sticker-sheet', sofa.x + 0.48, 1.5);
      p.left('low-cabinet', 0, { size: [1.5, 0.45, 0.34], colors: ['#fff1e0'] });
      p.floor('pouf', p.L + 1.55, p.F - 0.5, 0, { colors: ['#cdb8ff'] });
      p.floor('stool', p.R - 0.4, p.F - 0.36, 0, { colors: ['#8fd9bd'] });
    },
  },
  {
    id: 'olive',
    name: 'Olive branch',
    blurb: 'Green linen, plants on every sill and a slow start.',
    w: 3.8,
    d: 3.8,
    h: 2.6,
    mood: 'morning',
    style: {
      wall: '#c9cba6',
      wall2: '#aeb487',
      wallKind: 'panel',
      floor: '#c19462',
      floorKind: 'planks',
      trim: '#eeecd6',
      frame: '#f3efdc',
    },
    windows: (_w, d) => [win('w', d * 0.0, 0.9, 1.5, 1.4, false, '#f3efdc')],
    furnish: (p) => {
      const bed = p.back('daybed', p.R - 1.35, {
        size: [1.6, 0.85, 2.1],
        colors: ['#a87445', '#7d8a52', '#a3ad72', '#f6f0df'],
      });
      p.floor('plain-rug', bed.x - 0.4, bed.z + 0.7, 0, {
        size: [2.4, 0.018, 1.6],
        colors: ['#ece2c8'],
      });
      const stand = p.back('nightstand', bed.x - 1.08, { colors: ['#b98455'] });
      const chest = p.left('dresser', 0, { size: [1.1, 0.8, 0.45], colors: ['#b98455'] });
      p.back('olive-tree', p.L + 0.48, { size: [0.8, 1.7, 0.8] });
      p.on(stand, 'table-lamp', -0.05, -0.04, { colors: ['#fff0cf', '#7d8a52'] });
      p.on(stand, 'botanical-face-oil-30-ml', 0.15, 0.08);
      p.on(chest, 'blue-glaze-bowl-and-vase-set', -0.32, 0);
      p.on(chest, 'fine-chain-pendant-necklace', 0.05, 0.06);
      p.on(chest, 'sapphire-drop-earrings', 0.2, 0.1);
      p.on(chest, 'flower-vase', 0.38, -0.04, {
        size: [0.26, 0.42, 0.26],
        colors: ['#f3ece0', '#fff3c9', '#f3b98a'],
      });
      p.hang('n', 'pastoral-landscape-a3-print', bed.x - 0.24, 1.36);
      p.hang('n', 'poster', bed.x + 0.24, 1.32, {
        size: [0.36, 0.48, 0.02],
        colors: ['#a87445', '#f6f0df', '#7d8a52', '#d8a45c'],
      });
      p.hang('w', 'mirror', p.F - 0.62, 0.95, { size: [0.5, 1.05, 0.03] });
      p.left('basket', p.F - 0.38, { size: [0.42, 0.36, 0.42] });
      const chair = p.floor('chair', p.R - 0.5, p.F - 0.55, Math.PI + 0.7, {
        colors: ['#b98455', '#f3efdc'],
      });
      p.on(chair, 'natural-kraft-tote', 0, 0);
      p.ceiling('studio-pendant-lamp', bed.x - 0.6, 0.55);
      p.floor('snake-plant', p.R - 0.26, p.B + 0.3, 0, { size: [0.38, 0.9, 0.38] });
      p.floor('monstera', p.L + 0.5, p.F - 1.15, 0, { size: [0.6, 0.85, 0.6] });
    },
  },
  {
    id: 'empty',
    name: 'Just the walls',
    blurb: 'Four walls, one window and all of your own ideas.',
    w: 3.6,
    d: 3.6,
    h: 2.6,
    mood: 'morning',
    style: {
      wall: '#f3e8d6',
      wall2: '#ead9c0',
      wallKind: 'plaster',
      floor: '#c59a6b',
      floorKind: 'planks',
      trim: '#fff8ec',
      frame: '#fff8ec',
    },
    windows: () => [win('w', 0, 0.9, 1.4, 1.35)],
    furnish: () => {},
  },
];

const mm = (v: number) => Math.round(v * 1000) / 1000;

/** Builds a template at the size of someone's real room. */
export function makeRoom(id: string, size?: { w: number; d: number; h: number }): RoomDoc {
  const t = TEMPLATES.find((x) => x.id === id) ?? TEMPLATES[TEMPLATES.length - 1]!;
  const { w, d, h } = size ?? t;
  const openings = t
    .windows(w, d, h)
    .map((o) => {
      const len = o.wall === 'n' || o.wall === 's' ? w : d;
      const width = Math.min(o.w, len - 0.5);
      const height = Math.min(o.h, h - o.sill - 0.18);
      const reach = (len - width) / 2 - 0.15;
      return { ...o, w: mm(width), h: mm(height), u: mm(Math.max(-reach, Math.min(reach, o.u))) };
    })
    // On a short wall two windows can meet; the first one stays.
    .filter(
      (o, i, all) =>
        !all
          .slice(0, i)
          .some((p) => p.wall === o.wall && Math.abs(p.u - o.u) < (p.w + o.w) / 2 + 0.1),
    );
  const doc: RoomDoc = {
    v: 1,
    name: t.id === 'empty' ? 'My room' : t.name,
    template: t.id,
    shape: Math.abs(w - d) < 0.005 ? 'square' : 'rectangle',
    w,
    d,
    h,
    mood: t.mood,
    style: { ...t.style },
    openings,
    items: [],
  };
  const plan = new Plan(doc);
  t.furnish(plan);
  doc.items = plan
    .settle()
    .map((i) => ({ ...i, x: mm(i.x), y: mm(i.y), z: mm(i.z), rot: mm(i.rot) }));
  return doc;
}

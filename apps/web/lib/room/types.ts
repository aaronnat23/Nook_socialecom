/** The saved description of someone's room. Plain data only: metres, radians and hex colours. */
export type Wall = 'n' | 'e' | 's' | 'w';
export type Mount = 'floor' | 'rug' | 'surface' | 'wall' | 'ceiling';
export type Mood = 'morning' | 'day' | 'golden' | 'dusk' | 'night' | 'neon';
export type FloorKind = 'planks' | 'tile' | 'carpet' | 'plain';
export type WallKind = 'plaster' | 'brick' | 'panel';

export interface RoomItem {
  id: string;
  kind: string;
  mount: Mount;
  /** Centre of the footprint; for wall pieces, the point on the wall behind the middle of the piece. */
  x: number;
  /** Height of the underside above the floor. */
  y: number;
  z: number;
  /** Turn around the vertical axis, in radians. 0 faces the camera side (+z). */
  rot: number;
  wall?: Wall;
  /** The piece this one is standing on, so they move together. */
  parent?: string;
  /** Real size in metres: width, height, depth. */
  size: [number, number, number];
  colors: string[];
  /** Set when the piece is a real product; its size then always comes from the shop. */
  product?: { slug: string; sku?: string };
  /** Lights only. */
  on?: boolean;
}

export interface Opening {
  wall: Wall;
  /** Distance of the window's middle from the middle of the wall, metres. */
  u: number;
  sill: number;
  w: number;
  h: number;
  arch: boolean;
  curtain?: string;
}

export interface RoomStyle {
  wall: string;
  /** A second colour for the left-hand wall, or the same one. */
  wall2: string;
  wallKind: WallKind;
  floor: string;
  floorKind: FloorKind;
  trim: string;
  frame: string;
}

export interface RoomDoc {
  v: 1;
  name: string;
  template: string;
  shape: 'square' | 'rectangle';
  /** Width (left to right), length (front to back) and ceiling height, metres. */
  w: number;
  d: number;
  h: number;
  mood: Mood;
  style: RoomStyle;
  openings: Opening[];
  items: RoomItem[];
}

export type { ProductModel } from '@lilac/api-client';

export const LIMITS = {
  side: { min: 2, max: 10 },
  height: { min: 2.2, max: 4 },
  items: 90,
} as const;

export const WALL_T = 0.12;

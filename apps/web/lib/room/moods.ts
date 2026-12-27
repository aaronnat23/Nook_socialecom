import type { Mood } from './types';

/** A complete lighting setup: sun through the windows, soft studio light through the open sides, and the backdrop. */
export interface MoodSpec {
  label: string;
  /** Direction towards the sun. It always sits behind the two back walls so it shines in through their windows. */
  sun: [number, number, number];
  sunColor: string;
  sunPower: number;
  sky: string;
  skyPower: number;
  key: [number, number, number];
  keyColor: string;
  keyPower: number;
  fillTop: string;
  fillSide: string;
  fillLow: string;
  fillPower: number;
  bgIn: string;
  bgOut: string;
  exposure: number;
  haze: number;
  lamps: number;
  /** Contrast, saturation, vignette. */
  grade: [number, number, number];
}

export const MOODS: Record<Mood, MoodSpec> = {
  morning: {
    label: 'Morning',
    sun: [-0.62, 0.62, -0.6],
    sunColor: '#ffe2bd',
    sunPower: 13,
    sky: '#f3f1ea',
    skyPower: 5,
    key: [0.45, 0.85, 0.75],
    keyColor: '#fff3e6',
    keyPower: 2.1,
    fillTop: '#f7efe6',
    fillSide: '#f1dfd0',
    fillLow: '#d9bfa8',
    fillPower: 1.0,
    bgIn: '#f8e6d4',
    bgOut: '#e9c3a2',
    exposure: 1.22,
    haze: 0.002,
    lamps: 0.55,
    grade: [1.3, 1.34, 0.5],
  },
  day: {
    label: 'Bright day',
    sun: [-0.5, 0.86, -0.62],
    sunColor: '#fff3dc',
    sunPower: 17,
    sky: '#eaf3fb',
    skyPower: 3.6,
    key: [0.5, 0.9, 0.6],
    keyColor: '#ffffff',
    keyPower: 2.7,
    fillTop: '#f2f6fa',
    fillSide: '#dfe8ea',
    fillLow: '#b9c2bd',
    fillPower: 1.05,
    bgIn: '#dcebe0',
    bgOut: '#a4c6ba',
    exposure: 0.92,
    haze: 0.0004,
    lamps: 0.4,
    grade: [1.45, 1.55, 0.5],
  },
  golden: {
    label: 'Golden hour',
    sun: [-0.72, 0.42, -0.56],
    sunColor: '#ffb066',
    sunPower: 17,
    sky: '#ffd9a4',
    skyPower: 3.4,
    key: [0.55, 0.8, 0.7],
    keyColor: '#ffd9b5',
    keyPower: 0.95,
    fillTop: '#f2d3bb',
    fillSide: '#dba989',
    fillLow: '#9c6c50',
    fillPower: 0.52,
    bgIn: '#d9a577',
    bgOut: '#97603f',
    exposure: 1.3,
    haze: 0.0045,
    lamps: 1,
    grade: [1.32, 1.3, 0.7],
  },
  dusk: {
    label: 'Dusk',
    sun: [-0.7, 0.36, -0.6],
    sunColor: '#ff9d86',
    sunPower: 4.2,
    sky: '#8fa0d8',
    skyPower: 1.7,
    key: [0.5, 0.85, 0.7],
    keyColor: '#a9b4e6',
    keyPower: 0.3,
    fillTop: '#97a3d6',
    fillSide: '#76729f',
    fillLow: '#4a4462',
    fillPower: 0.24,
    bgIn: '#9a8fbe',
    bgOut: '#4c4470',
    exposure: 1.5,
    haze: 0.004,
    lamps: 1.05,
    grade: [1.3, 1.32, 0.9],
  },
  night: {
    label: 'Lamplight',
    sun: [-0.6, 0.7, -0.6],
    sunColor: '#8fa9e8',
    sunPower: 0.7,
    sky: '#2b3a66',
    skyPower: 0.5,
    key: [0.5, 0.85, 0.7],
    keyColor: '#c3b8a8',
    keyPower: 0.22,
    fillTop: '#8d8478',
    fillSide: '#6e6052',
    fillLow: '#40352b',
    fillPower: 0.18,
    bgIn: '#7a5d42',
    bgOut: '#2f231b',
    exposure: 2.1,
    haze: 0.004,
    lamps: 1.1,
    grade: [1.3, 1.22, 0.9],
  },
  neon: {
    label: 'Neon night',
    sun: [-0.6, 0.7, -0.6],
    sunColor: '#5fd0ff',
    sunPower: 1.6,
    sky: '#46d6e8',
    skyPower: 1.3,
    key: [0.5, 0.85, 0.7],
    keyColor: '#b58cff',
    keyPower: 0.16,
    fillTop: '#8b63d8',
    fillSide: '#6a3fae',
    fillLow: '#2f1c55',
    fillPower: 0.13,
    bgIn: '#5a3a80',
    bgOut: '#1f1338',
    exposure: 1.75,
    haze: 0.006,
    lamps: 1.1,
    grade: [1.3, 1.34, 0.9],
  },
};

/** The same film-like curve the final pass uses, so a colour can be worked backwards from the screen. */
function develop(c: [number, number, number], m: MoodSpec): [number, number, number] {
  const e = c.map((v) => Math.max(1e-10, v * m.exposure)) as [number, number, number];
  const A = [
    [0.842479062253094, 0.0784335999999992, 0.0792237451477643],
    [0.0423282422610123, 0.878468636469772, 0.0791661274605434],
    [0.0423756549057051, 0.0784336, 0.879142973793104],
  ];
  const B = [
    [1.19687900512017, -0.0980208811401368, -0.0990297440797205],
    [-0.0528968517574562, 1.15190312990417, -0.0989611768448433],
    [-0.0529716355144438, -0.0980434501171241, 1.15107367264116],
  ];
  const mul = (k: number[][], v: number[]) =>
    k.map((r) => r[0]! * v[0]! + r[1]! * v[1]! + r[2]! * v[2]!);
  let v = mul(A, e).map((x) => {
    const t = Math.min(1, Math.max(0, (Math.log2(x) + 12.47393) / 16.5));
    const t2 = t * t;
    const t4 = t2 * t2;
    return (
      15.5 * t4 * t2 -
      40.14 * t4 * t +
      31.96 * t4 -
      6.868 * t2 * t +
      0.4298 * t2 +
      0.1191 * t -
      0.00232
    );
  });
  const l = v[0]! * 0.2126 + v[1]! * 0.7152 + v[2]! * 0.0722;
  v = v.map((x) => l + m.grade[1] * (Math.pow(Math.max(x, 0), m.grade[0]) - l));
  return mul(B, v).map((x) => Math.min(1, Math.max(0, x))) as [number, number, number];
}

/** The light level that ends up on screen as the given colour. */
export function undevelop(hex: string, m: MoodSpec): [number, number, number] {
  const n = parseInt(hex.slice(1), 16);
  const want = [(n >> 16) / 255, ((n >> 8) & 255) / 255, (n & 255) / 255];
  const c: [number, number, number] = [0.2, 0.2, 0.2];
  for (let i = 0; i < 60; i++) {
    const got = develop(c, m);
    for (let k = 0; k < 3; k++)
      c[k]! *= Math.min(1.6, Math.max(0.6, Math.pow((want[k]! + 0.004) / (got[k]! + 0.004), 1.5)));
  }
  return c;
}

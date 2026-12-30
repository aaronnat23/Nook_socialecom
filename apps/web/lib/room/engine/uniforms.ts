import { Color, Vector2, Vector3, Vector4, type IUniform, type Texture } from 'three';
import { MAX_LAMPS, MAX_WINDOWS } from './glsl';

const u = <T>(value: T): IUniform<T> => ({ value });

/** One set of live uniforms shared by every shader in the room. */
export function roomUniforms() {
  return {
    uRoom: u(new Vector3(4, 2.7, 4)),
    uWalls: u(new Vector4(1, 0, 0, 1)),
    uWin: u(Array.from({ length: MAX_WINDOWS }, () => new Vector4())),
    uWinInfo: u(Array.from({ length: MAX_WINDOWS }, () => new Vector4())),
    uWinCount: u(0),
    uSunDir: u(new Vector3(0, 1, 0)),
    uSunCol: u(new Color(0, 0, 0)),
    uKeyDir: u(new Vector3(0, 1, 0)),
    uKeyCol: u(new Color(0, 0, 0)),
    uSky: u(new Color(1, 1, 1)),
    uFillTop: u(new Color(1, 1, 1)),
    uFillSide: u(new Color(1, 1, 1)),
    uFillLow: u(new Color(1, 1, 1)),
    uLampCount: u(0),
    uLampPos: u(Array.from({ length: MAX_LAMPS }, () => new Vector4(0, -50, 0, 0.05))),
    uLampCol: u(Array.from({ length: MAX_LAMPS }, () => new Color(0, 0, 0))),
    uSH0: u<Texture | null>(null),
    uSH1: u<Texture | null>(null),
    uSH2: u<Texture | null>(null),
    uSH3: u<Texture | null>(null),
    uGrid: u(new Vector3(8, 6, 8)),
    uBgIn: u(new Color(1, 1, 1)),
    uBgOut: u(new Color(1, 1, 1)),
    uRes: u(new Vector2(1, 1)),
    uGBuffer: u(0),
    uGroundRef: u(new Color(1, 1, 1)),
    uHaze: u(0),
    uTime: u(0),
  };
}
export type RoomUniforms = ReturnType<typeof roomUniforms>;

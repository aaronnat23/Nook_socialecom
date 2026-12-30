import {
  DepthTexture,
  GLSL3,
  HalfFloatType,
  Matrix4,
  NearestFilter,
  RedFormat,
  ShaderMaterial,
  UnsignedByteType,
  UnsignedIntType,
  Vector2,
  Vector3,
  WebGLRenderTarget,
  type IUniform,
  type PerspectiveCamera,
  type Texture,
  type WebGLRenderer,
} from 'three';
import { Pass } from './gi';
import { BACKDROP_GLSL, FULLSCREEN_VERTEX, ROOM_GLSL } from './glsl';
import type { RoomUniforms } from './uniforms';

const LEVELS = 5;
const shader = (fragmentShader: string, uniforms: Record<string, IUniform>, defines = {}) =>
  new Pass(
    new ShaderMaterial({
      glslVersion: GLSL3,
      depthTest: false,
      depthWrite: false,
      vertexShader: FULLSCREEN_VERTEX,
      fragmentShader: `precision highp float; in vec2 vUv; out vec4 outColor;\n${fragmentShader}`,
      uniforms,
      defines,
    }),
  );

/** Everything between the lit scene and the screen: contact shading, haze, glow and film-like colour. */
export class Post {
  readonly beauty: WebGLRenderTarget;
  private ao: WebGLRenderTarget;
  private aoBlur: WebGLRenderTarget;
  private mixed: WebGLRenderTarget;
  private down: WebGLRenderTarget[] = [];
  private up: WebGLRenderTarget[] = [];
  private aoPass: Pass;
  private blurPass: Pass;
  private mixPass: Pass;
  private downPass: Pass;
  private upPass: Pass;
  private finalPass: Pass;
  exposure = { value: 1 };
  grade = { value: new Vector3(1, 1, 1) };

  constructor(
    private uniforms: RoomUniforms,
    private quality: { samples: number; ao: boolean },
  ) {
    const rt = (w = 4, h = 4) =>
      new WebGLRenderTarget(w, h, { type: HalfFloatType, depthBuffer: false });
    this.beauty = new WebGLRenderTarget(4, 4, { type: HalfFloatType, samples: quality.samples });
    this.beauty.depthTexture = new DepthTexture(4, 4, UnsignedIntType);
    this.beauty.depthTexture.minFilter = this.beauty.depthTexture.magFilter = NearestFilter;
    const aoTarget = () =>
      new WebGLRenderTarget(4, 4, {
        type: UnsignedByteType,
        format: RedFormat,
        depthBuffer: false,
      });
    this.ao = aoTarget();
    this.aoBlur = aoTarget();
    this.mixed = rt();
    for (let i = 0; i < LEVELS; i++) {
      this.down.push(rt());
      this.up.push(rt());
    }
    const depthLib = /* glsl */ `
      uniform sampler2D tDepth; uniform mat4 uInvProj;
      vec3 viewAt(vec2 uv){ vec4 p = uInvProj * vec4(uv * 2.0 - 1.0, texture(tDepth, uv).x * 2.0 - 1.0, 1.0); return p.xyz / p.w; }`;
    this.aoPass = shader(
      /* glsl */ `${depthLib}
      uniform vec2 uTexel; uniform float uProj;
      void main(){
        if (texture(tDepth, vUv).x >= 1.0) { outColor = vec4(1.0); return; }
        vec3 p = viewAt(vUv);
        vec3 l = p - viewAt(vUv - vec2(uTexel.x, 0.0)), r = viewAt(vUv + vec2(uTexel.x, 0.0)) - p;
        vec3 b = p - viewAt(vUv - vec2(0.0, uTexel.y)), t = viewAt(vUv + vec2(0.0, uTexel.y)) - p;
        vec3 n = normalize(cross(abs(l.z) < abs(r.z) ? l : r, abs(b.z) < abs(t.z) ? b : t));
        const float R = 0.24;
        float px = R * uProj / -p.z;
        float noise = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        float sum = 0.0;
        for (int i = 0; i < 14; i++) {
          float k = (float(i) + noise) / 14.0, a = float(i) * 2.39996 + noise * 6.2831;
          vec3 s = viewAt(vUv + vec2(cos(a), sin(a) ) * k * px * vec2(uTexel.x / uTexel.y, 1.0)) - p;
          float d2 = dot(s, s);
          sum += max(0.0, dot(s, n) / sqrt(d2 + 1e-6) - 0.09) * max(0.0, 1.0 - d2 / (R * R));
        }
        outColor = vec4(clamp(1.0 - sum / 14.0 * 2.6, 0.0, 1.0));
      }`,
      {
        tDepth: { value: this.beauty.depthTexture },
        uInvProj: { value: new Matrix4() },
        uTexel: { value: new Vector2() },
        uProj: { value: 1 },
      },
    );
    this.blurPass = shader(
      /* glsl */ `${depthLib}
      uniform sampler2D tAO; uniform vec2 uTexel;
      void main(){
        float z = viewAt(vUv).z, s = 0.0, w = 0.0;
        for (int x = -2; x <= 2; x++) for (int y = -2; y <= 2; y++) {
          vec2 q = vUv + vec2(float(x), float(y)) * uTexel;
          float k = exp(-abs(viewAt(q).z - z) * 26.0);
          s += texture(tAO, q).r * k; w += k;
        }
        outColor = vec4(s / w);
      }`,
      {
        tDepth: { value: this.beauty.depthTexture },
        tAO: { value: this.ao.texture },
        uInvProj: { value: new Matrix4() },
        uTexel: { value: new Vector2() },
      },
    );
    this.mixPass = shader(
      /* glsl */ `
      uniform sampler2D tBeauty, tAO, tRefined, tDepth; uniform float uRefined, uAO, uHaze; uniform mat4 uInvViewProj; uniform vec3 uEye;
      ${ROOM_GLSL}
      ${BACKDROP_GLSL}
      vec3 haze(vec3 from, vec3 to){
        if (uHaze <= 0.0 || uSunCol.r + uSunCol.g <= 0.0) return vec3(0.0);
        vec3 d = to - from; float len = length(d); d /= len;
        vec3 h = vec3(uRoom.x * 0.5, uRoom.y * 0.5, uRoom.z * 0.5), o = from - vec3(0.0, h.y, 0.0);
        vec3 a = (-h - o) / d, b = (h - o) / d, lo = min(a, b), hi = max(a, b);
        float t0 = max(max(lo.x, max(lo.y, lo.z)), 0.0), t1 = min(min(hi.x, min(hi.y, hi.z)), len);
        if (t1 <= t0) return vec3(0.0);
        float s = 0.0, j = fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715))));
        for (int i = 0; i < 18; i++) s += rmSunMask(from + d * mix(t0, t1, (float(i) + j) / 18.0), 0.03);
        return s / 18.0 * (t1 - t0) * uSunCol * uHaze;
      }
      void main(){
        vec3 col = vec3(0.0);
        if (uRefined < 0.999) {
          vec4 b = texture(tBeauty, vUv);
          float ao = uAO > 0.5 ? texture(tAO, vUv).r : 1.0;
          ao = mix(ao, 1.0, smoothstep(1.2, 4.0, dot(b.rgb, vec3(0.3333))));
          vec3 tint = b.rgb / (max(b.r, max(b.g, b.b)) + 1e-4);
          col = b.rgb * mix(vec3(ao), vec3(1.0), (1.0 - ao) * 0.35 * tint) + rmBackdrop(vUv) * (1.0 - b.a);
          float z = texture(tDepth, vUv).x;
          if (z < 1.0) { vec4 p = uInvViewProj * vec4(vUv * 2.0 - 1.0, z * 2.0 - 1.0, 1.0); col += haze(uEye, p.xyz / p.w); }
        }
        if (uRefined > 0.001) col = mix(col, texture(tRefined, vUv).rgb, uRefined);
        outColor = vec4(min(col, vec3(60.0)), 1.0);
      }`,
      {
        ...uniforms,
        tBeauty: { value: this.beauty.texture },
        tAO: { value: this.aoBlur.texture },
        tRefined: { value: null },
        tDepth: { value: this.beauty.depthTexture },
        uRefined: { value: 0 },
        uAO: { value: quality.ao ? 1 : 0 },
        uInvViewProj: { value: new Matrix4() },
        uEye: { value: new Vector3() },
      },
    );
    this.downPass = shader(
      /* glsl */ `
      uniform sampler2D tMap; uniform vec2 uTexel; uniform float uFirst; uniform float uExposure;
      vec3 s(vec2 o){ vec3 c = texture(tMap, vUv + o * uTexel).rgb;
        if (uFirst > 0.5) { c *= uExposure; float l = max(c.r, max(c.g, c.b)); c *= smoothstep(0.85, 2.4, l); c = min(c, vec3(14.0)); c /= 1.0 + 0.08 * l; }
        return c; }
      void main(){
        vec3 c = s(vec2(0.0)) * 0.25 + (s(vec2(-1,-1)) + s(vec2(1,-1)) + s(vec2(-1,1)) + s(vec2(1,1))) * 0.125
          + (s(vec2(-2,0)) + s(vec2(2,0)) + s(vec2(0,2)) + s(vec2(0,-2))) * 0.0625;
        outColor = vec4(c, 1.0);
      }`,
      {
        tMap: { value: null },
        uTexel: { value: new Vector2() },
        uFirst: { value: 0 },
        uExposure: this.exposure,
      },
    );
    this.upPass = shader(
      /* glsl */ `
      uniform sampler2D tMap, tBase; uniform vec2 uTexel; uniform float uSpread;
      void main(){
        vec3 c = vec3(0.0);
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
          c += texture(tMap, vUv + vec2(float(x), float(y)) * uTexel).rgb * (x == 0 ? 2.0 : 1.0) * (y == 0 ? 2.0 : 1.0);
        outColor = vec4(texture(tBase, vUv).rgb + c / 16.0 * uSpread, 1.0);
      }`,
      {
        tMap: { value: null },
        tBase: { value: null },
        uTexel: { value: new Vector2() },
        uSpread: { value: 0.9 },
      },
    );
    this.finalPass = shader(
      /* glsl */ `
      uniform sampler2D tMap, tBloom; uniform float uExposure, uBloom, uTime; uniform vec3 uGrade; uniform vec2 uRes;
      // AgX display transform (Troy Sobotka), polynomial fit, with a slightly punchy look.
      vec3 agx(vec3 v){
        const mat3 A = mat3(0.842479062253094, 0.0423282422610123, 0.0423756549057051, 0.0784335999999992, 0.878468636469772, 0.0784336, 0.0792237451477643, 0.0791661274605434, 0.879142973793104);
        const mat3 B = mat3(1.19687900512017, -0.0528968517574562, -0.0529716355144438, -0.0980208811401368, 1.15190312990417, -0.0980434501171241, -0.0990297440797205, -0.0989611768448433, 1.15107367264116);
        v = A * max(v, vec3(1e-10));
        v = clamp((log2(v) + 12.47393) / 16.5, 0.0, 1.0);
        vec3 x2 = v * v, x4 = x2 * x2;
        v = 15.5 * x4 * x2 - 40.14 * x4 * v + 31.96 * x4 - 6.868 * x2 * v + 0.4298 * x2 + 0.1191 * v - 0.00232;
        float l = dot(v, vec3(0.2126, 0.7152, 0.0722));
        v = pow(max(v, vec3(0.0)), vec3(uGrade.x));
        v = l + uGrade.y * (v - l);
        return clamp(B * v, 0.0, 1.0);
      }
      void main(){
        vec3 c = texture(tMap, vUv).rgb * uExposure + texture(tBloom, vUv).rgb * uBloom;
        c = agx(c);
        vec2 q = vUv - 0.5;
        c *= 1.0 - dot(q, q) * 0.34 * uGrade.z;
        float g = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
        c += (g - 0.5) * 0.012;
        outColor = vec4(c, 1.0);
      }`,
      {
        tMap: { value: this.mixed.texture },
        tBloom: { value: null },
        uExposure: this.exposure,
        uBloom: { value: 0.12 },
        uGrade: this.grade,
        uTime: uniforms.uTime,
        uRes: uniforms.uRes,
      },
    );
  }

  /** Starts compiling every pass, each for the kind of surface it will draw to. */
  compile(renderer: WebGLRenderer) {
    const jobs = [
      ...(this.quality.ao ? [this.aoPass, this.blurPass] : []),
      this.mixPass,
      this.downPass,
      this.upPass,
    ].map((p) => p.compile(renderer, this.mixed));
    return [...jobs, this.finalPass.compile(renderer)];
  }

  resize(w: number, h: number) {
    this.beauty.setSize(w, h);
    const aw = Math.max(1, w >> 1);
    const ah = Math.max(1, h >> 1);
    this.ao.setSize(aw, ah);
    this.aoBlur.setSize(aw, ah);
    this.mixed.setSize(w, h);
    let x = w;
    let y = h;
    for (let i = 0; i < LEVELS; i++) {
      x = Math.max(2, x >> 1);
      y = Math.max(2, y >> 1);
      this.down[i]!.setSize(x, y);
      this.up[i]!.setSize(x, y);
    }
  }

  render(
    renderer: WebGLRenderer,
    camera: PerspectiveCamera,
    refined: Texture | null,
    amount: number,
    out: WebGLRenderTarget | null,
    /** Whether the lit scene was redrawn since last time. */
    fresh = true,
  ) {
    if (fresh && amount < 0.999 && this.quality.ao) {
      for (const p of [this.aoPass, this.blurPass]) {
        const u = p.material.uniforms;
        (u.uInvProj!.value as Matrix4).copy(camera.projectionMatrixInverse);
        (u.uTexel!.value as Vector2).set(1 / this.ao.width, 1 / this.ao.height);
      }
      this.aoPass.material.uniforms.uProj!.value = camera.projectionMatrix.elements[5]! * 0.5;
      this.aoPass.render(renderer, this.ao);
      this.blurPass.render(renderer, this.aoBlur);
    }
    const m = this.mixPass.material.uniforms;
    m.tRefined!.value = refined;
    m.uRefined!.value = refined ? amount : 0;
    (m.uInvViewProj!.value as Matrix4).multiplyMatrices(
      camera.matrixWorld,
      camera.projectionMatrixInverse,
    );
    (m.uEye!.value as Vector3).setFromMatrixPosition(camera.matrixWorld);
    this.mixPass.render(renderer, this.mixed);

    let src: Texture = this.mixed.texture;
    let sw = this.mixed.width;
    let sh = this.mixed.height;
    const d = this.downPass.material.uniforms;
    for (let i = 0; i < LEVELS; i++) {
      d.tMap!.value = src;
      d.uFirst!.value = i ? 0 : 1;
      (d.uTexel!.value as Vector2).set(1 / sw, 1 / sh);
      this.downPass.render(renderer, this.down[i]!);
      src = this.down[i]!.texture;
      sw = this.down[i]!.width;
      sh = this.down[i]!.height;
    }
    const q = this.upPass.material.uniforms;
    for (let i = LEVELS - 2; i >= 0; i--) {
      const from = i === LEVELS - 2 ? this.down[LEVELS - 1]! : this.up[i + 1]!;
      q.tMap!.value = from.texture;
      q.tBase!.value = this.down[i]!.texture;
      (q.uTexel!.value as Vector2).set(1 / from.width, 1 / from.height);
      this.upPass.render(renderer, this.up[i]!);
    }
    this.finalPass.material.uniforms.tBloom!.value = this.up[0]!.texture;
    this.finalPass.render(renderer, out);
  }

  dispose() {
    for (const t of [this.beauty, this.ao, this.aoBlur, this.mixed, ...this.down, ...this.up])
      t.dispose();
    this.beauty.depthTexture?.dispose();
    for (const p of [
      this.aoPass,
      this.blurPass,
      this.mixPass,
      this.downPass,
      this.upPass,
      this.finalPass,
    ])
      p.dispose();
  }
}

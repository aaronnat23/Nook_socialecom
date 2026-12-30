import {
  FloatType,
  GLSL3,
  HalfFloatType,
  Matrix4,
  Mesh,
  NearestFilter,
  PerspectiveCamera,
  RGBAFormat,
  ShaderMaterial,
  Vector3,
  WebGLRenderTarget,
  BufferAttribute,
  BufferGeometry,
  type Scene,
  type WebGLRenderer,
} from 'three';
import {
  BVHShaderGLSL,
  CENTER,
  FloatVertexAttributeTexture,
  MeshBVH,
  MeshBVHUniformStruct,
  SAH,
} from 'three-mesh-bvh';
import { GenerateMeshBVHWorker } from 'three-mesh-bvh/worker';
import { AVG_MIX, LAYERS } from '../textures';
import { BACKDROP_GLSL, FULLSCREEN_VERTEX, ROOM_GLSL } from './glsl';
import { Pass } from './gi';
import type { RoomUniforms } from './uniforms';

/**
 * Once the view is still, this takes over: it traces real light paths against the exact furniture shapes and
 * averages them frame after frame, so soft shadows, contact shading and reflections sharpen into a clean
 * picture. The second bounce ends in the bounced-light volume, which is why it settles in a second or two.
 */
export class Refiner {
  private gbuffer: WebGLRenderTarget;
  private ping: WebGLRenderTarget;
  private pong: WebGLRenderTarget;
  private pass: Pass;
  private bvh = new MeshBVHUniformStruct();
  private colorTex = new FloatVertexAttributeTexture();
  private glowTex = new FloatVertexAttributeTexture();
  private normalTex = new FloatVertexAttributeTexture();
  private lens = new PerspectiveCamera();
  private worker: GenerateMeshBVHWorker | null = null;
  private row = 0;
  private dead = false;
  samples = 0;
  ready = false;
  /** Lens opening in metres; a little gives the miniature look. */
  aperture = 0.012;

  constructor(private uniforms: RoomUniforms) {
    this.gbuffer = new WebGLRenderTarget(4, 4, {
      count: 4,
      type: HalfFloatType,
      minFilter: NearestFilter,
      magFilter: NearestFilter,
      generateMipmaps: false,
    });
    this.gbuffer.textures[2]!.type = FloatType;
    const accum = () =>
      new WebGLRenderTarget(4, 4, {
        type: FloatType,
        format: RGBAFormat,
        minFilter: NearestFilter,
        magFilter: NearestFilter,
        depthBuffer: false,
      });
    this.ping = accum();
    this.pong = accum();
    this.pass = new Pass(
      new ShaderMaterial({
        glslVersion: GLSL3,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          ...uniforms,
          bvh: { value: this.bvh },
          uColors: { value: this.colorTex },
          uGlows: { value: this.glowTex },
          uNormals: { value: this.normalTex },
          gAlbedo: { value: this.gbuffer.textures[0] },
          gNormal: { value: this.gbuffer.textures[1] },
          gPosition: { value: this.gbuffer.textures[2] },
          gGlow: { value: this.gbuffer.textures[3] },
          uPrev: { value: null },
          uSample: { value: 0 },
          uEye: { value: new Vector3() },
        },
        vertexShader: FULLSCREEN_VERTEX,
        fragmentShader: /* glsl */ `
          precision highp float; precision highp int; precision highp isampler2D; precision highp usampler2D;
          #define INFINITY 1e20
          #define BVH_STACK_DEPTH 48
          in vec2 vUv; out vec4 outColor;
          ${BVHShaderGLSL.common_functions}
          ${BVHShaderGLSL.bvh_struct_definitions}
          ${BVHShaderGLSL.bvh_ray_functions}
          uniform BVH bvh;
          uniform sampler2D uColors, uGlows, uNormals, gAlbedo, gNormal, gPosition, gGlow, uPrev;
          uniform float uSample; uniform vec3 uEye;
          uniform vec3 uGroundRef; uniform float uHaze;
          ${ROOM_GLSL}
          ${BACKDROP_GLSL}
          uint state;
          int dimension = 0;
          float white(){ state = state * 747796405u + 2891336453u; uint w = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u; w = (w >> 22u) ^ w; return float(w) / 4294967296.0; }
          /** Low-discrepancy sequence with a different start per pixel: far less grain than plain randomness. */
          float next(){
            const float g = 1.0457; // solves x^17 = x + 1
            dimension++;
            float a = fract(pow(1.0 / g, float(dimension)));
            return fract(white() + a * uSample);
          }
          vec3 disk(vec3 dir, float r, float a, float b){
            vec3 t = normalize(abs(dir.y) < 0.9 ? cross(dir, vec3(0,1,0)) : cross(dir, vec3(1,0,0)));
            vec3 s = cross(dir, t);
            float q = sqrt(a) * r, h = b * 6.2831853;
            return t * cos(h) * q + s * sin(h) * q;
          }
          vec3 cosine(vec3 n, float a, float b){
            return normalize(n + disk(n, 1.0, a, b) + n * (sqrt(max(0.0, 1.0 - a)) - 1.0) + n * 1e-4);
          }
          bool trace(vec3 o, vec3 d, out float dist, out uvec4 face, out vec3 bary, out vec3 fn){
            float side; dist = INFINITY; face = uvec4(0u); bary = vec3(0.0); fn = vec3(0.0);
            return bvhIntersectFirstHit(bvh, o, d, face, fn, bary, side, dist);
          }
          /** Aims at one light source, chosen by how much it could add. Returns its unshadowed light. */
          vec3 aim(vec3 p, vec3 n, float near, out vec3 dir, out float reach){
            float w[MAX_LAMPS + 2]; float total = 0.0;
            float inside = rmInside(p, 0.02);
            float sun = max(dot(n, uSunDir), 0.0);
            if (sun > 0.0) sun *= rmSunMask(p, 0.05) > 0.0 ? 1.0 : 0.0;
            w[0] = sun * dot(uSunCol, vec3(0.3333));
            w[1] = max(dot(n, uKeyDir) + 0.15, 0.0) * dot(uKeyCol, vec3(0.3333));
            total = w[0] + w[1];
            for (int i = 0; i < MAX_LAMPS; i++) {
              vec3 l = uLampPos[i].xyz - p; float d2 = max(dot(l, l), near), d1 = sqrt(d2);
              w[i + 2] = inside * dot(uLampCol[i], vec3(0.3333)) * max(dot(n, l) / d1 + uLampPos[i].w / d1, 0.0) / d2;
              total += w[i + 2];
            }
            dir = n; reach = 0.0;
            if (total < 1e-6) return vec3(0.0);
            float at = next() * total; int id = 0;
            for (int i = 0; i < MAX_LAMPS + 2; i++) { id = i; at -= w[i]; if (at <= 0.0) break; }
            float k = total / max(w[id], 1e-7);
            float a = next(), b = next();
            if (id == 0) {
              dir = normalize(uSunDir + disk(uSunDir, 0.022, a, b)); reach = 1e3;
              return uSunCol * rmSunMask(p, 0.0005) * max(dot(n, dir), 0.0) * k;
            }
            if (id == 1) {
              dir = normalize(uKeyDir + disk(uKeyDir, 0.3, a, b)); reach = 1e3;
              return uKeyCol * max(dot(n, dir), 0.0) * k;
            }
            vec4 lamp = uLampPos[id - 2];
            vec3 q = lamp.xyz + disk(normalize(p - lamp.xyz), lamp.w, a, b) - p;
            float d2 = dot(q, q); reach = sqrt(d2); dir = q / reach;
            reach -= lamp.w * 0.2 + 0.004;
            return uLampCol[id - 2] * max(dot(n, dir), 0.0) / max(d2, near) * k;
          }
          bool blocked(vec3 o, vec3 dir, float reach){
            float dist; uvec4 face; vec3 bary, fn;
            for (int k = 0; k < 4; k++) {
              if (!trace(o, dir, dist, face, bary, fn) || dist > reach) return false;
              // Lamp shades and bulbs glow, so they never block light; step through them.
              if (textureSampleBarycoord(uGlows, bary, face.xyz).a < 0.5) return true;
              o += dir * (dist + 0.002); reach -= dist + 0.002;
            }
            return false;
          }
          /** Daylight from one window, aimed at on purpose because chance alone rarely finds it. */
          vec3 daylight(vec3 p, vec3 n){
            float pick = next(), a = next(), b = next();
            if (uWinCount == 0 || rmInside(p, 0.02) < 0.5) return vec3(0.0);
            int id = min(int(pick * float(uWinCount)), uWinCount - 1);
            int wall = int(uWinInfo[id].x + 0.5);
            if (!rmStanding(wall)) return vec3(0.0);
            vec4 w = uWin[id];
            vec2 s = vec2(w.x + (a * 2.0 - 1.0) * w.z, w.y + b * w.w);
            if (rmWindow(id, s) > 0.0) return vec3(0.0);
            vec3 out_ = wall == 0 ? vec3(0,0,-1) : wall == 1 ? vec3(1,0,0) : wall == 2 ? vec3(0,0,1) : vec3(-1,0,0);
            vec3 q = (wall == 0 || wall == 2 ? vec3(s.x, s.y, 0.0) : vec3(0.0, s.y, s.x)) + out_ * uRoom * 0.5 - p;
            float d2 = max(dot(q, q), 0.01), reach = sqrt(d2);
            vec3 dir = q / reach;
            float k = max(dot(n, dir), 0.0) * max(dot(out_, dir), 0.0);
            if (k <= 0.0 || blocked(p + n * 0.0006, dir, reach)) return vec3(0.0);
            return uSky * k * (2.0 * w.z * w.w) / d2 * float(uWinCount);
          }
          /** The backdrop only shows how much soft light the little building takes away from it. */
          vec3 backdropLight(vec3 p){
            float dist; uvec4 face; vec3 bary, fn;
            float a = next(), b = next(), c = next(), e = next();
            vec3 up = vec3(0,1,0), d = cosine(up, a, b), sum;
            sum = trace(p + up * 0.001, d, dist, face, bary, fn) ? rmFill(d) * 0.3 : rmFill(d);
            d = normalize(uKeyDir + disk(uKeyDir, 0.3, c, e));
            if (!trace(p + up * 0.001, d, dist, face, bary, fn)) sum += uKeyCol * max(d.y, 0.0) * 0.3183099;
            return sum;
          }
          vec3 light(vec3 p, vec3 n, vec3 v, vec3 albedo, float rough, float metal){
            vec3 sum = vec3(0.0), through = vec3(1.0);
            for (int bounce = 0; bounce < 2; bounce++) {
              vec3 base = albedo * (1.0 - metal), f0 = mix(vec3(0.04), albedo, metal);
              vec3 dir; float reach, dist; uvec4 face; vec3 bary, fn;
              vec3 e = aim(p, n, bounce == 0 ? 0.004 : 0.09, dir, reach);
              if (e.r + e.g + e.b > 0.0) {
                if (blocked(p + n * 0.0006, dir, reach)) e = vec3(0.0);
                vec3 h = normalize(dir + v);
                float a2 = max(rough * rough, 0.002); a2 *= a2;
                float nh = max(dot(n, h), 0.0), nv = max(dot(n, v), 0.05), nl = max(dot(n, dir), 0.0);
                float q = nh * nh * (a2 - 1.0) + 1.0;
                float D = a2 / (3.14159265 * q * q);
                float kk = (rough + 1.0); kk = kk * kk / 8.0;
                float G = 1.0 / ((nv * (1.0 - kk) + kk) * (nl * (1.0 - kk) + kk));
                vec3 F = f0 + (1.0 - f0) * pow(1.0 - max(dot(h, v), 0.0), 5.0);
                sum += through * e * (base * 0.3183099 + min(D * G * 0.25, 12.0) * F * (bounce == 0 ? 1.0 : 0.0));
              }
              if (bounce == 0 && metal < 0.5) sum += base * daylight(p, n) * 0.3183099;
              if (bounce == 1) { sum += through * (base + f0 * 0.6) * rmIndirect(p, n) * 0.3183099; break; }
              float fr = pow(1.0 - max(dot(n, v), 0.0), 5.0);
              vec3 F = f0 + (max(vec3(1.0 - rough), f0) - f0) * fr;
              float ps = clamp(dot(F, vec3(0.3333)) / (dot(F, vec3(0.3333)) + dot(base, vec3(0.3333)) + 1e-4), 0.08, 0.95);
              if (metal < 0.01 && rough > 0.85) ps = 0.0;
              float a = next(), b = next(), c = next();
              vec3 d; bool glossy = c < ps;
              if (glossy) {
                float al = rough * rough;
                float ct = sqrt((1.0 - a) / (1.0 + (al * al - 1.0) * a)), st = sqrt(1.0 - ct * ct);
                vec3 t = normalize(abs(n.y) < 0.9 ? cross(n, vec3(0,1,0)) : cross(n, vec3(1,0,0)));
                vec3 h = normalize(t * cos(b * 6.2831853) * st + cross(n, t) * sin(b * 6.2831853) * st + n * ct);
                d = reflect(-v, h);
                if (dot(d, n) <= 0.0) d = reflect(d, n);
                through *= F / ps;
              } else {
                d = cosine(n, a, b);
                through *= base / (1.0 - ps);
              }
              vec3 o = p + n * 0.0008;
              if (!trace(o, d, dist, face, bary, fn)) {
                int wall; float t = rmExit(p, d, wall);
                // Windows were already counted by daylight() for matte bounces.
                bool counted = !glossy && rmInside(p, 0.001) > 0.5 && wall < 4 && rmStanding(wall);
                if (!counted) sum += through * rmEnv(p, d);
                break;
              }
              vec4 ca = textureSampleBarycoord(uColors, bary, face.xyz);
              vec4 gl = textureSampleBarycoord(uGlows, bary, face.xyz);
              vec3 sn = normalize(textureSampleBarycoord(uNormals, bary, face.xyz).xyz);
              if (dot(sn, d) > 0.0) sn = -sn;
              sum += through * gl.rgb;
              p = o + d * dist; n = normalize(mix(sn, dot(fn, d) > 0.0 ? -fn : fn, 0.3)); v = -d; albedo = ca.rgb; rough = max(ca.a, 0.5); metal = 0.0;
            }
            return min(sum, vec3(24.0));
          }
          /** Light caught by dust in the air between the camera and what it sees. */
          vec3 haze(vec3 from, vec3 to){
            if (uHaze <= 0.0 || uSunCol.r + uSunCol.g <= 0.0) return vec3(0.0);
            vec3 d = to - from; float len = length(d); d /= len;
            vec3 h = vec3(uRoom.x * 0.5, uRoom.y * 0.5, uRoom.z * 0.5), o = from - vec3(0.0, h.y, 0.0);
            vec3 a = (-h - o) / d, b = (h - o) / d, lo = min(a, b), hi = max(a, b);
            float t0 = max(max(lo.x, max(lo.y, lo.z)), 0.0), t1 = min(min(hi.x, min(hi.y, hi.z)), len);
            if (t1 <= t0) return vec3(0.0);
            vec3 s = vec3(0.0); float j = next();
            for (int i = 0; i < 4; i++) s += rmSunMask(from + d * mix(t0, t1, (float(i) + j) * 0.25), 0.03);
            return s * 0.25 * (t1 - t0) * uSunCol * uHaze;
          }
          void main(){
            ivec2 c = ivec2(gl_FragCoord.xy);
            state = uint(c.x) * 1973u + uint(c.y) * 9277u + 26699u; white(); state ^= uint(c.x) * 7919u; white();
            vec4 P = texelFetch(gPosition, c, 0);
            vec3 bg = rmBackdrop(vUv), col = bg;
            vec3 far = uEye;
            if (P.w > 0.5) {
              vec4 A = texelFetch(gAlbedo, c, 0), N = texelFetch(gNormal, c, 0);
              vec3 G = texelFetch(gGlow, c, 0).rgb, v = normalize(uEye - P.xyz), n = normalize(N.xyz);
              if (dot(n, v) < 0.02) n = normalize(n + v * (0.02 - dot(n, v)));
              far = P.xyz;
              if (P.w > 2.5) col = G;
              else if (P.w > 1.5) {
                float away = smoothstep(3.0, 9.0, length(P.xz) - length(uRoom.xz) * 0.5);
                col = bg * mix(backdropLight(P.xyz) / uGroundRef, vec3(1.0), away);
              } else col = G + light(P.xyz, n, v, A.rgb, clamp(A.a, 0.05, 1.0), N.w);
              col += haze(uEye, far);
            }
            if (any(isnan(col)) || any(isinf(col))) col = vec3(0.0);
            vec4 prev = texelFetch(uPrev, c, 0);
            outColor = uSample < 0.5 ? vec4(col, 1.0) : vec4(mix(prev.rgb, col, 1.0 / (uSample + 1.0)), 1.0);
          }`,
      }),
    );
  }

  get texture() {
    return this.ping.texture;
  }

  resize(w: number, h: number) {
    this.gbuffer.setSize(w, h);
    this.ping.setSize(w, h);
    this.pong.setSize(w, h);
    this.reset();
  }
  reset() {
    this.samples = 0;
    this.row = 0;
  }

  /**
   * Gathers every visible shape into one structure the shader can trace against. Sorting it takes a while,
   * so that part happens on another thread and the page stays responsive.
   */
  async build(meshes: Mesh[]) {
    this.ready = false;
    let count = 0;
    for (const m of meshes) count += m.geometry.attributes.position!.count;
    if (!count) return;
    const position = new Float32Array(count * 3);
    const normal = new Float32Array(count * 3);
    const color = new Float32Array(count * 4);
    const glow = new Float32Array(count * 4);
    const v = new Vector3();
    const nm = new Matrix4();
    let o = 0;
    for (const m of meshes) {
      const g = m.geometry;
      const p = g.attributes.position!;
      const n = g.attributes.normal!;
      const c = g.attributes.color;
      const c2 = g.attributes.color2;
      const s = g.attributes.surf;
      nm.copy(m.matrixWorld).setPosition(0, 0, 0);
      for (let i = 0; i < p.count; i++, o++) {
        v.fromBufferAttribute(p, i).applyMatrix4(m.matrixWorld);
        position[o * 3] = v.x;
        position[o * 3 + 1] = v.y;
        position[o * 3 + 2] = v.z;
        v.fromBufferAttribute(n, i).applyMatrix4(nm);
        normal[o * 3] = v.x;
        normal[o * 3 + 1] = v.y;
        normal[o * 3 + 2] = v.z;
        if (c && c2 && s) {
          const mix = AVG_MIX[LAYERS[s.getW(i)] ?? 'plain'];
          const r = c.getX(i) + (c2.getX(i) - c.getX(i)) * mix;
          const gr = c.getY(i) + (c2.getY(i) - c.getY(i)) * mix;
          const b = c.getZ(i) + (c2.getZ(i) - c.getZ(i)) * mix;
          color.set([r * 0.93, gr * 0.93, b * 0.93, s.getX(i)], o * 4);
          const e = s.getZ(i);
          if (e > 0) glow.set([c.getX(i) * e, c.getY(i) * e, c.getZ(i) * e, 0], o * 4);
          else if (e < 0) glow.set([0, 0, 0, 1], o * 4);
        } else color.set([0.45, 0.4, 0.36, 0.8], o * 4);
      }
    }
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new BufferAttribute(position, 3));
    const index = new Uint32Array(count);
    for (let i = 0; i < count; i++) index[i] = i;
    geometry.setIndex(new BufferAttribute(index, 1));
    const shape = { maxDepth: 40, targetLeafSize: 6 };
    let tree: MeshBVH;
    try {
      this.worker ??= new GenerateMeshBVHWorker();
      tree = await this.worker.generate(geometry, { ...shape, strategy: SAH });
    } catch {
      // No worker here: a quicker, slightly less tidy sort keeps the pause short.
      tree = new MeshBVH(geometry, { ...shape, strategy: CENTER });
    }
    if (this.dead) return;
    this.bvh.updateFrom(tree);
    this.colorTex.updateFrom(new BufferAttribute(color, 4));
    this.glowTex.updateFrom(new BufferAttribute(glow, 4));
    this.normalTex.updateFrom(new BufferAttribute(normal, 3));
    this.ready = true;
    this.reset();
  }

  /**
   * Works on one more light path per pixel, `share` of the picture at a time so that a slow graphics chip
   * is never busy for long. Returns true when the whole picture has been covered.
   */
  sample(
    renderer: WebGLRenderer,
    scene: Scene,
    camera: PerspectiveCamera,
    focus: number,
    share = 1,
  ): boolean {
    const w = this.gbuffer.width;
    const h = this.gbuffer.height;
    const u = this.pass.material.uniforms;
    if (this.row === 0) {
      this.aimLens(camera, focus, w, h);
      this.uniforms.uGBuffer.value = 1;
      renderer.setRenderTarget(this.gbuffer);
      renderer.setClearColor(0x000000, 0);
      renderer.clear();
      renderer.render(scene, this.lens);
      this.uniforms.uGBuffer.value = 0;
      (u.uEye!.value as Vector3).copy(this.lens.position);
    }
    const rows = Math.min(h - this.row, Math.max(1, Math.ceil(h * share)));
    u.uPrev!.value = this.ping.texture;
    u.uSample!.value = this.samples;
    this.pong.scissorTest = true;
    this.pong.scissor.set(0, this.row, w, rows);
    this.pass.render(renderer, this.pong);
    this.pong.scissorTest = false;
    this.row += rows;
    if (this.row < h) return false;
    this.row = 0;
    [this.ping, this.pong] = [this.pong, this.ping];
    this.samples++;
    return true;
  }
  /** Shifts the camera a hair for each sample, for smooth edges and a soft focus. */
  private aimLens(camera: PerspectiveCamera, focus: number, w: number, h: number) {
    const i = this.samples;
    const r2 = (k: number, a: number) => (0.5 + k * a) % 1;
    const lens = this.lens;
    lens.copy(camera, false);
    camera.matrixWorld.decompose(lens.position, lens.quaternion, lens.scale);
    const jx = r2(i, 0.7548776662466927) - 0.5;
    const jy = r2(i, 0.5698402909980532) - 0.5;
    const rad = Math.sqrt(r2(i, 0.8191725133961645)) * this.aperture;
    const ang = r2(i, 0.6710436067037893) * Math.PI * 2;
    const ax = Math.cos(ang) * rad;
    const ay = Math.sin(ang) * rad;
    const right = new Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
    const up = new Vector3().setFromMatrixColumn(camera.matrixWorld, 1);
    lens.position.addScaledVector(right, ax).addScaledVector(up, ay);
    lens.updateMatrixWorld(true);
    const e = lens.projectionMatrix.copy(camera.projectionMatrix).elements;
    e[8]! += (jx * 2) / w - (ax * e[0]!) / focus;
    e[9]! += (jy * 2) / h - (ay * e[5]!) / focus;
    lens.projectionMatrixInverse.copy(lens.projectionMatrix).invert();
  }
  compile(renderer: WebGLRenderer) {
    return this.pass.compile(renderer, this.pong);
  }
  dispose() {
    this.dead = true;
    this.worker?.dispose();
    this.gbuffer.dispose();
    this.ping.dispose();
    this.pong.dispose();
    this.bvh.dispose();
    this.colorTex.dispose();
    this.glowTex.dispose();
    this.normalTex.dispose();
    this.pass.dispose();
  }
}

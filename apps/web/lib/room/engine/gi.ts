import {
  DataTexture,
  FloatType,
  GLSL3,
  HalfFloatType,
  LinearFilter,
  Mesh,
  NearestFilter,
  OrthographicCamera,
  PlaneGeometry,
  RGBAFormat,
  Scene,
  ShaderMaterial,
  WebGLRenderTarget,
  Color,
  Matrix4,
  type WebGLRenderer,
} from 'three';
import type { GiBox } from '../kit';
import { FULLSCREEN_VERTEX, ROOM_GLSL } from './glsl';
import type { RoomUniforms } from './uniforms';

const MAX_BOXES = 220;

/** Draws one full-screen triangle pair with a given shader. */
export class Pass {
  private scene = new Scene();
  private camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private mesh: Mesh;
  constructor(public material: ShaderMaterial) {
    this.mesh = new Mesh(new PlaneGeometry(2, 2), material);
    this.mesh.frustumCulled = false;
    this.scene.add(this.mesh);
  }
  render(renderer: WebGLRenderer, target: WebGLRenderTarget | null) {
    renderer.setRenderTarget(target);
    renderer.render(this.scene, this.camera);
  }
  compile(renderer: WebGLRenderer, target: WebGLRenderTarget | null = null) {
    // Shaders differ between drawing to the screen and to a texture, so say which it will be.
    const before = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    const done = renderer.compileAsync(this.scene, this.camera);
    renderer.setRenderTarget(before);
    return done;
  }
  dispose() {
    this.mesh.geometry.dispose();
    this.material.dispose();
  }
}

/**
 * Real-time global illumination. A grid of probes fills the room; every frame each probe fires a few dozen
 * rays at a box-shaped sketch of the furniture and remembers the light it sees. Because rays that hit
 * something look up last frame's result there, light keeps bouncing: a red sofa tints the wall beside it.
 */
export class BounceVolume {
  private ping: WebGLRenderTarget;
  private pong: WebGLRenderTarget;
  private pass: Pass;
  private boxes: DataTexture;
  private data = new Float32Array(MAX_BOXES * 5 * 4);
  private samples = 0;
  private seed = 0;

  constructor(
    private uniforms: RoomUniforms,
    rays: number,
    /** How many rounds of rays make a finished result. */
    readonly settled = 170,
  ) {
    this.boxes = new DataTexture(this.data, 5, MAX_BOXES, RGBAFormat, FloatType);
    this.boxes.minFilter = this.boxes.magFilter = NearestFilter;
    this.ping = this.target(8, 8);
    this.pong = this.target(8, 8);
    this.pass = new Pass(
      new ShaderMaterial({
        glslVersion: GLSL3,
        depthTest: false,
        depthWrite: false,
        uniforms: {
          ...uniforms,
          uBoxes: { value: this.boxes },
          uBoxCount: { value: 0 },
          uSeed: { value: 0 },
          uBlend: { value: 1 },
          uFloorCol: { value: new Color() },
          uWallCol: { value: [new Color(), new Color(), new Color(), new Color()] },
        },
        defines: { RAYS: rays },
        vertexShader: FULLSCREEN_VERTEX,
        fragmentShader: /* glsl */ `
          precision highp float; precision highp int;
          in vec2 vUv;
          layout(location = 0) out vec4 o0; layout(location = 1) out vec4 o1;
          layout(location = 2) out vec4 o2; layout(location = 3) out vec4 o3;
          uniform sampler2D uBoxes; uniform int uBoxCount; uniform float uSeed, uBlend;
          uniform vec3 uFloorCol; uniform vec3 uWallCol[4];
          ${ROOM_GLSL}
          float hash(float n){ return fract(sin(n) * 43758.5453123); }
          mat3 spin(float s){
            float a = hash(s) * 6.2831853, z = hash(s + 1.7) * 2.0 - 1.0, b = hash(s + 3.1) * 6.2831853;
            float r = sqrt(max(0.0, 1.0 - z * z));
            vec3 k = vec3(r * cos(a), r * sin(a), z);
            float c = cos(b), q = sin(b);
            return mat3(c) + (1.0 - c) * outerProduct(k, k) + q * mat3(0.0, k.z, -k.y, -k.z, 0.0, k.x, k.y, -k.x, 0.0);
          }
          /** Nearest furniture box along a ray; returns its row or -1. */
          int nearestBox(vec3 p, vec3 d, float limit, out float best, out vec3 n, out bool inside){
            best = limit; n = vec3(0.0); inside = false;
            int id = -1;
            for (int i = 0; i < ${MAX_BOXES}; i++) {
              if (i >= uBoxCount) break;
              vec4 r0 = texelFetch(uBoxes, ivec2(0, i), 0), r1 = texelFetch(uBoxes, ivec2(1, i), 0), r2 = texelFetch(uBoxes, ivec2(2, i), 0);
              vec4 hp = vec4(p, 1.0);
              vec3 o = vec3(dot(r0, hp), dot(r1, hp), dot(r2, hp));
              vec3 v = vec3(dot(r0.xyz, d), dot(r1.xyz, d), dot(r2.xyz, d));
              v += vec3(1e-7);
              vec3 a = (-0.5 - o) / v, b = (0.5 - o) / v;
              vec3 lo = min(a, b), hi = max(a, b);
              float t0 = max(lo.x, max(lo.y, lo.z)), t1 = min(hi.x, min(hi.y, hi.z));
              if (t1 < max(t0, 0.0)) continue;
              if (t0 < 0.0) { inside = true; continue; }
              if (t0 < best) {
                best = t0; id = i;
                vec3 local = -sign(v) * step(vec3(t0 - 1e-6), lo);
                n = normalize(local.x * r0.xyz + local.y * r1.xyz + local.z * r2.xyz);
              }
            }
            return id;
          }
          bool blocked(vec3 p, vec3 d, float limit){
            float t; vec3 n; bool inside;
            return nearestBox(p, d, limit, t, n, inside) >= 0;
          }
          vec3 shade(vec3 p, vec3 n, vec3 albedo, float pick){
            vec3 e = vec3(0.0);
            float s = dot(n, uSunDir);
            if (s > 0.0 && uSunCol.r > 0.0) {
              float m = rmSunMask(p + n * 0.02, 0.02);
              if (m > 0.0 && !blocked(p + n * 0.02, uSunDir, 40.0)) e += uSunCol * s * m;
            }
            float k = dot(n, uKeyDir);
            if (k > 0.0 && uKeyCol.r > 0.0) {
              int w; rmExit(p + n * 0.02, uKeyDir, w);
              if ((w > 3 || !rmStanding(w)) && !blocked(p + n * 0.02, uKeyDir, 40.0)) e += uKeyCol * k;
            }
            // One lamp per hit, chosen by how much it could add.
            float total = 0.0; float weight[MAX_LAMPS];
            for (int i = 0; i < MAX_LAMPS; i++) {
              vec3 l = uLampPos[i].xyz - p; float d2 = max(dot(l, l), 0.01);
              weight[i] = dot(uLampCol[i], vec3(0.3333)) * max(dot(n, l), 0.0) / (d2 * sqrt(d2));
              total += weight[i];
            }
            if (total > 1e-5) {
              float at = pick * total; int id = 0;
              for (int i = 0; i < MAX_LAMPS; i++) { at -= weight[i]; id = i; if (at <= 0.0) break; }
              vec3 l = uLampPos[id].xyz - p; float dist = length(l); l /= dist;
              if (!blocked(p + n * 0.02, l, dist - uLampPos[id].w - 0.06))
                e += uLampCol[id] * max(dot(n, l), 0.0) / max(dist * dist, 0.01) * total / max(weight[id], 1e-6);
            }
            // Light passed back and forth in a tight gap, such as a red seat against a red wall, would build up
            // without end in these coarse boxes, so each further bounce loses a little more than it should.
            return (albedo * min(e, vec3(60.0)) + min(albedo, vec3(0.68)) * min(rmIndirect(p, n), vec3(60.0))) * 0.3183099;
          }
          void main(){
            ivec2 c = ivec2(gl_FragCoord.xy);
            int nx = int(uGrid.x);
            vec3 cell = vec3(float(c.x % nx), float(c.x / nx), float(c.y));
            vec3 p = ((cell + 0.5) / uGrid - vec3(0.5, 0.0, 0.5)) * uRoom;
            float id = float(c.x) + float(c.y) * 131.0;
            mat3 m = spin(mod(uSeed * 1.37 + id * 0.731, 997.0));
            vec3 a = vec3(0.0), x = vec3(0.0), y = vec3(0.0), z = vec3(0.0);
            float valid = 1.0;
            for (int i = 0; i < RAYS; i++) {
              float fi = float(i) + 0.5;
              float cz = 1.0 - 2.0 * fi / float(RAYS), sz = sqrt(1.0 - cz * cz), ph = fi * 2.39996323;
              vec3 d = m * vec3(cos(ph) * sz, sin(ph) * sz, cz);
              int wall; float te = rmExit(p, d, wall);
              float t; vec3 n; bool inside;
              int hit = nearestBox(p, d, te, t, n, inside);
              if (inside) { valid = 0.0; break; }
              vec3 l;
              float pick = fract(hash(id + fi * 7.13) + uSeed * 0.61803399);
              if (hit >= 0) {
                vec3 albedo = texelFetch(uBoxes, ivec2(3, hit), 0).rgb;
                vec3 glow = texelFetch(uBoxes, ivec2(4, hit), 0).rgb;
                l = glow + shade(p + d * t, n, albedo, pick);
              } else {
                vec3 q = p + d * te;
                if (wall == 5) l = shade(q, vec3(0.0, 1.0, 0.0), uFloorCol, pick);
                else if (wall == 4 || !rmStanding(wall)) l = rmFill(d);
                else if (rmWindowAt(wall, q) < 0.0) l = uSky;
                else l = shade(q, wall == 0 ? vec3(0,0,1) : wall == 1 ? vec3(-1,0,0) : wall == 2 ? vec3(0,0,-1) : vec3(1,0,0), uWallCol[wall], pick);
              }
              l = min(l, vec3(40.0));
              a += l; x += l * d.x; y += l * d.y; z += l * d.z;
            }
            float k = 12.5663706 / float(RAYS);
            ivec2 t = c;
            vec4 n0 = vec4(a * k * 0.282095, 1.0) * valid;
            vec4 n1 = vec4(x * k * 0.488603, 1.0) * valid, n2 = vec4(y * k * 0.488603, 1.0) * valid, n3 = vec4(z * k * 0.488603, 1.0) * valid;
            o0 = mix(texelFetch(uSH0, t, 0), n0, uBlend);
            o1 = mix(texelFetch(uSH1, t, 0), n1, uBlend);
            o2 = mix(texelFetch(uSH2, t, 0), n2, uBlend);
            o3 = mix(texelFetch(uSH3, t, 0), n3, uBlend);
          }`,
      }),
    );
    this.publish();
  }

  private target(w: number, h: number) {
    return new WebGLRenderTarget(w, h, {
      count: 4,
      type: HalfFloatType,
      minFilter: LinearFilter,
      magFilter: LinearFilter,
      depthBuffer: false,
      generateMipmaps: false,
    });
  }
  private publish() {
    const t = this.ping.textures;
    this.uniforms.uSH0.value = t[0]!;
    this.uniforms.uSH1.value = t[1]!;
    this.uniforms.uSH2.value = t[2]!;
    this.uniforms.uSH3.value = t[3]!;
  }

  /** Chooses a probe roughly every 45 cm. */
  resize(w: number, h: number, d: number) {
    const n = (x: number, max: number) => Math.max(4, Math.min(max, Math.round(x / 0.45)));
    this.uniforms.uGrid.value.set(n(w, 14), n(h, 6), n(d, 14));
    const g = this.uniforms.uGrid.value;
    this.ping.setSize(g.x * g.y, g.z);
    this.pong.setSize(g.x * g.y, g.z);
    this.samples = 0;
  }

  setBoxes(boxes: { box: GiBox; world: Matrix4 }[]) {
    // Keep the biggest pieces: small ones barely change the light.
    const ranked = boxes
      .filter(({ box }) => box.area > 0.006 || box.glow[0] + box.glow[1] + box.glow[2] > 0)
      .sort(
        (a, b) =>
          b.box.area * (1 + 20 * Math.max(...b.box.glow)) -
          a.box.area * (1 + 20 * Math.max(...a.box.glow)),
      )
      .slice(0, MAX_BOXES);
    const m = new Matrix4();
    ranked.forEach(({ box, world }, i) => {
      m.multiplyMatrices(world, box.matrix).invert();
      const e = m.elements;
      const o = i * 20;
      this.data.set(
        [e[0]!, e[4]!, e[8]!, e[12]!, e[1]!, e[5]!, e[9]!, e[13]!, e[2]!, e[6]!, e[10]!, e[14]!],
        o,
      );
      this.data.set([...box.color, 1, ...box.glow, 1], o + 12);
    });
    this.pass.material.uniforms.uBoxCount!.value = ranked.length;
    this.boxes.needsUpdate = true;
  }
  setShell(floor: Color, walls: Color[]) {
    (this.pass.material.uniforms.uFloorCol!.value as Color).copy(floor);
    walls.forEach((c, i) => (this.pass.material.uniforms.uWallCol!.value as Color[])[i]!.copy(c));
  }

  /** The room changed: trust new rays more for a while. */
  disturb(hard = false) {
    this.samples = hard ? 0 : Math.min(this.samples, 7);
  }
  get busy() {
    return this.samples < this.settled;
  }
  /** Smooth enough to look at while the camera moves. */
  get usable() {
    return this.samples >= 24;
  }
  step(renderer: WebGLRenderer) {
    if (!this.busy) return false;
    const u = this.pass.material.uniforms;
    u.uSeed!.value = this.seed++ % 4096;
    u.uBlend!.value = 1 / (this.samples + 1);
    this.pass.render(renderer, this.pong);
    [this.ping, this.pong] = [this.pong, this.ping];
    this.publish();
    this.samples++;
    return true;
  }
  compile(renderer: WebGLRenderer) {
    return this.pass.compile(renderer, this.pong);
  }
  dispose() {
    this.ping.dispose();
    this.pong.dispose();
    this.boxes.dispose();
    this.pass.dispose();
  }
}

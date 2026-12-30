export const MAX_LAMPS = 10;
export const MAX_WINDOWS = 6;

/**
 * Lighting shared by the live view, the bounced-light volume and the ray-traced refinement, so all
 * three agree about where the sun comes in, what the sky looks like and how light bounces.
 * Walls are numbered 0 back (n), 1 right (e), 2 front (s), 3 left (w).
 */
export const ROOM_GLSL = /* glsl */ `
#define MAX_LAMPS ${MAX_LAMPS}
#define MAX_WINDOWS ${MAX_WINDOWS}
uniform vec3 uRoom;          // width, height, depth
uniform vec4 uWalls;         // 1 when that wall is standing, 0 when it is cut away
uniform vec4 uWin[MAX_WINDOWS];   // u, sill, half width, height
uniform vec4 uWinInfo[MAX_WINDOWS]; // wall, arched
uniform int uWinCount;
uniform vec3 uSunDir, uSunCol, uKeyDir, uKeyCol, uSky, uFillTop, uFillSide, uFillLow;
uniform int uLampCount;
uniform vec4 uLampPos[MAX_LAMPS]; // position, radius
uniform vec3 uLampCol[MAX_LAMPS]; // candela
uniform sampler2D uSH0, uSH1, uSH2, uSH3;
uniform vec3 uGrid;

vec3 rmFill(vec3 d){ return d.y > 0.0 ? mix(uFillSide, uFillTop, d.y) : mix(uFillSide, uFillLow, -d.y); }
vec3 rmFillIrradiance(vec3 n){
  // Cosine-weighted average of rmFill, close enough for a smooth gradient.
  float t = n.y * 0.6667;
  return 3.14159265 * (t > 0.0 ? mix(uFillSide, uFillTop, t) : mix(uFillSide, uFillLow, -t));
}
float rmInside(vec3 p, float pad){
  vec3 q = abs(p - vec3(0.0, uRoom.y * 0.5, 0.0)) - uRoom * 0.5;
  return step(max(max(q.x, q.y), q.z), pad);
}
/** Signed distance to window i on its wall, negative inside the opening. */
float rmWindow(int i, vec2 p){
  vec4 w = uWin[i];
  float du = abs(p.x - w.x);
  if (uWinInfo[i].y > 0.5) {
    float spring = w.y + w.w - w.z;
    if (p.y > spring) return length(vec2(du, p.y - spring)) - w.z;
    return max(du - w.z, w.y - p.y);
  }
  return max(du - w.z, abs(p.y - w.y - w.w * 0.5) - w.w * 0.5);
}
/** Where a ray from inside leaves the room: wall 0-3, 4 ceiling, 5 floor. */
float rmExit(vec3 p, vec3 d, out int wall){
  vec3 h = vec3(uRoom.x * 0.5, uRoom.y, uRoom.z * 0.5);
  float tx = d.x > 0.0 ? (h.x - p.x) / d.x : d.x < 0.0 ? (-h.x - p.x) / d.x : 1e9;
  float ty = d.y > 0.0 ? (h.y - p.y) / d.y : d.y < 0.0 ? (-p.y) / d.y : 1e9;
  float tz = d.z > 0.0 ? (h.z - p.z) / d.z : d.z < 0.0 ? (-h.z - p.z) / d.z : 1e9;
  float t = min(tx, min(ty, tz));
  wall = t == tx ? (d.x > 0.0 ? 1 : 3) : t == tz ? (d.z > 0.0 ? 2 : 0) : (d.y > 0.0 ? 4 : 5);
  return max(t, 0.0);
}
float rmWindowAt(int wall, vec3 q){
  float best = 1e9;
  for (int i = 0; i < MAX_WINDOWS; i++) {
    if (i >= uWinCount) break;
    if (int(uWinInfo[i].x + 0.5) != wall) continue;
    best = min(best, rmWindow(i, vec2((wall == 0 || wall == 2) ? q.x : q.z, q.y)));
  }
  return best;
}
bool rmStanding(int wall){
  return (wall == 0 ? uWalls.x : wall == 1 ? uWalls.y : wall == 2 ? uWalls.z : uWalls.w) > 0.5;
}
/** Sunlight only ever comes in through a window, with an edge that softens with distance. */
float rmSunMask(vec3 p, float softness){
  if (rmInside(p, 0.02) < 0.5) return 0.0;
  p = clamp(p, vec3(-uRoom.x, 0.0, -uRoom.z) * 0.4999, vec3(uRoom.x * 0.4999, uRoom.y * 0.999, uRoom.z * 0.4999));
  int wall;
  float t = rmExit(p, uSunDir, wall);
  if (wall > 3) return 0.0;
  float s = rmWindowAt(wall, p + uSunDir * t);
  float w = 0.004 + t * softness;
  return 1.0 - smoothstep(-w, w, s);
}
/** Light arriving from outside along direction d for a point that sees no furniture there. */
vec3 rmEnv(vec3 p, vec3 d){
  if (rmInside(p, 0.001) > 0.5) {
    int wall;
    float t = rmExit(p, d, wall);
    if (wall < 4 && rmStanding(wall)) {
      return rmWindowAt(wall, p + d * t) < 0.03 ? uSky : vec3(0.0);
    }
  }
  return rmFill(d);
}

/* ── bounced light, stored as first-order spherical harmonics on a grid ── */
struct Probe { vec3 a, x, y, z; };
/** Blend of the nearest probes, not yet divided by how many of them were usable. */
Probe rmGather(vec3 p, out float w){
  vec3 g = clamp((p / uRoom + vec3(0.5, 0.0, 0.5)) * uGrid - 0.5, vec3(0.0), uGrid - 1.0);
  float y0 = floor(g.y);
  float y1 = min(y0 + 1.0, uGrid.y - 1.0);
  float f = g.y - y0;
  vec2 scale = 1.0 / vec2(uGrid.x * uGrid.y, uGrid.z);
  vec2 a = vec2(y0 * uGrid.x + g.x + 0.5, g.z + 0.5) * scale;
  vec2 b = vec2(y1 * uGrid.x + g.x + 0.5, g.z + 0.5) * scale;
  vec4 s0 = mix(texture(uSH0, a), texture(uSH0, b), f);
  w = s0.a;
  return Probe(
    s0.rgb,
    mix(texture(uSH1, a).rgb, texture(uSH1, b).rgb, f),
    mix(texture(uSH2, a).rgb, texture(uSH2, b).rgb, f),
    mix(texture(uSH3, a).rgb, texture(uSH3, b).rgb, f)
  );
}
Probe rmProbe(vec3 p){
  float w;
  Probe s = rmGather(p, w);
  if (w < 0.6) {
    // Tucked in behind furniture: borrow from further into the room, a little dimmer.
    vec3 cell = uRoom / uGrid;
    float lean = 0.6 - w;
    for (int i = 1; i <= 2; i++) {
      float v;
      vec3 q = p + vec3(-sign(p.x), 1.0, -sign(p.z)) * cell * float(i);
      Probe o = rmGather(q, v);
      float k = lean * 0.5;
      s.a += o.a * k * 0.7; s.x += o.x * k * 0.7; s.y += o.y * k * 0.7; s.z += o.z * k * 0.7;
      w += v * k;
    }
  }
  float k = 1.0 / max(w, 0.02);
  return Probe(s.a * k, s.x * k, s.y * k, s.z * k);
}
vec3 rmShIrradiance(Probe s, vec3 n){
  return max(vec3(0.0), 0.886227 * s.a + 0.9 * 1.023328 * (s.x * n.x + s.y * n.y + s.z * n.z));
}
vec3 rmIndirect(vec3 p, vec3 n){
  if (rmInside(p, 0.03) < 0.5) return rmFillIrradiance(n);
  vec3 cell = uRoom / uGrid;
  return rmShIrradiance(rmProbe(p + n * min(cell.x, min(cell.y, cell.z)) * 0.45), n);
}
vec3 rmIndirectSpecular(vec3 p, vec3 n, vec3 r, float rough){
  if (rmInside(p, 0.03) < 0.5) return rmFill(r);
  Probe s = rmProbe(p + n * 0.15);
  float k = mix(1.1, 0.6, rough);
  return max(vec3(0.0), 0.282095 * s.a + k * 0.488603 * (s.x * r.x + s.y * r.y + s.z * r.z));
}
`;

export const FULLSCREEN_VERTEX = /* glsl */ `
out vec2 vUv;
void main(){ vUv = uv; gl_Position = vec4(position.xy, 0.0, 1.0); }
`;

export const BACKDROP_GLSL = /* glsl */ `
uniform vec3 uBgIn, uBgOut;
vec3 rmBackdrop(vec2 uv){
  vec2 q = (uv - vec2(0.5, 0.46)) * vec2(1.05, 1.25);
  return mix(uBgIn, uBgOut, smoothstep(0.05, 0.78, length(q)));
}
`;

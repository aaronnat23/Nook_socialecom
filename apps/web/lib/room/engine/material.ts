import { DoubleSide, MeshStandardMaterial, ShaderChunk, type Texture } from 'three';
import { patternTexture } from '../textures';
import { BACKDROP_GLSL, ROOM_GLSL } from './glsl';
import type { RoomUniforms } from './uniforms';

export type SurfaceKind = 'room' | 'picture' | 'ground' | 'pane';

/**
 * three.js's physically based material, with four changes: patterns come from the shared texture array,
 * the sun is limited to the windows, ambient light is replaced by the bounced-light volume, and the same
 * shader can write its surface data out for the ray-traced refinement.
 */
export function surfaceMaterial(
  uniforms: RoomUniforms,
  kind: SurfaceKind,
  map?: Texture,
  opts: { rough?: number; glow?: number; cut?: boolean; lite?: boolean } = {},
) {
  const m = new MeshStandardMaterial({
    side: DoubleSide,
    vertexColors: kind === 'room',
    roughness: opts.rough ?? 1,
    metalness: 0,
    map: map ?? null,
    alphaTest: opts.cut ? 0.5 : 0,
  });
  if (kind === 'ground') m.color.set('#ffffff');
  m.customProgramCacheKey = () =>
    `nook-${kind}-${opts.cut ? 'cut' : ''}-${opts.lite ? 'lite' : ''}`;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms, {
      uPatterns: { value: patternTexture() },
      uGlow: { value: opts.glow ?? 0 },
    });
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        ${kind === 'room' ? 'attribute vec3 color2; attribute vec4 surf; varying vec3 vColor2; varying vec4 vSurf; varying vec2 vPat;' : ''}
        varying vec3 vRoomPos; varying vec2 vRawUv;`,
      )
      .replace(
        '#include <fog_vertex>',
        `#include <fog_vertex>
        vRoomPos = (modelMatrix * vec4(transformed, 1.0)).xyz; vRawUv = uv;
        ${kind === 'room' ? 'vColor2 = color2; vSurf = surf; vPat = uv;' : ''}`,
      );
    let f = shader.fragmentShader;
    f = f.replace(
      '#include <common>',
      `#include <common>
      precision highp sampler2DArray;
      layout(location = 1) out highp vec4 gNormalOut;
      layout(location = 2) out highp vec4 gPositionOut;
      layout(location = 3) out highp vec4 gGlowOut;
      ${kind === 'room' ? 'varying vec3 vColor2; varying vec4 vSurf; varying vec2 vPat;' : ''}
      varying vec3 vRoomPos; varying vec2 vRawUv;
      uniform sampler2DArray uPatterns; uniform int uGBuffer; uniform vec2 uRes; uniform vec3 uGroundRef; uniform float uGlow;
      ${ROOM_GLSL}
      ${BACKDROP_GLSL}
      /** Soft darkening of the backdrop where the little building stands on it. */
      float groundContact(vec3 p){
        vec2 q = abs(p.xz) - uRoom.xz * 0.5 - 0.12;
        float d = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0);
        return 1.0 - 0.5 * exp(-max(d, 0.0) * 5.0) - 0.16 * exp(-max(d, 0.0) * 1.1);
      }`,
    );
    if (kind === 'room')
      f = f
        .replace(
          '#include <color_fragment>',
          `float layer = floor(vSurf.w + 0.5);
          vec4 pat = texture(uPatterns, vec3(vPat, layer));
          diffuseColor.rgb = mix(vColor.rgb, vColor2, pat.g) * pat.r * 1.18;`,
        )
        .replace(
          '#include <roughnessmap_fragment>',
          'float roughnessFactor = clamp(vSurf.x + (0.5 - pat.b) * 0.16 * step(vSurf.y, 0.5), 0.04, 1.0);',
        )
        .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;')
        .replace(
          '#include <emissivemap_fragment>',
          'totalEmissiveRadiance = vColor.rgb * abs(vSurf.z) * pat.r;',
        )
        .replace(
          '#include <normal_fragment_maps>',
          `if (layer > 0.5) {
            // Relief from the pattern's height, using screen derivatives so no tangents are needed.
            float relief = (layer == 6.0 ? 0.010 : layer == 5.0 ? 0.0035 : layer == 3.0 ? 0.0016 : layer == 11.0 ? 0.0045 : layer == 4.0 ? 0.0035 : layer == 1.0 ? 0.0007 : 0.0012);
            vec3 px = dFdx(-vViewPosition), py = dFdy(-vViewPosition);
            vec2 dx = dFdx(vPat), dy = dFdy(vPat);
            float hx = texture(uPatterns, vec3(vPat + dx, layer)).b - pat.b;
            float hy = texture(uPatterns, vec3(vPat + dy, layer)).b - pat.b;
            vec3 r1 = cross(py, normal), r2 = cross(normal, px);
            float det = dot(px, r1) * faceDirection;
            float fade = clamp(1.0 - length(vec2(length(dx), length(dy))) * 24.0, 0.0, 1.0);
            vec3 g = sign(det) * (hx * r1 + hy * r2) * relief * fade * faceDirection;
            normal = normalize(abs(det) * normal - g);
          }`,
        );
    if (kind === 'picture')
      f = f.replace(
        '#include <emissivemap_fragment>',
        'totalEmissiveRadiance = diffuseColor.rgb * uGlow;',
      );
    if (kind === 'pane')
      f = f.replace(
        '#include <emissivemap_fragment>',
        `{
          // A bright, out-of-focus view: sky above, hints of trees below.
          vec2 q = vRawUv;
          float trees = 0.0;
          for (int i = 0; i < 9; i++) {
            float k = float(i);
            vec2 c = vec2(fract(k * 0.618 + 0.13), 0.04 + 0.4 * fract(k * 0.377));
            trees += 0.55 * smoothstep(0.30, 0.02, length((q - c) * vec2(1.0, 1.15)));
          }
          float l = dot(uSky, vec3(0.333));
          vec3 leaf = mix(uSky, l * vec3(0.52, 0.78, 0.42), 0.72) * 0.62;
          diffuseColor.rgb = vec3(0.0);
          totalEmissiveRadiance = mix(uSky * mix(0.85, 1.12, q.y), leaf, clamp(trees, 0.0, 0.8));
        }`,
      );
    // Surface data for the refinement pass: leave before any lighting is worked out.
    f = f.replace(
      '#include <lights_physical_fragment>',
      `vec3 roomNormal = inverseTransformDirection(normal, viewMatrix);
      if (uGBuffer == 1) {
        gl_FragColor = vec4(diffuseColor.rgb, roughnessFactor);
        gNormalOut = vec4(roomNormal, metalnessFactor);
        gPositionOut = vec4(vRoomPos, ${kind === 'ground' ? '2.0' : kind === 'pane' ? '3.0' : '1.0'});
        gGlowOut = vec4(totalEmissiveRadiance, 1.0);
        return;
      }
      #include <lights_physical_fragment>`,
    );
    // The backdrop is outdoors, where no lamp reaches.
    f = f.replace(
      '#include <lights_fragment_begin>',
      kind === 'ground' ? lightLoop : lightLoop + lampLoop,
    );
    f = f.replace(
      '#include <lights_fragment_maps>',
      opts.lite
        ? `vec3 mirror = reflect(-inverseTransformDirection(geometryViewDir, viewMatrix), roomNormal);
      if (rmInside(vRoomPos, 0.03) < 0.5) { irradiance += rmFillIrradiance(roomNormal); radiance += rmFill(mirror); }
      else {
        // One look at the bounced light serves both the matte and the shiny part.
        vec3 cell = uRoom / uGrid;
        Probe probe = rmProbe(vRoomPos + roomNormal * min(cell.x, min(cell.y, cell.z)) * 0.45);
        irradiance += rmShIrradiance(probe, roomNormal);
        radiance += max(vec3(0.0), 0.282095 * probe.a + mix(1.1, 0.6, material.roughness) * 0.488603 * (probe.x * mirror.x + probe.y * mirror.y + probe.z * mirror.z));
      }`
        : `irradiance += rmIndirect(vRoomPos, roomNormal);
      radiance += rmIndirectSpecular(vRoomPos, roomNormal, reflect(-inverseTransformDirection(geometryViewDir, viewMatrix), roomNormal), material.roughness);`,
    );
    if (kind === 'ground')
      f = f.replace(
        '#include <opaque_fragment>',
        `vec3 lit = (reflectedLight.directDiffuse + reflectedLight.indirectDiffuse) / uGroundRef;
        float away = smoothstep(${opts.lite ? '1.2, 3.9' : '3.0, 9.0'}, length(vRoomPos.xz) - length(uRoom.xz) * 0.5);
        outgoingLight = rmBackdrop(gl_FragCoord.xy / uRes) * mix(lit * groundContact(vRoomPos), vec3(1.0), away);
        #include <opaque_fragment>`,
      );
    shader.fragmentShader = f;
  };
  return m;
}

/** The stock light loop, except the sun is masked to the windows and lamps stay inside the walls. */
const lightLoop = ShaderChunk.lights_fragment_begin
  .replace(
    'getDirectionalLightInfo( directionalLight, directLight );',
    `getDirectionalLightInfo( directionalLight, directLight );
		#if UNROLLED_LOOP_INDEX == 0
			directLight.color *= rmSunMask(vRoomPos + roomNormal * 0.01, 0.018);
		#endif`,
  )
  .replace(
    'getPointLightInfo( pointLight, geometryPosition, directLight );',
    `getPointLightInfo( pointLight, geometryPosition, directLight );
		directLight.color *= rmInside(vRoomPos, 0.02);`,
  );

/** Lamps past the few that cast shadows. Only as many as are lit are worked out. */
const lampLoop = `
if (rmInside(vRoomPos, 0.02) > 0.5) {
  for (int i = NUM_POINT_LIGHTS; i < MAX_LAMPS; i++) {
    if (i >= uLampCount) break;
    vec3 toLamp = uLampPos[i].xyz - vRoomPos;
    float far2 = max(dot(toLamp, toLamp), 0.01);
    directLight.direction = normalize((viewMatrix * vec4(toLamp, 0.0)).xyz);
    directLight.color = uLampCol[i] / far2;
    directLight.visible = true;
    RE_Direct(directLight, geometryPosition, geometryNormal, geometryViewDir, geometryClearcoatNormal, material, reflectedLight);
  }
}
`;

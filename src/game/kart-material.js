// One material for a whole kart. Every vertex carries its own colour and a `_pbr` value
// (roughness, metalness, how much of the player's paint it takes, light type), written by
// scripts/karts. So paint, chrome, rubber, glass and lamps are one draw call.
import * as THREE from 'three';

export function kartMaterial(color = '#ffffff') {
  const m = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, metalness: 1 });
  const u = { uPaint: { value: new THREE.Color(color) }, uBrake: { value: 0 }, uGlow: { value: 1 } };
  m.userData.kart = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = 'attribute vec4 _pbr; varying vec4 vPbr;\n' + s.vertexShader.replace('#include <begin_vertex>', '#include <begin_vertex>\nvPbr = _pbr;');
    s.fragmentShader = 'uniform vec3 uPaint; uniform float uBrake; uniform float uGlow; varying vec4 vPbr;\n' + s.fragmentShader
      .replace('#include <color_fragment>', '#include <color_fragment>\nvec3 kPaint = uPaint * vPbr.z; diffuseColor.rgb = mix(diffuseColor.rgb, diffuseColor.rgb * uPaint, vPbr.z);\nfloat kBrake = step(0.9, vPbr.w), kStrip = step(0.5, vPbr.w) - kBrake, kLens = step(0.2, vPbr.w) - kStrip - kBrake;\ndiffuseColor.rgb *= 1.0 - kBrake * 0.62;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * vPbr.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = metalness * vPbr.y;')
      // a little of the paint's own colour in the shade, a soft clear-coat edge, and the lamps
      .replace('#include <emissivemap_fragment>', `#include <emissivemap_fragment>
        float kRim = pow(1.0 - clamp(dot(normalize(vNormal), normalize(vViewPosition)), 0.0, 1.0), 3.0);
        totalEmissiveRadiance += kPaint * (0.1 + kRim * 0.22);
        totalEmissiveRadiance += diffuseColor.rgb * (kStrip * 1.5 * uGlow + kLens * 0.35) + vec3(1.0, 0.09, 0.03) * kBrake * (0.12 + uBrake * 2.4);`);
  };
  m.customProgramCacheKey = () => 'kart';
  return m;
}

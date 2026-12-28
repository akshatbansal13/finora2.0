import * as THREE from "three";
import { Reflector } from "three/addons/objects/Reflector.js";

const shader = {
  name: "GlassMirror",
  uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, radius: { value: 1 }, solid: { value: 1 }, centre: { value: 0 } },
  vertexShader: `
    uniform mat4 textureMatrix; varying vec4 mirror; varying vec2 at;
    void main() {
      mirror = textureMatrix * vec4(position, 1.);
      at = position.xy;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.);
    }`,
  fragmentShader: `
    uniform sampler2D tDiffuse; uniform float radius, solid, centre; varying vec4 mirror; varying vec2 at;
    void main() {
      vec2 uv = mirror.xy / mirror.w;
      vec4 seen = texture2D(tDiffuse, uv) * .4;
      for (int i = 0; i < 6; i++) {
        float a = float(i) * 1.0472;
        seen += texture2D(tDiffuse, uv + vec2(cos(a) * .0016, sin(a) * .0042)) * .1;
      }
      float r = length(at - vec2(centre, 0.)) / radius;
      // only the reflection is drawn, so the flat glass of the page shows everywhere else
      gl_FragColor = vec4(seen.rgb / max(seen.a, .001), clamp(seen.a, 0., 1.) * .42 * (1. - smoothstep(.12, 1., r)) * solid);
      #include <tonemapping_fragment>
      #include <colorspace_fragment>
    }`,
};

/** An invisible floor that shows nothing but reflections, fading out over `radius`. */
export function createMirror(radius: number) {
  const mesh = new Reflector(new THREE.PlaneGeometry(40, radius * 2), { shader, textureWidth: 1024, textureHeight: 576, multisample: 2, clipBias: 0.002 });
  mesh.rotation.x = -Math.PI / 2;
  const { uniforms } = Object.assign(mesh.material as THREE.ShaderMaterial, { transparent: true, depthWrite: false });
  uniforms.radius.value = radius;
  return {
    mesh,
    target: mesh.getRenderTarget(),
    fade: (solid: number) => (uniforms.solid.value = solid),
    follow: (x: number) => (uniforms.centre.value = x),
    dispose: () => mesh.dispose(),
  };
}

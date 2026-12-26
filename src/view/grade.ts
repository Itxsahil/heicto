import { Vector3 } from "three";

/**
 * A film-style finishing pass, run after tone mapping (so it works on the final colours you see):
 * a gentle contrast curve, slightly muted colour, warm highlights against cool shadows, a soft vignette
 * and a little film grain. This is the cheap trick most realistic-looking games lean on.
 */
export const GradeShader = {
  name: "GradeShader",
  uniforms: {
    tDiffuse: { value: null },
    time: { value: 0 },
    saturation: { value: 0.9 },
    contrast: { value: 1.08 },
    warm: { value: new Vector3(1.04, 1.0, 0.94) },
    cool: { value: new Vector3(0.94, 0.99, 1.06) },
    vignette: { value: 0.32 },
    grain: { value: 0.025 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float time;
    uniform float saturation;
    uniform float contrast;
    uniform vec3 warm;
    uniform vec3 cool;
    uniform float vignette;
    uniform float grain;
    varying vec2 vUv;

    float hash(vec2 p) {
      return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec4 src = texture2D(tDiffuse, vUv);
      vec3 c = src.rgb;
      float l = dot(c, vec3(0.2126, 0.7152, 0.0722));
      // Contrast around mid grey, as a soft S-curve.
      c = clamp((c - 0.5) * contrast + 0.5, 0.0, 1.0);
      c = mix(c, c * c * (3.0 - 2.0 * c), 0.25);
      // Muted, natural colour.
      c = mix(vec3(l), c, saturation);
      // Split toning: shadows lean cool, highlights lean warm.
      c *= mix(cool, warm, smoothstep(0.15, 0.75, l));
      // Vignette.
      vec2 d = vUv - 0.5;
      c *= 1.0 - vignette * smoothstep(0.25, 0.85, dot(d, d) * 2.2);
      // Grain, strongest in the mid-tones where film shows it.
      float n = hash(vUv * vec2(1931.0, 1277.0) + fract(time) * 91.0) - 0.5;
      c += n * grain * (1.0 - abs(l - 0.5) * 1.6);
      gl_FragColor = vec4(c, src.a);
    }`,
};

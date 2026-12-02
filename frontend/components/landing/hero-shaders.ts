export const backgroundVertex = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = vec4(position.xy, 0.999, 1.0);
}`;

export const backgroundFragment = `
precision highp float;
uniform float uTime;
uniform float uAspect;
varying vec2 vUv;
void main() {
  vec2 q = (vUv - 0.5) * vec2(uAspect, 1.0);
  float calm = sin(q.x * 2.1 + uTime * 0.12) * cos(q.y * 3.2 - uTime * 0.08);
  q += vec2(calm * 0.018, calm * 0.009);
  float blue = exp(-length((q - vec2(-0.22, -0.03)) * vec2(1.15, 2.1)) * 2.0);
  float teal = exp(-length((q - vec2(0.28, -0.07)) * vec2(1.8, 2.6)) * 3.0);
  vec3 color = vec3(0.018, 0.049, 0.12);
  color += vec3(0.025, 0.11, 0.36) * blue;
  color += vec3(0.02, 0.24, 0.25) * teal;
  vec2 grid = abs(fract((q + 0.5) * vec2(170.0, 120.0)) - 0.5);
  float threads = 1.0 - smoothstep(0.015, 0.05, min(grid.x, grid.y));
  color += vec3(0.10, 0.24, 0.30) * threads * 0.12;
  color *= 1.0 - smoothstep(0.25, 1.25, length(q * vec2(0.6, 0.85))) * 0.5;
  gl_FragColor = vec4(pow(color, vec3(2.2)), 1.0);
}`;

export const lensFragment = `
precision highp float;
uniform sampler2D uScene;
uniform vec3 uLens;
uniform float uAspect;
uniform float uRadius;
varying vec2 vUv;
void main() {
  vec2 aspect = vec2(uAspect, 1.0);
  vec2 delta = (vUv - uLens.xy) * aspect;
  float radius = length(delta) / uRadius;
  float mask = (1.0 - smoothstep(0.72, 1.0, radius)) * uLens.z;
  vec2 refraction = delta / aspect * 0.22 * max(0.0, 1.0 - radius * radius) * mask;
  vec2 uv = clamp(vUv - refraction, vec2(0.001), vec2(0.999));
  vec3 color = texture2D(uScene, uv).rgb;
  float rim = smoothstep(0.82, 0.94, radius) * (1.0 - smoothstep(0.94, 1.0, radius)) * uLens.z;
  color += vec3(0.08, 0.22, 0.18) * rim * 0.18;
  gl_FragColor = vec4(color, 1.0);
  #include <colorspace_fragment>
}`;

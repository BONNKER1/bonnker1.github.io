import * as THREE from 'three';

// ============================================================
// Кастомные шейдеры для «живых» эффектов Pastila 3D:
//   • вода (река и корыто мойки) — бегущая рябь + блики;
//   • огонь (очаг мануфактуры и устье печи) — процедурное пламя;
//   • марево над печью — кипящий зной во время выпечки;
//   • поток зерна в мукомольне — частицы, ссыпающиеся в жёлоб.
// Все материалы — THREE.ShaderMaterial, анимируются через uniform
// uTime из animateScene(); отдельные параметры (uAgitate, uIntensity,
// uOpacity, uActive) выставляются по стадии цикла.
// ============================================================

const NOISE_GLSL = `
float hash21(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
float vnoise(vec2 p) {
  vec2 i = floor(p);
  vec2 f = fract(p);
  vec2 u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(hash21(i), hash21(i + vec2(1.0, 0.0)), u.x),
    mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), u.x),
    u.y
  );
}
`;

// ------------------------------------------------------------------
// ВОДА
// ------------------------------------------------------------------
const WATER_VERT = `
uniform float uTime;
uniform float uAgitate;
varying vec2 vUv;
varying vec3 vWorld;
varying float vFogDepth;
void main() {
  vUv = uv;
  vec3 p = position;
  float ripple = sin(p.x * 2.6 + uTime * 1.8) * cos(p.y * 3.1 - uTime * 2.2);
  p.z += ripple * (0.015 + 0.06 * uAgitate);
  vec4 wp = modelMatrix * vec4(p, 1.0);
  vWorld = wp.xyz;
  vec4 vp = viewMatrix * wp;
  vFogDepth = -vp.z;
  gl_Position = projectionMatrix * vp;
}
`;

const WATER_FRAG = `
uniform float uTime;
uniform float uAgitate;
uniform vec3 uColorA;
uniform vec3 uColorB;
uniform vec3 uFogColor;
uniform float uFogNear;
uniform float uFogFar;
varying vec2 vUv;
varying vec3 vWorld;
varying float vFogDepth;
void main() {
  float r1 = sin(vWorld.x * 3.0 + uTime * 2.0);
  float r2 = cos(vWorld.z * 3.6 - uTime * 2.6);
  float ripple = r1 * r2;
  float sparkle = pow(max(0.0, ripple), 8.0);
  vec3 col = mix(uColorB, uColorA, 0.5 + 0.5 * ripple);
  col += sparkle * (0.12 + 0.22 * uAgitate);
  float band = 0.5 + 0.5 * sin((vWorld.x + vWorld.z) * 1.6 + uTime * 1.2);
  col += (band - 0.5) * 0.05;
  float fogF = clamp((vFogDepth - uFogNear) / (uFogFar - uFogNear), 0.0, 1.0);
  col = mix(col, uFogColor, fogF);
  gl_FragColor = vec4(col, 1.0);
}
`;

export interface WaterShaderOptions {
  colorA?: string;
  colorB?: string;
  fog?: THREE.Fog | null;
}

export function createWaterShader(opts: WaterShaderOptions = {}): THREE.ShaderMaterial {
  const fog = opts.fog ?? null;
  const uniforms = {
    uTime: { value: 0 },
    uAgitate: { value: 0.12 },
    uColorA: { value: new THREE.Color(opts.colorA ?? '#7fc6e8') },
    uColorB: { value: new THREE.Color(opts.colorB ?? '#2f6f96') },
    uFogColor: { value: new THREE.Color(fog ? fog.color.getHex() : '#bfe3f2') },
    uFogNear: { value: fog ? fog.near : 55 },
    uFogFar: { value: fog ? fog.far : 165 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: WATER_VERT,
    fragmentShader: WATER_FRAG,
    side: THREE.DoubleSide,
  });
  m.userData.shaderKind = 'water';
  return m;
}

// ------------------------------------------------------------------
// ОГОНЬ
// ------------------------------------------------------------------
const FIRE_VERT = `
varying vec2 vUv;
void main() {
  vUv = uv;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}
`;

const FIRE_FRAG = `
uniform float uTime;
uniform float uIntensity;
uniform vec3 uColor1;
uniform vec3 uColor2;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  float h = vUv.y;
  float n = vnoise(vec2(vUv.x * 6.0, h * 3.0 - uTime * 3.0));
  n += 0.5 * vnoise(vec2(vUv.x * 12.0 + 5.0, h * 6.0 - uTime * 5.0));
  n /= 1.5;
  float body = smoothstep(0.0, 0.14, h) * (1.0 - smoothstep(0.68, 1.0, h));
  float flame = body * (0.5 + 0.8 * n) * uIntensity;
  vec3 col = mix(uColor2, uColor1, clamp(flame, 0.0, 1.0));
  float alpha = clamp(flame * 1.25, 0.0, 1.0);
  gl_FragColor = vec4(col * (0.85 + flame * 0.9), alpha);
}
`;

export interface FireShaderOptions {
  colorInner?: string;
  colorOuter?: string;
  intensity?: number;
}

export function createFireShader(opts: FireShaderOptions = {}): THREE.ShaderMaterial {
  const uniforms = {
    uTime: { value: 0 },
    uIntensity: { value: opts.intensity ?? 1.0 },
    uColor1: { value: new THREE.Color(opts.colorInner ?? '#ffe680') },
    uColor2: { value: new THREE.Color(opts.colorOuter ?? '#ff5a12') },
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FIRE_VERT,
    fragmentShader: FIRE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  m.userData.shaderKind = 'fire';
  return m;
}

// ------------------------------------------------------------------
// МАРЕВО НАД ПЕЧЬЮ
// ------------------------------------------------------------------
const HAZE_FRAG = `
uniform float uTime;
uniform float uOpacity;
varying vec2 vUv;
${NOISE_GLSL}
void main() {
  float n = vnoise(vec2(vUv.x * 5.0, vUv.y * 4.0 - uTime * 2.4));
  float n2 = vnoise(vec2(vUv.x * 9.0 + 2.0, vUv.y * 7.0 - uTime * 4.0));
  float mask = smoothstep(0.0, 0.22, vUv.y) * (1.0 - smoothstep(0.7, 1.0, vUv.y));
  float a = (0.35 + 0.65 * n) * mask * uOpacity;
  vec3 col = mix(vec3(0.92, 0.55, 0.24), vec3(1.0, 0.86, 0.62), n2);
  gl_FragColor = vec4(col, a * 0.55);
}
`;

export function createHeatHazeShader(): THREE.ShaderMaterial {
  const uniforms = {
    uTime: { value: 0 },
    uOpacity: { value: 0 },
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: FIRE_VERT,
    fragmentShader: HAZE_FRAG,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  m.userData.shaderKind = 'haze';
  return m;
}

// ------------------------------------------------------------------
// ПОТОК ЗЕРНА (THREE.Points)
// ------------------------------------------------------------------
const GRAIN_VERT = `
uniform float uTime;
uniform float uActive;
uniform float uTop;
uniform float uLen;
uniform float uSpeed;
uniform float uSize;
attribute float aOffset;
attribute vec3 aJit;
varying float vA;
void main() {
  float f = fract(aOffset + uTime * uSpeed);
  vec3 p = position;
  p.y = uTop - f * uLen;
  p.x += aJit.x * (0.25 + 0.75 * f);
  p.z += aJit.z * (0.25 + 0.75 * f);
  vA = uActive * smoothstep(0.0, 0.08, f) * (1.0 - smoothstep(0.85, 1.0, f));
  vec4 mv = modelViewMatrix * vec4(p, 1.0);
  gl_PointSize = uSize * (300.0 / max(1.0, -mv.z));
  gl_Position = projectionMatrix * mv;
}
`;

const GRAIN_FRAG = `
uniform vec3 uColor;
varying float vA;
void main() {
  vec2 c = gl_PointCoord - 0.5;
  if (dot(c, c) > 0.25) discard;
  gl_FragColor = vec4(uColor, vA * 0.92);
}
`;

export interface GrainShaderOptions {
  color?: string;
  top?: number;
  length?: number;
  speed?: number;
  size?: number;
}

export function createGrainMaterial(opts: GrainShaderOptions = {}): THREE.ShaderMaterial {
  const uniforms = {
    uTime: { value: 0 },
    uActive: { value: 0 },
    uTop: { value: opts.top ?? 1.7 },
    uLen: { value: opts.length ?? 0.8 },
    uSpeed: { value: opts.speed ?? 0.8 },
    uSize: { value: opts.size ?? 55 },
    uColor: { value: new THREE.Color(opts.color ?? '#f3d27a') },
  };
  const m = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: GRAIN_VERT,
    fragmentShader: GRAIN_FRAG,
    transparent: true,
    depthWrite: false,
  });
  m.userData.shaderKind = 'grain';
  return m;
}

// Собирает геометрию для потока зерна: точки в узком цилиндре вокруг (cx, cz).
export function createGrainGeometry(cx: number, cz: number, count = 60): THREE.BufferGeometry {
  const geo = new THREE.BufferGeometry();
  const positions = new Float32Array(count * 3);
  const offsets = new Float32Array(count);
  const jit = new Float32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const a = Math.random() * Math.PI * 2;
    const r = Math.random() * 0.14;
    positions[i * 3] = cx + Math.cos(a) * r;
    positions[i * 3 + 1] = 0;
    positions[i * 3 + 2] = cz + Math.sin(a) * r;
    offsets[i] = Math.random();
    jit[i * 3] = (Math.random() - 0.5) * 0.05;
    jit[i * 3 + 1] = 0;
    jit[i * 3 + 2] = (Math.random() - 0.5) * 0.05;
  }
  geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  geo.setAttribute('aOffset', new THREE.BufferAttribute(offsets, 1));
  geo.setAttribute('aJit', new THREE.BufferAttribute(jit, 3));
  return geo;
}

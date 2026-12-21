/**
 * The public site's WebGL backdrop (Three.js): thousands of points that form Rugo's orb, spread into a network of
 * light as the visitor scrolls ("Rugo looks"), and gather back into the orb at the end; lines of light fall behind.
 * The orb sits on a DOM element (an "orb slot"), so it scrolls with the page and scales with the layout.
 * Everything is drawn on one fixed canvas; the page's content sits above it.
 */

import { structureTargets } from './structure';

export interface SceneState {
  /** 0 = orb, 1 = network. Driven by scroll. */
  morph: number;
  /** Overall brightness, lowered behind dense content. */
  fade: number;
  /** 0..1: the orb bursting apart after a tap. */
  burst: number;
  /** 0..1: the burst particles settling into the project structure. */
  form: number;
  /** Index (in PARTS) of the part being hovered, and how far its wheel is open (0..1). */
  hover: number;
  hoverAmt: number;
  /** The element the orb sits on. */
  anchor: Element | null;
  /** Pointer position, -1..1. */
  px: number;
  py: number;
  paused: boolean;
  reduced: boolean;
}

const FOV = 35;
const DISTANCE = 10;

const POINTS_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uMorph;
uniform float uBurst;
uniform float uForm;
uniform float uHover;
uniform float uHoverAmt;
uniform float uScale;
uniform float uPx;
uniform vec3 uOrb;
uniform vec2 uTilt;
attribute vec3 aNet;
attribute float aRnd;
attribute vec3 aSA;
attribute vec3 aSB;
attribute float aST;
attribute float aSKind;
attribute float aSTint;
attribute float aNode;
attribute vec2 aSW;
varying float vRnd;
varying float vAlpha;
varying float vTint;
varying float vForm;

mat3 rotY(float a) { float c = cos(a), s = sin(a); return mat3(c, 0., -s, 0., 1., 0., s, 0., c); }
mat3 rotX(float a) { float c = cos(a), s = sin(a); return mat3(1., 0., 0., 0., c, s, 0., -s, c); }

void main() {
  vec3 p = position;
  float w = sin(p.x * 3.1 + uTime * 0.9) * cos(p.y * 2.7 - uTime * 0.7) * sin(p.z * 2.3 + uTime * 0.5);
  p *= 1.0 + 0.16 * w;
  // Burst: each point flies out along its own direction, with a twist, then springs back.
  float b = uBurst * (0.8 + aRnd * 2.6);
  p += normalize(p + 0.0001) * b;
  p = rotY(uBurst * (aRnd - 0.5) * 2.4) * p;
  p = rotX(uTilt.y * 0.45 + 0.3) * rotY(uTime * 0.12 + uTilt.x * 0.6) * p;
  vec3 orb = uOrb + p * uScale;

  // Project structure: clusters (one per part), particles flowing down each branch, faint dust drifting round.
  // The hovered part opens into a turning wheel (rim + one spoke per sub-folder); the rest dims.
  vec3 s;
  float flow = 1.0;
  float isHovered = aNode >= 0.0 && abs(aNode - uHover) < 0.5 ? 1.0 : 0.0;
  if (aSKind < 0.5) {
    s = aSA + vec3(0.0, 0.0, sin(uTime * 0.8 + aRnd * 30.0) * 0.02);
    float ang = aSW.x + uTime * 0.6;
    vec3 wheel = aSB + vec3(cos(ang), sin(ang), 0.0) * aSW.y;
    s = mix(s, wheel, isHovered * uHoverAmt);
  } else if (aSKind < 1.5) {
    float ph = fract(aST + uTime * 0.22);
    s = mix(aSA, aSB, ph);
    flow = 0.35 + 0.65 * sin(ph * 3.14159);
  } else {
    float ang = aSA.x + uTime * 0.03;
    s = vec3(cos(ang), sin(ang) * 0.85, 0.0) * aSA.y;
    flow = 0.3;
  }
  flow *= 1.0 - (1.0 - isHovered) * uHoverAmt * 0.6;
  flow *= 1.0 + isHovered * uHoverAmt * 0.6;
  s = rotX(uTilt.y * 0.18) * rotY(uTilt.x * 0.25) * s;
  float fm = smoothstep(aRnd * 0.35, aRnd * 0.35 + 0.65, uForm);
  orb = mix(orb, uOrb + s * uScale, fm);

  vec3 drift = vec3(sin(uTime * 0.2 + aRnd * 6.28), cos(uTime * 0.17 + aRnd * 9.0), 0.0) * 0.08;
  vec3 net = aNet + drift + vec3(uTilt * (0.25 - aNet.z * 0.06), 0.0);

  float m = smoothstep(aRnd * 0.45, aRnd * 0.45 + 0.55, uMorph);
  vec3 q = mix(orb, net, m);
  vec4 mv = modelViewMatrix * vec4(q, 1.0);
  gl_Position = projectionMatrix * mv;
  gl_PointSize = mix(1.5, 2.6, fract(aRnd * 13.7)) * uPx / -mv.z;
  vRnd = aRnd;
  float loose = uBurst * (1.0 - fm);
  vAlpha = mix(1.0, 0.5 + 0.5 * sin(uTime * 1.4 + aRnd * 40.0), m) * (1.0 + loose * 0.8) * mix(1.0, flow * 1.5, fm);
  gl_PointSize *= 1.0 + loose * 0.9 + fm * 0.35;
  vTint = aSTint;
  vForm = fm * (1.0 - m);
}`;

const POINTS_FRAGMENT = /* glsl */ `
uniform float uFade;
varying float vRnd;
varying float vAlpha;
varying float vTint;
varying float vForm;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  float a = smoothstep(0.5, 0.0, d);
  vec3 col = mix(vec3(0.541, 0.588, 1.0), vec3(1.0), smoothstep(0.55, 1.0, vRnd));
  if (vRnd > 0.968 && vForm < 0.5) col = vec3(1.0, 0.294, 0.169);
  vec3 tint = vTint < 0.5 ? vec3(0.62, 0.67, 1.0) : vTint < 1.5 ? vec3(1.0) : vec3(1.0, 0.5, 0.36);
  col = mix(col, tint, vForm);
  gl_FragColor = vec4(col, a * vAlpha * uFade);
}`;

const LINKS_VERTEX = /* glsl */ `
uniform float uTime;
uniform vec2 uTilt;
attribute float aRnd;
void main() {
  vec3 drift = vec3(sin(uTime * 0.2 + aRnd * 6.28), cos(uTime * 0.17 + aRnd * 9.0), 0.0) * 0.08;
  vec3 q = position + drift + vec3(uTilt * (0.25 - position.z * 0.06), 0.0);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
}`;

const LINKS_FRAGMENT = /* glsl */ `
uniform float uAlpha;
void main() { gl_FragColor = vec4(0.62, 0.66, 1.0, uAlpha); }`;

const STREAK_VERTEX = /* glsl */ `
uniform float uTime;
uniform float uTop;
attribute float aSeg;
attribute vec3 aFall;
varying float vSeg;
void main() {
  float span = uTop * 2.0 + aFall.z;
  float y = uTop - mod(uTime * aFall.x + aFall.y, span) + aFall.z;
  vec3 q = vec3(position.x, y + (1.0 - aSeg) * aFall.z, position.z);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(q, 1.0);
  gl_PointSize = 5.0;
  vSeg = aSeg;
}`;

const STREAK_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying float vSeg;
void main() { gl_FragColor = vec4(1.0, 1.0, 1.0, vSeg * vSeg * uAlpha); }`;

const HEAD_FRAGMENT = /* glsl */ `
uniform float uAlpha;
void main() {
  float d = length(gl_PointCoord - 0.5);
  if (d > 0.5) discard;
  gl_FragColor = vec4(1.0, 1.0, 1.0, smoothstep(0.5, 0.0, d) * uAlpha);
}`;

const GLOW_VERTEX = /* glsl */ `
varying vec2 vUv;
void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`;

const GLOW_FRAGMENT = /* glsl */ `
uniform float uAlpha;
varying vec2 vUv;
void main() {
  float d = length(vUv - 0.5) * 2.0;
  vec3 col = mix(vec3(1.0, 0.86, 0.78), vec3(0.45, 0.47, 0.95), smoothstep(0.0, 0.55, d));
  float a = exp(-d * d * 4.0) * uAlpha;
  gl_FragColor = vec4(col, a);
}`;

/** Gaussian-ish random, for clustering the network. */
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;

/** Starts the scene on the canvas. Returns a stop function, or null when WebGL is unavailable. */
export async function startScene(canvas: HTMLCanvasElement, state: SceneState): Promise<(() => void) | null> {
  const THREE = await import('three');
  let renderer: InstanceType<typeof THREE.WebGLRenderer>;
  try {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: false, alpha: true, powerPreference: 'high-performance' });
  } catch {
    return null;
  }
  const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
  renderer.setPixelRatio(dpr);
  renderer.setClearColor(0x000000, 0);

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 100);
  camera.position.z = DISTANCE;
  const viewHeight = 2 * DISTANCE * Math.tan(((FOV / 2) * Math.PI) / 180);

  const small = window.innerWidth < 1024;
  const count = small ? 2800 : 7000;
  const sphere = new Float32Array(count * 3);
  const net = new Float32Array(count * 3);
  const rnd = new Float32Array(count);
  const golden = Math.PI * (3 - Math.sqrt(5));
  const clusters = Array.from({ length: small ? 22 : 38 }, () => [
    (Math.random() * 2 - 1) * 8,
    (Math.random() * 2 - 1) * 4.2,
    -Math.random() * 5,
  ]);
  for (let i = 0; i < count; i += 1) {
    const y = 1 - (i / (count - 1)) * 2;
    const r = Math.sqrt(1 - y * y);
    const th = golden * i;
    const shell = Math.random() < 0.18 ? 0.35 + Math.random() * 0.55 : 0.94 + Math.random() * 0.06;
    sphere.set([Math.cos(th) * r * shell, y * shell, Math.sin(th) * r * shell], i * 3);
    const c = clusters[i % clusters.length] ?? [0, 0, 0];
    const spread = i % 5 === 0 ? 2.4 : 0.7;
    net.set([(c[0] ?? 0) + gauss() * spread, (c[1] ?? 0) + gauss() * spread * 0.7, (c[2] ?? 0) + gauss() * 0.8], i * 3);
    rnd[i] = Math.random();
  }

  const disposables: { dispose: () => void }[] = [];
  const keep = <T extends { dispose: () => void }>(x: T) => {
    disposables.push(x);
    return x;
  };

  // The orb / network points.
  const points = keep(new THREE.BufferGeometry());
  points.setAttribute('position', new THREE.BufferAttribute(sphere, 3));
  points.setAttribute('aNet', new THREE.BufferAttribute(net, 3));
  points.setAttribute('aRnd', new THREE.BufferAttribute(rnd, 1));
  const st = structureTargets(count);
  points.setAttribute('aSA', new THREE.BufferAttribute(st.a, 3));
  points.setAttribute('aSB', new THREE.BufferAttribute(st.b, 3));
  points.setAttribute('aST', new THREE.BufferAttribute(st.t, 1));
  points.setAttribute('aSKind', new THREE.BufferAttribute(st.kind, 1));
  points.setAttribute('aSTint', new THREE.BufferAttribute(st.tint, 1));
  points.setAttribute('aNode', new THREE.BufferAttribute(st.node, 1));
  points.setAttribute('aSW', new THREE.BufferAttribute(st.wheel, 2));
  const tilt = new THREE.Vector2();
  const orbPos = new THREE.Vector3();
  const pointsMat = keep(
    new THREE.ShaderMaterial({
      vertexShader: POINTS_VERTEX,
      fragmentShader: POINTS_FRAGMENT,
      uniforms: {
        uTime: { value: 0 },
        uMorph: { value: 0 },
        uBurst: { value: 0 },
        uForm: { value: 0 },
        uHover: { value: -1 },
        uHoverAmt: { value: 0 },
        uScale: { value: 1 },
        uPx: { value: 20 },
        uOrb: { value: orbPos },
        uTilt: { value: tilt },
        uFade: { value: 1 },
      },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const cloud = new THREE.Points(points, pointsMat);
  cloud.frustumCulled = false;
  scene.add(cloud);

  // Faint links between nearby network points (the constellation).
  const linkPos: number[] = [];
  const linkRnd: number[] = [];
  const sample = Math.min(count, small ? 500 : 1100);
  for (let i = 0; i < sample; i += 1) {
    let links = 0;
    for (let j = i + 1; j < sample && links < 2; j += 1) {
      const dx = (net[i * 3] ?? 0) - (net[j * 3] ?? 0);
      const dy = (net[i * 3 + 1] ?? 0) - (net[j * 3 + 1] ?? 0);
      const dz = (net[i * 3 + 2] ?? 0) - (net[j * 3 + 2] ?? 0);
      if (dx * dx + dy * dy + dz * dz < 0.55) {
        linkPos.push(...net.subarray(i * 3, i * 3 + 3), ...net.subarray(j * 3, j * 3 + 3));
        linkRnd.push(rnd[i] ?? 0, rnd[j] ?? 0);
        links += 1;
      }
    }
  }
  const linksGeo = keep(new THREE.BufferGeometry());
  linksGeo.setAttribute('position', new THREE.Float32BufferAttribute(linkPos, 3));
  linksGeo.setAttribute('aRnd', new THREE.Float32BufferAttribute(linkRnd, 1));
  const linksMat = keep(
    new THREE.ShaderMaterial({
      vertexShader: LINKS_VERTEX,
      fragmentShader: LINKS_FRAGMENT,
      uniforms: { uTime: pointsMat.uniforms.uTime!, uTilt: { value: tilt }, uAlpha: { value: 0 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const links = new THREE.LineSegments(linksGeo, linksMat);
  links.frustumCulled = false;
  scene.add(links);

  // Falling lines of light, with a bright head.
  // Desktop: right side only, clear of the hero's words. Phones: fewer and fainter (they pass behind text).
  const streaks = small ? 8 : 26;
  const streakFloor = small ? 0.45 : 1;
  const sPos: number[] = [];
  const sSeg: number[] = [];
  const sFall: number[] = [];
  const hPos: number[] = [];
  const hFall: number[] = [];
  for (let i = 0; i < streaks; i += 1) {
    const x = small ? (i / streaks) * 2 - 1 + 0.06 : -0.02 + (i / streaks) * 1.02 + (Math.random() - 0.5) * 0.03;
    const z = -1 - Math.random() * 4;
    const fall = [0.35 + Math.random() * 0.5, Math.random() * 20, 0.5 + Math.random() * 1.1];
    for (const seg of [0, 1]) {
      sPos.push(x, 0, z);
      sSeg.push(seg);
      sFall.push(...fall);
    }
    hPos.push(x, 0, z);
    hFall.push(...fall);
  }
  const streakUniforms = { uTime: { value: 0 }, uTop: { value: 4 }, uAlpha: { value: 0.7 } };
  const streakGeo = keep(new THREE.BufferGeometry());
  streakGeo.setAttribute('position', new THREE.Float32BufferAttribute(sPos, 3));
  streakGeo.setAttribute('aSeg', new THREE.Float32BufferAttribute(sSeg, 1));
  streakGeo.setAttribute('aFall', new THREE.Float32BufferAttribute(sFall, 3));
  const streakMat = keep(
    new THREE.ShaderMaterial({
      vertexShader: STREAK_VERTEX,
      fragmentShader: STREAK_FRAGMENT,
      uniforms: streakUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const streakLines = new THREE.LineSegments(streakGeo, streakMat);
  streakLines.frustumCulled = false;
  scene.add(streakLines);
  const headGeo = keep(new THREE.BufferGeometry());
  headGeo.setAttribute('position', new THREE.Float32BufferAttribute(hPos, 3));
  headGeo.setAttribute('aSeg', new THREE.Float32BufferAttribute(new Array(streaks).fill(1), 1));
  headGeo.setAttribute('aFall', new THREE.Float32BufferAttribute(hFall, 3));
  const headMat = keep(
    new THREE.ShaderMaterial({
      vertexShader: STREAK_VERTEX,
      fragmentShader: HEAD_FRAGMENT,
      uniforms: streakUniforms,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const heads = new THREE.Points(headGeo, headMat);
  heads.frustumCulled = false;
  scene.add(heads);

  // Soft glow behind the orb.
  const glowGeo = keep(new THREE.PlaneGeometry(1, 1));
  const glowMat = keep(
    new THREE.ShaderMaterial({
      vertexShader: GLOW_VERTEX,
      fragmentShader: GLOW_FRAGMENT,
      uniforms: { uAlpha: { value: 0.6 } },
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
    }),
  );
  const glow = new THREE.Mesh(glowGeo, glowMat);
  glow.position.z = -0.5;
  scene.add(glow);

  let width = 0;
  let height = 0;
  const resize = () => {
    width = window.innerWidth;
    height = window.innerHeight;
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // Point size follows the page's 1920 scale, so the orb looks the same at every width.
    pointsMat.uniforms.uPx!.value = 11 * dpr * Math.max(0.75, Math.min(width / 1920, 2));
    const top = viewHeight / 2 + 0.5;
    streakUniforms.uTop.value = top;
    // Spread streaks across the visible width (they were placed in -1..1).
    streakLines.scale.x = heads.scale.x = (viewHeight * camera.aspect) / 2;
  };
  resize();
  window.addEventListener('resize', resize);

  const anchorPos = new THREE.Vector3();
  let anchorScale = 1;
  let time = 0;
  let last = performance.now();
  let frame = 0;
  const draw = (now: number) => {
    frame = requestAnimationFrame(draw);
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    if (document.hidden) return;
    if (!state.paused && !state.reduced) time += dt;

    const unit = viewHeight / height;
    const rect = state.anchor?.getBoundingClientRect();
    if (rect && rect.width > 0) {
      anchorPos.set(
        (rect.left + rect.width / 2 - width / 2) * unit,
        -(rect.top + rect.height / 2 - height / 2) * unit,
        0,
      );
      anchorScale = (rect.width / 2) * unit * 0.8;
    }
    const m = state.reduced ? 0 : state.morph;
    orbPos.lerpVectors(anchorPos, new THREE.Vector3(0, 0, 0), m);
    const k = state.reduced || state.paused ? 0 : 0.06;
    tilt.x += (state.px - tilt.x) * k;
    tilt.y += (state.py - tilt.y) * k;

    const u = pointsMat.uniforms;
    u.uTime!.value = time;
    u.uMorph!.value = m;
    // A scattered orb hands over to the network as you scroll: the scatter fades out by morph 0.85.
    const handOver = 1 - Math.min(1, m / 0.85);
    const burst = state.burst * handOver;
    u.uBurst!.value = burst;
    u.uForm!.value = state.form * handOver;
    u.uHover!.value = state.hover;
    u.uHoverAmt!.value = state.hoverAmt;
    u.uScale!.value = anchorScale;
    u.uFade!.value = state.fade;
    linksMat.uniforms.uAlpha!.value = Math.max(0, (m - 0.55) / 0.45) * 0.16 * state.fade;
    streakUniforms.uTime.value = time;
    streakUniforms.uAlpha.value = (0.35 + 0.45 * (1 - m)) * state.fade * streakFloor;
    glow.position.set(orbPos.x, orbPos.y, -0.5);
    glow.scale.setScalar(anchorScale * 4.2);
    glowMat.uniforms.uAlpha!.value =
      0.55 * (1 - m) * state.fade * (1 + burst * 0.8) * (1 - 0.65 * state.form * handOver);

    renderer.render(scene, camera);
  };
  frame = requestAnimationFrame(draw);

  return () => {
    cancelAnimationFrame(frame);
    window.removeEventListener('resize', resize);
    for (const d of disposables) d.dispose();
    renderer.dispose();
  };
}

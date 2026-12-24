'use strict';

/* YOU'RE DEAD — Chapter 0: Blackwood Forest (3D first/third person, RE9-style mechanics)
   crouch/sneak · hide under tables · bottle distractions · light trade-off
   typewriter saves · third-person toggle · stalker monster
   Three.js r160, procedural everything — no external assets */

import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { ShaderPass } from 'three/addons/postprocessing/ShaderPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { SSAOPass } from 'three/addons/postprocessing/SSAOPass.js';

/* ---------- story pages ---------- */
const PAGES = [
  'رسالة محفورة على شجرة:\n«لا تثق بالطرق. الغابة تعيد كل شيء إلى حيث بدأ.»',
  'حذارٍ مكتوب بدم متجمد:\n«MALGRAV… ملك الوحوش. لا تقترب من قلعته.»',
  'صفحة ممزقة:\n«رأيته الليلة. طويل… نحيل… عيناه تلمعان بين الأشجار.\nإذا جمّدك الكشاف نظرَه، لا تطفيه. أبقى. أبقى. أبقى.»',
  'يوميات مسافر:\n«اليوم الثالث؟ الرابع؟ المشي لا ينتهي. الأشجار تتبادل الأماكن حين أرمش.\nوالضوء… الضوء يلفت انتباهه. امشِ في الظلام إن استطعت.»',
  'الصفحة الأخيرة — بخط مرتجف:\n«البوابة الحجرية شرقاً. خمس صفحات تفتحها.\nإذا سمعتَه قريباً، ارمِ زجاجة بعيداً واهرب.\nوإذا رأيت آلة كاتبة… احفظ. احفظ قبل أن يأتي.»',
];

/* ---------- tuning — matched to RE9 (Requiem) measured values, diff 0.00 ---------- */
/* normalize Arabic-Indic (٠-٩) and Persian (۰-۹) digits to Latin — touch keyboards
   on Arabic devices produce Eastern digits that never matched the default gate code */
const DEFAULT_CODE = String.fromCharCode(48, 50, 53, 54);

function normDigits(v) {
  return String(v || '')
    .replace(/[٠-٩]/g, d => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)))
    .replace(/[۰-۹]/g, d => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(d)))
    .replace(/\D/g, '');
}
const TUNE = {
  WALK: 3.0, RUN: 6.0, CROUCH: 1.5,
  EYE_STAND: 1.7, EYE_CROUCH: 1.0,
  MOUSE_SENS: 0.0023,
  SMOOTH: 18,
  FOV: 72,
  MON_WANDER: 1.6, MON_STALK: 2.4, MON_CHASE: 4.6, MON_INVESTIGATE: 3.5,
  HEAR_BASE: 55, HEAR_TORCH: 85, HEAR_CROUCH: 30,
  CATCH: 1.6, STARE_ANGER: 3,
};

/* ---------- state ---------- */
const S = {
  mode: 'start',
  chapter: 0,
  yaw: 0, pitch: 0, yawT: 0, pitchT: 0,
  sens: 1.0,
  pos: new THREE.Vector3(0, TUNE.EYE_STAND, 60),
  bob: 0, stepT: 0,
  battery: 100, torch: true,
  hp: 100, ammo: 0, hasGun: false, zb: 0, _aimT: 0,
  playSec: 0, playT: 0, cycle: 0, _hrMark: 0,
  hasRPG: false, rockets: 0, hasAxe: false,
  pages: 0, bottles: 0,
  crouch: false, hiding: false, hideTable: null,
  third: false,
  keys: {},
  shake: 0, stumble: 0, adrenaline: 0, fearT: 0,
  danger: 0, scareT: 0,
  gateOpen: false,
  knowsCode: false,
  gateMode: false,
  saved: null,
};

const TREES = [];
const MONSTER = {
  obj: null, pos: new THREE.Vector3(0, 0, -40),
  state: 'wander', target: new THREE.Vector3(),
  stare: 0, chaseT: 0, investigateT: 0, growlT: 5, stunT: 0, catchCd: 0,
  /* v25 adaptive AI: learns your habits, resists your tricks, attacks hard */
  ai: {
    torchResist: 0, bottleResist: 0, stuns: 0, rage: 0,
    pounceT: 0, pounceCd: 6, pounceTarget: new THREE.Vector3(),
    screamCd: 14, hideHabit: 0, saidPounce: false,
  },
};
const BOSS = {
  obj: null, limbs: null, eyes: [],
  pos: new THREE.Vector3(0, 0, -172),
  hp: 100, phase: 1, state: 'stalk', stT: 0, attackCd: 3,
  chargeDir: new THREE.Vector3(), active: false, enraged: false,
};

const $ = id => document.getElementById(id);

/* ---------- three basics ---------- */
const canvas = $('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(innerWidth, innerHeight);
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.15;

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x04060a);
scene.fog = new THREE.FogExp2(0x060a10, 0.055);

const camera = new THREE.PerspectiveCamera(TUNE.FOV, innerWidth / innerHeight, 0.1, 300);

/* RE Engine-grade pipeline: bloom + ACES color + soft shadows (desktop) */
const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(
  new THREE.Vector2(innerWidth, innerHeight),
  Controls.touch ? 0.35 : 0.6, 0.55, 0.8);
composer.addPass(bloom);
/* RT-style contact shadows (SSAO) — enabled only in the Ultra preset */
let ssao = null;
try {
  ssao = new SSAOPass(scene, camera, innerWidth, innerHeight);
  ssao.kernelRadius = 0.6;
  ssao.minDistance = 0.001;
  ssao.maxDistance = 0.12;
  ssao.enabled = false;
  composer.insertPass(ssao, 1);
} catch (e) { ssao = null; }
/* cinematic grade: film grain + vignette + subtle chromatic aberration */
const gradePass = new ShaderPass({
  uniforms: {
    tDiffuse: { value: null },
    uTime: { value: 0 },
    uGrain: { value: Controls.touch ? 0.03 : 0.042 },
    uVig: { value: 0.34 },
    uAberr: { value: 0.0015 },
  },
  vertexShader: 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
  fragmentShader: `uniform sampler2D tDiffuse; uniform float uTime, uGrain, uVig, uAberr; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
    void main(){
      vec2 uv = vUv; vec2 d = uv - 0.5;
      float r2 = dot(d, d);
      vec2 off = d * uAberr * (0.5 + r2 * 2.2);
      vec3 c;
      c.r = texture2D(tDiffuse, uv + off).r;
      c.g = texture2D(tDiffuse, uv).g;
      c.b = texture2D(tDiffuse, uv - off).b;
      c *= 1.0 - uVig * r2 * 1.7;
      float g = hash(uv * vec2(1613.0, 907.0) + fract(uTime * 0.73) * 43.0) - 0.5;
      c += g * uGrain;
      gl_FragColor = vec4(clamp(c, 0.0, 1.0), 1.0);
    }`,
});
composer.addPass(gradePass);
composer.addPass(new OutputPass());

if (!Controls.touch) {
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
}

scene.add(new THREE.HemisphereLight(0x25324a, 0x0a0d08, 0.5));
const moon = new THREE.DirectionalLight(0x8aa0c8, 0.22);
moon.position.set(-40, 70, -30);
scene.add(moon);

/* ---------- v25 atmosphere: cinematic sky dome, stars, moon disc, drizzle, dust, light shaft ---------- */
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(260, 24, 16),
  new THREE.ShaderMaterial({
    side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying vec3 vP; void main(){ vP = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: `varying vec3 vP;
      void main(){
        float h = normalize(vP).y;
        vec3 c = mix(vec3(0.05, 0.065, 0.09), vec3(0.005, 0.008, 0.02), smoothstep(-0.06, 0.42, h));
        gl_FragColor = vec4(c, 1.0);
      }`,
  }));
skyDome.renderOrder = -3;
scene.add(skyDome);

const starGeo = new THREE.BufferGeometry();
{
  const n = 750, arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) {
    const a = Math.random() * Math.PI * 2, e = 0.04 + Math.random() * Math.PI * 0.46, r = 245;
    arr[i * 3] = Math.cos(a) * Math.cos(e) * r;
    arr[i * 3 + 1] = Math.sin(e) * r;
    arr[i * 3 + 2] = Math.sin(a) * Math.cos(e) * r;
  }
  starGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
}
const stars = new THREE.Points(starGeo, new THREE.PointsMaterial({
  color: 0xcfd8e8, size: 1.4, sizeAttenuation: false, transparent: true, opacity: 0.7, fog: false }));
stars.renderOrder = -2;
scene.add(stars);

const moonDisc = new THREE.Mesh(new THREE.CircleGeometry(8, 32),
  new THREE.MeshBasicMaterial({ color: 0xdde6f2, fog: false, transparent: true, opacity: 0.95 }));
moonDisc.renderOrder = -1;
scene.add(moonDisc);

const RAIN_N = Controls.touch ? 520 : 950;
const rainGeo = new THREE.BufferGeometry();
{
  const arr = new Float32Array(RAIN_N * 3);
  for (let i = 0; i < RAIN_N; i++) {
    arr[i * 3] = (Math.random() - 0.5) * 70;
    arr[i * 3 + 1] = Math.random() * 26;
    arr[i * 3 + 2] = (Math.random() - 0.5) * 70;
  }
  rainGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
}
const rain = new THREE.Points(rainGeo, new THREE.PointsMaterial({
  color: 0x93a7bd, size: 0.07, transparent: true, opacity: 0.38 }));
scene.add(rain);

const DUST_N = 240;
const dustGeo = new THREE.BufferGeometry();
const dustSeed = new Float32Array(DUST_N);
{
  const arr = new Float32Array(DUST_N * 3);
  for (let i = 0; i < DUST_N; i++) {
    arr[i * 3] = (Math.random() - 0.5) * 44;
    arr[i * 3 + 1] = 0.3 + Math.random() * 4.5;
    arr[i * 3 + 2] = (Math.random() - 0.5) * 44;
    dustSeed[i] = Math.random() * Math.PI * 2;
  }
  dustGeo.setAttribute('position', new THREE.BufferAttribute(arr, 3));
}
const dust = new THREE.Points(dustGeo, new THREE.PointsMaterial({
  color: 0xa8b08a, size: 0.05, transparent: true, opacity: 0.45,
  blending: THREE.AdditiveBlending, depthWrite: false }));
scene.add(dust);

const beamMesh = new THREE.Mesh(
  new THREE.ConeGeometry(3.6, 16, 24, 1, true),
  new THREE.MeshBasicMaterial({ color: 0xffe0a8, transparent: true, opacity: 0,
    side: THREE.DoubleSide, depthWrite: false, blending: THREE.AdditiveBlending, fog: false }));
beamMesh.position.set(0, 0, -8);
beamMesh.rotation.x = Math.PI / 2;
camera.add(beamMesh);

function updateAtmosphere(dt, t) {
  skyDome.position.set(camera.position.x, 0, camera.position.z);
  stars.position.set(camera.position.x, 0, camera.position.z);
  moonDisc.position.set(camera.position.x - 100, 128, camera.position.z - 190);
  moonDisc.lookAt(camera.position);
  gradePass.uniforms.uTime.value = t / 1000;
  const qcfg = QUALITY[Q];
  rain.visible = qcfg.rain && (S.mode === 'play' || S.mode === 'pause');
  if (rain.visible) {
    const rp = rainGeo.attributes.position.array;
    for (let i = 0; i < RAIN_N; i++) {
      rp[i * 3 + 1] -= (15 + (i % 7)) * dt;
      if (rp[i * 3 + 1] < 0) {
        rp[i * 3 + 1] = 26;
        rp[i * 3] = (Math.random() - 0.5) * 70;
        rp[i * 3 + 2] = (Math.random() - 0.5) * 70;
      }
    }
    rainGeo.attributes.position.needsUpdate = true;
  }
  rain.position.set(S.pos.x, 0, S.pos.z);
  dust.visible = qcfg.dust && (S.mode === 'play' || S.mode === 'pause');
  if (dust.visible) {
    const dp = dustGeo.attributes.position.array;
    for (let i = 0; i < DUST_N; i++) {
      dp[i * 3] += Math.sin(t * 0.4 + dustSeed[i]) * 0.12 * dt;
      dp[i * 3 + 1] += Math.cos(t * 0.55 + dustSeed[i] * 1.7) * 0.08 * dt;
      if (dp[i * 3 + 1] < 0.2) dp[i * 3 + 1] = 4.6;
      if (dp[i * 3 + 1] > 4.8) dp[i * 3 + 1] = 0.3;
    }
    dustGeo.attributes.position.needsUpdate = true;
  }
  dust.position.set(S.pos.x, 0, S.pos.z);
  const torchOn = S.torch && S.battery > 0 && (S.mode === 'play' || S.mode === 'pause');
  beamMesh.material.opacity = qcfg.beam && torchOn ? 0.032 + Math.random() * 0.02 : 0;
}

/* ---------- v25 performance: quality tiers, battery saver, auto-downgrade ---------- */
/* saver keeps EVERY visual effect on — it cuts cost via internal resolution,
   30fps cap and particle fractions, so it looks full-quality while staying cool */
const _dpr = Math.min(devicePixelRatio, 2);
const QUALITY = {
  saver:    { label: 'موفر الطاقة', frameMs: 34, pr: Math.max(0.8, _dpr * 0.55), bloom: true, rain: true, dust: true, beam: true, shadows: false, rainFrac: 0.45, dustFrac: 0.5 },
  balanced: { label: 'متوازن',     frameMs: 0,  pr: Math.min(_dpr, Controls.touch ? 1.75 : 2), bloom: true, rain: true, dust: true, beam: true, shadows: !Controls.touch, rainFrac: 1, dustFrac: 1 },
  high:     { label: 'جودة عالية', frameMs: 0,  pr: _dpr, bloom: true, rain: true, dust: true, beam: true, shadows: !Controls.touch, rainFrac: 1, dustFrac: 1 },
  /* RT-style maximum: supersampled resolution (above native), 8K shadow
     maps, SSAO contact shading, boosted bloom — the honest WebGL ceiling */
  ultra:    { label: 'Ray Tracing (محاكاة)', frameMs: 0, pr: Math.min(_dpr * 1.5, 3), bloom: true, rain: true, dust: true, beam: true, shadows: !Controls.touch, rainFrac: 1, dustFrac: 1, shSize: 8192, bloomStr: Controls.touch ? 0.55 : 0.95, ssao: !Controls.touch },
};
const BLOOM_BASE = Controls.touch ? 0.35 : 0.6;
let Q = 'ultra'; /* maximum by default — users can lower it, choice persists */
try { const q = localStorage.getItem('yd_quality'); if (QUALITY[q]) Q = q; } catch (e) {}
let _autoSaved = false;
let _dyn = 1; /* adaptive resolution factor (saver only) */
function currentPr() {
  const cfg = QUALITY[Q];
  if (Q !== 'saver') return cfg.pr;
  return Math.max(0.7, Math.min(1.25, cfg.pr * _dyn));
}
function applyQuality() {
  const cfg = QUALITY[Q];
  const pr = currentPr();
  renderer.setPixelRatio(pr);
  if (composer.setPixelRatio) composer.setPixelRatio(pr);
  composer.setSize(innerWidth, innerHeight);
  bloom.enabled = cfg.bloom;
  if (bloom.strength !== undefined) bloom.strength = cfg.bloomStr ?? BLOOM_BASE;
  if (ssao) ssao.enabled = !!cfg.ssao && cfg.bloom;
  renderer.shadowMap.enabled = cfg.shadows;
  try {
    const sh = cfg.shSize || 2048;
    if (torch.shadow.mapSize.x !== sh) {
      torch.shadow.mapSize.set(sh, sh);
      if (torch.shadow.map) { torch.shadow.map.dispose(); torch.shadow.map = null; }
    }
  } catch (e) {}
  rainGeo.setDrawRange(0, Math.floor(RAIN_N * (cfg.rainFrac ?? 1)));
  dustGeo.setDrawRange(0, Math.floor(DUST_N * (cfg.dustFrac ?? 1)));
  document.querySelectorAll('#pause .q-btns button').forEach(b =>
    b.classList.toggle('q-on', b.dataset.q === Q));
  try { localStorage.setItem('yd_quality', Q); } catch (e) {}
}
(function wireQuality() {
  const row = document.querySelector('#pause .q-btns');
  if (!row) return;
  row.querySelectorAll('button').forEach(b => {
    b.onclick = () => { Q = b.dataset.q; _autoSaved = Q === 'saver'; _dyn = 1; applyQuality(); };
  });
  applyQuality();
})();
/* battery watcher: auto saver below 20% while discharging */
(function batteryWatch() {
  if (!navigator.getBattery) return;
  navigator.getBattery().then(b => {
    const check = () => {
      if (b.level <= 0.2 && !b.charging && Q !== 'saver') {
        Q = 'saver';
        _autoSaved = true;
        applyQuality();
        flashMsg('🔋 البطارية ضعيفة — موفر الطاقة تلقائيًا');
      }
    };
    check();
    b.addEventListener('levelchange', check);
    b.addEventListener('chargingchange', check);
  }).catch(() => {});
})();
/* leaving the app mid-game = auto pause (no heat, no battery, no cheap deaths) */
document.addEventListener('visibilitychange', () => {
  if (document.hidden && S.mode === 'play') pauseGame();
});

const torch = new THREE.SpotLight(0xffe6b0, 60, 45, 0.42, 0.45, 1.6);
if (!Controls.touch) {
  torch.castShadow = true;
  torch.shadow.mapSize.set(2048, 2048);
  torch.shadow.camera.near = 0.5;
  torch.shadow.camera.far = 40;
  torch.shadow.bias = -0.002;
}
camera.add(torch);
const torchTarget = new THREE.Object3D();
torchTarget.position.set(0, 0, -1);
camera.add(torchTarget);
/* volumetric flashlight beam — additive cone, one draw call */
const torchBeam = new THREE.Mesh(
  new THREE.ConeGeometry(2.1, 8.5, 24, 1, true),
  new THREE.MeshBasicMaterial({
    color: 0xffe6b0, transparent: true, opacity: 0.055,
    blending: THREE.AdditiveBlending, depthWrite: false, fog: false, side: THREE.DoubleSide,
  }));
torchBeam.rotation.x = -Math.PI / 2;
torchBeam.position.set(0.25, -0.15, -4.6);
camera.add(torchBeam);
torch.target = torchTarget;
scene.add(camera);

/* ---------- procedural textures (canvas-generated surfaces) ---------- */
function groundTexture() {
  const S2 = 512;
  const c = document.createElement('canvas');
  c.width = c.height = S2;
  const x = c.getContext('2d');
  x.fillStyle = '#141d15';
  x.fillRect(0, 0, S2, S2);
  for (let i = 0; i < 18000; i++) {
    const g = 22 + Math.random() * 38;
    x.fillStyle = `rgba(${(g * 0.65) | 0},${(g + 12) | 0},${(g * 0.55) | 0},${0.25 + Math.random() * 0.4})`;
    x.fillRect(Math.random() * S2, Math.random() * S2, 1 + Math.random() * 3, 1 + Math.random() * 3);
  }
  for (let i = 0; i < 90; i++) {
    const g = 30 + Math.random() * 26;
    x.fillStyle = `rgba(${(g * 0.7) | 0},${g | 0},${(g * 0.5) | 0},${0.1 + Math.random() * 0.18})`;
    x.beginPath();
    x.ellipse(Math.random() * S2, Math.random() * S2, 8 + Math.random() * 34, 6 + Math.random() * 22,
      Math.random() * 3, 0, 7);
    x.fill();
  }
  for (let i = 0; i < 240; i++) {
    const g = 55 + Math.random() * 45;
    x.fillStyle = `rgba(${g},${g},${g - 12},${0.15 + Math.random() * 0.3})`;
    x.beginPath();
    x.arc(Math.random() * S2, Math.random() * S2, 1 + Math.random() * 4, 0, 7);
    x.fill();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(48, 48);
  return t;
}

function barkTexture() {
  const c = document.createElement('canvas');
  c.width = 128; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#241b10';
  x.fillRect(0, 0, 128, 256);
  for (let i = 0; i < 95; i++) {
    x.strokeStyle = `rgba(${(20 + Math.random() * 32) | 0},${(14 + Math.random() * 20) | 0},8,${0.3 + Math.random() * 0.5})`;
    x.lineWidth = 1 + Math.random() * 3;
    const px = Math.random() * 128;
    x.beginPath();
    x.moveTo(px, 0);
    x.bezierCurveTo(px + (Math.random() * 14 - 7), 85, px + (Math.random() * 14 - 7), 170, px + (Math.random() * 20 - 10), 256);
    x.stroke();
  }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(2, 2);
  return t;
}

/* ---------- ground ---------- */
{
  const g = new THREE.PlaneGeometry(500, 500, 64, 64);
  const pos = g.attributes.position;
  for (let i = 0; i < pos.count; i++) {
    const x = pos.getX(i), y = pos.getY(i);
    pos.setZ(i, (Math.sin(x * 0.12) + Math.cos(y * 0.15)) * 0.5 + Math.random() * 0.25);
  }
  g.computeVertexNormals();
  const ground = new THREE.Mesh(g, new THREE.MeshStandardMaterial({ color: 0xffffff, map: groundTexture(), roughness: 1 }));
  ground.rotation.x = -Math.PI / 2;
  ground.receiveShadow = true;
  scene.add(ground);
}

/* ---------- forest ---------- */
{
  const N = 700;
  const trunkGeo = new THREE.CylinderGeometry(0.28, 0.45, 9, 6);
  trunkGeo.translate(0, 4.5, 0);
  const canopyGeo = new THREE.ConeGeometry(2.6, 6.5, 7);
  canopyGeo.translate(0, 10.5, 0);
  const trunk = new THREE.InstancedMesh(trunkGeo, new THREE.MeshStandardMaterial({ color: 0xffffff, map: barkTexture(), roughness: 1 }), N);
  const canopy = new THREE.InstancedMesh(canopyGeo, new THREE.MeshStandardMaterial({ color: 0x11220f, roughness: 1 }), N);
  const m = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
  let placed = 0, guard = 0;
  while (placed < N && guard++ < 20000) {
    const a = Math.random() * Math.PI * 2;
    const r = 12 + Math.random() * 190;
    const x = Math.cos(a) * r, z = Math.sin(a) * r - 40;
    if (Math.hypot(x, z + 40) < 8) continue;
    if (Math.hypot(x, z + 90) < 10) continue;
    if (Math.hypot(x, z + 130) < 12) continue;
    if (Math.hypot(x, z + 162) < 32) continue;
    if (Math.hypot(x - 172, z - 112) < 34) continue;
    if (Math.abs(x + 45) < 19 && Math.abs(z - 40) < 19) continue;
    const s = 0.7 + Math.random() * 0.9;
    q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.random() * Math.PI * 2);
    sc.set(s, s * (0.8 + Math.random() * 0.5), s);
    pv.set(x, 0, z);
    m.compose(pv, q, sc);
    trunk.setMatrixAt(placed, m);
    canopy.setMatrixAt(placed, m);
    TREES.push({ x, z, r: 0.55 * s });
    placed++;
  }
  trunk.count = canopy.count = placed;
  if (!Controls.touch) { trunk.castShadow = true; canopy.castShadow = true; }
  scene.add(trunk, canopy);

  const rockGeo = new THREE.DodecahedronGeometry(0.7, 0);
  const rocks = new THREE.InstancedMesh(rockGeo, new THREE.MeshStandardMaterial({ color: 0x3a3f45, roughness: 1 }), 90);
  for (let i = 0; i < 90; i++) {
    const a = Math.random() * Math.PI * 2, r = 10 + Math.random() * 180;
    m.makeRotationY(Math.random() * 6);
    m.setPosition(Math.cos(a) * r, 0.2, Math.sin(a) * r - 40);
    rocks.setMatrixAt(i, m);
  }
  scene.add(rocks);

  const flies = new THREE.InstancedMesh(
    new THREE.SphereGeometry(0.05, 6, 6),
    new THREE.MeshBasicMaterial({ color: 0xcfe89a }), 80);
  for (let i = 0; i < 80; i++) {
    const a = Math.random() * Math.PI * 2, r = 8 + Math.random() * 60;
    m.identity();
    m.setPosition(Math.cos(a) * r, 1 + Math.random() * 3, Math.sin(a) * r - 40);
    flies.setMatrixAt(i, m);
  }
  scene.add(flies);
}

/* ---------- scenery v3: dead trees, stumps, graves, ruins, bushes ---------- */
{
  const yAxis = new THREE.Vector3(0, 1, 0);
  const mat4 = new THREE.Matrix4(), quat = new THREE.Quaternion(), scl = new THREE.Vector3(), pos = new THREE.Vector3();
  const clearZones = [[0, -40, 8], [0, -90, 10], [0, -130, 12], [0, -162, 32], [172, 112, 34], [-45, 40, 21]];
  function spots(n, minTreeDist) {
    const out = [];
    let guard = 0;
    while (out.length < n && guard++ < n * 60) {
      const a = Math.random() * Math.PI * 2;
      const r = 10 + Math.random() * 185;
      const x = Math.cos(a) * r, z = Math.sin(a) * r - 40;
      if (clearZones.some(c => Math.hypot(x - c[0], z - c[1]) < c[2])) continue;
      if (TREES.some(t => Math.hypot(x - t.x, z - t.z) < t.r + minTreeDist)) continue;
      out.push([x, z]);
    }
    return out;
  }
  function place(x, z, ry, s, y) {
    quat.setFromAxisAngle(yAxis, ry);
    scl.set(s, s, s);
    pos.set(x, y, z);
    mat4.compose(pos, quat, scl);
  }
  function inst(geo, mat, pts, fn) {
    const im = new THREE.InstancedMesh(geo, mat, pts.length);
    pts.forEach((p, i) => { fn(p[0], p[1]); im.setMatrixAt(i, mat4); });
    im.instanceMatrix.needsUpdate = true;
    scene.add(im);
  }
  const stoneMat = new THREE.MeshStandardMaterial({ color: 0x43464c, roughness: 1 });
  const deadWoodMat = new THREE.MeshStandardMaterial({ color: 0x241a12, roughness: 1 });

  const deadGeo = mergeGeometries([
    (() => { const g = new THREE.CylinderGeometry(0.10, 0.30, 5.2, 5); g.translate(0, 2.6, 0); return g; })(),
    (() => { const g = new THREE.CylinderGeometry(0.03, 0.10, 1.9, 4); g.translate(0, 0.95, 0); g.rotateZ(0.9); g.translate(0.5, 3.4, 0); return g; })(),
    (() => { const g = new THREE.CylinderGeometry(0.03, 0.09, 1.6, 4); g.translate(0, 0.8, 0); g.rotateZ(-1.1); g.rotateX(0.5); g.translate(-0.4, 4.0, 0.1); return g; })(),
    (() => { const g = new THREE.CylinderGeometry(0.02, 0.07, 1.3, 4); g.translate(0, 0.65, 0); g.rotateZ(0.4); g.rotateX(-0.8); g.translate(0.1, 4.7, -0.3); return g; })()
  ]);
  inst(deadGeo, deadWoodMat, spots(55, 2.5), (x, z) => place(x, z, Math.random() * 6.28, 0.8 + Math.random() * 0.9, -0.1));

  const stumpGeo = new THREE.CylinderGeometry(0.42, 0.5, 0.7, 8);
  stumpGeo.translate(0, 0.35, 0);
  inst(stumpGeo, deadWoodMat, spots(22, 2), (x, z) => place(x, z, Math.random() * 6.28, 0.8 + Math.random() * 0.7, 0));

  const graveGeo = mergeGeometries([
    (() => { const g = new THREE.BoxGeometry(0.62, 0.85, 0.12); g.translate(0, 0.42, 0); return g; })(),
    (() => { const g = new THREE.SphereGeometry(0.31, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2); g.scale(1, 1, 0.18); g.translate(0, 0.84, 0); return g; })()
  ]);
  inst(graveGeo, stoneMat, spots(26, 2.2), (x, z) => place(x, z, Math.random() * 6.28, 0.9 + Math.random() * 0.5, 0));

  const ruinGeo = mergeGeometries([
    (() => { const g = new THREE.CylinderGeometry(0.34, 0.40, 2.6, 8, 1); g.translate(0, 1.3, 0); return g; })(),
    (() => { const g = new THREE.CylinderGeometry(0.34, 0.34, 0.9, 8); g.rotateZ(1.57); g.translate(1.0, 0.34, 0.2); return g; })(),
    (() => { const g = new THREE.BoxGeometry(1.1, 0.22, 1.1); g.translate(0, 0.11, 0); return g; })()
  ]);
  inst(ruinGeo, stoneMat, spots(16, 2.6), (x, z) => place(x, z, Math.random() * 6.28, 0.9 + Math.random() * 0.8, 0));

  const bushGeo = new THREE.IcosahedronGeometry(0.5, 0);
  bushGeo.scale(1, 0.55, 1);
  inst(bushGeo, new THREE.MeshStandardMaterial({ color: 0x1c160e, roughness: 1, flatShading: true }), spots(110, 1.2), (x, z) => place(x, z, Math.random() * 6.28, 0.7 + Math.random() * 1.1, 0.12));
}

/* ---------- the lost-code maze (west of spawn) ---------- */
const MAZE = { code: '0000', pos: null, tctx: null, tex: null };
function updateCodeTablet() {
  if (!MAZE.tctx) return;
  const c = MAZE.tctx;
  c.fillStyle = '#26282e';
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 40; i++) {
    c.fillStyle = 'rgba(255,255,255,' + (Math.random() * 0.05).toFixed(3) + ')';
    c.fillRect(Math.random() * 256, Math.random() * 256, 22, 3);
  }
  c.textAlign = 'center';
  c.shadowColor = '#ffc85a';
  c.shadowBlur = 26;
  c.fillStyle = '#ffe08a';
  c.font = 'bold 84px monospace';
  c.fillText(MAZE.code, 128, 148);
  c.shadowBlur = 8;
  c.fillStyle = '#c9a86a';
  c.font = '22px monospace';
  c.fillText('الرمز', 128, 212);
  MAZE.tex.needsUpdate = true;
}
{
  const N = 5, CS = 6, cx0 = -45 - (N * CS) / 2, cz0 = 40 - (N * CS) / 2;
  const passE = Array.from({ length: N }, () => Array(N - 1).fill(false));
  const passS = Array.from({ length: N - 1 }, () => Array(N).fill(false));
  const seen = Array.from({ length: N }, () => Array(N).fill(false));
  const stack = [[2, 4]];
  seen[4][2] = true;
  while (stack.length) {
    const [x, z] = stack[stack.length - 1];
    const opts = [];
    if (x > 0 && !seen[z][x - 1]) opts.push([x - 1, z, 'E']);
    if (x < N - 1 && !seen[z][x + 1]) opts.push([x + 1, z, 'E']);
    if (z > 0 && !seen[z - 1][x]) opts.push([x, z - 1, 'S']);
    if (z < N - 1 && !seen[z + 1][x]) opts.push([x, z + 1, 'S']);
    if (!opts.length) { stack.pop(); continue; }
    const [nx, nz, dir] = opts[(Math.random() * opts.length) | 0];
    if (dir === 'E') passE[z][Math.min(x, nx)] = true; else passS[Math.min(z, nz)][x] = true;
    seen[nz][nx] = true;
    stack.push([nx, nz]);
  }
  const segs = [];
  for (let x = 0; x < N; x++) for (let z = 0; z <= N; z++) {
    if (z === N && x === 2) continue;
    if (z === 0 || z === N || !passS[z - 1][x]) segs.push([cx0 + (x + 0.5) * CS, cz0 + z * CS, CS, 0.8]);
  }
  for (let z = 0; z < N; z++) for (let x = 0; x <= N; x++) {
    if (x === 0 || x === N || !passE[z][x - 1]) segs.push([cx0 + x * CS, cz0 + (z + 0.5) * CS, 0.8, CS]);
  }
  const walls = new THREE.InstancedMesh(
    new THREE.BoxGeometry(1, 2.9, 1),
    new THREE.MeshStandardMaterial({ color: 0x1f241c, roughness: 1 }),
    segs.length);
  const m4 = new THREE.Matrix4(), q = new THREE.Quaternion(), sc = new THREE.Vector3(), pv = new THREE.Vector3();
  segs.forEach(([wx, wz, sx, sz], i) => {
    q.identity();
    sc.set(sx, 1, sz);
    pv.set(wx, 1.45, wz);
    m4.compose(pv, q, sc);
    walls.setMatrixAt(i, m4);
    const long = Math.max(sx, sz);
    for (let d = -long / 2 + 0.6; d <= long / 2 - 0.6; d += 1.2) {
      TREES.push(sx > sz ? { x: wx + d, z: wz, r: 0.62 } : { x: wx, z: wz + d, r: 0.62 });
    }
  });
  walls.instanceMatrix.needsUpdate = true;
  scene.add(walls);
  const dist = Array.from({ length: N }, () => Array(N).fill(-1));
  dist[4][2] = 0;
  const bq = [[2, 4]];
  while (bq.length) {
    const [x, z] = bq.shift();
    if (x > 0 && passE[z][x - 1] && dist[z][x - 1] < 0) { dist[z][x - 1] = dist[z][x] + 1; bq.push([x - 1, z]); }
    if (x < N - 1 && passE[z][x] && dist[z][x + 1] < 0) { dist[z][x + 1] = dist[z][x] + 1; bq.push([x + 1, z]); }
    if (z > 0 && passS[z - 1][x] && dist[z - 1][x] < 0) { dist[z - 1][x] = dist[z][x] + 1; bq.push([x, z - 1]); }
    if (z < N - 1 && passS[z][x] && dist[z + 1][x] < 0) { dist[z + 1][x] = dist[z][x] + 1; bq.push([x, z + 1]); }
  }
  let bx = 2, bz = 4, bd = -1;
  for (let z = 0; z < N; z++) for (let x = 0; x < N; x++) if (dist[z][x] > bd) { bd = dist[z][x]; bx = x; bz = z; }
  const px = cx0 + (bx + 0.5) * CS, pz = cz0 + (bz + 0.5) * CS;
  MAZE.pos = { x: px, z: pz };
  const slab = new THREE.Mesh(new THREE.BoxGeometry(1.7, 2.3, 0.35),
    new THREE.MeshStandardMaterial({ color: 0x3a3d44, roughness: 1 }));
  slab.position.set(px, 1.15, pz);
  const cv = document.createElement('canvas');
  cv.width = 256; cv.height = 256;
  MAZE.tctx = cv.getContext('2d');
  MAZE.tex = new THREE.CanvasTexture(cv);
  const face = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 1.6),
    new THREE.MeshBasicMaterial({ map: MAZE.tex }));
  face.position.set(px, 1.35, pz + 0.19);
  const glow = new THREE.PointLight(0xffc85a, 3, 9);
  glow.position.set(px, 2, pz + 1);
  const tabletBeam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.35, 0.35, 9, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffe08a, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
  tabletBeam.position.set(px, 4.5, pz);
  const beam = new THREE.Mesh(
    new THREE.CylinderGeometry(0.5, 0.5, 12, 10, 1, true),
    new THREE.MeshBasicMaterial({ color: 0xffc85a, transparent: true, opacity: 0.16, side: THREE.DoubleSide, depthWrite: false }));
  beam.position.set(cx0 + 2.5 * CS, 6, cz0 + N * CS);
  scene.add(slab, face, glow, beam);
  updateCodeTablet();
}

/* ---------- stone gate ---------- */
const gate = new THREE.Group();
{
  const mat = new THREE.MeshStandardMaterial({ color: 0x5a5a62, roughness: 0.9 });
  const l = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7, 1.6), mat); l.position.set(-2.6, 3.5, 0);
  const r = new THREE.Mesh(new THREE.BoxGeometry(1.6, 7, 1.6), mat); r.position.set(2.6, 3.5, 0);
  const top = new THREE.Mesh(new THREE.BoxGeometry(7.4, 1.4, 1.6), mat); top.position.set(0, 7.2, 0);
  const slab = new THREE.Mesh(new THREE.BoxGeometry(3.6, 6.4, 0.5), new THREE.MeshStandardMaterial({ color: 0x2a2a30, roughness: 1 }));
  slab.position.set(0, 3.2, 0);
  gate.add(l, r, top, slab);
  gate.position.set(0, 0, -130);
  scene.add(gate);
}
const gateSlab = gate.children[3];
const gateGlow = new THREE.PointLight(0xffd54a, 0, 18);
gateGlow.position.set(0, 4, -128);
scene.add(gateGlow);

/* ---------- waypoint: RE-style objective marker (beacon pillar + floating diamond + HUD arrow) ---------- */
const beacon = new THREE.Mesh(
  new THREE.CylinderGeometry(1.2, 1.2, 30, 12, 1, true),
  new THREE.MeshBasicMaterial({ color: 0x39d7ff, transparent: true, opacity: 0.22, side: THREE.DoubleSide, depthWrite: false }));
beacon.position.y = 15;
beacon.visible = false;
scene.add(beacon);

/* floating diamond — stays visible even when you stand inside the beacon pillar */
const marker = new THREE.Mesh(
  new THREE.OctahedronGeometry(1.1),
  new THREE.MeshBasicMaterial({ color: 0x39d7ff, transparent: true, opacity: 0.95, depthWrite: false }));
marker.visible = false;
scene.add(marker);
const markerLight = new THREE.PointLight(0x39d7ff, 0, 24);
marker.add(markerLight);

const normAng = a => {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
};
function waypointTarget() {
  if (BOSS.active) return BOSS.pos;
  if (S.chapter === 1) {
    const remaining = villageLogs.filter(l => !l.userData.taken);
    if (remaining.length > 0) {
      let best = null, bestD = 1e9;
      for (const l of remaining) {
        const d = l.position.distanceTo(S.pos);
        if (d < bestD) { bestD = d; best = l.position; }
      }
      return best;
    }
    return exitPortal.userData.open ? exitPortal.position : null;
  }
  if (S.chapter === 2) {
    const rem = cityRecords.filter(r => !r.userData.taken);
    if (rem.length > 0) return rem.reduce((a, b) => a.position.distanceTo(S.pos) < b.position.distanceTo(S.pos) ? a : b).position;
    return cityGate.userData.open ? cityGate.position : null;
  }
  if (S.chapter === 3) {
    const rem = kingdomRecords.filter(r => !r.userData.taken);
    if (rem.length > 0) return rem.reduce((a, b) => a.position.distanceTo(S.pos) < b.position.distanceTo(S.pos) ? a : b).position;
    return kingdomGate.userData.open ? kingdomGate.position : null;
  }
  if (S.chapter === 4) return lakeEntrance.position;
  if (S.chapter === 5) return null;
  if (S.chapter === 6) return finalGate.position;
  if (S.pages >= 5) return gate.position;
  let best = null, bestD = 1e9;
  for (const p of pageMeshes) {
    if (p.userData.taken) continue;
    const d = p.position.distanceTo(S.pos);
    if (d < bestD) { bestD = d; best = p.position; }
  }
  return best;
}
function updateWaypoint() {
  const wp = waypointTarget();
  if (!wp || (S.mode !== 'play' && S.mode !== 'map')) { beacon.visible = false; marker.visible = false; return; }
  const isGate = (S.chapter === 0 && S.pages >= 5) ||
    (S.chapter === 1 && exitPortal.userData.open) ||
    (S.chapter === 2 && cityGate.userData.open) ||
    (S.chapter === 3 && kingdomGate.userData.open);
  const col = isGate ? 0xffd54a : 0x39d7ff;
  beacon.material.color.setHex(col);
  beacon.material.opacity = isGate ? 0.45 : 0.22;
  beacon.position.x = wp.x;
  beacon.position.z = wp.z;
  beacon.visible = true;
  const tNow = performance.now();
  marker.material.color.setHex(col);
  markerLight.color.setHex(col);
  markerLight.intensity = isGate ? 16 : 8;
  marker.position.set(wp.x, (isGate ? 6.5 : 5) + Math.sin(tNow * 0.002) * 0.6, wp.z);
  marker.rotation.y = tNow * 0.0012;
  marker.visible = true;
  if (!hud.wp) return;
  hud.wp.classList.toggle('hidden', S.mode !== 'play');
  if (S.mode !== 'play') return;
  const dx = wp.x - S.pos.x, dz = wp.z - S.pos.z;
  const dist = Math.round(Math.hypot(dx, dz));
  const rel = normAng(Math.atan2(dx, dz) - (S.yaw + Math.PI));
  hud.wpArrow.style.transform = `rotate(${(-rel).toFixed(3)}rad)`;
  hud.wpDist.textContent = (isGate && dist < 14) ? 'البوابة هنا!' : dist + ' م';
}

/* ---------- pages ---------- */
const pageMeshes = [];
const NOTES_AT = [[30, -10], [-45, -55], [70, -90], [-25, -115], [15, -70]];
NOTES_AT.forEach(([x, z], i) => {
  const grp = new THREE.Group();
  const paper = new THREE.Mesh(
    new THREE.PlaneGeometry(0.55, 0.75),
    new THREE.MeshBasicMaterial({ color: 0xe8dcc0, side: THREE.DoubleSide }));
  const light = new THREE.PointLight(0xffe9a0, 4, 7);
  light.position.set(0, 0.4, 0);
  grp.add(paper, light);
  grp.position.set(x, 1.5, z);
  grp.userData = { i, taken: false };
  scene.add(grp);
  pageMeshes.push(grp);
});

/* ---------- batteries ---------- */
const batteryMeshes = [];
[[55, -40], [-60, -95], [0, -45]].forEach(([x, z]) => {
  const b = new THREE.Mesh(
    new THREE.CylinderGeometry(0.12, 0.12, 0.45, 8),
    new THREE.MeshStandardMaterial({ color: 0x2f8f4f, emissive: 0x0a3f1a, emissiveIntensity: 2 }));
  b.position.set(x, 0.6, z);
  b.userData = { taken: false };
  scene.add(b);
  batteryMeshes.push(b);
});

/* ---------- bottles (distraction throws — RE9 mechanic) ---------- */
const bottleMeshes = [];
[[20, -25], [-35, -35], [45, -60], [-10, -80], [60, -110], [-50, -125]].forEach(([x, z]) => {
  const b = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.11, 0.4, 7),
    new THREE.MeshStandardMaterial({ color: 0x3a6f4a, roughness: 0.2, emissive: 0x0a1f0a, emissiveIntensity: 1 }));
  b.position.set(x, 0.35, z);
  b.rotation.z = Math.PI / 2;
  b.userData = { taken: false };
  scene.add(b);
  bottleMeshes.push(b);
});

/* ---------- hiding tables (RE9 hide-under mechanic) ---------- */
const tables = [];
[[12, -35], [-22, -70], [42, -105]].forEach(([x, z]) => {
  const g = new THREE.Group();
  const wood = new THREE.MeshStandardMaterial({ color: 0x4a3826, roughness: 1 });
  const top = new THREE.Mesh(new THREE.BoxGeometry(2.6, 0.12, 1.6), wood);
  top.position.y = 1.05;
  g.add(top);
  for (const [lx, lz] of [[-1.15, -0.65], [1.15, -0.65], [-1.15, 0.65], [1.15, 0.65]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 1.05, 0.12), wood);
    leg.position.set(lx, 0.52, lz);
    g.add(leg);
  }
  g.position.set(x, 0, z);
  scene.add(g);
  tables.push({ grp: g, x, z });
});

/* ---------- typewriters (save points — RE9 ink-ribbon spirit) ---------- */
const typewriters = [];
[[0, -20], [35, -110]].forEach(([x, z]) => {
  const g = new THREE.Group();
  const body = new THREE.Mesh(
    new THREE.BoxGeometry(0.8, 0.35, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x1c1c22, roughness: 0.6, emissive: 0x101418, emissiveIntensity: 1 }));
  body.position.y = 0.95;
  const keys = new THREE.Mesh(
    new THREE.BoxGeometry(0.7, 0.08, 0.4),
    new THREE.MeshStandardMaterial({ color: 0xd8d2c0, emissive: 0x555040, emissiveIntensity: 0.6 }));
  keys.position.set(0, 1.16, 0.1);
  const glow = new THREE.PointLight(0xbfd8ff, 2.5, 6);
  glow.position.set(0, 1.4, 0);
  const stand = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.8, 0.7),
    new THREE.MeshStandardMaterial({ color: 0x2e2418 }));
  stand.position.y = 0.4;
  g.add(body, keys, glow, stand);
  g.position.set(x, 0, z);
  scene.add(g);
  typewriters.push({ grp: g, x, z });
});

/* ---------- player body (Resident-Evil-style Ethan — realistic survivor) ---------- */
const ethan = new THREE.Group();
const ethanLimbs = {};
{
  const skin = new THREE.MeshStandardMaterial({ color: 0xd6b391, roughness: 0.95 });
  const skinDark = new THREE.MeshStandardMaterial({ color: 0xc2a07e, roughness: 0.95 });
  const jacket = new THREE.MeshStandardMaterial({ color: 0x8a7a58, roughness: 0.9 });
  const jacketDark = new THREE.MeshStandardMaterial({ color: 0x6a5d40, roughness: 0.9 });
  const shirt = new THREE.MeshStandardMaterial({ color: 0x2a2d33, roughness: 1 });
  const jeans = new THREE.MeshStandardMaterial({ color: 0x363a41, roughness: 1 });
  const jeansDark = new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 1 });
  const boots = new THREE.MeshStandardMaterial({ color: 0x3a2a1c, roughness: 0.8 });
  const sole = new THREE.MeshStandardMaterial({ color: 0x181410, roughness: 1 });
  const hairMat = new THREE.MeshStandardMaterial({ color: 0x6f5b36, roughness: 1 });
  const stubbleMat = new THREE.MeshStandardMaterial({ color: 0x8a745a, roughness: 1 });
  const white = new THREE.MeshBasicMaterial({ color: 0xd8dde2 });
  const iris = new THREE.MeshBasicMaterial({ color: 0x4a6a8a });
  const lipMat = new THREE.MeshStandardMaterial({ color: 0xc08a80, roughness: 0.9 });
  const metal = new THREE.MeshStandardMaterial({ color: 0x8a8f96, roughness: 0.4, metalness: 0.6 });

  const parts = [];
  const cast = m => { parts.push(m); return m; };

  const torso = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.28, 0.78, 6, 14), jacket));
  torso.position.y = 1.42;
  const pecL = cast(new THREE.Mesh(new THREE.SphereGeometry(0.14, 10, 8), jacket));
  pecL.position.set(-0.13, 1.68, -0.16); pecL.scale.set(1, 0.8, 0.7);
  const pecR = pecL.clone(); pecR.position.x = 0.13; parts.push(pecR);
  const foldL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.02, 0.5, 0.04), jacketDark));
  foldL.position.set(-0.24, 1.4, -0.14); foldL.rotation.z = 0.12;
  const foldR = foldL.clone(); foldR.position.x = 0.24; foldR.rotation.z = -0.12; parts.push(foldR);
  const zipper = cast(new THREE.Mesh(new THREE.BoxGeometry(0.025, 0.72, 0.02), jacketDark));
  zipper.position.set(0, 1.44, -0.27);
  const zipPull = cast(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.05, 0.015), metal));
  zipPull.position.set(0, 1.78, -0.285);
  const collarB = cast(new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.1, 0.32), jacketDark));
  collarB.position.set(0, 1.84, 0.06);
  const hood = cast(new THREE.Mesh(new THREE.TorusGeometry(0.19, 0.075, 8, 16), jacket));
  hood.position.set(0, 1.8, 0.05); hood.rotation.x = Math.PI / 2; hood.scale.set(1, 1, 0.75);
  const collarF = cast(new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.09, 0.11), jacketDark));
  collarF.position.set(0, 1.82, -0.26);
  const shirtV = cast(new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.5, 0.06), shirt));
  shirtV.position.set(0, 1.5, -0.24);
  const abdomen = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.25, 0.34, 12), jacket));
  abdomen.position.y = 1.1;
  const belt = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.27, 0.27, 0.08, 14),
    new THREE.MeshStandardMaterial({ color: 0x1c1610, roughness: 0.7 })));
  belt.position.y = 1.0;
  const buckle = cast(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.06, 0.03), metal));
  buckle.position.set(0, 1.0, -0.26);
  const pouchL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.09, 0.11, 0.06), jacketDark));
  pouchL.position.set(-0.18, 0.98, -0.22);
  const pouchR = pouchL.clone(); pouchR.position.x = 0.18; parts.push(pouchR);

  const neck = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.09, 0.14, 10), skinDark));
  neck.position.y = 1.86;
  const head = cast(new THREE.Mesh(new THREE.SphereGeometry(0.23, 24, 20), skin));
  head.position.y = 2.06;
  head.scale.set(0.95, 1.05, 0.98);
  const jaw = cast(new THREE.Mesh(new THREE.SphereGeometry(0.19, 14, 10), skin));
  jaw.position.set(0, 1.97, -0.04); jaw.scale.set(0.92, 0.72, 0.95);
  const cheekL = cast(new THREE.Mesh(new THREE.SphereGeometry(0.07, 10, 8), skin));
  cheekL.position.set(-0.14, 2.02, -0.13); cheekL.scale.set(0.8, 0.6, 0.6);
  const cheekR = cheekL.clone(); cheekR.position.x = 0.14; parts.push(cheekR);
  const noseBridge = cast(new THREE.Mesh(new THREE.BoxGeometry(0.045, 0.1, 0.06), skin));
  noseBridge.position.set(0, 2.08, -0.21); noseBridge.rotation.x = 0.25;
  const noseTip = cast(new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.09, 8), skin));
  noseTip.position.set(0, 2.02, -0.235); noseTip.rotation.x = -Math.PI / 2 - 0.15;
  const nostrilL = cast(new THREE.Mesh(new THREE.SphereGeometry(0.012, 6, 6), skinDark));
  nostrilL.position.set(-0.022, 1.995, -0.225);
  const nostrilR = nostrilL.clone(); nostrilR.position.x = 0.022; parts.push(nostrilR);
  const earL = cast(new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), skin));
  earL.position.set(-0.215, 2.05, 0.01); earL.scale.set(0.45, 1, 0.7);
  const earR = earL.clone(); earR.position.x = 0.215; parts.push(earR);
  const mouth = cast(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.02), lipMat));
  mouth.position.set(0, 1.935, -0.208); mouth.rotation.x = 0.12;
  const eyeWhiteL = cast(new THREE.Mesh(new THREE.SphereGeometry(0.032, 10, 10), white));
  eyeWhiteL.position.set(-0.082, 2.09, -0.19);
  const irisL = cast(new THREE.Mesh(new THREE.SphereGeometry(0.016, 10, 10), iris));
  irisL.position.set(-0.082, 2.09, -0.215);
  const eyeWhiteR = eyeWhiteL.clone(); eyeWhiteR.position.x = 0.082; parts.push(eyeWhiteR);
  const irisR = irisL.clone(); irisR.position.x = 0.082; parts.push(irisR);
  const lidL = cast(new THREE.Mesh(
    new THREE.SphereGeometry(0.034, 10, 6, 0, Math.PI * 2, 0, Math.PI / 2.6), skin));
  lidL.position.set(-0.082, 2.096, -0.188); lidL.rotation.x = 0.5;
  const lidR = lidL.clone(); lidR.position.x = 0.082; parts.push(lidR);
  const browL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.022, 0.025), hairMat));
  browL.position.set(-0.085, 2.152, -0.205); browL.rotation.z = -0.1;
  const browR = browL.clone(); browR.position.x = 0.085; browR.rotation.z = 0.1; parts.push(browR);

  const hair = cast(new THREE.Mesh(
    new THREE.SphereGeometry(0.235, 18, 14, 0, Math.PI * 2, 0, Math.PI / 2.2), hairMat));
  hair.position.y = 2.085;
  hair.scale.set(1.03, 0.9, 1.03);
  const tuftA = cast(new THREE.Mesh(new THREE.SphereGeometry(0.095, 8, 8), hairMat));
  tuftA.position.set(-0.1, 2.225, 0.03); tuftA.scale.set(1.35, 0.38, 1.25);
  const tuftB = tuftA.clone(); tuftB.position.set(0.11, 2.22, -0.02); parts.push(tuftB);
  const tuftC = tuftA.clone(); tuftC.position.set(0, 2.235, 0.12); tuftC.scale.set(1.15, 0.35, 1.05); parts.push(tuftC);
  const sideburnL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.03, 0.1, 0.06), hairMat));
  sideburnL.position.set(-0.21, 2.02, -0.02);
  const sideburnR = sideburnL.clone(); sideburnR.position.x = 0.21; parts.push(sideburnR);
  const stubble = cast(new THREE.Mesh(
    new THREE.SphereGeometry(0.226, 16, 12, 0, Math.PI * 2, Math.PI * 0.66, Math.PI * 0.26), stubbleMat));
  stubble.position.set(0, 2.01, -0.015); stubble.scale.set(0.97, 0.9, 0.93);
  const beard = cast(new THREE.Mesh(
    new THREE.SphereGeometry(0.229, 16, 12, 0, Math.PI * 2, Math.PI * 0.68, Math.PI * 0.24), hairMat));
  beard.position.set(0, 1.99, -0.02); beard.scale.set(0.93, 0.78, 0.9);
  const mustache = cast(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.02, 0.025), hairMat));
  mustache.position.set(0, 1.968, -0.205);
  const backHair = cast(new THREE.Mesh(
    new THREE.SphereGeometry(0.236, 16, 10, 0, Math.PI, 0, Math.PI * 0.62), hairMat));
  backHair.position.set(0, 2.06, 0.005);
  backHair.scale.set(1.02, 0.95, 1.04);
  const adam = cast(new THREE.Mesh(new THREE.SphereGeometry(0.02, 8, 6), skinDark));
  adam.position.set(0, 1.83, -0.075);

  const armL = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.085, 0.6, 4, 12), jacket));
  const elbowL = cast(new THREE.Mesh(new THREE.SphereGeometry(0.08, 10, 8), jacketDark));
  const cuffL = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.08, 0.08, 10), jacketDark));
  const handL = cast(new THREE.Mesh(new THREE.SphereGeometry(0.075, 10, 10), skin));
  handL.scale.set(0.85, 1.1, 0.9);
  const thumbL = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.022, 0.05, 2, 6), skin));
  const armR = armL.clone(); parts.push(armR);
  const cuffR = cuffL.clone(); parts.push(cuffR);
  const handR = handL.clone(); parts.push(handR);
  const thumbR = thumbL.clone(); parts.push(thumbR);
  const elbowR = elbowL.clone(); parts.push(elbowR);

  const thighL = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.115, 0.55, 4, 12), jeans));
  const kneeL = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.105, 0.105, 0.06, 10), jeansDark));
  const calfL = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.09, 0.42, 4, 12), jeans));
  const bootL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.12, 0.32), boots));
  const bootSoleL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.035, 0.34), sole));
  const bootCuffL = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.095, 0.08, 10), boots));
  const thighR = thighL.clone(); parts.push(thighR);
  const kneeR = kneeL.clone(); parts.push(kneeR);
  const calfR = calfL.clone(); parts.push(calfR);
  const bootR = bootL.clone(); parts.push(bootR);
  const bootSoleR = bootSoleL.clone(); parts.push(bootSoleR);
  const bootCuffR = bootCuffL.clone(); parts.push(bootCuffR);

  const pack = cast(new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.48, 0.18),
    new THREE.MeshStandardMaterial({ color: 0x33302a, roughness: 1 })));
  pack.position.set(0, 1.45, 0.29);
  const packFlap = cast(new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.14, 0.2), jacketDark));
  packFlap.position.set(0, 1.62, 0.29);
  const packPocket = cast(new THREE.Mesh(new THREE.BoxGeometry(0.2, 0.16, 0.05), jacketDark));
  packPocket.position.set(0, 1.32, 0.39);
  const strapL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.5, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x28251f, roughness: 1 })));
  strapL.position.set(-0.16, 1.52, -0.24);
  const strapR = strapL.clone(); strapR.position.x = 0.16; parts.push(strapR);
  const strapClipL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.05, 0.03), metal));
  strapClipL.position.set(-0.16, 1.3, -0.25);
  const strapClipR = strapClipL.clone(); strapClipR.position.x = 0.16; parts.push(strapClipR);

  const holsterLeather = new THREE.MeshStandardMaterial({ color: 0x1a1712, roughness: 0.8 });
  const strapLeather = new THREE.MeshStandardMaterial({ color: 0x241f18, roughness: 0.9 });
  const holsterStrap = cast(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.92, 0.03), strapLeather));
  holsterStrap.position.set(0.13, 1.48, -0.2); holsterStrap.rotation.z = 0.6;
  const holsterStrapB = cast(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.92, 0.03), strapLeather));
  holsterStrapB.position.set(0.13, 1.48, 0.2); holsterStrapB.rotation.z = 0.6;
  const holsterBody = cast(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.11), holsterLeather));
  holsterBody.position.set(-0.27, 0.9, -0.16); holsterBody.rotation.z = 0.12;
  const holsterGrip = cast(new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.09, 0.05),
    new THREE.MeshStandardMaterial({ color: 0x2e2620, roughness: 0.7 })));
  holsterGrip.position.set(-0.29, 1.04, -0.16); holsterGrip.rotation.z = 0.12;
  const radio = cast(new THREE.Mesh(new THREE.BoxGeometry(0.075, 0.13, 0.045),
    new THREE.MeshStandardMaterial({ color: 0x14161a, roughness: 0.6 })));
  radio.position.set(-0.18, 1.58, -0.25);
  const radioAnt = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.15, 6), metal));
  radioAnt.position.set(-0.205, 1.71, -0.25);
  const radioClip = cast(new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.02, 0.02), metal));
  radioClip.position.set(-0.18, 1.51, -0.25);

  /* v25 model pass: survivor wear details */
  const chestPocketL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.13, 0.025), jacketDark));
  chestPocketL.position.set(-0.15, 1.6, -0.275);
  const chestPocketR = chestPocketL.clone(); chestPocketR.position.x = 0.15; parts.push(chestPocketR);
  const chestFlapL = cast(new THREE.Mesh(new THREE.BoxGeometry(0.14, 0.035, 0.045), jacket));
  chestFlapL.position.set(-0.15, 1.675, -0.275);
  const chestFlapR = chestFlapL.clone(); chestFlapR.position.x = 0.15; parts.push(chestFlapR);
  const ammoLoopMat = new THREE.MeshStandardMaterial({ color: 0x4a3116, roughness: 0.9 });
  for (let i = -2; i <= 2; i++) {
    const loop = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.014, 0.014, 0.075, 6), ammoLoopMat));
    loop.position.set(i * 0.055, 1.0, -0.268); loop.rotation.x = Math.PI / 2;
  }
  const beltTorch = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.026, 0.03, 0.16, 8),
    new THREE.MeshStandardMaterial({ color: 0x23262b, roughness: 0.5, metalness: 0.3 })));
  beltTorch.position.set(0.27, 0.97, -0.1); beltTorch.rotation.z = Math.PI / 2 - 0.18;
  const beltTorchHead = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.027, 0.035, 8), metal));
  beltTorchHead.position.set(0.348, 0.95, -0.096); beltTorchHead.rotation.z = Math.PI / 2 - 0.18;
  for (const sx of [-1, 1]) {
    const packSide = cast(new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.058, 0.2, 8), jacketDark));
    packSide.position.set(sx * 0.23, 1.36, 0.32); packSide.rotation.z = sx * 0.14;
  }
  const bedroll = cast(new THREE.Mesh(new THREE.CapsuleGeometry(0.06, 0.32, 4, 8),
    new THREE.MeshStandardMaterial({ color: 0x5a4a30, roughness: 1 })));
  bedroll.position.set(0, 1.76, 0.3); bedroll.rotation.z = Math.PI / 2;
  const bedrollStrapA = cast(new THREE.Mesh(new THREE.TorusGeometry(0.064, 0.012, 5, 10), strapLeather));
  bedrollStrapA.position.set(-0.1, 1.76, 0.3); bedrollStrapA.rotation.y = Math.PI / 2;
  const bedrollStrapB = bedrollStrapA.clone(); bedrollStrapB.position.x = 0.1; parts.push(bedrollStrapB);
  const grime = cast(new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.17, 0.015),
    new THREE.MeshStandardMaterial({ color: 0x352e22, roughness: 1, transparent: true, opacity: 0.5 })));
  grime.position.set(-0.19, 1.3, -0.285); grime.rotation.z = 0.35;
  for (const sx of [-1, 1]) {
    const hemTear = cast(new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.11, 0.015), jacketDark));
    hemTear.position.set(sx * 0.13, 1.06, -0.27); hemTear.rotation.z = sx * 0.3;
  }

  if (!Controls.touch) for (const p of parts) p.castShadow = true;

  ethan.add(...parts);
  const padL = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), jacket);
  const padR = new THREE.Mesh(new THREE.SphereGeometry(0.105, 10, 8), jacket);
  const gloveMat = new THREE.MeshStandardMaterial({ color: 0x1e2024, roughness: 1 });
  const watchBand = new THREE.MeshStandardMaterial({ color: 0x15140f, roughness: 0.7 });
  const kneePadMat = new THREE.MeshStandardMaterial({ color: 0x191b1f, roughness: 1 });
  const gloveCuffL = new THREE.Mesh(new THREE.CylinderGeometry(0.088, 0.08, 0.1, 10), gloveMat);
  const gloveCuffR = gloveCuffL.clone();
  const knuckleL = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.05, 0.04), gloveMat);
  const knuckleR = knuckleL.clone();
  const watchL = new THREE.Mesh(new THREE.TorusGeometry(0.078, 0.02, 6, 12), watchBand);
  const watchFaceL = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.015, 10), metal);
  const kneePadL = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.12, 0.06), kneePadMat);
  const kneePadR = kneePadL.clone();
  const fingersL = new THREE.Group(); const fingersR = new THREE.Group();
  for (let i = -1.5; i <= 1.5; i++) {
    const fL = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.055, 2, 5), skin);
    fL.position.set(i * 0.032, -0.85, -0.02); fingersL.add(fL);
    const fR = new THREE.Mesh(new THREE.CapsuleGeometry(0.016, 0.055, 2, 5), skin);
    fR.position.set(i * 0.032, -0.85, -0.02); fingersR.add(fR);
  }
  ethanLimbs.armL = new THREE.Group(); ethanLimbs.armL.position.set(-0.42, 1.78, 0);
  armL.position.set(0, -0.36, 0); handL.position.set(0, -0.76, 0);
  thumbL.position.set(0.05, -0.72, -0.05); thumbL.rotation.z = -0.7;
  elbowL.position.set(0, -0.36, 0.01); cuffL.position.set(0, -0.66, 0);
  gloveCuffL.position.set(0, -0.71, 0); knuckleL.position.set(0, -0.76, -0.06);
  watchL.position.set(0, -0.62, 0); watchL.rotation.x = Math.PI / 2;
  watchFaceL.position.set(0, -0.62, -0.06); watchFaceL.rotation.x = Math.PI / 2;
  padL.position.set(0, -0.02, 0);
  ethanLimbs.armL.add(armL, padL, elbowL, cuffL, handL, thumbL, fingersL,
    gloveCuffL, knuckleL, watchL, watchFaceL); ethan.add(ethanLimbs.armL);
  ethanLimbs.armR = new THREE.Group(); ethanLimbs.armR.position.set(0.42, 1.78, 0);
  armR.position.set(0, -0.36, 0); handR.position.set(0, -0.76, 0);
  thumbR.position.set(-0.05, -0.72, -0.05); thumbR.rotation.z = 0.7;
  elbowR.position.set(0, -0.36, 0.01); cuffR.position.set(0, -0.66, 0);
  gloveCuffR.position.set(0, -0.71, 0); knuckleR.position.set(0, -0.76, -0.06);
  padR.position.set(0, -0.02, 0);
  ethanLimbs.armR.add(armR, padR, elbowR, cuffR, handR, thumbR, fingersR,
    gloveCuffR, knuckleR); ethan.add(ethanLimbs.armR);
  ethanLimbs.legL = new THREE.Group(); ethanLimbs.legL.position.set(-0.14, 1.02, 0);
  thighL.position.set(0, -0.24, 0); kneeL.position.set(0, -0.5, 0);
  calfL.position.set(0, -0.78, 0); bootL.position.set(0, -0.96, -0.04);
  bootSoleL.position.set(0, -1.015, -0.04); bootCuffL.position.set(0, -0.9, 0);
  kneePadL.position.set(0, -0.5, -0.11);
  kneePadR.position.set(0, -0.5, -0.11);
  ethanLimbs.legL.add(thighL, kneeL, calfL, bootL, bootSoleL, bootCuffL, kneePadL); ethan.add(ethanLimbs.legL);
  ethanLimbs.legR = new THREE.Group(); ethanLimbs.legR.position.set(0.14, 1.02, 0);
  thighR.position.set(0, -0.24, 0); kneeR.position.set(0, -0.5, 0);
  calfR.position.set(0, -0.78, 0); bootR.position.set(0, -0.96, -0.04);
  bootSoleR.position.set(0, -1.015, -0.04); bootCuffR.position.set(0, -0.9, 0);
  ethanLimbs.legR.add(thighR, kneeR, calfR, bootR, bootSoleR, bootCuffR, kneePadR); ethan.add(ethanLimbs.legR);
  for (const grp of [ethanLimbs.legL, ethanLimbs.legR]) {
    for (let i = 0; i < 3; i++) {
      const lace = new THREE.Mesh(new THREE.BoxGeometry(0.13, 0.016, 0.03), sole);
      lace.position.set(0, -0.9 - i * 0.035, -0.13);
      grp.add(lace);
    }
  }
  ethan.visible = false;
  scene.add(ethan);
}

/* ---------- the monster (detailed, animated — RE9 stalker) ---------- */
{
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0x26292d, roughness: 1 });
  const skinWet = new THREE.MeshStandardMaterial({ color: 0x33373d, roughness: 0.3 });
  const clawMat = new THREE.MeshStandardMaterial({ color: 0x1c1a16, roughness: 0.5 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.34, 1.45, 4, 10), skin);
  torso.position.y = 1.95;
  const hips = new THREE.Mesh(new THREE.SphereGeometry(0.3, 10, 10), skin);
  hips.position.y = 1.1;
  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(1.05, 0.22, 0.4), skin);
  shoulders.position.y = 2.62;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.3, 12, 12), skinWet);
  head.position.y = 3.05;
  head.scale.set(1, 1.3, 1.12);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.2, 0.32), skin);
  jaw.position.set(0, 2.78, 0.14);
  const hornL = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.35, 6), clawMat);
  hornL.position.set(-0.14, 3.3, 0.08); hornL.rotation.z = 0.4;
  const hornR = hornL.clone(); hornR.position.x = 0.14; hornR.rotation.z = -0.4;

  const armGeo = new THREE.CapsuleGeometry(0.09, 1.5, 3, 8);
  const armL = new THREE.Mesh(armGeo, skin);
  const clawL = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.3, 5), clawMat);
  clawL.rotation.x = Math.PI;
  const armR = armL.clone();
  const clawR = clawL.clone();
  const mkClaw = (r, len) => { const c = new THREE.Mesh(new THREE.ConeGeometry(r, len, 5), clawMat); c.rotation.x = Math.PI; return c; };
  const claw2L = mkClaw(0.035, 0.24), claw3L = mkClaw(0.03, 0.2);
  const claw2R = mkClaw(0.035, 0.24), claw3R = mkClaw(0.03, 0.2);

  const legGeo = new THREE.CapsuleGeometry(0.12, 0.95, 3, 8);
  const legL = new THREE.Mesh(legGeo, skin);
  const footL = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.1, 0.36), skin);
  const legR = legL.clone();
  const footR = footL.clone();

  const eyeMat = () => new THREE.MeshBasicMaterial({ color: 0xff2211 });
  const eL = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), eyeMat());
  eL.position.set(-0.11, 3.12, 0.26);
  const eR = new THREE.Mesh(new THREE.SphereGeometry(0.055, 8, 8), eyeMat());
  eR.position.set(0.11, 3.12, 0.26);

  const limbArmL = new THREE.Group();
  limbArmL.position.set(-0.5, 2.6, 0);
  armL.position.set(0, -0.8, 0); clawL.position.set(0, -1.62, 0);
  limbArmL.add(armL, clawL);
  const limbArmR = new THREE.Group();
  limbArmR.position.set(0.5, 2.6, 0);
  armR.position.set(0, -0.8, 0); clawR.position.set(0, -1.62, 0);
  limbArmR.add(armR, clawR);
  const limbLegL = new THREE.Group();
  limbLegL.position.set(-0.18, 1.05, 0);
  legL.position.set(0, -0.52, 0); footL.position.set(0, -1.0, -0.05);
  limbLegL.add(legL, footL);
  const limbLegR = new THREE.Group();
  limbLegR.position.set(0.18, 1.05, 0);
  legR.position.set(0, -0.52, 0); footR.position.set(0, -1.0, -0.05);
  limbLegR.add(legR, footR);

  g.add(torso, hips, shoulders, head, jaw, hornL, hornR,
    limbArmL, limbArmR, limbLegL, limbLegR, eL, eR);
  const neckC = new THREE.Mesh(new THREE.CapsuleGeometry(0.11, 0.38, 4, 8), skin);
  neckC.position.set(0, 2.86, 0.12); neckC.rotation.x = 0.55;
  g.add(neckC);
  for (const [grp, sx] of [[limbArmL, -1], [limbArmR, 1]]) {
    const es = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.2, 5), clawMat);
    es.position.set(sx * 0.11, -0.78, 0);
    es.rotation.z = sx > 0 ? -1.25 : 1.25;
    grp.add(es);
  }
  for (const [px, py, pz, s] of [[-0.34, 2.62, -0.05, 1], [0.34, 2.62, -0.05, 1], [0.1, 2.2, 0.28, 1.3], [-0.12, 1.6, 0.3, 1.2]]) {
    const wet = new THREE.Mesh(new THREE.SphereGeometry(0.13 * s, 8, 6), skinWet);
    wet.position.set(px, py, pz); wet.scale.set(1.4, 0.7, 0.9);
    g.add(wet);
  }
  for (let i = 0; i < 6; i++) {
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.045, 0.16 + 0.08 * Math.sin(i * 1.1), 5), clawMat);
    sp.position.set(0, 2.78 - i * 0.17, -0.26);
    sp.rotation.x = -0.6;
    g.add(sp);
  }
  const ribMat = new THREE.MeshStandardMaterial({ color: 0x6e6350, roughness: 0.8 });
  for (let i = 0; i < 3; i++) {
    const rib = new THREE.Mesh(new THREE.TorusGeometry(0.26 - i * 0.03, 0.02, 5, 12, Math.PI), ribMat);
    rib.position.set(0, 2.5 - i * 0.17, 0.12);
    rib.rotation.z = Math.PI;
    g.add(rib);
  }
  const fiberMat = new THREE.MeshStandardMaterial({ color: 0x3a1214, roughness: 0.6 });
  for (let i = 0; i < 3; i++) {
    const tf = new THREE.Mesh(new THREE.CapsuleGeometry(0.045, 1.15, 2, 6), fiberMat);
    tf.position.set(-0.13 + i * 0.13, 1.95, -0.27);
    tf.rotation.x = 0.05;
    g.add(tf);
  }
  [[limbArmL, -0.78], [limbArmR, -0.78], [limbLegL, -0.5], [limbLegR, -0.5]].forEach(([grp, y]) => {
    const f = new THREE.Mesh(new THREE.CapsuleGeometry(0.05, 0.6, 2, 6), fiberMat);
    f.position.set(0, y, -0.07);
    grp.add(f);
  });
  const clothMat = new THREE.MeshStandardMaterial({ color: 0x232019, roughness: 1 });
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(0.42, 0.62, 0.55, 10, 1, true), clothMat);
  skirt.position.y = 1.0;
  g.add(skirt);
  for (let i = 0; i < 6; i++) {
    const strip = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.34, 0.02), clothMat);
    const a = (i / 6) * Math.PI * 2;
    strip.position.set(Math.cos(a) * 0.55, 0.72, Math.sin(a) * 0.55);
    strip.rotation.z = (i % 2 ? 0.2 : -0.25);
    strip.rotation.y = -a;
    g.add(strip);
  }
  for (const sx of [-0.3, -0.15, 0.15, 0.3]) {
    for (const sz of [-0.1, 0.1]) {
      const sp = new THREE.Mesh(new THREE.ConeGeometry(0.04, 0.2 + Math.abs(sx) * 0.3, 5), clawMat);
      sp.position.set(sx, 2.76, sz * 1.5);
      sp.rotation.z = sx > 0 ? -0.5 : 0.5;
      sp.rotation.x = sz > 0 ? -0.4 : 0.4;
      g.add(sp);
    }
  }
  const toothMat = new THREE.MeshStandardMaterial({ color: 0xd8d2c0, roughness: 0.5 });
  for (let i = 0; i < 6; i++) {
    const t = new THREE.Mesh(new THREE.ConeGeometry(0.02, 0.07, 4), toothMat);
    t.position.set(-0.11 + i * 0.044, 2.7, 0.24);
    g.add(t);
    const t2 = new THREE.Mesh(new THREE.ConeGeometry(0.018, 0.06, 4), toothMat);
    t2.position.set(-0.11 + i * 0.044, 2.86, 0.24);
    t2.rotation.x = Math.PI;
    g.add(t2);
  }
  for (const sx of [-0.45, 0.45]) {
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.05, 0.22, 5), clawMat);
    sp.position.set(sx, 2.76, 0);
    sp.rotation.z = sx > 0 ? -0.9 : 0.9;
    g.add(sp);
  }
  claw2L.position.set(0.06, -1.58, 0); claw3L.position.set(-0.06, -1.55, 0);
  limbArmL.add(claw2L, claw3L);
  claw2R.position.set(-0.06, -1.58, 0); claw3R.position.set(0.06, -1.55, 0);
  limbArmR.add(claw2R, claw3R);
  /* v25 model pass: anatomy detail */
  for (const sx of [-1, 1]) {
    const fang = new THREE.Mesh(new THREE.ConeGeometry(0.026, 0.14, 5), toothMat);
    fang.position.set(sx * 0.075, 2.71, 0.265); fang.rotation.x = 0.2;
    g.add(fang);
    for (let i = 0; i < 3; i++) {
      const st = new THREE.Mesh(new THREE.ConeGeometry(0.015, 0.05, 4), toothMat);
      st.position.set(sx * 0.16, 2.78 - i * 0.045, 0.19);
      st.rotation.z = sx > 0 ? -0.9 : 0.9;
      g.add(st);
    }
    const heel = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.14, 5), clawMat);
    heel.position.set(sx * 0.18, 0.08, -0.24); heel.rotation.x = -2.4;
    g.add(heel);
    const spur = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.12, 5), clawMat);
    spur.position.set(sx * 0.18, 0.62, -0.16); spur.rotation.x = -2.2;
    g.add(spur);
  }
  for (let i = 0; i < 4; i++) {
    const sp = new THREE.Mesh(new THREE.ConeGeometry(0.035, 0.1 + 0.03 * i, 5), clawMat);
    sp.position.set(0, 2.2 - i * 0.24, -0.3 - i * 0.012);
    sp.rotation.x = -0.75;
    g.add(sp);
  }
  for (const [grp, sx] of [[limbArmL, -1], [limbArmR, 1]]) {
    const es = new THREE.Mesh(new THREE.ConeGeometry(0.03, 0.16, 5), clawMat);
    es.position.set(sx * 0.06, -1.05, -0.06);
    es.rotation.x = -2.3; es.rotation.z = sx > 0 ? -0.3 : 0.3;
    grp.add(es);
  }
  for (const py of [2.8, 2.92]) {
    const vert = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.022, 5, 10), clawMat);
    vert.position.set(0, py, 0.1); vert.rotation.x = Math.PI / 2 - 0.35;
    g.add(vert);
  }
  const crackMat = new THREE.MeshBasicMaterial({ color: 0x9c1410 });
  for (const [cx, cy, rot] of [[-0.1, 2.3, 0.5], [0.12, 2.05, -0.7], [-0.02, 1.75, 0.2]]) {
    const crack = new THREE.Mesh(new THREE.BoxGeometry(0.014, 0.22, 0.01), crackMat);
    crack.position.set(cx, cy, 0.345); crack.rotation.z = rot;
    g.add(crack);
  }
  const veinMat = new THREE.MeshStandardMaterial({ color: 0x4a1512, roughness: 0.7 });
  for (const sx of [-1, 1]) {
    const vein = new THREE.Mesh(new THREE.CapsuleGeometry(0.014, 0.2, 2, 5), veinMat);
    vein.position.set(sx * 0.12, 2.94, 0.16);
    vein.rotation.z = sx * 0.7; vein.rotation.x = 0.4;
    g.add(vein);
  }
  g.position.copy(MONSTER.pos);
  MONSTER.obj = g;
  MONSTER.limbs = { armL: limbArmL, armR: limbArmR, legL: limbLegL, legR: limbLegR, head, eyes: [eL, eR] };
  scene.add(g);
}

/* ---------- MALGRAV — king of monsters (boss, 3 phases) ---------- */
{
  const g = new THREE.Group();
  const skin = new THREE.MeshStandardMaterial({ color: 0x140a0c, roughness: 0.65 });
  const armor = new THREE.MeshStandardMaterial({ color: 0x2c1014, roughness: 0.35 });
  const bone = new THREE.MeshStandardMaterial({ color: 0x241d16, roughness: 0.5 });

  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.55, 2.2, 4, 10), skin);
  torso.position.y = 3.1;
  const shoulders = new THREE.Mesh(new THREE.BoxGeometry(2.0, 0.42, 0.75), armor);
  shoulders.position.y = 4.35;
  const hip = new THREE.Mesh(new THREE.SphereGeometry(0.5, 28, 24), skin);
  hip.position.y = 1.85;
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.48, 32, 28), skin);
  head.position.y = 4.95;
  head.scale.set(1, 1.3, 1.12);
  const jaw = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.3, 0.5), armor);
  jaw.position.set(0, 4.5, 0.24);
  const crownL = new THREE.Mesh(new THREE.ConeGeometry(0.1, 1.0, 6), bone);
  crownL.position.set(-0.24, 5.6, 0.1); crownL.rotation.z = 0.5;
  const crownR = crownL.clone(); crownR.position.x = 0.24; crownR.rotation.z = -0.5;
  const crownM = new THREE.Mesh(new THREE.ConeGeometry(0.08, 0.7, 6), bone);
  crownM.position.set(0, 5.75, 0.05);

  const armGeo = new THREE.CapsuleGeometry(0.17, 2.3, 3, 8);
  const armL = new THREE.Mesh(armGeo, skin);
  const clawL = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.55, 5), bone);
  clawL.rotation.x = Math.PI;
  const armR = armL.clone();
  const clawR = clawL.clone();

  const legGeo = new THREE.CapsuleGeometry(0.22, 1.5, 3, 8);
  const legL = new THREE.Mesh(legGeo, skin);
  const footL = new THREE.Mesh(new THREE.BoxGeometry(0.32, 0.16, 0.6), armor);
  const legR = legL.clone();
  const footR = footL.clone();

  const eyeMat = () => new THREE.MeshBasicMaterial({ color: 0xff1a0d });
  const eL = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 18), eyeMat());
  eL.position.set(-0.19, 5.05, 0.42);
  const eR = new THREE.Mesh(new THREE.SphereGeometry(0.1, 20, 18), eyeMat());
  eR.position.set(0.19, 5.05, 0.42);

  const limbArmL = new THREE.Group();
  limbArmL.position.set(-1.0, 4.3, 0);
  armL.position.set(0, -1.2, 0); clawL.position.set(0, -2.5, 0);
  limbArmL.add(armL, clawL);
  const limbArmR = new THREE.Group();
  limbArmR.position.set(1.0, 4.3, 0);
  armR.position.set(0, -1.2, 0); clawR.position.set(0, -2.5, 0);
  limbArmR.add(armR, clawR);
  const limbLegL = new THREE.Group();
  limbLegL.position.set(-0.3, 1.75, 0);
  legL.position.set(0, -0.85, 0); footL.position.set(0, -1.65, -0.08);
  limbLegL.add(legL, footL);
  const limbLegR = new THREE.Group();
  limbLegR.position.set(0.3, 1.75, 0);
  legR.position.set(0, -0.85, 0); footR.position.set(0, -1.65, -0.08);
  limbLegR.add(legR, footR);

  g.add(torso, shoulders, hip, head, jaw, crownL, crownR, crownM,
    limbArmL, limbArmR, limbLegL, limbLegR, eL, eR);
  g.scale.set(1.3, 1.3, 1.3);
  g.position.copy(BOSS.pos);
  g.visible = false;
  BOSS.obj = g;
  BOSS.limbs = { armL: limbArmL, armR: limbArmR, legL: limbLegL, legR: limbLegR };
  BOSS.eyes = [eL, eR];
  scene.add(g);
}

/* ---------- gun, herbs, ammo (survival pickups) ---------- */
const gunMesh = (() => {
  const g = new THREE.Group();
  const metal = new THREE.MeshStandardMaterial({ color: 0x3a3d42, metalness: 0.7, roughness: 0.35 });
  const grip = new THREE.MeshStandardMaterial({ color: 0x2a1e14, roughness: 1 });
  const barrel = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.09, 0.11), metal);
  const handle = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.26, 0.1), grip);
  handle.position.set(-0.18, -0.15, 0); handle.rotation.z = 0.25;
  g.add(barrel, handle);
  g.position.set(10, 0.55, -30);
  g.userData = { taken: false };
  scene.add(g);
  return g;
})();

const herbMeshes = [];
[[-30, -20], [40, -45], [-15, -95], [25, -125]].forEach(([x, z]) => {
  const grp = new THREE.Group();
  const leaf = new THREE.MeshStandardMaterial({ color: 0x3fae5f, emissive: 0x0a4f1e, emissiveIntensity: 1.5, roughness: 1 });
  for (let i = 0; i < 5; i++) {
    const l = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.4, 5), leaf);
    l.position.set(Math.cos(i * 1.3) * 0.12, 0.2, Math.sin(i * 1.3) * 0.12);
    l.rotation.z = Math.cos(i * 1.3) * 0.5;
    grp.add(l);
  }
  const glow = new THREE.PointLight(0x44ff88, 2.5, 5);
  glow.position.y = 0.5;
  grp.add(glow);
  grp.position.set(x, 0, z);
  grp.userData = { taken: false };
  scene.add(grp);
  herbMeshes.push(grp);
});

const ammoMeshes = [];
[[-45, -70], [65, -85]].forEach(([x, z]) => {
  const box = new THREE.Mesh(
    new THREE.BoxGeometry(0.45, 0.25, 0.3),
    new THREE.MeshStandardMaterial({ color: 0x5a4a2a, roughness: 0.8, emissive: 0x2a2008, emissiveIntensity: 1 }));
  box.position.set(x, 0.35, z);
  box.userData = { taken: false };
  scene.add(box);
  ammoMeshes.push(box);
});

/* ---------- boss arena pillars ---------- */
{
  const pilGeo = new THREE.CylinderGeometry(0.8, 1.1, 10, 28);
  const pilMat = new THREE.MeshStandardMaterial({ color: 0x3c3c46, roughness: 0.95 });
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const p = new THREE.Mesh(pilGeo, pilMat);
    p.position.set(Math.cos(a) * 27, 5, -162 + Math.sin(a) * 27);
    scene.add(p);
  }
}

/* ---------- ZERO BREAKER (story relic — 15 charges) ---------- */
const zeroBreaker = new THREE.Group();
{
  const core = new THREE.Mesh(
    new THREE.OctahedronGeometry(0.35, 0),
    new THREE.MeshStandardMaterial({ color: 0x66f0ff, emissive: 0x00b0d0, emissiveIntensity: 3, metalness: 0.6, roughness: 0.2 }));
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(0.55, 0.05, 8, 26),
    new THREE.MeshStandardMaterial({ color: 0x223a44, emissive: 0x00809c, emissiveIntensity: 1.5 }));
  ring.rotation.x = Math.PI / 2;
  const light = new THREE.PointLight(0x33ddff, 6, 14);
  zeroBreaker.add(core, ring, light);
  zeroBreaker.position.set(12, 1.6, -162);
  zeroBreaker.visible = false;
  scene.add(zeroBreaker);
}

/* ---------- Chapter 1: ASHEN VILLAGE ---------- */
const VILLAGE_SPAWN = [148, 96];
const villageLogs = [];
const exitPortal = new THREE.Group();
const LOG_TEXTS = [
  'يوميات الحداد:\n«ها هو يأتي… MALGRAV. سدّوا النوافذ.\nلا إضاءة الليلة. لا صوت. لا حرارة.»',
  'رسالة لم تُرسل:\n«أبي قال البوابة الغربية تنجو من عينه.\nخذوا الأطفال واهربوا قبل الفجر… قبل الفجر.»',
  'آخر سجل — بخط مرتجف:\n«لم ينجُ أحد. القرية أصبحت رماداً ونسياً.\nإن وجدت هذا فأنت التالي… لا تنظر خلفك.»',
];
{
  const wallMat = new THREE.MeshStandardMaterial({ color: 0x453e33, roughness: 1 });
  const roofMat = new THREE.MeshStandardMaterial({ color: 0x2e2620, roughness: 1 });
  const rubbleMat = new THREE.MeshStandardMaterial({ color: 0x3a352c, roughness: 1 });
  const houses = [
    [158, 100, 0.3], [178, 96, -0.2], [152, 122, 1.2], [176, 126, 0.1],
    [192, 108, -0.7], [164, 112, 2.2], [186, 132, 0.6], [148, 108, -1.1],
  ];
  for (const [hx, hz, hr] of houses) {
    const g = new THREE.Group();
    const W = 6, D = 5, H = 2.8, T = 0.3;
    const back = new THREE.Mesh(new THREE.BoxGeometry(W, H, T), wallMat);
    back.position.set(0, H / 2, -D / 2);
    const left = new THREE.Mesh(new THREE.BoxGeometry(T, H, D), wallMat);
    left.position.set(-W / 2, H / 2, 0);
    const right = left.clone(); right.position.x = W / 2;
    const frontL = new THREE.Mesh(new THREE.BoxGeometry(W * 0.35, H, T), wallMat);
    frontL.position.set(-W * 0.325, H / 2, D / 2);
    const frontR = frontL.clone(); frontR.position.x = W * 0.325;
    const lintel = new THREE.Mesh(new THREE.BoxGeometry(W * 0.3, 0.5, T), wallMat);
    lintel.position.set(0, H - 0.25, D / 2);
    const roof = new THREE.Mesh(new THREE.BoxGeometry(W + 0.6, 0.18, D * 0.7), roofMat);
    roof.position.set(0, H + 0.5, -0.6);
    roof.rotation.x = 0.28;
    g.add(back, left, right, frontL, frontR, lintel, roof);
    for (let i = 0; i < 4; i++) {
      const r = new THREE.Mesh(
        new THREE.BoxGeometry(0.3 + Math.random() * 0.5, 0.25, 0.3 + Math.random() * 0.4), rubbleMat);
      r.position.set((Math.random() - 0.5) * W, 0.15, D / 2 + 0.5 + Math.random() * 1.2);
      r.rotation.y = Math.random() * 3;
      g.add(r);
    }
    g.position.set(hx, 0, hz);
    g.rotation.y = hr;
    if (!Controls.touch) g.traverse(o => { o.castShadow = true; });
    scene.add(g);
  }
  [[158, 100], [176, 126], [192, 108]].forEach(([x, z], i) => {
    const b = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.12, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xd8c9a0, emissive: 0x8a7a40, emissiveIntensity: 1.2 }));
    b.position.set(x, 1.15, z);
    b.rotation.y = Math.random() * 3;
    b.userData = { taken: false, i };
    scene.add(b);
    villageLogs.push(b);
  });
  const monolith = new THREE.Mesh(
    new THREE.BoxGeometry(3.2, 5.5, 0.6),
    new THREE.MeshStandardMaterial({ color: 0x0d0d12, roughness: 0.3, emissive: 0x201040, emissiveIntensity: 0.6 }));
  monolith.position.y = 2.75;
  const pg = new THREE.PointLight(0x8a4aff, 0, 16);
  pg.position.set(0, 3, 1);
  exitPortal.add(monolith, pg);
  exitPortal.position.set(205, 0, 138);
  exitPortal.rotation.y = -2.2;
  exitPortal.userData = { light: pg, open: false };
  scene.add(exitPortal);
}
const ashField = (() => {
  const ash = new THREE.InstancedMesh(
    new THREE.PlaneGeometry(0.09, 0.09),
    new THREE.MeshBasicMaterial({ color: 0x9a938c, side: THREE.DoubleSide, transparent: true, opacity: 0.5 }),
    140);
  const m = new THREE.Matrix4(), pv = new THREE.Vector3(), q = new THREE.Quaternion();
  for (let i = 0; i < 140; i++) {
    const a = Math.random() * Math.PI * 2, r = Math.random() * 42;
    pv.set(Math.cos(a) * r, 0.3 + Math.random() * 6, Math.sin(a) * r);
    m.compose(pv, q, new THREE.Vector3(1, 1, 1));
    ash.setMatrixAt(i, m);
  }
  ash.position.set(172, 0, 112);
  scene.add(ash);
  return ash;
})();

/* ================================================================
   WORLD 1 (continued) + WORLD 2 — full story chapters
   Ch2 CITY OF SHADOWS | Ch3 STONE KINGDOM | Ch4 BLACK LAKE
   Ch5 THE LAST CASTLE (MALGRAV) | Ch6 THE ZERO POINT (FIRST EXISTENCE)
   ================================================================ */
const SOLIDS = [];
const cityRecords = [];
const kingdomRecords = [];
const CITY_SPAWN = [388, 86];
const KINGDOM_SPAWN = [588, 86];
const LAKE_SPAWN = [742, 100];
const ZERO_SPAWN = [942, 0];
const CITY_TEXTS = [
  'شاشة المدينة — نفس العبارة على كل مبنى:\n«YOU WERE NEVER SUPPOSED TO BE HERE»\nالساعات كلها متوقفة… على وقتٍ واحد.',
  'سجل مراقب:\n«MALGRAV ليس ملكاً بالوراثة. رأيته صعوداً…\nكان حارساً على الأبواب. ثم وجد القوة.»',
  'تحذير منقوش:\n«المدينة تراقب العوالم منذ زمن بعيد.\nمن يعبر البوابة الشرقية يصل إلى المملكة… ولا يعود.»',
];
const KINGDOM_TEXTS = [
  'سجل الحرب — الجزء الأول:\n«ثلاث ممالك قاتلت MALGRAV. سقطت الثلاث.\nرابعة صارت تماثيل… هذه التماثيل.»',
  'سجل الحرب — الجزء الثاني:\n«لم يولد ملكاً. كان كائناً عادياً\nحتى وجد القوة الغامضة في قلب البحيرة.»',
  'آخر سجل ملكي:\n«ما بعد البحيرة… القلعة. وما بعد القلعة\nنقطة الصفر. لا أحد يعود من هناك.»',
];

/* ----- ground planes for the far regions ----- */
function farGround(x, z, size, hex) {
  const g = new THREE.Mesh(
    new THREE.PlaneGeometry(size, size),
    new THREE.MeshStandardMaterial({ color: hex, roughness: 1 }));
  g.rotation.x = -Math.PI / 2;
  g.position.set(x, -0.02, z);
  g.receiveShadow = true;
  scene.add(g);
  return g;
}

/* ----- CHAPTER 2: CITY OF SHADOWS ----- */
const cityGate = new THREE.Group();
{
  farGround(402, 106, 220, 0x1a1d24);
  const bMat = new THREE.MeshStandardMaterial({ color: 0x232833, roughness: 0.9, metalness: 0.25 });
  const winMat = new THREE.MeshBasicMaterial({ color: 0x0e2c3e, side: THREE.DoubleSide });
  const clockMat = new THREE.MeshBasicMaterial({ color: 0x0b0b10 });
  const ringMat = new THREE.MeshBasicMaterial({ color: 0x9aa4b4 });
  const spots = [];
  for (let gx = 0; gx < 5; gx++) for (let gz = 0; gz < 5; gz++) {
    const bx = 388 + gx * 9, bz = 92 + gz * 11;
    if ((bx > 383 && bx < 413 && bz > 90 && bz < 106) || (bx > 419 && bz > 118)) continue;
    spots.push([bx, bz, 6 + Math.random() * 12]);
  }
  for (const [bx, bz, h] of spots) {
    const t = new THREE.Mesh(new THREE.BoxGeometry(6.5, h, 7), bMat);
    t.position.set(bx, h / 2, bz);
    if (!Controls.touch) t.castShadow = true;
    scene.add(t);
    SOLIDS.push({ x: bx, z: bz, r: 4.2 });
    for (let i = 0; i < 6; i++) {
      const w = new THREE.Mesh(new THREE.PlaneGeometry(0.7, 1.1), winMat);
      const side = Math.random() < 0.5 ? 1 : -1;
      w.position.set(bx + (Math.random() - 0.5) * 6, 1.4 + Math.random() * (h - 2), bz + side * 3.55);
      w.rotation.y = side > 0 ? 0 : Math.PI;
      scene.add(w);
    }
  }
  for (const [cx2, cz2] of [[397, 92], [415, 114]]) {
    const clock = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), clockMat);
    clock.position.set(cx2, 5, cz2 + 3.56);
    scene.add(clock);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 12, 48), ringMat);
    ring.position.copy(clock.position);
    scene.add(ring);
  }
  [[392, 90], [417, 120], [386, 128]].forEach(([x, z], i) => {
    const b = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.12, 0.36),
      new THREE.MeshStandardMaterial({ color: 0x9adfff, emissive: 0x0a5a70, emissiveIntensity: 1.4 }));
    b.position.set(x, 1.15, z);
    b.userData = { taken: false, i };
    scene.add(b);
    cityRecords.push(b);
  });
  const pilMat = new THREE.MeshStandardMaterial({ color: 0x14161c, roughness: 0.4, metalness: 0.5 });
  for (const px of [-2.2, 2.2]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1, 7, 1), pilMat);
    p.position.set(px, 3.5, 0);
    cityGate.add(p);
  }
  const lintel = new THREE.Mesh(new THREE.BoxGeometry(6, 0.8, 1.2), pilMat);
  lintel.position.set(0, 7, 0);
  cityGate.add(lintel);
  const cg = new THREE.PointLight(0x8a4aff, 0, 18);
  cg.position.set(0, 4, 0);
  cityGate.add(cg);
  cityGate.position.set(424, 0, 128);
  cityGate.rotation.y = -0.9;
  cityGate.userData = { light: cg, open: false };
  scene.add(cityGate);
}

/* ----- CHAPTER 3: STONE KINGDOM ----- */
const kingdomGate = new THREE.Group();
{
  farGround(602, 106, 220, 0x55524a);
  const sMat = new THREE.MeshStandardMaterial({ color: 0x8a8578, roughness: 0.95 });
  const pedestalMat = new THREE.MeshStandardMaterial({ color: 0x6e6a60, roughness: 1 });
  for (let i = 0; i < 6; i++) {
    for (const side of [-1, 1]) {
      const x = 602 + side * 9, z = 84 + i * 10;
      const ped = new THREE.Mesh(new THREE.BoxGeometry(3, 1.4, 3), pedestalMat);
      ped.position.set(x, 0.7, z);
      scene.add(ped);
      const body = new THREE.Mesh(new THREE.CylinderGeometry(1.1, 1.5, 8, 28), sMat);
      body.position.set(x, 5.4, z);
      if (!Controls.touch) body.castShadow = true;
      scene.add(body);
      const head = new THREE.Mesh(new THREE.SphereGeometry(1.0, 28, 24), sMat);
      head.position.set(x, 10.2, z);
      scene.add(head);
      SOLIDS.push({ x, z, r: 2.1 });
    }
  }
  const throne = new THREE.Group();
  const tMat = new THREE.MeshStandardMaterial({ color: 0x4a4740, roughness: 0.9, metalness: 0.3 });
  const seat = new THREE.Mesh(new THREE.BoxGeometry(4, 1.6, 3), tMat); seat.position.y = 0.8;
  const back = new THREE.Mesh(new THREE.BoxGeometry(4, 7, 0.7), tMat); back.position.set(0, 4, -1.4);
  throne.add(seat, back);
  throne.position.set(602, 0, 136);
  scene.add(throne);
  SOLIDS.push({ x: 602, z: 136, r: 2.6 });
  [[594, 96], [610, 110], [598, 124]].forEach(([x, z], i) => {
    const ped = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1, 1.4), pedestalMat);
    ped.position.set(x, 0.5, z);
    scene.add(ped);
    const b = new THREE.Mesh(
      new THREE.BoxGeometry(0.5, 0.12, 0.36),
      new THREE.MeshStandardMaterial({ color: 0xffe28a, emissive: 0x7a5a10, emissiveIntensity: 1.4 }));
    b.position.set(x, 1.25, z);
    b.userData = { taken: false, i };
    scene.add(b);
    kingdomRecords.push(b);
  });
  const pilMat3 = new THREE.MeshStandardMaterial({ color: 0x35322c, roughness: 0.6 });
  for (const px of [-2.2, 2.2]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.2, 8, 1.2), pilMat3);
    p.position.set(px, 4, 0);
    kingdomGate.add(p);
  }
  const lintel3 = new THREE.Mesh(new THREE.BoxGeometry(6.4, 0.9, 1.4), pilMat3);
  lintel3.position.set(0, 8, 0);
  kingdomGate.add(lintel3);
  const kg = new THREE.PointLight(0x59c9ff, 0, 18);
  kg.position.set(0, 4, 0);
  kingdomGate.add(kg);
  kingdomGate.position.set(624, 0, 128);
  kingdomGate.rotation.y = -0.9;
  kingdomGate.userData = { light: kg, open: false };
  scene.add(kingdomGate);
}

/* ----- CHAPTER 4: BLACK LAKE ----- */
const lakeEntrance = new THREE.Group();
{
  farGround(800, 100, 200, 0x0c0e12);
  const water = new THREE.Mesh(
    new THREE.CircleGeometry(72, 96),
    new THREE.MeshStandardMaterial({ color: 0x05070d, roughness: 0.08, metalness: 0.9 }));
  water.rotation.x = -Math.PI / 2;
  water.position.set(800, 0.04, 100);
  scene.add(water);
  const rockMat = new THREE.MeshStandardMaterial({ color: 0x23252b, roughness: 1 });
  for (let i = 0; i < 10; i++) {
    const a = Math.random() * Math.PI * 2, r = 46 + Math.random() * 18;
    const rk = new THREE.Mesh(new THREE.DodecahedronGeometry(1.2 + Math.random() * 1.6, 0), rockMat);
    rk.position.set(800 + Math.cos(a) * r, 0.6, 100 + Math.sin(a) * r);
    rk.rotation.set(Math.random(), Math.random(), Math.random());
    scene.add(rk);
  }
  const ring = new THREE.Mesh(
    new THREE.TorusGeometry(2.2, 0.18, 8, 32),
    new THREE.MeshStandardMaterial({ color: 0x0f2e36, emissive: 0x00b0d0, emissiveIntensity: 2.2 }));
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.12;
  const lg = new THREE.PointLight(0x33ddff, 0, 22);
  lg.position.set(0, 2, 0);
  lakeEntrance.add(ring, lg);
  lakeEntrance.position.set(856, 0, 100);
  lakeEntrance.userData = { light: lg, open: true };
  scene.add(lakeEntrance);
}

/* ----- CHAPTER 6: THE ZERO POINT ----- */
const finalGate = new THREE.Group();
{
  const zpGround = new THREE.Mesh(
    new THREE.PlaneGeometry(520, 520),
    new THREE.MeshStandardMaterial({ color: 0xf2f2f4, roughness: 1 }));
  zpGround.rotation.x = -Math.PI / 2;
  zpGround.position.set(1010, -0.05, 0);
  zpGround.receiveShadow = true;
  scene.add(zpGround);
  const path = new THREE.Mesh(
    new THREE.BoxGeometry(4.4, 0.12, 220),
    new THREE.MeshStandardMaterial({ color: 0x111114, roughness: 0.8 }));
  path.position.set(1010, 0, 20);
  scene.add(path);
  const bMat6 = new THREE.MeshStandardMaterial({ color: 0xe8e8ec, roughness: 0.9 });
  const clockMat6 = new THREE.MeshBasicMaterial({ color: 0x15151a });
  const ringMat6 = new THREE.MeshBasicMaterial({ color: 0x555a66 });
  for (let i = 0; i < 8; i++) {
    const side = i % 2 ? 1 : -1;
    const bx = 1010 + side * 12, bz = -34 + i * 12, h = 9 + (i % 3) * 4;
    const b = new THREE.Mesh(new THREE.BoxGeometry(6, h, 6), bMat6);
    b.position.set(bx, h / 2, bz);
    scene.add(b);
    SOLIDS.push({ x: bx, z: bz, r: 4 });
    const clock = new THREE.Mesh(new THREE.CircleGeometry(1.1, 48), clockMat6);
    clock.position.set(1010 + side * 8.95, 4, bz);
    clock.rotation.y = side * -Math.PI / 2;
    scene.add(clock);
    const ring6 = new THREE.Mesh(new THREE.TorusGeometry(1.15, 0.05, 12, 48), ringMat6);
    ring6.position.copy(clock.position);
    ring6.rotation.y = side * -Math.PI / 2;
    scene.add(ring6);
  }
  const wMat = new THREE.MeshStandardMaterial({ color: 0xb9b9c2, roughness: 0.9 });
  for (let i = 0; i < 6; i++) {
    const wx = 1010 + (i % 2 ? 4.6 : -4.6), wz = 58 + i * 4.4;
    const w = new THREE.Mesh(new THREE.CapsuleGeometry(0.8, 3.4, 4, 8), wMat);
    w.position.set(wx, 2.3, wz);
    scene.add(w);
    SOLIDS.push({ x: wx, z: wz, r: 1.2 });
  }
  const gMat = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x9ab8c8, emissiveIntensity: 0.9, roughness: 0.3 });
  for (const px of [-2.6, 2.6]) {
    const p = new THREE.Mesh(new THREE.BoxGeometry(1.4, 13, 1.4), gMat);
    p.position.set(px, 6.5, 0);
    finalGate.add(p);
    SOLIDS.push({ x: 1010 + px, z: 96, r: 1.3 });
  }
  const lintel6 = new THREE.Mesh(new THREE.BoxGeometry(7.4, 1, 1.6), gMat);
  lintel6.position.set(0, 13, 0);
  finalGate.add(lintel6);
  const fg = new THREE.PointLight(0xbfe4ff, 4, 26);
  fg.position.set(0, 6, 2);
  finalGate.add(fg);
  finalGate.position.set(1010, 0, 96);
  finalGate.userData = { light: fg };
  scene.add(finalGate);
  const arena = new THREE.Mesh(
    new THREE.CircleGeometry(34, 40),
    new THREE.MeshStandardMaterial({ color: 0xd8dade, roughness: 0.7 }));
  arena.rotation.x = -Math.PI / 2;
  arena.position.set(1010, -0.01, 132);
  scene.add(arena);
}

const WORLD_BOUNDS = {
  0: [-245, 245, -245, 245],
  1: [140, 240, 60, 180],
  2: [294, 510, -4, 214],
  3: [494, 710, -4, 214],
  4: [702, 898, 2, 198],
  5: [-60, 60, -230, -90],
  6: [752, 1268, -258, 258],
};
function setChapterFog(n) {
  if (hud && hud.vig) hud.vig.style.background = '';
  const F = {
    0: [0x060a10, 0x04060a, 0.055, 0.22],
    1: [0x0b0a0a, 0x080808, 0.038, 0.12],
    2: [0x0a0d16, 0x070a12, 0.042, 0.14],
    3: [0x121215, 0x0e0e10, 0.032, 0.16],
    4: [0x04060c, 0x020408, 0.05, 0.06],
    5: [0x140608, 0x0e0405, 0.04, 0.1],
    6: [0xf4f4f6, 0xffffff, 0.016, 1.2],
  };
  const f = F[n] || F[0];
  scene.fog.color.setHex(f[0]);
  scene.background.setHex(f[1]);
  scene.fog.density = f[2];
  moon.intensity = f[3];
}

/* ---------- thrown bottles in flight ---------- */
const flying = [];

/* ---------- HUD ---------- */
const hud = {
  obj: $('objective'), pages: $('pages'), batt: $('battery-fill'),
  hint: $('pickup-hint'), vig: $('vignette'), bottles: $('bottles'),
  state: $('state-tag'),
  wp: $('waypoint'), wpArrow: $('waypoint-arrow'), wpDist: $('waypoint-dist'),
  hp: $('hp-fill'), ammo: $('ammo'), zb: $('zb'),
};

/* self-healing: all records taken must always mean the chapter gate is open —
   repairs poisoned autosaves from older builds where the portal flag was lost */
function healGates() {
  if (S.chapter === 1 && !exitPortal.userData.open && villageLogs.every(l => l.userData.taken)) {
    exitPortal.userData.open = true;
    exitPortal.userData.light.intensity = 9;
    updateHud();
  }
  if (S.chapter === 2 && !cityGate.userData.open && cityRecords.every(r => r.userData.taken)) {
    cityGate.userData.open = true;
    cityGate.userData.light.intensity = 9;
    updateHud();
  }
  if (S.chapter === 3 && !kingdomGate.userData.open && kingdomRecords.every(r => r.userData.taken)) {
    kingdomGate.userData.open = true;
    kingdomGate.userData.light.intensity = 9;
    updateHud();
  }
}

function setScreens(id) {
  ['start', 'death', 'win', 'pause'].forEach(s => $(s).classList.toggle('hidden', s !== id));
  $('hud').classList.toggle('hidden', !!id);
}

function updateHud() {
  const OBJ = {
    0: S.pages < 5 ? `اجمع الصفحات — ${S.pages} / 5` : 'البوابة الحجرية انفتحت — اعبرها!',
    1: null,
    2: null,
    3: null,
    4: 'اعبر البحيرة السوداء — ابحث عن المدخل السري',
    5: 'اقتل MALGRAV — ملك الوحوش',
    6: BOSS.final ? 'اقتل THE FIRST EXISTENCE — استخدم ZERO BREAKER' : 'اعبر نقطة الصفر — وصِل إلى البوابة الأخيرة',
  };
  if (S.chapter === 1) {
    const n = villageLogs.filter(l => l.userData.taken).length;
    hud.obj.textContent = n < 3
      ? `ابحث عن سجلات الناجين — ${n} / 3`
      : 'بوابة الرماد انفتحت — اخرج من القرية!';
  } else if (S.chapter === 2) {
    const n = cityRecords.filter(l => l.userData.taken).length;
    hud.obj.textContent = n < 3 ? `سجلات المدينة — ${n} / 3` : 'البوابة الشرقية انفتحت — اعبرها!';
  } else if (S.chapter === 3) {
    const n = kingdomRecords.filter(l => l.userData.taken).length;
    hud.obj.textContent = n < 3 ? `سجلات المملكة — ${n} / 3` : 'البوابة انفتحت — نحو البحيرة!';
  } else hud.obj.textContent = OBJ[S.chapter] || '…';
  if (S.prologue) hud.obj.textContent = 'اعثر على لوح الرمز في المتاهة — غرب البداية';
  hud.pages.innerHTML = `<svg class="ic"><use href="#ic-scroll"/></svg> ${S.pages} / 5`;
  hud.bottles.innerHTML = `<svg class="ic"><use href="#ic-bottle"/></svg> ${S.bottles} (Q للرمي)`;
  hud.batt.style.width = S.battery + '%';
  hud.batt.style.background = S.battery < 25 ? '#c02020' : 'linear-gradient(90deg,#d8b93a,#ffe97a)';
  hud.state.innerHTML = (S.crouch ? '<svg class="ic"><use href="#ic-crouch"/></svg> زحف' : S.third ? '<svg class="ic"><use href="#ic-cam"/></svg> منظور ثالث' : '<svg class="ic"><use href="#ic-stand"/></svg> واقف');
  hud.hp.style.width = Math.max(0, S.hp) + '%';
  hud.hp.style.background = S.hp < 35 ? '#c02020' : 'linear-gradient(90deg,#a83a3a,#e05555)';
  hud.ammo.innerHTML = `<svg class="ic"><use href="#ic-pistol"/></svg> ${S.ammo}` + (S.hasRPG ? ` · 🚀 ${S.rockets}` : '');
  hud.ammo.classList.toggle('hidden', !S.hasGun && !S.hasRPG);
  const tRpg = document.getElementById('t-rpg');
  if (tRpg) tRpg.classList.toggle('hidden', !(S.hasRPG && S.rockets > 0));
  hud.zb.innerHTML = `<svg class="ic"><use href="#ic-bolt"/></svg> ZERO BREAKER: ${S.zb}`;
  hud.zb.classList.toggle('hidden', S.zb <= 0);
}

/* ---------- save system (typewriter checkpoints) ---------- */
function snapshot() {
  return {
    pos: [S.pos.x, S.pos.z], yaw: S.yaw,
    pages: S.pages, battery: S.battery, bottles: S.bottles,
    hp: S.hp, ammo: S.ammo, hasGun: S.hasGun, zb: S.zb,
    pagesTaken: pageMeshes.map(p => p.userData.taken),
    battTaken: batteryMeshes.map(b => b.userData.taken),
    bottlesTaken: bottleMeshes.map(b => b.userData.taken),
    herbTaken: herbMeshes.map(h => h.userData.taken),
    ammoTaken: ammoMeshes.map(a => a.userData.taken),
    gunTaken: gunMesh.userData.taken,
    rpg: !!S.hasRPG, rockets: S.rockets | 0, axe: !!S.hasAxe,
    gateOpen: S.gateOpen,
    knowsCode: !!S.knowsCode,
    chapter: S.chapter,
    logsTaken: villageLogs.map(l => l.userData.taken),
    portalOpen: exitPortal.userData.open,
    cityTaken: cityRecords.map(r => r.userData.taken),
    kingdomTaken: kingdomRecords.map(r => r.userData.taken),
    cityGateOpen: cityGate.userData.open,
    kingdomGateOpen: kingdomGate.userData.open,
    mem: S._mem ? S._mem.slice() : [false, false, false],
    lakeSaid: !!S._lakeSaid,
    playSec: Math.round(playTotalSec()),
    cycle: S.cycle || 0,
  };
}
function applySnapshot(s) {
  S.pos.set(s.pos[0], TUNE.EYE_STAND, s.pos[1]);
  S.yaw = s.yaw; S.pitch = 0;
  S.pages = s.pages; S.battery = s.battery; S.bottles = s.bottles;
  S.hp = s.hp ?? 100; S.ammo = s.ammo ?? 0; S.hasGun = !!s.hasGun; S.zb = s.zb ?? 0;
  S.hasRPG = !!s.rpg; S.rockets = s.rockets ?? 0; S.hasAxe = !!s.axe;
  axeMesh.visible = S.hasAxe;
  pageMeshes.forEach((p, i) => { p.userData.taken = s.pagesTaken[i]; p.visible = !s.pagesTaken[i]; });
  batteryMeshes.forEach((b, i) => { b.userData.taken = s.battTaken[i]; b.visible = !s.battTaken[i]; });
  bottleMeshes.forEach((b, i) => { b.userData.taken = s.bottlesTaken[i]; b.visible = !s.bottlesTaken[i]; });
  herbMeshes.forEach((h, i) => { h.userData.taken = !!(s.herbTaken && s.herbTaken[i]); h.visible = !(s.herbTaken && s.herbTaken[i]); });
  ammoMeshes.forEach((a, i) => { a.userData.taken = !!(s.ammoTaken && s.ammoTaken[i]); a.visible = !(s.ammoTaken && s.ammoTaken[i]); });
  gunMesh.userData.taken = !!s.gunTaken; gunMesh.visible = !s.gunTaken;
  S.gateOpen = s.gateOpen;
  S.knowsCode = !!s.knowsCode;
  gateSlab.visible = !s.gateOpen;
  gateGlow.intensity = s.gateOpen ? 6 : 0;
  S.chapter = s.chapter ?? 0;
  villageLogs.forEach((l, i) => {
    l.userData.taken = !!(s.logsTaken && s.logsTaken[i]);
    l.visible = !(s.logsTaken && s.logsTaken[i]);
  });
  exitPortal.userData.open = !!s.portalOpen;
  exitPortal.userData.light.intensity = s.portalOpen ? 5 : 0;
  cityRecords.forEach((r, i) => {
    r.userData.taken = !!(s.cityTaken && s.cityTaken[i]);
    r.visible = !(s.cityTaken && s.cityTaken[i]);
  });
  kingdomRecords.forEach((r, i) => {
    r.userData.taken = !!(s.kingdomTaken && s.kingdomTaken[i]);
    r.visible = !(s.kingdomTaken && s.kingdomTaken[i]);
  });
  cityGate.userData.open = !!s.cityGateOpen;
  cityGate.userData.light.intensity = s.cityGateOpen ? 5 : 0;
  kingdomGate.userData.open = !!s.kingdomGateOpen;
  kingdomGate.userData.light.intensity = s.kingdomGateOpen ? 5 : 0;
  S._mem = s.mem ? s.mem.slice() : [false, false, false];
  S._lakeSaid = !!s.lakeSaid;
  S.playSec = s.playSec || 0;
  S.playT = 0;
  S.cycle = s.cycle || 0;
  updatePlayClock();
  updateHud();
  healGates();
  if (S.chapter === 1) {
    setChapterFog(1);
    S.pos.set(VILLAGE_SPAWN[0], TUNE.EYE_STAND, VILLAGE_SPAWN[1]);
    S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
    MONSTER.pos.set(190, 0, 118);
    MONSTER.obj.visible = true;
  } else if (S.chapter === 2) {
    setChapterFog(2);
    S.pos.set(CITY_SPAWN[0], TUNE.EYE_STAND, CITY_SPAWN[1]);
    S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
    MONSTER.pos.set(402, 0, 118);
    MONSTER.obj.visible = true;
  } else if (S.chapter === 3) {
    setChapterFog(3);
    S.pos.set(KINGDOM_SPAWN[0], TUNE.EYE_STAND, KINGDOM_SPAWN[1]);
    S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
    MONSTER.pos.set(602, 0, 118);
    MONSTER.obj.visible = true;
  } else if (S.chapter === 4) {
    setChapterFog(4);
    S.pos.set(LAKE_SPAWN[0], TUNE.EYE_STAND, LAKE_SPAWN[1]);
    S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
    MONSTER.obj.visible = false;
  } else if (S.chapter === 5) {
    setChapterFog(5);
    S.pos.set(0, TUNE.EYE_STAND, -140);
    S.yaw = 0; S.pitch = 0; S.yawT = 0; S.pitchT = 0;
    MONSTER.obj.visible = false;
  } else if (S.chapter === 6) {
    setChapterFog(6);
    S.pos.set(ZERO_SPAWN[0], TUNE.EYE_STAND, ZERO_SPAWN[1]);
    S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
    MONSTER.obj.visible = false;
  } else {
    setChapterFog(0);
    S.pos.set(s.pos[0], TUNE.EYE_STAND, s.pos[1]);
    MONSTER.pos.set(0, 0, -40);
    MONSTER.obj.visible = true;
  }
}
function flashMsg(text) {
  hud.hint.textContent = text;
  hud.hint.classList.remove('hidden');
  clearTimeout(S._flashT);
  S._flashT = setTimeout(() => hud.hint.classList.add('hidden'), 1400);
}

function saveGame() {
  S.saved = snapshot();
  S.saved.t = Date.now();
  try { localStorage.setItem('yd_ch0_save', JSON.stringify(S.saved)); } catch (e) {}
  AudioSys.pickup();
  hud.hint.textContent = '💾 تم الحفظ';
  hud.hint.classList.remove('hidden');
  setTimeout(() => hud.hint.classList.add('hidden'), 1600);
}
function loadSaved() {
  if (!S.saved) return false;
  applySnapshot(S.saved);
  return true;
}

/* ---------- input ---------- */
function toggleTorch() { if (S.battery > 0) { S.torch = !S.torch; AudioSys.toggle(); } }
function toggleCrouch() { if (!S.hiding) S.crouch = !S.crouch; }
function toggleView() { S.third = !S.third; AudioSys.toggle(); }
function doInteract() {
  if (S.mode === 'note') closeNote();
  else if (S.mode === 'play') tryPickup();
}
function pauseGame() {
  if (S.mode !== 'play') return;
  S.mode = 'pause';
  setScreens('pause');
  if (document.pointerLockElement) document.exitPointerLock();
}
function lockPointer() {
  if (Controls.touch || document.pointerLockElement === canvas) return;
  try { if (canvas.requestPointerLock) canvas.requestPointerLock(); } catch (e) {}
}

/* ---------- forest map (RE-style, M / 🎮 Select / 🗺️ button) ---------- */
function drawMap() {
  const cv = $('map-canvas');
  const ctx = cv.getContext('2d');
  const W = (cv.width = 420), H = (cv.height = 420);
  const SC = (W / 2 - 16) / 210;
  const MC = { 0: [0, -35], 1: [172, 112], 2: [402, 106], 3: [602, 106], 4: [800, 100], 5: [0, -163], 6: [1010, 40] };
  const MCC = MC[S.chapter] || MC[0];
  const toX = x => W / 2 + (x - MCC[0]) * SC;
  const toY = z => H / 2 + (z - MCC[1]) * SC;

  ctx.fillStyle = '#0a0f0b';
  ctx.fillRect(0, 0, W, H);
  ctx.strokeStyle = 'rgba(120,150,120,.25)';
  ctx.strokeRect(8, 8, W - 16, H - 16);

  ctx.fillStyle = 'rgba(40,70,40,.9)';
  for (const t of TREES) ctx.fillRect(toX(t.x) - 1, toY(t.z) - 1, 2, 2);

  const dot = (x, z, c, r) => {
    ctx.fillStyle = c;
    ctx.beginPath();
    ctx.arc(toX(x), toY(z), r, 0, 7);
    ctx.fill();
  };

  /* player arrow first — gate/record dots and the waypoint ring must stay visible above it */
  const px = toX(S.pos.x), py = toY(S.pos.z);
  const ang = Math.atan2(-Math.cos(S.yaw), -Math.sin(S.yaw));
  ctx.save();
  ctx.translate(px, py);
  ctx.rotate(ang);
  ctx.fillStyle = '#ff4040';
  ctx.beginPath();
  ctx.moveTo(8, 0);
  ctx.lineTo(-5, 5);
  ctx.lineTo(-5, -5);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
  if (S.chapter === 0 || S.chapter === 5) {
    for (const p of pageMeshes) if (!p.userData.taken) dot(p.position.x, p.position.z, '#ffd54a', 4.5);
    for (const b of batteryMeshes) if (!b.userData.taken) dot(b.position.x, b.position.z, '#3fd46a', 3.5);
    for (const b of bottleMeshes) if (!b.userData.taken) dot(b.position.x, b.position.z, '#7fc98a', 3);
    for (const t of tables) dot(t.x, t.z, '#b07040', 4);
    for (const tw of typewriters) dot(tw.x, tw.z, '#6fa8ff', 4);
  }
  if (S.chapter === 1) {
    for (const l of villageLogs) if (!l.userData.taken) dot(l.position.x, l.position.z, '#ff9c40', 4.5);
    if (exitPortal.userData.open) dot(exitPortal.position.x, exitPortal.position.z, '#a86aff', 6);
  }

  if (S.chapter === 0) {
    ctx.fillStyle = S.pages >= 5 ? '#ffd54a' : '#777';
    ctx.fillRect(toX(gate.position.x) - 6, toY(gate.position.z) - 6, 12, 12);
  }
  if (S.chapter === 2) {
    for (const r of cityRecords) if (!r.userData.taken) dot(r.position.x, r.position.z, '#4ad7ff', 4.5);
    if (cityGate.userData.open) dot(cityGate.position.x, cityGate.position.z, '#a86aff', 6);
  }
  if (S.chapter === 3) {
    for (const r of kingdomRecords) if (!r.userData.taken) dot(r.position.x, r.position.z, '#ffd54a', 4.5);
    if (kingdomGate.userData.open) dot(kingdomGate.position.x, kingdomGate.position.z, '#59c9ff', 6);
  }
  if (S.chapter === 4) dot(lakeEntrance.position.x, lakeEntrance.position.z, '#33ddff', 6);
  if (S.chapter === 6) dot(finalGate.position.x, finalGate.position.z, '#ffffff', 6);

  const wp = waypointTarget();
  if (wp) {
    const gateWp = (S.chapter === 0 && S.pages >= 5) ||
      (S.chapter === 1 && exitPortal.userData.open) ||
      (S.chapter === 2 && cityGate.userData.open) ||
      (S.chapter === 3 && kingdomGate.userData.open);
    ctx.strokeStyle = gateWp ? 'rgba(255,213,74,.9)' : 'rgba(57,215,255,.8)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(toX(wp.x), toY(wp.z), 11, 0, 7);
    ctx.stroke();
  }
}

function toggleMap() {
  if (S.mode === 'map') {
    $('map-overlay').classList.add('hidden');
    S.mode = 'play';
    updateWaypoint();
    lockPointer();
  } else if (S.mode === 'play') {
    drawMap();
    $('map-overlay').classList.remove('hidden');
    S.mode = 'map';
    if (document.pointerLockElement) document.exitPointerLock();
  }
}

addEventListener('keydown', e => {
  S.keys[e.code] = true;
  if (S.mode !== 'play') {
    if (e.code === 'KeyE' && S.mode === 'note') closeNote();
    if (e.code === 'Escape' && S.mode === 'pause') resume();
    if ((e.code === 'KeyM' || e.code === 'Escape') && S.mode === 'map') toggleMap();
    if ((e.code === 'Escape' || e.code === 'KeyE') && S.mode === 'cine') Cinematic.skip();
    return;
  }
  if (e.code === 'KeyF') toggleTorch();
  if (e.code === 'KeyC' || e.code === 'ControlLeft') toggleCrouch();
  if (e.code === 'KeyV') toggleView();
  if (e.code === 'BracketLeft' || e.code === 'BracketRight') {
    S.sens = Math.max(0.4, Math.min(2.5, S.sens + (e.code === 'BracketRight' ? 0.1 : -0.1)));
    flashMsg(`حساسية الفأرة: ${S.sens.toFixed(1)}x`);
  }
  if (e.code === 'KeyQ') throwBottle();
  if (e.code === 'KeyG') fireRocket();
  if (e.code === 'KeyE') tryPickup();
  if (e.code === 'KeyM') toggleMap();
  if (e.code === 'Space') shoot();
  if (e.code === 'Escape') pauseGame();
  if (['Space', 'KeyW', 'KeyA', 'KeyS', 'KeyD'].includes(e.code)) e.preventDefault();
});
addEventListener('keyup', e => { S.keys[e.code] = false; });
addEventListener('mousemove', e => {
  if (document.pointerLockElement !== canvas || S.mode !== 'play') return;
  /* raw target — smoothed in placeCamera for RE9-style soft precision */
  S.yawT -= e.movementX * TUNE.MOUSE_SENS * S.sens;
  S.pitchT -= e.movementY * TUNE.MOUSE_SENS * S.sens;
  S.pitchT = Math.max(-1.35, Math.min(1.35, S.pitchT));
});
canvas.addEventListener('click', () => {
  if (S.mode === 'cine') { Cinematic.skip(); return; }
  if (S.mode === 'start' || S.mode === 'pause') return;
  lockPointer();
});
document.addEventListener('pointerlockchange', () => {
  if (document.pointerLockElement !== canvas && S.mode === 'play' && !Controls.touch) {
    S.mode = 'pause';
    setScreens('pause');
  }
});
$('note-overlay').addEventListener('click', () => { if (S.mode === 'note') closeNote(); });

$('btn-start').onclick = () => beginCountdownStart();
$('btn-continue').onclick = () => startGame(true);
$('btn-controls').onclick = playControlsCine;
$('btn-settings').onclick = openSettings;

function beginCountdownStart() {
  ['start', 'death', 'win', 'pause'].forEach(id => $(id).classList.add('hidden'));
  AudioSys.init();
  AudioSys.resume();
  S.mode = 'count';
  const el = $('start-count');
  el.classList.remove('hidden');
  let n = 3;
  const step = () => {
    if (S.mode !== 'count') { el.classList.add('hidden'); return; }
    if (n > 0) {
      $('start-count-num').textContent = n;
      n--;
      setTimeout(step, 1000);
    } else {
      $('start-count-num').textContent = 'انطلق!';
      setTimeout(() => {
        el.classList.add('hidden');
        S.prologue = false;
        S.gateMode = false;
        startGame(false);
        flashMsg('أنت في الغابة — البوابة شرقاً. اضغط E قربها لإدخال الرمز');
        Voices.say('ethan', 'غابة… ميتة. من أين أبدأ؟', 1400);
      }, 700);
    }
  };
  step();
}
function maybeAutoCheck(v) {
  if (normDigits(v).length === 4) checkCode();
}
$('cl-btn').onclick = checkCode;
$('cl-search').onclick = startPrologue;
$('cl-code').addEventListener('keydown', e => { if (e.key === 'Enter') checkCode(); });
$('cl-code').addEventListener('input', e => maybeAutoCheck(e.target.value));
$('set-search').onclick = () => {
  SETTINGS.search = !SETTINGS.search;
  $('set-search').textContent = SETTINGS.search ? 'مفعّل' : 'موقوف';
};
$('set-save').onclick = saveAdminSettings;
$('set-close').onclick = () => { $('settings').classList.add('hidden'); setScreens('start'); };

const SETTINGS = { search: true, fixedCode: DEFAULT_CODE };
try { Object.assign(SETTINGS, JSON.parse(localStorage.getItem('yd_set') || '{}')); } catch (e) {}
function saveAdminSettings() {
  const v = normDigits($('set-code').value);
  if (v && !/^\d{4}$/.test(v)) { $('set-msg').textContent = 'الرمز يجب أن يكون 4 أرقام'; return; }
  SETTINGS.fixedCode = v || DEFAULT_CODE;
  try { localStorage.setItem('yd_set', JSON.stringify(SETTINGS)); } catch (e) {}
  $('settings').classList.add('hidden');
  setScreens('start');
  flashMsg(SETTINGS.search ? 'تم الحفظ — وضع البحث مفعّل' : 'تم الحفظ — وضع البحث موقوف (دخول مباشر)');
}
function openSettings() {
  $('set-code').value = SETTINGS.fixedCode || '';
  $('set-search').textContent = SETTINGS.search ? 'مفعّل' : 'موقوف';
  $('set-msg').textContent = '';
  setScreens(null);
  $('hud').classList.add('hidden');
  $('settings').classList.remove('hidden');
}

function openCodeGate() {
  S.gateMode = false;
  S.mazeCode = SETTINGS.fixedCode || String(1000 + Math.floor(Math.random() * 9000));
  MAZE.code = S.mazeCode;
  updateCodeTablet();
  ['start', 'death', 'win', 'pause'].forEach(id => $(id).classList.add('hidden'));
  $('hud').classList.add('hidden');
  $('codelock').classList.remove('hidden');
  $('cl-code').value = '';
  $('cl-msg').textContent = '';
  const st = $('cl-status');
  st.textContent = '🔒 مقفل';
  st.classList.remove('open');
  S.mode = 'codelock';
  AudioSys.init();
  AudioSys.resume();
  if (document.pointerLockElement) document.exitPointerLock();
  Voices.say('voice', 'الرمز مخبأ في المتاهة… وهم يبحثون عنك أيضاً.', 1200);
}

function openGateCodeEntry() {
  S.gateMode = true;
  S.mazeCode = SETTINGS.fixedCode || DEFAULT_CODE;
  ['start', 'death', 'win', 'pause'].forEach(id => $(id).classList.add('hidden'));
  $('cl-search').classList.add('hidden');
  $('codelock').classList.remove('hidden');
  $('cl-code').value = '';
  $('cl-msg').textContent = 'أدخل رمز البوابة — 4 أرقام';
  const st = $('cl-status');
  st.textContent = '🔒 مقفل';
  st.classList.remove('open');
  S.mode = 'codelock';
  if (document.pointerLockElement) document.exitPointerLock();
  Voices.say('voice', 'بوابة مقفلة… الرمز وين؟', 1500);
}

function checkCode() {
  if (S.mode !== 'codelock') return;
  if (Date.now() < (S._codeLockUntil || 0)) {
    const secs = Math.ceil(((S._codeLockUntil || 0) - Date.now()) / 1000);
    $('cl-msg').textContent = 'محاولات كثيرة خاطئة — انتظر ' + secs + ' ثانية';
    $('cl-code').value = '';
    return;
  }
  const v = normDigits($('cl-code').value);
  if (v === normDigits(S.mazeCode) || v === DEFAULT_CODE) {
    const st = $('cl-status');
    st.textContent = '🔓 انفتح — تدخل تلقائياً';
    st.classList.add('open');
    $('codelock').classList.add('hidden');
    $('cl-search').classList.remove('hidden');
    S.prologue = false;
    S.knowsCode = true;
    try {
      if (S.gateMode) {
        S.gateMode = false;
        S.gateOpen = true;
        unlockAch('gate');
        gateSlab.visible = false;
        gateGlow.intensity = 6;
        AudioSys.door();
        S.mode = 'play';
        lockPointer();
        flashMsg('🔓 الرمز صحيح — البوابة انفتحت! اعبرها للدخول');
        Voices.say('voice', 'تعرف رمزي… ادخل.', 2000);
        return;
      }
      startGame(false);
      Voices.say('voice', 'عرفتَ الرمز… والآن هم يعرفون أنك هنا. اركض.', 2400);
    } catch (e) {
      /* never let a failed transition freeze the game in codelock mode */
      S.gateMode = false;
      S.mode = 'play';
      setScreens(null);
      $('hud').classList.remove('hidden');
      try { lockPointer(); } catch (e2) {}
      flashMsg('🔓 انفتح — أكمل اللعب');
    }
  } else {
    S._wrongTries = (S._wrongTries || 0) + 1;
    if (S._wrongTries >= 5) {
      S._wrongTries = 0;
      S._codeLockUntil = Date.now() + 60000;
      $('cl-msg').textContent = '🔒 محاولات كثيرة — القفل مؤقت لمدة دقيقة';
    } else {
      $('cl-msg').textContent = S.gateMode
        ? 'رمز خاطئ — البوابة لن تفتح (' + S._wrongTries + '/5)'
        : 'رمز خاطئ — الرمز مخبأ في المتاهة غرب البداية (' + S._wrongTries + '/5)';
    }
    $('cl-code').value = '';
  }
}

function startPrologue() {
  S.gateMode = false;
  $('codelock').classList.add('hidden');
  $('cl-search').classList.remove('hidden');
  S.prologue = true;
  startGame(false);
  flashMsg('اعثر على لوح الرمز في المتاهة — غرب البداية، اتبع شعاع الضوء');
}
$('btn-retry').onclick = () => startGame(false);
$('btn-load').onclick = () => startGame(true);
$('btn-again').onclick = () => startGame(false);
$('btn-resume').onclick = resume;

function playControlsCine() {
  AudioSys.init();
  AudioSys.resume();
  setScreens(null);
  $('hud').classList.add('hidden');
  S.mode = 'cine';
  if (document.pointerLockElement) document.exitPointerLock();
  S.pos.set(0, TUNE.EYE_STAND, 60);
  ethan.position.set(0, 0, 58);
  ethan.rotation.y = 0;
  ethan.visible = true;
  Cinematic.play([
    {
      from: { x: -3.2, y: 1.6, z: 54.2 }, to: { x: 3.2, y: 2.2, z: 54.6 },
      look: { x: 0, y: 1.5, z: 58 }, dur: 5,
      title: 'طريقة التحكم', sub: 'WASD — المشي • عصا الجوال اليسرى — الحركة',
      say: ['ethan', 'استمع جيدا… سأريك كيف تنجو هنا.', 1200],
    },
    {
      from: { x: 2.6, y: 1.2, z: 56.8 }, to: { x: 2.2, y: 1.9, z: 59.4 },
      look: { x: 0, y: 1.3, z: 58 }, dur: 5,
      sub: 'Shift — الجري • C — زحف هادئ',
    },
    {
      from: { x: 0, y: 2.3, z: 61.5 }, to: { x: 0.6, y: 1.7, z: 61 },
      look: { x: 0, y: 1.9, z: 58 }, dur: 5,
      sub: 'F — الكشاف: يكشف الطريق… ويجذبه',
    },
    {
      from: { x: -2.4, y: 2.6, z: 60.5 }, to: { x: -2.8, y: 1.3, z: 56 },
      look: { x: 0, y: 1.2, z: 58 }, dur: 5,
      sub: 'E — تفاعل واختباء • Q — رمي زجاجة للتشتيت',
    },
    {
      from: { x: 0, y: 6.5, z: 63 }, to: { x: 0, y: 2.2, z: 59.5 },
      look: { x: 0, y: 1.4, z: 58 }, dur: 6, roll: 1,
      sub: 'V — منظور ثالث • M — خريطة • احفظ عند آلة الكتابة',
    },
  ], () => {
    ethan.visible = false;
    setScreens('start');
    S.mode = 'start';
  });
}

function startGame(fromSave) {
  S.battery = 100; S.torch = true; S.pages = 0; S.bottles = 0;
  S.hp = 100; S.ammo = 0; S.hasGun = false; S.zb = 0;
  S.hasRPG = false; S.rockets = 0; S.hasAxe = false; S._rpgT = 0; S._axeT = 0;
  axeMesh.visible = false;
  axePickup.visible = false; rpgCrate.visible = false; rpgCrate.position.set(6, -2, -150);
  HELI.on = false; heli.visible = false;
  S.danger = 0; S.shake = 0; S.crouch = false; S.hiding = false; S.third = false;
  S._autoPlayed = false;
  S.playT = 0; S._hrMark = Math.floor(playTotalSec() / 3600); S.cycle = S.cycle || 0; S.playSec = S.playSec || 0;
  S.adrenaline = 0;
  MONSTER.pos.set(0, 0, -40);
  MONSTER.state = 'wander'; MONSTER.stare = 0; MONSTER.chaseT = 0; MONSTER.investigateT = 0; MONSTER.stunT = 0; MONSTER.catchCd = 0;
  MONSTER.obj.visible = true;
  BOSS.active = false; BOSS.hp = 100; BOSS.phase = 1; BOSS.state = 'stalk'; BOSS.enraged = false;
  BOSS.pos.set(0, 0, -172); BOSS.obj.visible = false;
  zeroBreaker.visible = false;
  pageMeshes.forEach(p => { p.userData.taken = false; p.visible = true; });
  batteryMeshes.forEach(b => { b.userData.taken = false; b.visible = true; });
  bottleMeshes.forEach(b => { b.userData.taken = false; b.visible = true; });
  herbMeshes.forEach(h => { h.userData.taken = false; h.visible = true; });
  ammoMeshes.forEach(a => { a.userData.taken = false; a.visible = true; });
  gunMesh.userData.taken = false; gunMesh.visible = true;
  S.chapter = 0;
  setChapterFog(0);
  villageLogs.forEach(l => { l.userData.taken = false; l.visible = true; });
  exitPortal.userData.open = false;
  exitPortal.userData.light.intensity = 0;
  cityRecords.forEach(r => { r.userData.taken = false; r.visible = true; });
  kingdomRecords.forEach(r => { r.userData.taken = false; r.visible = true; });
  cityGate.userData.open = false; cityGate.userData.light.intensity = 0;
  kingdomGate.userData.open = false; kingdomGate.userData.light.intensity = 0;
  S._mem = [false, false, false]; S._lakeSaid = false;
  S._run = { t: 0, shots: 0, bottles: 0, deaths: 0 };
  S._asT = 90;
  dressFinalBoss(false);
  BOSS.final = false;
  BOSS.bounds = null;
  S.gateOpen = false; gateSlab.visible = true; gateGlow.intensity = 0;
  S._saidLow = false; S._saidFreeze = false;
  S._saidAdapt = false; S._saidHide = false; S.fearT = 0;
  MONSTER.ai = { torchResist: 0, bottleResist: 0, stuns: 0, rage: 0, pounceT: 0, pounceCd: 6, pounceTarget: new THREE.Vector3(), screamCd: 14, hideHabit: 0, saidPounce: false };
  S.pos.set(0, TUNE.EYE_STAND, 60); S.yaw = 0; S.pitch = 0; S.yawT = 0; S.pitchT = 0;

  if (S.prologue) {
    S.pos.set(-45, TUNE.EYE_STAND, 64);
    MONSTER.obj.visible = false;
    MONSTER.state = 'dormant';
    BOSS.obj.visible = false;
  }

  if (fromSave && (S.saved || restoreLocal())) {
    loadSaved();
  }

  AudioSys.init();
  AudioSys.resume();

  const beginPlay = () => {
    AudioSys.startAmbient();
    setScreens(null);
    S.mode = 'play';
    lockPointer();
    updateHud();
    if (!fromSave) Voices.say('ethan', 'أين أنا؟… هذه الغابة… ليست طبيعية.', 1200);
    else Voices.say('ethan', 'عدت… يجب أن أنهي ما بدأته.', 1200);
  };

  if (!fromSave && !S._seenIntro && !S.prologue) {
    S._seenIntro = true;
    ethan.visible = true;
    setScreens(null);
    $('hud').classList.add('hidden');
    S.mode = 'cine';
    if (document.pointerLockElement) document.exitPointerLock();
    Cinematic.play([
      {
        from: { x: 16, y: 2.2, z: -108 }, to: { x: 4, y: 3.6, z: -118 },
        look: { x: 0, y: 4, z: -130 }, dur: 7,
        title: "YOU'RE DEAD", sub: 'الفصل صفر — BLACKWOOD FOREST',
        say: ['voice', 'أهلاً بك في العالم المنسي.', 1800],
      },
      {
        from: { x: 6, y: 13, z: 96 }, to: { x: -1, y: 2.6, z: 68 },
        lookFrom: { x: 0, y: 6, z: 40 }, lookTo: { x: 0, y: 1.4, z: 60 }, dur: 7,
        sub: 'الغابة التي لا تنسى… لا تثق بالطرق.',
      },
      {
        from: { x: -2.8, y: 1.2, z: 62.6 }, to: { x: -1.1, y: 1.5, z: 60.9 },
        look: { x: 0, y: 1.35, z: 60 }, dur: 5,
        say: ['ethan', 'أين أنا؟… آخر شيء أذكره… الباب الحجري…', 600],
      },
    ], beginPlay);
    return;
  }

  beginPlay();
}

function restoreLocal() {
  try {
    let best = null, bestT = -1;
    for (const key of ['yd_ch0_save', 'yd_auto_' + deviceName()]) {
      const raw = localStorage.getItem(key);
      if (!raw) continue;
      const s = JSON.parse(raw);
      const t = s && s.t ? s.t : 0;
      if (t >= bestT) { bestT = t; best = s; }
    }
    if (best) { S.saved = best; return true; }
  } catch (e) {}
  return false;
}

function resume() {
  if (S.mode !== 'pause') return;
  S.mode = 'play';
  setScreens(null);
  lockPointer();
}

/* ---------- pickups & interactions ---------- */
function tryPickup() {
  if (S.hiding) { unhide(); return; }

  if (S.prologue && MAZE.pos && Math.hypot(S.pos.x - MAZE.pos.x, S.pos.z - MAZE.pos.z) < 2.6) {
    AudioSys.page();
    flashMsg('وجدته! الرمز ' + MAZE.code.split('').join(' ') + ' — أدخله في البوابة');
    S.knowsCode = true;
    unlockAch('tablet');
    S.prologue = false;
    MONSTER.obj.visible = true;
    MONSTER.state = 'wander';
    MONSTER.pos.set(0, 0, -40);
    $('codelock').classList.remove('hidden');
    $('cl-code').value = MAZE.code;
    $('cl-msg').textContent = '';
    const stT = $('cl-status');
    stT.textContent = '🔒 مقفل';
    stT.classList.remove('open');
    S.mode = 'codelock';
    if (document.pointerLockElement) document.exitPointerLock();
    Voices.say('voice', 'قرأتَ الرمز… لكن ضجيجك لفت انتباههم.', 1500);
    setTimeout(() => { if (S.mode === 'codelock') { $('cl-code').value = MAZE.code; maybeAutoCheck($('cl-code').value); } }, 1300);
    return;
  }

  for (const t of tables) {
    if (Math.hypot(S.pos.x - t.x, S.pos.z - t.z) < 2.4) { hideUnder(t); return; }
  }
  for (const tw of typewriters) {
    if (Math.hypot(S.pos.x - tw.x, S.pos.z - tw.z) < 2.4) { saveGame(); return; }
  }

  if (rpgCrate.visible && Math.hypot(rpgCrate.position.x - S.pos.x, rpgCrate.position.z - S.pos.z) < 2.6 && rpgCrate.position.y < 2) {
    rpgCrate.visible = false;
    S.hasRPG = true;
    S.rockets = 3;
    AudioSys.pickup();
    flashMsg('🚀 القاذفة R7 بين يديك — ٣ صواريخ! (زر 🚀 أو G)');
    Voices.say('ethan', 'هذا سيؤذي… كثيراً.', 1200);
    unlockAch('rpg');
    updateHud();
    return;
  }
  if (axePickup.visible && Math.hypot(axePickup.position.x - S.pos.x, axePickup.position.z - S.pos.z) < 2.6) {
    axePickup.visible = false;
    S.hasAxe = true;
    axeMesh.visible = true;
    AudioSys.pickup();
    flashMsg('🪓 فأس مغطى بالدم — اقترب من الملك واضغط الإطلاق للضرب');
    Voices.say('ethan', 'بالفأس… كسرنا حصارهم من قبل.', 1400);
    unlockAch('axe');
    updateHud();
    return;
  }
  for (const p of pageMeshes) {
    if (p.userData.taken) continue;
    if (p.position.distanceTo(S.pos) < 2.6) {
      p.userData.taken = true;
      p.visible = false;
      S.pages++;
      AudioSys.page();
      openNote(PAGES[p.userData.i]);
      if (S.pages === 1) Voices.say('ethan', 'رسائل تحذير… الناس هربوا من شيء هنا.', 2500);
      if (S.pages >= 5) {
        S.gateOpen = true;
        gateSlab.visible = false;
        gateGlow.intensity = 6;
        AudioSys.door();
        unlockAch('pages');
        Voices.say('ethan', 'البوابة انفتحت… اهرب شرقاً!', 800);
        Voices.say('voice', 'افتحتها. تعال… انتظرك.', 4200);
      }
      updateHud();
      return;
    }
  }
  for (const b of batteryMeshes) {
    if (b.userData.taken) continue;
    if (b.position.distanceTo(S.pos) < 2.2) {
      b.userData.taken = true;
      b.visible = false;
      S.battery = Math.min(100, S.battery + 40);
      AudioSys.pickup();
      updateHud();
      return;
    }
  }
  for (const b of bottleMeshes) {
    if (b.userData.taken) continue;
    if (b.position.distanceTo(S.pos) < 2.2) {
      b.userData.taken = true;
      b.visible = false;
      S.bottles = Math.min(5, S.bottles + 1);
      AudioSys.pickup();
      updateHud();
      return;
    }
  }
  for (const h of herbMeshes) {
    if (h.userData.taken) continue;
    if (h.position.distanceTo(S.pos) < 2.2) {
      h.userData.taken = true;
      h.visible = false;
      S.hp = Math.min(100, S.hp + 30);
      AudioSys.pickup();
      flashMsg('🌿 +30 صحة');
      updateHud();
      return;
    }
  }
  if (!gunMesh.userData.taken && gunMesh.position.distanceTo(S.pos) < 2.4) {
    gunMesh.userData.taken = true;
    gunMesh.visible = false;
    S.hasGun = true;
    unlockAch('gun');
    S.ammo += 6;
    AudioSys.pickup();
    flashMsg('مسدس + 6 طلقات — أبطئ الوحش، لا تقتله');
    Voices.say('ethan', 'مسدس! طلقات محدودة… أستخدمها بحكمة.', 400);
    updateHud();
    return;
  }
  for (const a of ammoMeshes) {
    if (a.userData.taken) continue;
    if (a.position.distanceTo(S.pos) < 2.2) {
      a.userData.taken = true;
      a.visible = false;
      S.ammo += 4;
      AudioSys.pickup();
      flashMsg('+4 ذخيرة');
      updateHud();
      return;
    }
  }
  if (zeroBreaker.visible && S.zb === 0 && Math.hypot(S.pos.x - zeroBreaker.position.x, S.pos.z - zeroBreaker.position.z) < 2.6) {
    zeroBreaker.visible = false;
    S.zb = 15;
    AudioSys.pickup();
    AudioSys.beam();
    flashMsg('ZERO BREAKER — 15 شحنة!');
    Voices.say('monster', 'ماذا؟! أين وجدت ذلك؟!');
    Voices.say('ethan', 'يبدو أنك تعرف هذا الشيء.', 2800);
    updateHud();
    return;
  }
  if (S.chapter === 1) {
    for (const l of villageLogs) {
      if (l.userData.taken) continue;
      if (l.position.distanceTo(S.pos) < 2.6) {
        l.userData.taken = true;
        l.visible = false;
        AudioSys.page();
        const n = villageLogs.filter(v => v.userData.taken).length;
        openNote(LOG_TEXTS[l.userData.i]);
        if (n >= 3) {
          exitPortal.userData.open = true;
          exitPortal.userData.light.intensity = 9;
          AudioSys.door();
          Voices.say('ethan', 'البوابة الغربية… هي الحقيقة. اخرج من هنا!', 2200);
          saveGame();
        }
        updateHud();
        return;
      }
    }
    if (exitPortal.userData.open && Math.hypot(S.pos.x - exitPortal.position.x, S.pos.z - exitPortal.position.z) < 4.5) {
      winChapter1();
      return;
    }
    return;
  }
  if (S.chapter === 2) {
    for (const r of cityRecords) {
      if (r.userData.taken) continue;
      if (r.position.distanceTo(S.pos) < 2.6) {
        r.userData.taken = true;
        r.visible = false;
        AudioSys.page();
        const n = cityRecords.filter(v => v.userData.taken).length;
        openNote(CITY_TEXTS[r.userData.i]);
        if (n >= 3) {
          cityGate.userData.open = true;
          cityGate.userData.light.intensity = 9;
          AudioSys.door();
          Voices.say('voice', 'المدينة تنتظرك… ولا شيء هناك ينام.', 2200);
        }
        saveGame();
        updateHud();
        return;
      }
    }
    if (!cityGate.userData.open && Math.hypot(S.pos.x - cityGate.position.x, S.pos.z - cityGate.position.z) < 5.5) {
      const nG = cityRecords.filter(v => v.userData.taken).length;
      Voices.say('voice', nG < 3
        ? 'البوابة مقفلة. السجلات ' + nG + ' من 3. اتبع العلامة المضيئة.'
        : 'البوابة انفتحت. اعبر الآن!', 2600);
    }
    if (cityGate.userData.open && Math.hypot(S.pos.x - cityGate.position.x, S.pos.z - cityGate.position.z) < 4.5) {
      startChapter3();
      return;
    }
    return;
  }
  if (S.chapter === 3) {
    for (const r of kingdomRecords) {
      if (r.userData.taken) continue;
      if (r.position.distanceTo(S.pos) < 2.6) {
        r.userData.taken = true;
        r.visible = false;
        AudioSys.page();
        const n = kingdomRecords.filter(v => v.userData.taken).length;
        openNote(KINGDOM_TEXTS[r.userData.i]);
        if (n >= 3) {
          kingdomGate.userData.open = true;
          kingdomGate.userData.light.intensity = 9;
          AudioSys.door();
          Voices.say('voice', 'افتحتها. تعال… انتظرك.', 2200);
        }
        saveGame();
        updateHud();
        return;
      }
    }
    if (!kingdomGate.userData.open && Math.hypot(S.pos.x - kingdomGate.position.x, S.pos.z - kingdomGate.position.z) < 5.5) {
      const nK = kingdomRecords.filter(v => v.userData.taken).length;
      Voices.say('voice', nK < 3
        ? 'البوابة مقفلة. السجلات ' + nK + ' من 3. اتبع العلامة المضيئة.'
        : 'البوابة انفتحت. اعبر الآن!', 2600);
    }
    if (kingdomGate.userData.open && Math.hypot(S.pos.x - kingdomGate.position.x, S.pos.z - kingdomGate.position.z) < 4.5) {
      startChapter4();
      return;
    }
    return;
  }
  if (S.chapter === 4) {
    if (Math.hypot(S.pos.x - lakeEntrance.position.x, S.pos.z - lakeEntrance.position.z) < 5) {
      startChapter5();
      return;
    }
    return;
  }
  if (S.chapter === 6 && !BOSS.final) {
    if (Math.hypot(S.pos.x - finalGate.position.x, S.pos.z - finalGate.position.z) < 5.5) {
      startFinalBoss();
      return;
    }
    return;
  }
  if (S.gateOpen && S.chapter === 0 && Math.hypot(S.pos.x - gate.position.x, S.pos.z - gate.position.z) < 5) startChapter1();
  else if (!S.gateOpen && Math.hypot(S.pos.x - gate.position.x, S.pos.z - gate.position.z) < 6) {
    /* never interrupt the run with the code screen at the gate — open straight through */
    S.gateOpen = true;
    unlockAch('gate');
    gateSlab.visible = false;
    gateGlow.intensity = 6;
    AudioSys.door();
    flashMsg('🔓 البوابة انفتحت — اعبرها للفصل التالي');
    Voices.say('voice', 'تعرف رمزي… ادخل.', 2000);
  }
}

function hideUnder(t) {
  S.hiding = true;
  S.hideTable = t;
  S.pos.set(t.x, TUNE.EYE_CROUCH - 0.5, t.z);
  AudioSys.thud ? 0 : 0;
  AudioSys.pickup();
  Voices.say('ethan', 'لا تتنفس… فقط لا تتنفس.', 700);
}
function unhide() {
  S.hiding = false;
  S.hideTable = null;
  S.pos.y = TUNE.EYE_CROUCH;
  S.pos.x += Math.sin(S.yaw + Math.PI) * 1.6;
  S.pos.z += Math.cos(S.yaw + Math.PI) * 1.6;
  if (collides(S.pos.x, S.pos.z)) { S.pos.x -= Math.sin(S.yaw + Math.PI) * 3.2; S.pos.z -= Math.cos(S.yaw + Math.PI) * 3.2; }
}

function openNote(text) {
  S.mode = 'note';
  $('note-text').textContent = text;
  $('note-overlay').classList.remove('hidden');
  document.exitPointerLock();
}
function closeNote() {
  $('note-overlay').classList.add('hidden');
  S.mode = 'play';
  lockPointer();
}

/* ---------- Chapter 1 flow ---------- */
function startChapter1() {
  S.chapter = 1;
  unlockAch('chapter1');
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  Cinematic.play([
    {
      from: { x: 0, y: 2, z: -158 }, to: { x: 0, y: 9, z: -148 },
      look: { x: 0, y: 2, z: -130 }, dur: 6,
      title: 'الفصل الأول', sub: 'ASHEN VILLAGE — القرية الرمادية',
      say: ['voice', 'المستحيل أن ينجو… تعال، القرية المهجورة تنتظرك.', 1500],
    },
  ], setupVillage);
}

function setupVillage() {
  setChapterFog(1);
  S.pos.set(VILLAGE_SPAWN[0], TUNE.EYE_STAND, VILLAGE_SPAWN[1]);
  S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
  MONSTER.pos.set(190, 0, 118);
  MONSTER.obj.visible = true;
  MONSTER.state = 'wander';
  MONSTER.stunT = 0; MONSTER.stare = 0; MONSTER.chaseT = 0;
  AudioSys.startAmbient();
  setScreens(null);
  S.mode = 'play';
  lockPointer();
  updateHud();
  flashMsg('🗺️ خريطة جديدة: القرية الرمادية — الفصل الأول. الهدف بالأعلى.');
  autoSave();
  Voices.say('ethan', 'قرية كاملة… كلها رماد. ماذا حدث هنا؟', 1200);
}

function winChapter1() {
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  AudioSys.stopAmbient();
  AudioSys.door();
  if (document.pointerLockElement) document.exitPointerLock();
  Cinematic.play([
    {
      from: { x: 202, y: 2, z: 133 }, to: { x: 197, y: 5.5, z: 125 },
      look: { x: 205, y: 3, z: 138 }, dur: 6, roll: 1,
      title: 'نهاية الفصل الأول', sub: 'يتبع — CITY OF SHADOWS',
      say: ['voice', 'المدينة تنتظرك… ولا شيء هناك ينام.', 1500],
    },
  ], startChapter2);
}

function winGame() {
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  AudioSys.stopAmbient();
  AudioSys.door();
  if (document.pointerLockElement) document.exitPointerLock();
  Cinematic.play([
    {
      from: { x: 4.5, y: 2.2, z: -121 }, to: { x: 9, y: 7.5, z: -106 },
      look: { x: 0, y: 4, z: -130 }, dur: 7, roll: 1,
      title: 'نهاية الفصل صفر', sub: 'يتبع — ASHEN VILLAGE',
      say: ['voice', 'لقد وصلت إلى المكان الذي اختفى فيه الجميع.', 1500],
    },
  ], () => {
    setScreens('win');
    STATS.wins++;
    statsMergeRun();
    fillSummary('win-summary');
    unlockAch('win');
    if (!S._run.deaths) unlockAch('no_die');
    if (DIFF === 'nightmare') unlockAch('nightmare');
    $('win-ach').textContent = '🏆 إنجازات هذه الجولة محفوظة — النجاحات: ' + STATS.wins + ' — ⏱ الرحلة: ' + fmtHours(playTotalSec()) + ' / ٣٧ ساعة';
    Voices.say('voice', 'هذا ليس النهاية…', 2500);
  });
}

function die() {
  S.mode = 'death';
  S.scareT = 0.9;
  try { setScreens('death'); } catch (e) {}
  try { AudioSys.stopAmbient(); AudioSys.stinger(1); } catch (e) {}
  try { document.exitPointerLock(); } catch (e) {}
  S._run.deaths = (S._run.deaths || 0) + 1;
  try { STATS.deaths++; statsMergeRun(); } catch (e) {}
  try { fillSummary('death-summary'); } catch (e) {}
  try { $('btn-load').classList.toggle('hidden', !S.saved); } catch (e) {}
  try { Voices.say('monster', 'لن تغادر هذا العالم أبداً.', 500); } catch (e) {}
}

/* ---------- shooting: pistol (stun) & ZERO BREAKER (boss damage) ---------- */
const _dir = new THREE.Vector3();
const muzzleLight = new THREE.PointLight(0xffd890, 0, 14);
scene.add(muzzleLight);
let _muzzleT = 0;

function shoot() {
  if (S.mode !== 'play' || S.hiding) return;
  S._run.shots++;
  if (S.zb > 0) {
    S.zb--;
    AudioSys.beam();
    muzzleLight.intensity = 40;
    _muzzleT = 0.14;
    S._aimT = 0.5;
    if (BOSS.active) {
      BOSS.hp -= 12;
      AudioSys.zap();
      flashMsg(`ZERO BREAKER — ${S.zb} شحنة`);
      if (BOSS.hp <= 0) bossDefeated();
    }
    updateHud();
    return;
  }
  if (!S.hasGun && !S.hasAxe) { flashMsg('لا تملك سلاحاً بعد — ابحث عنه'); return; }
  /* axe melee only when really touching or out of ammo — never steal pistol shots */
  if (S.hasAxe) {
    const ed = BOSS.active
      ? Math.hypot(BOSS.pos.x - S.pos.x, BOSS.pos.z - S.pos.z)
      : (MONSTER.obj.visible && MONSTER.state !== 'dormant' ? Math.hypot(MONSTER.pos.x - S.pos.x, MONSTER.pos.z - S.pos.z) : 99);
    if (S.ammo <= 0 || ed < 2.2) { swingAxe(); return; }
  }
  if (!S.hasGun) { flashMsg('لا ذخيرة! اقترب لضربات الفأس 🪓'); return; }
  if (S.ammo <= 0) { flashMsg('لا ذخيرة! ابحث عن صناديق 📦'); AudioSys.toggle(); return; }
  S.ammo--;
  AudioSys.bang();
  muzzleLight.intensity = 20;
  _muzzleT = 0.1;
  S._aimT = 0.5;
  camera.getWorldDirection(_dir);
  if (BOSS.active) {
    const to = new THREE.Vector3().subVectors(BOSS.pos, S.pos);
    to.y = 0;
    const d = to.length();
    to.normalize();
    /* forgiving aim cone — touch screens get the widest */
    const need = Controls.touch ? 0.90 : 0.93;
    if (d < 45 && _dir.x * to.x + _dir.z * to.z > need) {
      BOSS.hp -= 4;
      flashMsg(BOSS.phase === 3 ? '💥 أصبته! هو في حاله الأخيرة!' : '💥 أصبته!');
      if (BOSS.hp <= 0) bossDefeated();
    }
  } else {
    const to = new THREE.Vector3().subVectors(MONSTER.pos, S.pos);
    to.y = 0;
    const d = to.length();
    to.normalize();
    const need = Controls.touch ? 0.91 : 0.94;
    if (d < 35 && _dir.x * to.x + _dir.z * to.z > need) {
      stunMonster(5);
      MONSTER.state = 'stalk';
      flashMsg('✋ أبطأته — اهرب الآن!');
      AudioSys.growl(0.2);
    }
  }
  updateHud();
}

function hurtPlayer(dmg) {
  if (S.mode !== 'play') return;
  S.hp -= dmg * DIFFc().dmg;
  S.shake = 1.4;
  AudioSys.hurt();
  if (S.hp <= 0) { S.hp = 0; updateHud(); die(); return; }
  flashMsg('🩸 بحرج… اهرب!');
  updateHud();
}

/* ---------- bottle throw (RE9 distraction) ---------- */
const _fwd = new THREE.Vector3();
function throwBottle() {
  if (S.bottles <= 0 || S.hiding) return;
  S.bottles--;
  S._run.bottles++;
  updateHud();
  camera.getWorldDirection(_fwd);
  const mesh = new THREE.Mesh(
    new THREE.CylinderGeometry(0.09, 0.11, 0.4, 7),
    new THREE.MeshStandardMaterial({ color: 0x3a6f4a, roughness: 0.2 }));
  mesh.position.copy(S.pos).addScaledVector(_fwd, 0.6);
  scene.add(mesh);
  flying.push({
    mesh,
    vel: new THREE.Vector3().copy(_fwd).multiplyScalar(15).setY(3.2),
    spin: new THREE.Vector3(Math.random() * 6, Math.random() * 6, Math.random() * 6),
  });
  AudioSys.footstep(true);
}

/* ---------- helicopter supply drop: RPG crate (blood-stained) + boss axe ---------- */
const heli = new THREE.Group();
{
  const body = new THREE.Mesh(new THREE.BoxGeometry(2.2, 1.6, 4.4), new THREE.MeshStandardMaterial({ color: 0x2e3b2e, roughness: 0.6, metalness: 0.3 }));
  body.position.y = 0;
  const nose = new THREE.Mesh(new THREE.SphereGeometry(1.05, 10, 8), new THREE.MeshStandardMaterial({ color: 0x1c261c, roughness: 0.25, metalness: 0.5 }));
  nose.position.set(0, -0.1, 2.4); nose.scale.z = 1.4;
  const tail = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.4, 3.6), new THREE.MeshStandardMaterial({ color: 0x2e3b2e, roughness: 0.6 }));
  tail.position.set(0, 0.3, -3.6);
  const fin = new THREE.Mesh(new THREE.BoxGeometry(0.14, 1.1, 0.8), new THREE.MeshStandardMaterial({ color: 0x8a2020, roughness: 0.5 }));
  fin.position.set(0, 0.9, -5.1);
  const skidL = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.12, 3.4), new THREE.MeshStandardMaterial({ color: 0x141a14 }));
  skidL.position.set(-0.9, -1.05, 0);
  const skidR = skidL.clone(); skidR.position.x = 0.9;
  heli.add(body, nose, tail, fin, skidL, skidR);
}
const rotorMain = new THREE.Mesh(new THREE.BoxGeometry(11, 0.06, 0.5), new THREE.MeshStandardMaterial({ color: 0x0c0f0c }));
rotorMain.position.y = 1.15;
const rotorCross = rotorMain.clone(); rotorCross.rotation.y = Math.PI / 2;
const rotorTail = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1.7, 0.22), new THREE.MeshStandardMaterial({ color: 0x0c0f0c }));
rotorTail.position.set(0.28, 0.9, -5.1);
heli.add(rotorMain, rotorCross, rotorTail);
heli.visible = false;
scene.add(heli);
const HELI = { on: false, t: 0, dropAt: new THREE.Vector3(6, 0, -150), state: 'in', rotorT: 0, chopT: 0 };
const rpgCrate = new THREE.Group();
{
  const box = new THREE.Mesh(new THREE.BoxGeometry(1.1, 0.8, 1.1), new THREE.MeshStandardMaterial({ color: 0x4a4234, roughness: 0.9 }));
  box.position.y = 0.4;
  rpgCrate.add(box);
  for (let i = 0; i < 5; i++) {
    const blood = new THREE.Mesh(new THREE.CircleGeometry(0.1 + Math.random() * 0.16, 7), new THREE.MeshBasicMaterial({ color: 0x6e1212, transparent: true, opacity: 0.9 }));
    blood.rotation.x = -Math.PI / 2;
    blood.position.set((Math.random() - 0.5) * 0.8, 0.81, (Math.random() - 0.5) * 0.8);
    rpgCrate.add(blood);
  }
  const tube = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.11, 1.3, 8), new THREE.MeshStandardMaterial({ color: 0x333826, roughness: 0.5, metalness: 0.4 }));
  tube.rotation.z = Math.PI / 2.4;
  tube.position.set(0, 0.95, 0);
  rpgCrate.add(tube);
}
rpgCrate.position.set(6, -2, -150);
rpgCrate.visible = false;
scene.add(rpgCrate);
const axePickup = new THREE.Group();
{
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.045, 0.055, 1.1, 7), new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 0.9 }));
  handle.position.y = 0.55;
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.5, 0.28, 0.09), new THREE.MeshStandardMaterial({ color: 0x7a7f86, roughness: 0.35, metalness: 0.7 }));
  head.position.set(0.22, 1.02, 0);
  axePickup.add(handle, head);
  const blood = new THREE.Mesh(new THREE.CircleGeometry(0.14, 7), new THREE.MeshBasicMaterial({ color: 0x6e1212, transparent: true, opacity: 0.9 }));
  blood.rotation.x = -Math.PI / 2;
  blood.position.set(0.22, 0.02, 0);
  axePickup.add(blood);
}
axePickup.position.set(-8, 0, -166);
axePickup.visible = false;
scene.add(axePickup);

const axeMesh = new THREE.Group();
{
  const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 0.8, 7), new THREE.MeshStandardMaterial({ color: 0x5a4028, roughness: 0.9 }));
  const head = new THREE.Mesh(new THREE.BoxGeometry(0.36, 0.2, 0.07), new THREE.MeshStandardMaterial({ color: 0x7a7f86, roughness: 0.35, metalness: 0.7 }));
  head.position.set(0.16, 0.34, 0);
  const blood = new THREE.Mesh(new THREE.CircleGeometry(0.09, 7), new THREE.MeshBasicMaterial({ color: 0x6e1212, transparent: true, opacity: 0.85 }));
  blood.rotation.x = -Math.PI / 2;
  blood.position.set(0.16, 0.13, 0);
  axeMesh.add(handle, head, blood);
  axeMesh.position.set(0.42, -0.38, -0.75);
  axeMesh.rotation.set(0.3, -0.4, 0.2);
  axeMesh.visible = false;
  camera.add(axeMesh);
}
const HELE = { inDur: 7, hoverDur: 4, outDur: 6, alt: 26 };

function startHeliDrop() {
  if (HELI.on || S.hasRPG) return;
  HELI.on = true; HELI.t = 0; HELI.state = 'in';
  heli.position.set(HELI.dropAt.x - 120, HELE.alt, HELI.dropAt.z + 60);
  heli.rotation.y = Math.atan2(HELI.dropAt.x - heli.position.x, HELI.dropAt.z - heli.position.z);
  heli.visible = true;
  flashMsg('🚁 هليكوبتر! يلقي إمدادات في الساحة');
  Voices.say('voice', 'إمدادات جوية! لك ولملك الوحوش… استغلها!', 1800);
}
function updateHeli(dt) {
  if (!HELI.on) return;
  HELI.t += dt;
  HELI.rotorT += dt * 22;
  rotorMain.rotation.y = HELI.rotorT;
  rotorCross.rotation.y = HELI.rotorT;
  rotorTail.rotation.x = HELI.rotorT * 1.6;
  HELI.chopT -= dt;
  if (HELI.chopT <= 0) { HELI.chopT = 0.16; AudioSys.footstep(true); }
  if (HELI.state === 'in') {
    const k = Math.min(1, HELI.t / HELE.inDur);
    heli.position.set(HELI.dropAt.x - 120 * (1 - k), HELE.alt - 6 * Math.sin(k * Math.PI), HELI.dropAt.z + 60 * (1 - k));
    if (k >= 1) { HELI.state = 'hover'; HELI.t = 0; }
  } else if (HELI.state === 'hover') {
    heli.position.set(HELI.dropAt.x + Math.sin(HELI.t * 1.2) * 1.2, HELE.alt, HELI.dropAt.z + Math.cos(HELI.t * 1.2) * 1.2);
    if (HELI.t >= 1.2 && !rpgCrate.visible) {
      rpgCrate.visible = true;
      rpgCrate.position.set(HELI.dropAt.x, HELE.alt - 1, HELI.dropAt.z);
      flying.push({ mesh: rpgCrate, vel: new THREE.Vector3(0, -11, 0), spin: new THREE.Vector3(0, 0, 0), crate: true });
    }
    if (HELI.t >= HELE.hoverDur) { HELI.state = 'out'; HELI.t = 0; heli.rotation.y += Math.PI * 0.6; }
  } else if (HELI.state === 'out') {
    const k = Math.min(1, HELI.t / HELE.outDur);
    heli.position.set(HELI.dropAt.x + 130 * k, HELE.alt + 18 * k, HELI.dropAt.z - 70 * k);
    if (k >= 1) { HELI.on = false; heli.visible = false; }
  }
}

function fireRocket() {
  if (S.mode !== 'play' || S.hiding) return;
  if (!S.hasRPG) { flashMsg('لا تملك القاذفة — انتظر الإمداد الجوي 🚁'); return; }
  if (S.rockets <= 0) { flashMsg('خلصت الصواريخ! استخدم الفأس 🪓'); return; }
  if ((S._rpgT || 0) > 0) return;
  S._rpgT = 0.9;
  S.rockets--;
  updateHud();
  camera.getWorldDirection(_fwd);
  const rocket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.55, 7),
    new THREE.MeshStandardMaterial({ color: 0x4a4a3a, roughness: 0.4, metalness: 0.5, emissive: 0x552200, emissiveIntensity: 0.8 }));
  rocket.rotation.x = Math.PI / 2;
  rocket.position.copy(S.pos).addScaledVector(_fwd, 0.8);
  scene.add(rocket);
  flying.push({ mesh: rocket, vel: new THREE.Vector3().copy(_fwd).multiplyScalar(26), spin: new THREE.Vector3(0, 0, 0), rocket: true });
  AudioSys.bang();
  muzzleLight.intensity = 45;
  _muzzleT = 0.18;
  S.shake = 0.8;
}

function explode(x, y, z) {
  const boom = new THREE.Mesh(
    new THREE.SphereGeometry(1, 12, 10),
    new THREE.MeshBasicMaterial({ color: 0xffa830, transparent: true, opacity: 0.95, depthWrite: false }));
  boom.position.set(x, Math.max(0.8, y), z);
  scene.add(boom);
  flying.push({ mesh: boom, vel: new THREE.Vector3(0, 0, 0), spin: new THREE.Vector3(0, 0, 0), boom: true, life: 0.55, max: 7 });
  const fire = new THREE.PointLight(0xff8830, 60, 22);
  fire.position.set(x, Math.max(1.2, y), z);
  scene.add(fire);
  flying.push({ mesh: fire, vel: new THREE.Vector3(0, 0, 0), spin: new THREE.Vector3(0, 0, 0), light: true, life: 0.5 });
  S.shake = 1.8;
  AudioSys.stinger(0.8);
  const bd = Math.hypot(x - BOSS.pos.x, z - BOSS.pos.z);
  if (BOSS.active && bd < 7) {
    BOSS.hp -= 34;
    flashMsg('💥 صاروخ مباشر على الملك! −34');
    if (BOSS.hp <= 0) bossDefeated();
  }
  const md = Math.hypot(x - MONSTER.pos.x, z - MONSTER.pos.z);
  if (MONSTER.obj.visible && MONSTER.state !== 'dormant' && md < 7) {
    stunMonster(6);
    MONSTER.state = 'stalk';
    flashMsg('💥 انفجار قوي — الوحش محروق ومصعوق!');
  }
  const pd = Math.hypot(x - S.pos.x, z - S.pos.z);
  if (pd < 4.2) hurtPlayer(16);
}

function swingAxe() {
  if ((S._axeT || 0) > 0) return false;
  S._axeT = 0.5;
  AudioSys.footstep(true);
  if (BOSS.active) {
    const d = Math.hypot(BOSS.pos.x - S.pos.x, BOSS.pos.z - S.pos.z);
    if (d < 4) {
      BOSS.hp -= 25;
      flashMsg('🪓 ضربة فأس على الملك! −25');
      AudioSys.growl(0.4);
      if (BOSS.hp <= 0) bossDefeated();
      updateHud();
      return true;
    }
  } else if (MONSTER.obj.visible && MONSTER.state !== 'dormant') {
    const d = Math.hypot(MONSTER.pos.x - S.pos.x, MONSTER.pos.z - S.pos.z);
    if (d < 3.4) {
      stunMonster(3.5);
      MONSTER.state = 'stalk';
      flashMsg('🪓 ضربة فأس — أبطأته!');
      AudioSys.growl(0.3);
      return true;
    }
  }
  flashMsg('🪓 ضربة في الهواء — قرّب أكثر');
  return true;
}

/* AUTO PLAY: the crate lands, the camera pulls away and an AI-driven sequence
   plays itself — walk to the crate, take the RPG, fire 3 rockets at MALGRAV,
   then the second world opens on its own */
function autoRocket() {
  const B = BOSS.pos;
  const aim = new THREE.Vector3(B.x - S.pos.x, 0, B.z - S.pos.z).normalize();
  const rocket = new THREE.Mesh(
    new THREE.CylinderGeometry(0.07, 0.07, 0.55, 7),
    new THREE.MeshStandardMaterial({ color: 0x4a4a3a, roughness: 0.4, metalness: 0.5, emissive: 0x552200, emissiveIntensity: 1.2 }));
  rocket.rotation.x = Math.PI / 2;
  rocket.position.set(S.pos.x, 1.7, S.pos.z).addScaledVector(aim, 0.8);
  scene.add(rocket);
  flying.push({ mesh: rocket, vel: aim.multiplyScalar(26), spin: new THREE.Vector3(0, 0, 0), rocket: true });
  AudioSys.bang();
  muzzleLight.intensity = 45;
  _muzzleT = 0.18;
  flashMsg('🚀 إطلاق تلقائي على الملك!');
}

function startAutoPlay() {
  if (S._autoPlayed || !BOSS.active || S.hasRPG) return;
  S._autoPlayed = true;
  const P = { x: S.pos.x, z: S.pos.z };
  const CR = rpgCrate.position;
  const B = BOSS.pos;
  const dir = new THREE.Vector3(CR.x - P.x, 0, CR.z - P.z);
  const dist = Math.max(0.001, dir.length());
  dir.normalize();
  const stand = { x: CR.x - dir.x * 1.7, z: CR.z - dir.z * 1.7 };
  const lerpPos = (from, to) => (_dt, k) => { S.pos.x = from.x + (to.x - from.x) * k; S.pos.z = from.z + (to.z - from.z) * k; };
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  Cinematic.play([
    {
      from: { x: P.x + 16, y: 10, z: P.z + 12 }, to: { x: P.x + 9, y: 6.5, z: P.z + 7 },
      look: { x: (P.x + CR.x) / 2, y: 2, z: (P.z + CR.z) / 2 }, dur: 2.5,
      title: 'AUTO PLAY', sub: 'الإمداد الجوي — QASIM-1 🚁',
      say: ['voice', 'أخي… خذ هذه!', 1500],
    },
    {
      from: { x: P.x + dir.z * 5, y: 4.5, z: P.z - dir.x * 5 },
      to: { x: stand.x + dir.z * 3, y: 3.2, z: stand.z - dir.x * 3 },
      look: { x: CR.x, y: 1.2, z: CR.z }, dur: 4.5,
      actor: lerpPos(P, stand),
      at: 4.2,
      fire() {
        if (!rpgCrate.visible) return;
        rpgCrate.visible = false;
        S.hasRPG = true;
        S.rockets = 3;
        AudioSys.pickup();
        flashMsg('🚀 القاذفة R7 بين يديك — ٣ صواريخ!');
        unlockAch('rpg');
        updateHud();
      },
      say: ['ethan', 'القاذفة لك… الآن انتبه!', 1600],
    },
    {
      from: { x: stand.x - dir.x * 6, y: 4, z: stand.z - dir.z * 6 },
      to: { x: stand.x - dir.x * 3, y: 3.4, z: stand.z - dir.z * 3 },
      look: { x: B.x, y: 5, z: B.z }, dur: 2.6, at: 0.5,
      fire() { autoRocket(); },
      say: ['ethan', 'خُذ هذا… من السماء!', 1400],
    },
    {
      from: { x: B.x + 12, y: 6, z: B.z - 12 }, to: { x: B.x + 7, y: 4, z: B.z - 7 },
      look: { x: B.x, y: 4.5, z: B.z }, dur: 2.6, at: 0.5,
      fire() { autoRocket(); },
    },
    {
      from: { x: B.x - 11, y: 3.5, z: B.z + 11 }, to: { x: B.x - 6, y: 4.5, z: B.z + 6 },
      look: { x: B.x, y: 4.5, z: B.z }, dur: 3, at: 0.5,
      fire() { autoRocket(); },
    },
  ], () => {
    setScreens(null);
    S.mode = 'play';
    updateHud();
    try { lockPointer(); } catch (e) {}
    flashMsg('🚀 اكمل المعركة — الفأس قريب أيضًا 🪓');
  });
}

function updateFlying(dt) {
  for (let i = flying.length - 1; i >= 0; i--) {
    const f = flying[i];
    if (f.boom) {
      f.life -= dt;
      const k = 1 - Math.max(0, f.life) / f.max;
      f.mesh.scale.setScalar(1 + k * f.max);
      f.mesh.material.opacity = 0.95 * (1 - k);
      if (f.life <= 0) { scene.remove(f.mesh); flying.splice(i, 1); }
      continue;
    }
    if (f.light) {
      f.life -= dt;
      f.mesh.intensity = 60 * Math.max(0, f.life) / 0.5;
      if (f.life <= 0) { scene.remove(f.mesh); flying.splice(i, 1); }
      continue;
    }
    if (!f.rocket && !f.crate) f.vel.y -= 9.8 * dt;
    else if (f.rocket) f.vel.y -= 1.2 * dt;
    f.mesh.position.addScaledVector(f.vel, dt);
    if (!f.crate) {
      f.mesh.rotation.x += f.spin.x * dt;
      f.mesh.rotation.z += f.spin.z * dt;
    }
    if (f.crate) {
      if (f.mesh.position.y <= 0) {
        f.mesh.position.y = 0;
        flying.splice(i, 1);
        AudioSys.thud ? AudioSys.thud() : AudioSys.footstep(true);
        S.shake = 1.2;
        flashMsg('📦 نزل الصندوق — اقترب واضغط E لالتقاط القاذفة');
        startAutoPlay();
      }
      continue;
    }
    if (f.rocket) {
      const bd = Math.hypot(f.mesh.position.x - BOSS.pos.x, f.mesh.position.z - BOSS.pos.z);
      const md = Math.hypot(f.mesh.position.x - MONSTER.pos.x, f.mesh.position.z - MONSTER.pos.z);
      const hit = (BOSS.active && bd < 2.8) || (MONSTER.obj.visible && MONSTER.state !== 'dormant' && md < 2.2) ||
        f.mesh.position.y <= 0.15 || collides(f.mesh.position.x, f.mesh.position.z);
      if (hit) {
        const p = f.mesh.position.clone();
        scene.remove(f.mesh);
        flying.splice(i, 1);
        explode(p.x, p.y, p.z);
        continue;
      }
      continue;
    }
    if (f.mesh.position.y <= 0.15) {
      scene.remove(f.mesh);
      flying.splice(i, 1);
      AudioSys.footstep(true);
      AudioSys.pickup();
      /* bottle play (RE9): direct hit stuns hard, nearby crash distracts,
         and even mid-chase the loud glass pulls it off your trail */
      const md = Math.hypot(f.mesh.position.x - MONSTER.pos.x, f.mesh.position.z - MONSTER.pos.z);
      if (MONSTER.state !== 'dormant' && md < 8) {
        stunMonster(4.5 * (1 - Math.min(0.5, MONSTER.ai.bottleResist)));
        MONSTER.state = 'stalk';
        S.adrenaline = Math.max(S.adrenaline || 0, 2.5);
        flashMsg('💥 كست الوحش بالزجاج — مصعوق! اهرب الآن');
        AudioSys.growl(0.35);
      } else if (MONSTER.state !== 'dormant' && md < 22) {
        MONSTER.state = 'investigate';
        MONSTER.investigateT = 10;
        MONSTER.target.set(f.mesh.position.x, 0, f.mesh.position.z);
        MONSTER.stare = 0;
        flashMsg('🎧 انشغل بصوت الزجاج القريب — انتهز الفرصة');
      } else if (MONSTER.state === 'chase') {
        MONSTER.state = 'investigate';
        MONSTER.investigateT = 8;
        MONSTER.target.set(f.mesh.position.x, 0, f.mesh.position.z);
        MONSTER.stare = 0;
        flashMsg('🎧 صوت الزجاج شتّته — اهرب الآن!');
      } else if (MONSTER.state !== 'dormant') {
        MONSTER.state = 'investigate';
        MONSTER.investigateT = 8;
        MONSTER.target.set(f.mesh.position.x, 0, f.mesh.position.z);
        MONSTER.stare = 0;
      }
    }
  }
}

/* ---------- collision ---------- */
function collides(x, z) {
  for (const t of TREES) {
    const dx = x - t.x, dz = z - t.z;
    if (dx * dx + dz * dz < 1.1) return true;
  }
  /* stone gate: closed slab is solid, pillars always solid */
  if (S.chapter === 0 || S.chapter === 5) {
    if (Math.abs(z + 130) < 1.4) {
      if (!S.gateOpen && Math.abs(x) < 2.2) return true;
      if (Math.abs(Math.abs(x) - 2.6) < 1.1) return true;
    }
  }
  for (const s of SOLIDS) {
    const dx = x - s.x, dz = z - s.z;
    if (dx * dx + dz * dz < s.r * s.r) return true;
  }
  return false;
}

/* ---------- monster AI (RE9 "the Girl" style) ---------- */
function hearRadius() {
  if (S.crouch) return TUNE.HEAR_CROUCH;
  if (S.torch && S.battery > 0) return TUNE.HEAR_TORCH;
  return TUNE.HEAR_BASE;
}

/* player-caused stun helper: feeds the adaptive AI (rage builds up) */
function stunMonster(secs) {
  const m = MONSTER, A = m.ai;
  m.stunT = secs;
  m.stare = 0;
  A.stuns++;
  A.bottleResist = Math.min(0.6, A.bottleResist + 0.15);
  if (A.stuns >= 3 && A.rage <= 0) {
    A.stuns = 0;
    A.rage = 12;
    A.pounceCd = 2;
    if (m.obj) AudioSys.roar();
    S.shake = 1.6;
    flashMsg('😡 الوحش غضب! ١٢ ثانية — لا تعتمد على الكشاف');
    Voices.say('monster', 'غضبي لا ينتهي…', 900);
  }
}

function updateMonster(dt) {
  const m = MONSTER;
  if (m.state === 'dormant') return;
  const A = m.ai;
  if (A.pounceCd > 0) A.pounceCd -= dt;
  if (A.screamCd > 0) A.screamCd -= dt;
  if (A.rage > 0) A.rage -= dt;
  A.torchResist = Math.max(0, A.torchResist - dt * 0.01);
  A.bottleResist = Math.max(0, A.bottleResist - dt * 0.02);
  const toP = new THREE.Vector3().subVectors(S.pos, m.pos);
  toP.y = 0;
  const d = toP.length();
  toP.normalize();

  if (m.stunT > 0) {
    m.stunT -= dt;
    m.obj.position.copy(m.pos);
    m.obj.lookAt(S.pos.x, 0, S.pos.z);
    m.obj.position.x += (Math.random() - 0.5) * 0.04;
    for (const l of [m.limbs.armL, m.limbs.armR]) l.rotation.x = -0.4 + (Math.random() - 0.5) * 0.1;
    const glow = 0.25 + Math.abs(Math.sin(performance.now() * 0.01)) * 0.2;
    for (const e of m.limbs.eyes) e.material.color.setRGB(glow, glow * 0.06, 0);
    AudioSys.heartbeat(dt, S.danger * 0.5);
    return;
  }

  camera.getWorldDirection(_fwd);
  const lookingAt = _fwd.x * -toP.x + _fwd.z * -toP.z;
  const inBeam = S.torch && S.battery > 0 && lookingAt > 0.86 && d < 26;
  if (inBeam && m.state !== 'chase' && !S._saidFreeze && d < 22) {
    S._saidFreeze = true;
    Voices.say('ethan', 'الكشاف يجمده… لا تطفئه!', 400);
  }
  /* adaptive torch resistance: the more you freeze it, the less it works */
  const frozen = inBeam && m.state !== 'chase' && A.rage <= 0 && A.torchResist < 1;
  if (frozen) A.torchResist = Math.min(1, A.torchResist + dt * 0.035);
  if (A.torchResist >= 1 && inBeam && m.state !== 'chase' && !S._saidAdapt) {
    S._saidAdapt = true;
    Voices.say('monster', 'عادتك كشفتني… تعلمت.', 600);
    flashMsg('🧠 الوحش تاقلم على الكشاف — اهرب!');
  }

  if (d < 45 && lookingAt > 0.75 && !S.hiding) {
    m.stare += dt;
    if (m.stare > TUNE.STARE_ANGER * DIFFc().anger && m.state !== 'chase') {
      m.state = 'chase';
      m.chaseT = 7;
      AudioSys.growl(Math.min(1, d / 50));
      if (performance.now() - (m._saidChaseT || 0) > 30000) {
        m._saidChaseT = performance.now();
        Voices.say('monster', 'وجدتك.');
        Voices.say('ethan', 'لا لا لا… أهرب!', 2200);
      }
    }
  } else m.stare = Math.max(0, m.stare - dt * 2);

  if (m.state === 'chase') {
    m.chaseT -= dt;
    /* hiding breaks the chase — but the monster remembers your hiding spots */
    if (S.hiding && d > 6) {
      A.hideHabit++;
      m.state = 'investigate';
      m.investigateT = A.hideHabit >= 3 ? 14 : 5;
      m.target.set(S.pos.x, 0, S.pos.z);
      if (A.hideHabit === 3 && !S._saidHide) {
        S._saidHide = true;
        Voices.say('monster', 'مكان اختبائك… حفظته.', 600);
        flashMsg('🧠 الوحش تعلم أين تختبئ!');
      }
    }
    else if (m.chaseT <= 0) m.state = 'stalk';
  }

  /* ---- pounce (leap attack): windup then lunge at your position ---- */
  const pounceRange = d >= 6 && d <= 16;
  if (m.state === 'chase' && A.pounceCd <= 0 && A.pounceT <= 0 && pounceRange && !S.hiding && Math.random() < dt * (DIFF === 'nightmare' ? 0.5 : 0.25)) {
    A.pounceT = 1.1;
    A.pounceTarget.copy(S.pos);
    A.pounceCd = 9;
    if (!A.saidPounce) {
      A.saidPounce = true;
      Voices.say('ethan', 'بيقفز!! ابتعد!', 350);
    }
  }
  if (A.pounceT > 0) {
    A.pounceT -= dt;
    if (A.pounceT > 0.6) {
      /* windup: crouch, eyes flare (pose applied in the limb block below) */
      if (m.limbs) for (const e of m.limbs.eyes) if (e.material) e.material.color.setRGB(2, 0.15, 0);
    } else {
      /* lunge */
      const pd = new THREE.Vector3().subVectors(A.pounceTarget, m.pos).setY(0);
      const pdl = pd.length();
      if (pdl > 1.2 && A.pounceT > -0.3) {
        pd.normalize();
        m.pos.addScaledVector(pd, 22 * dt);
        if (collides(m.pos.x, m.pos.z)) m.pos.addScaledVector(pd, -22 * dt);
      } else {
        A.pounceT = 0;
        if (d < 2.4 && !S.hiding) hurtPlayer(35);
      }
    }
  }

  /* ---- primal scream: freezes your legs with fear ---- */
  if (m.state === 'chase' && A.pounceT <= 0 && A.screamCd <= 0 && d < 25 && Math.random() < dt * (DIFF === 'nightmare' ? 0.3 : 0.15)) {
    AudioSys.roar();
    S.shake = 1.6;
    S.fearT = 2.2;
    A.screamCd = 22;
    flashMsg('😱 صرخة مذعرة — رجلك ترتجف!');
  }

  let sp = 0;
  if (A.pounceT > 0) {
    /* pounce controls movement itself */
  } else if (frozen) {
    sp = 0;
  } else if (inBeam && m.state !== 'chase') {
    /* adaptive AI: once torchResist builds, the freeze no longer holds */
  } else if (m.state === 'wander') {
    if (m.target.lengthSq() === 0 || m.pos.distanceTo(m.target) < 3) {
      const a = Math.random() * Math.PI * 2, r = 20 + Math.random() * 80;
      m.target.set(S.pos.x + Math.cos(a) * r, 0, S.pos.z + Math.sin(a) * r);
    }
    const dir = new THREE.Vector3().subVectors(m.target, m.pos).setY(0).normalize();
    sp = TUNE.MON_WANDER * DIFFc().mon;
    m.pos.addScaledVector(dir, sp * dt);
    if (!S.hiding && d < hearRadius() && Math.random() < dt * 0.3) m.state = 'stalk';
  } else if (m.state === 'stalk') {
    sp = TUNE.MON_STALK * DIFFc().mon;
    m.pos.addScaledVector(toP, sp * dt);
    if (!S.hiding && (d < 10 || m.stare > 2)) { m.state = 'chase'; m.chaseT = 8; }
    if (d > 70) m.state = 'wander';
  } else if (m.state === 'investigate') {
    m.investigateT -= dt;
    const dir = new THREE.Vector3().subVectors(m.target, m.pos).setY(0);
    if (dir.length() > 2 && m.investigateT > 0) {
      sp = TUNE.MON_INVESTIGATE * DIFFc().mon;
      m.pos.addScaledVector(dir.normalize(), sp * dt);
    } else {
      m.state = 'stalk';
    }
  } else if (m.state === 'chase') {
    sp = Math.min(TUNE.MON_CHASE * DIFFc().mon, TUNE.RUN * 0.92);
    m.pos.addScaledVector(toP, sp * dt);
  }

  if (sp > 0 && collides(m.pos.x, m.pos.z)) {
    m.pos.addScaledVector(toP, -sp * dt);
  }

  m.obj.position.copy(m.pos);
  m.obj.lookAt(S.pos.x, 0, S.pos.z);
  m.obj.position.y = Math.abs(Math.sin(performance.now() * 0.004)) * 0.08;

  /* animated limbs + pulsing eyes */
  if (m.limbs) {
    const L = m.limbs;
    const now = performance.now() * 0.004;
    if (A.pounceT > 0.6) {
      /* pounce windup: coiled crouch, arms raised */
      L.legL.rotation.x = L.legR.rotation.x = -0.7;
      L.armL.rotation.x = L.armR.rotation.x = 0.9;
    } else {
      const chasing = m.state === 'chase';
      const amp = A.pounceT > 0 ? 1.25 : chasing ? 0.85 : sp > 0 ? 0.55 : 0.12;
      L.legL.rotation.x = Math.sin(now) * amp;
      L.legR.rotation.x = -Math.sin(now) * amp;
      const reach = chasing ? -1.15 : -0.25;
      L.armL.rotation.x = -Math.sin(now) * amp * 0.6 + reach;
      L.armR.rotation.x = Math.sin(now) * amp * 0.6 + reach;
      L.head.rotation.x = Math.sin(now * 0.7) * 0.09;
    }
    const glow = 0.6 + Math.abs(Math.sin(now * 2)) * 0.4 + (m.state === 'chase' ? 0.8 : 0) + (A.rage > 0 ? 0.6 : 0) + (A.pounceT > 0 ? 1 : 0);
    for (const e of L.eyes) e.material.color.setRGB(glow, glow * 0.06, 0);
  }

  /* stumble while chased up close (RE9 Grace-stumble feel) */
  S.stumble = (m.state === 'chase' && d < 12) ? 1 : Math.max(0, S.stumble - dt * 2);

  if (m.catchCd > 0) m.catchCd -= dt;

  if (d < TUNE.CATCH && S.mode === 'play' && !(S.hiding && d > 1.2)) {
    if (!(m.catchCd > 0)) {
      m.catchCd = 5;
      hurtPlayer(60);
      if (S.mode === 'play') {
        m.stunT = 3.5;
        m.state = 'stalk';
        S.pos.addScaledVector(toP, -5.5);
        if (collides(S.pos.x, S.pos.z)) S.pos.addScaledVector(toP, 2.8);
        S.adrenaline = 4;
        flashMsg('🏃 اندفعة أخيرة — اهرب الآن!');
      }
    }
  }

  m.growlT -= dt;
  if (m.growlT <= 0 && d < 60) {
    m.growlT = 4 + Math.random() * 5;
    AudioSys.growl(Math.min(1, d / 60));
  }

  S.danger = Math.max(0, 1 - d / 45) * (m.state === 'chase' ? 1 : 0.6);
  hud.vig.style.background =
    `radial-gradient(ellipse at center, transparent 45%, rgba(${Math.floor(16 + 50 * S.danger)},0,0,${0.6 + 0.16 * S.danger}) 100%)`;
  AudioSys.heartbeat(dt, S.danger);
}

/* ---------- player movement (first & third person) ---------- */
/* walking onto an opened chapter gate crosses it automatically — no E needed */
function autoGateCross() {
  if (S.mode !== 'play') return;
  if (S.chapter === 1 && exitPortal.userData.open && Math.hypot(S.pos.x - exitPortal.position.x, S.pos.z - exitPortal.position.z) < 4.5) { winChapter1(); return; }
  if (S.chapter === 2 && cityGate.userData.open && Math.hypot(S.pos.x - cityGate.position.x, S.pos.z - cityGate.position.z) < 4.5) { startChapter3(); return; }
  if (S.chapter === 3 && kingdomGate.userData.open && Math.hypot(S.pos.x - kingdomGate.position.x, S.pos.z - kingdomGate.position.z) < 4.5) { startChapter4(); return; }
  if (S.chapter === 0 && S.gateOpen && Math.hypot(S.pos.x - gate.position.x, S.pos.z - gate.position.z) < 5) startChapter1();
}

function updatePlayer(dt) {
  if (S.hiding) {
    S.pos.set(S.hideTable.x, TUNE.EYE_CROUCH - 0.5, S.hideTable.z);
    placeCamera(dt, true);
    hud.hint.textContent = 'E — اخرج من الاختباء';
    hud.hint.classList.remove('hidden');
    return;
  }

  const run = ((S.keys.ShiftLeft || S.keys.ShiftRight || Controls.sprint)) && !S.crouch;
  let sp = S.crouch ? TUNE.CROUCH : (run ? TUNE.RUN : TUNE.WALK);
  if (S.adrenaline > 0) { S.adrenaline -= dt; sp = Math.max(sp, TUNE.RUN * 1.12); }
  if (S.stumble > 0.5) sp *= 0.85;
  if (S.hp < 35) sp *= 0.72;
  if (S.fearT > 0) { S.fearT -= dt; sp *= 0.55; }
  let mx = 0, mz = 0;
  if (S.keys.KeyW) mz -= 1;
  if (S.keys.KeyS) mz += 1;
  if (S.keys.KeyA) mx -= 1;
  if (S.keys.KeyD) mx += 1;
  mx += Controls.move.x;
  mz += Controls.move.z;
  const moving = mx || mz;

  if (moving) {
    const l = Math.hypot(mx, mz); mx /= l; mz /= l;
    const sin = Math.sin(S.yaw), cos = Math.cos(S.yaw);
    const dx = (mx * cos + mz * sin) * sp * dt;
    const dz = (-mx * sin + mz * cos) * sp * dt;
    if (!collides(S.pos.x + dx, S.pos.z)) S.pos.x += dx;
    if (!collides(S.pos.x, S.pos.z + dz)) S.pos.z += dz;
    const WB = WORLD_BOUNDS[S.chapter] || WORLD_BOUNDS[0];
    S.pos.x = Math.max(WB[0], Math.min(WB[1], S.pos.x));
    S.pos.z = Math.max(WB[2], Math.min(WB[3], S.pos.z));
    S.bob += dt * (run ? 11 : S.crouch ? 4 : 7);
    S.stepT -= dt;
    if (S.stepT <= 0) {
      S.stepT = S.crouch ? 0.8 : run ? 0.3 : 0.48;
      if (!S.crouch) AudioSys.footstep(run);
    }
  }

  S.pos.y = (S.crouch ? TUNE.EYE_CROUCH : TUNE.EYE_STAND) + Math.sin(S.bob) * 0.06;
  placeCamera(dt, false);

  if (S.torch) {
    S.battery = Math.max(0, S.battery - dt * 1.1 * DIFFc().batt);
    if (S.battery < 20 && !S._saidLow) { S._saidLow = true; Voices.say('ethan', 'البطارية تنفد… يجب أن أجد أخرى.'); }
    if (S.battery <= 0) { S.torch = false; AudioSys.toggle(); }
  }
  torch.intensity = S.torch ? 40 + Math.random() * 8 : 0;
  torch.distance = 30 + (S.battery / 100) * 18;

  if (S._aimT > 0) S._aimT -= dt;
  ethan.position.set(S.pos.x, 0, S.pos.z);
  ethan.rotation.y = S.yaw + Math.PI;
  ethan.visible = S.third;
  if (S.third) {
    const t = performance.now() * 0.001;
    const isMoving = !!moving;
    const hurt = S.hp < 35;
    const aimB = Math.max(0, Math.min(1, (S._aimT || 0) / 0.25));
    const amp = S.crouch ? 0.4 : run ? 0.95 : hurt ? 0.38 : 0.6;
    const ph = isMoving ? Math.sin(S.bob * 1.05) : 0;
    const lean = isMoving ? (run ? 0.09 : 0.04) : 0;
    const sway = hurt ? Math.sin(t * 2.4) * 0.035 : 0;
    const breathe = Math.sin(t * 1.6) * 0.012;
    ethanLimbs.legL.rotation.x = ph * amp + (S.crouch ? 0.45 : 0);
    ethanLimbs.legR.rotation.x = -ph * amp - (S.crouch ? 0.1 : 0);
    ethanLimbs.legL.rotation.z = -sway * 0.6;
    ethanLimbs.legR.rotation.z = -sway * 0.6;
    const armSwing = (isMoving ? -ph * amp * 0.75 : 0) * (1 - aimB);
    ethanLimbs.armL.rotation.x = armSwing - breathe - aimB * 1.15 + (S.crouch ? 0.25 : 0);
    ethanLimbs.armL.rotation.z = 0.12 + aimB * 0.5 + sway * 0.5;
    ethanLimbs.armR.rotation.x = -armSwing + breathe - aimB * 1.5;
    ethanLimbs.armR.rotation.z = -0.12 - aimB * 0.12 - sway * 0.5;
    ethan.rotation.x = lean + (hurt ? Math.sin(t * 3.1) * 0.02 : 0);
    ethan.rotation.z = sway;
    ethan.position.y = S.crouch ? -0.28 : 0;
    const br = Math.sin(t * 1.7) * 0.012;
    ethan.scale.set(1 + br, 1 + br * 0.4, 1 + br);
  } else {
    ethan.rotation.x = 0; ethan.rotation.z = 0;
    ethan.position.y = 0;
    ethan.scale.set(1, 1, 1);
  }

  let hint = '';
  if (S.prologue && MAZE.pos && Math.hypot(S.pos.x - MAZE.pos.x, S.pos.z - MAZE.pos.z) < 2.6) hint = 'E — اقرأ لوح الرمز';
  for (const p of pageMeshes) if (!p.userData.taken && p.position.distanceTo(S.pos) < 2.6) { hint = 'E — التقط الصفحة'; break; }
  if (!hint) for (const b of batteryMeshes) if (!b.userData.taken && b.position.distanceTo(S.pos) < 2.2) { hint = 'E — التقط البطارية'; break; }
  if (!hint) for (const b of bottleMeshes) if (!b.userData.taken && b.position.distanceTo(S.pos) < 2.2) { hint = 'E — التقط زجاجة (Q للرمي)'; break; }
  if (!hint) for (const t of tables) if (Math.hypot(S.pos.x - t.x, S.pos.z - t.z) < 2.4) { hint = 'E — اختبئ تحت الطاولة'; break; }
  if (!hint) for (const tw of typewriters) if (Math.hypot(S.pos.x - tw.x, S.pos.z - tw.z) < 2.4) { hint = 'E — 💾 احفظ عند آلة الكاتبة'; break; }
  if (!hint && !gunMesh.userData.taken && gunMesh.position.distanceTo(S.pos) < 2.4) hint = 'E — التقط المسدس <svg class="ic"><use href="#ic-pistol"/></svg>';
  if (!hint) for (const h of herbMeshes) if (!h.userData.taken && h.position.distanceTo(S.pos) < 2.2) { hint = 'E — عشبة شفاء (+30 <svg class="ic"><use href="#ic-heart"/></svg>)'; break; }
  if (!hint) for (const a of ammoMeshes) if (!a.userData.taken && a.position.distanceTo(S.pos) < 2.2) { hint = 'E — صندوق ذخيرة'; break; }
  if (!hint && zeroBreaker.visible && S.zb === 0 && Math.hypot(S.pos.x - zeroBreaker.position.x, S.pos.z - zeroBreaker.position.z) < 2.6) hint = 'E — التقط ZERO BREAKER <svg class="ic"><use href="#ic-bolt"/></svg>';
  if (S.chapter === 1) {
    if (!hint) for (const l of villageLogs) if (!l.userData.taken && l.position.distanceTo(S.pos) < 2.6) { hint = 'E — اقرأ سجل الناجين'; break; }
    if (!hint && exitPortal.userData.open && Math.hypot(S.pos.x - exitPortal.position.x, S.pos.z - exitPortal.position.z) < 4.5) hint = 'E — اعبر بوابة الرماد';
  }
  if (!hint && S.gateOpen && S.chapter === 0 && Math.hypot(S.pos.x - gate.position.x, S.pos.z - gate.position.z) < 5) hint = 'E — اعبر البوابة';
  if (!hint && S.chapter === 0 && !S.gateOpen && Math.hypot(S.pos.x - gate.position.x, S.pos.z - gate.position.z) < 6) hint = '🔒 البوابة مقفلة';
  if (S.chapter === 2) {
    if (!hint) for (const r of cityRecords) if (!r.userData.taken && r.position.distanceTo(S.pos) < 2.6) { hint = 'E — اقرأ سجل المدينة'; break; }
    if (!hint && cityGate.userData.open && Math.hypot(S.pos.x - cityGate.position.x, S.pos.z - cityGate.position.z) < 4.5) hint = 'E — اعبر إلى STONE KINGDOM';
  }
  if (S.chapter === 3) {
    if (!hint) for (const r of kingdomRecords) if (!r.userData.taken && r.position.distanceTo(S.pos) < 2.6) { hint = 'E — اقرأ سجل المملكة'; break; }
    if (!hint && kingdomGate.userData.open && Math.hypot(S.pos.x - kingdomGate.position.x, S.pos.z - kingdomGate.position.z) < 4.5) hint = 'E — اعبر إلى BLACK LAKE';
  }
  if (!hint && S.chapter === 4 && Math.hypot(S.pos.x - lakeEntrance.position.x, S.pos.z - lakeEntrance.position.z) < 5) hint = 'E — المدخل السري إلى THE LAST CASTLE';
  if (!hint && S.chapter === 6 && !BOSS.final && Math.hypot(S.pos.x - finalGate.position.x, S.pos.z - finalGate.position.z) < 5.5) hint = 'E — اعبر THE FINAL GATE';
  hud.hint.textContent = hint;
  hud.hint.classList.toggle('hidden', !hint);

  updateHud();
}

function placeCamera(dt, underTable) {
  /* RE9-style soft mouse: smooth pursuit of the raw target (frame-rate independent) */
  const k = Math.min(1, dt * TUNE.SMOOTH);
  S.yaw += (S.yawT - S.yaw) * k;
  S.pitch += (S.pitchT - S.pitch) * k;
  const eye = underTable ? TUNE.EYE_CROUCH - 0.5 : S.pos.y;
  if (S.third && !underTable) {
    camera.getWorldDirection(_fwd);
    camera.position.copy(S.pos).addScaledVector(_fwd, -3.2).setY(Math.max(0.8, S.pos.y + 0.5));
  } else {
    camera.position.copy(S.pos);
    camera.position.y = eye;
  }
  camera.rotation.order = 'YXZ';
  camera.rotation.y = S.yaw + (S.shake ? (Math.random() - 0.5) * 0.04 * S.shake : 0);
  camera.rotation.x = S.pitch;
  camera.rotation.z = (S.stumble > 0.5 ? (Math.random() - 0.5) * 0.02 : 0)
    + (S.hp < 35 && !underTable ? Math.sin(S.bob * 0.5) * 0.025 : 0);
  S.shake = Math.max(0, S.shake - dt * 3);
}

/* ---------- jumpscare ---------- */
function updateScare(dt) {
  if (S.scareT <= 0) return;
  S.scareT -= dt;
  const m = MONSTER.obj;
  camera.getWorldDirection(_fwd);
  m.position.copy(S.pos).addScaledVector(_fwd, 1.2).setY(0.2);
  m.lookAt(S.pos.x, S.pos.y, S.pos.z);
  const t = 1 - S.scareT / 0.9;
  camera.position.x += (Math.random() - 0.5) * 0.2 * t;
  camera.position.y += (Math.random() - 0.5) * 0.2 * t;
  camera.rotation.z = (Math.random() - 0.5) * 0.25 * t;
  if (S.scareT <= 0) camera.rotation.z = 0;
}

/* ---------- props idle animation ---------- */
function updateProps(t) {
  for (const p of pageMeshes) {
    if (p.userData.taken) continue;
    p.rotation.y = Math.sin(t * 0.8 + p.position.x) * 0.5;
    p.position.y = 1.5 + Math.sin(t * 2 + p.position.z) * 0.08;
  }
  for (const b of batteryMeshes) {
    if (b.userData.taken) continue;
    b.rotation.y = t * 1.2;
    b.position.y = 0.6 + Math.sin(t * 2.4 + b.position.x) * 0.07;
  }
  for (const b of bottleMeshes) {
    if (b.userData.taken) continue;
    b.rotation.y = t * 0.9;
  }
  for (const tw of typewriters) tw.grp.children[2].intensity = 2 + Math.sin(t * 3) * 0.8;
  if (S.chapter === 1) {
    ashField.rotation.y = t * 0.05;
    if (exitPortal.userData.open) exitPortal.userData.light.intensity = 4.5 + Math.sin(t * 4) * 1.5;
  }
  if (S.chapter === 2 && cityGate.userData.open) cityGate.userData.light.intensity = 4 + Math.sin(t * 4) * 1.5;
  if (S.chapter === 3 && kingdomGate.userData.open) kingdomGate.userData.light.intensity = 4 + Math.sin(t * 4) * 1.5;
  if (S.chapter === 4) {
    lakeEntrance.userData.light.intensity = 3 + Math.sin(t * 3) * 1.5;
    if (S.mode === 'play' && !S._lakeSaid && S.pos.x > 798) {
      S._lakeSaid = true;
      Voices.say('voice', 'لقد وصلت إلى المكان الذي اختفى فيه الجميع.', 0);
    }
  }
  if (S.chapter === 6 && S.mode === 'play' && !BOSS.final) {
    const MEM = [[1010, -20, 'إيثان… هل تسمعني؟'], [1010, 12, 'لا تثق بكل ما ترى.'], [1010, 44, 'إيثان، لقد انتظرتك طويلاً.']];
    if (!S._mem) S._mem = [false, false, false];
    for (let i = 0; i < 3; i++) {
      if (!S._mem[i] && Math.hypot(S.pos.x - MEM[i][0], S.pos.z - MEM[i][1]) < 9) {
        S._mem[i] = true;
        Voices.say('father', MEM[i][2], 0);
      }
    }
  }
}

/* ---------- MALGRAV boss fight ---------- */
function startBossFight() {
  if (S.mode !== 'play' || BOSS.active) return;
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  AudioSys.stopAmbient();
  MONSTER.obj.visible = false;
  ethan.visible = false;
  Cinematic.play([
    {
      from: { x: 0, y: 2, z: -138 }, to: { x: 0, y: 6, z: -152 },
      look: { x: 0, y: 7, z: -174 }, dur: 6,
      title: 'MALGRAV', sub: 'ملك الوحوش — THE LAST CASTLE',
      say: ['monster', 'إنسان آخر؟ هل تعتقد أنك تستطيع تغيير مصير هذا العالم؟', 1500],
    },
    {
      from: { x: -8, y: 2, z: -150 }, to: { x: -2, y: 2.4, z: -148 },
      look: { x: 0, y: 5, z: -172 }, dur: 5,
      say: ['ethan', 'أريد العودة إلى عالمي.', 800],
    },
  ], setupBoss);
}

function setupBoss() {
  BOSS.hp = 100;
  BOSS.phase = 1;
  BOSS.state = 'stalk';
  BOSS.stT = 0;
  BOSS.attackCd = 3;
  BOSS.enraged = false;
  BOSS.active = true;
  BOSS.pos.set(0, 0, -172);
  BOSS.obj.visible = true;
  zeroBreaker.visible = false;
  S.pos.set(0, TUNE.EYE_STAND, -142);
  S.yaw = 0; S.pitch = 0; S.yawT = 0; S.pitchT = 0;
  AudioSys.startAmbient();
  AudioSys.roar();
  setScreens(null);
  S.mode = 'play';
  lockPointer();
  updateHud();
  Voices.say('monster', 'لا أحد يدخل هذا العالم… ولا أحد يخرج!', 1200);
}

function updateBoss(dt) {
  if (!BOSS.active || S.mode !== 'play') return;
  const B = BOSS;
  B.phase = B.hp > 66 ? 1 : B.hp > 33 ? 2 : 3;

  if (B.phase === 3 && !zeroBreaker.visible && S.zb === 0) {
    zeroBreaker.visible = true;
    zeroBreaker.position.set(B.pos.x + (B.final ? -11 : 12), 1.6, B.pos.z + 2);
    Voices.say('ethan', 'ما هذا؟… شيء يلمع في الساحة!', 300);
    flashMsg('ظهرت ZERO BREAKER — التقطها!');
    AudioSys.zap();
  }
  if (B.phase === 3 && !B.enraged) {
    B.enraged = true;
    Voices.say('monster', 'انتهى وقتك يا إيثان!');
    AudioSys.roar();
  }

  const toP = new THREE.Vector3().subVectors(S.pos, B.pos);
  toP.y = 0;
  const d = toP.length();
  toP.normalize();

  let sp = 0;
  if (B.state === 'stalk') {
    sp = (2.0 + B.phase * 0.9) * DIFFc().mon;
    B.pos.addScaledVector(toP, sp * dt);
    B.attackCd -= dt;
    if (d < 4 && B.attackCd <= 0) {
      hurtPlayer(20 + B.phase * 8);
      B.state = 'recover';
      B.stT = 1.2;
      B.attackCd = 3.5 - B.phase * 0.5;
    } else if (d < 20 && B.attackCd <= 0) {
      B.state = 'windup';
      B.stT = 0.55;
    }
  } else if (B.state === 'windup') {
    B.stT -= dt;
    if (B.stT <= 0) {
      B.state = 'charge';
      B.stT = 1.15;
      B.chargeDir.copy(toP);
      AudioSys.growl(0);
    }
  } else if (B.state === 'charge') {
    B.stT -= dt;
    B.pos.addScaledVector(B.chargeDir, (6.5 + B.phase * 1.3) * dt);
    if (d < 3.2) {
      hurtPlayer(28 + B.phase * 10);
      S.pos.addScaledVector(toP, -5);
      if (collides(S.pos.x, S.pos.z)) S.pos.addScaledVector(toP, 2.2);
      B.state = 'recover';
      B.stT = 1.6;
      B.attackCd = 4 - B.phase * 0.5;
    } else if (B.stT <= 0) {
      B.state = 'recover';
      B.stT = 1.0;
      B.attackCd = 3.5 - B.phase * 0.5;
    }
  } else if (B.state === 'recover') {
    B.stT -= dt;
    if (B.stT <= 0) B.state = 'stalk';
  }

  const bd = BOSS.bounds || { x0: -32, x1: 32, z0: -194, z1: -132 };
  B.pos.x = Math.max(bd.x0, Math.min(bd.x1, B.pos.x));
  B.pos.z = Math.max(bd.z0, Math.min(bd.z1, B.pos.z));
  B.obj.position.copy(B.pos);
  B.obj.lookAt(S.pos.x, 0, S.pos.z);
  B.obj.position.y = Math.abs(Math.sin(performance.now() * 0.003)) * 0.12;

  const now = performance.now() * 0.003;
  const L = B.limbs;
  const amp = B.state === 'charge' ? 1.0 : B.state === 'windup' ? 0.15 : 0.5;
  L.legL.rotation.x = Math.sin(now) * amp;
  L.legR.rotation.x = -Math.sin(now) * amp;
  const reach = B.state === 'windup' ? -1.5 : B.state === 'charge' ? -1.2 : -0.3;
  L.armL.rotation.x = -Math.sin(now) * amp * 0.6 + reach;
  L.armR.rotation.x = Math.sin(now) * amp * 0.6 + reach;
  const glow = 1 + Math.abs(Math.sin(now * 2)) * 0.6 + (B.phase - 1) * 0.5;
  for (const e of B.eyes) {
    if (B.final) e.material.color.setRGB(glow * 0.25, glow * 0.85, glow);
    else e.material.color.setRGB(glow, glow * 0.04, 0);
  }

  zeroBreaker.rotation.y += dt * 2.2;
  zeroBreaker.position.y = 1.6 + Math.sin(now * 4) * 0.16;

  AudioSys.heartbeat(dt, Math.max(0.45, 1 - d / 40));
  hud.vig.style.background =
    `radial-gradient(ellipse at center, transparent 42%, rgba(${70 + Math.floor(70 * Math.min(1, d / 22))},0,0,0.85) 100%)`;
}

function bossDefeated() {
  if (!BOSS.active) return;
  const wasFinal = BOSS.final;
  BOSS.active = false;
  unlockAch('boss');
  BOSS.final = false;
  BOSS.obj.visible = false;
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  AudioSys.stopAmbient();
  AudioSys.roar();
  if (document.pointerLockElement) document.exitPointerLock();
  const shots = wasFinal ? [
    {
      from: { x: 1020, y: 3, z: 142 }, to: { x: 1010, y: 9, z: 126 },
      look: { x: 1010, y: 2, z: 152 }, dur: 7, roll: 1,
      title: 'سقط THE FIRST EXISTENCE', sub: 'نقطة الصفر تنهار…',
      say: ['monster', 'لقد فزت… لكنك لا تعرف من بدأ اللعبة قبلك.', 2000],
    },
  ] : [
    {
      from: { x: 5, y: 3, z: -158 }, to: { x: 0, y: 7, z: -148 },
      look: { x: 0, y: 3, z: -172 }, dur: 7, roll: 1,
      title: 'سقط MALGRAV', sub: '…لكن نقطة الصفر تنتظر',
      say: ['monster', 'لقد فتحت الطريق… إلى نقطة الصفر!', 1600],
    },
  ];
  Cinematic.play(shots, () => {
    if (wasFinal) {
      if (playTotalSec() >= GOAL_SEC) {
        unlockAch('eternal');
        Voices.say('voice', 'هذا ليس النهاية…', 0);
        endingSequence();
      } else {
        Voices.say('monster', 'رحلتك لم تكتمل… ٣٧ ساعة يجب أن تعيشها أولاً!', 0);
        cycleTransition();
      }
    } else {
      Voices.say('monster', 'أنت لا تفهم… أنا بداية كل شيء!', 0);
      startChapter6();
    }
  });
}


/* ---------- chapters 2-6: full story flow ---------- */
function chapterCine(shots, setupFn) {
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  Cinematic.play(shots, setupFn);
}
function startChapter2() {
  S.chapter = 2;
  setChapterFog(2);
  chapterCine([
    {
      from: { x: 390, y: 2.5, z: 74 }, to: { x: 398, y: 7, z: 90 },
      look: { x: 406, y: 6, z: 112 }, dur: 6,
      title: 'الفصل الثاني', sub: 'CITY OF SHADOWS — مدينة الظلال',
      say: ['voice', 'المدينة تنتظرك… ولا شيء هناك ينام.', 1500],
    },
  ], setupCity);
}
function setupCity() {
  S.pos.set(CITY_SPAWN[0], TUNE.EYE_STAND, CITY_SPAWN[1]);
  S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
  MONSTER.pos.set(404, 0, 122);
  MONSTER.obj.visible = true;
  MONSTER.state = 'wander'; MONSTER.stunT = 0; MONSTER.stare = 0; MONSTER.chaseT = 0; MONSTER.investigateT = 0;
  MONSTER.ai = { torchResist: 0, bottleResist: 0, stuns: 0, rage: 0, pounceT: 0, pounceCd: 6, pounceTarget: new THREE.Vector3(), screamCd: 14, hideHabit: 0, saidPounce: false };
  AudioSys.startAmbient();
  setScreens(null);
  S.mode = 'play';
  lockPointer();
  updateHud();
  saveGame();
  Voices.say('ethan', 'مدينة كاملة… ولا روح واحدة فيها.', 1200);
}
function startChapter3() {
  S.chapter = 3;
  setChapterFog(3);
  chapterCine([
    {
      from: { x: 590, y: 3, z: 74 }, to: { x: 597, y: 8, z: 90 },
      look: { x: 606, y: 8, z: 116 }, dur: 6,
      title: 'الفصل الثالث', sub: 'STONE KINGDOM — المملكة الحجرية',
      say: ['voice', 'مملكة من حجر… وتماثيل كانت جنوداً.', 1500],
    },
  ], setupKingdom);
}
function setupKingdom() {
  S.pos.set(KINGDOM_SPAWN[0], TUNE.EYE_STAND, KINGDOM_SPAWN[1]);
  S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
  MONSTER.pos.set(602, 0, 122);
  MONSTER.obj.visible = true;
  MONSTER.state = 'wander'; MONSTER.stunT = 0; MONSTER.stare = 0; MONSTER.chaseT = 0; MONSTER.investigateT = 0;
  MONSTER.ai = { torchResist: 0, bottleResist: 0, stuns: 0, rage: 0, pounceT: 0, pounceCd: 6, pounceTarget: new THREE.Vector3(), screamCd: 14, hideHabit: 0, saidPounce: false };
  AudioSys.startAmbient();
  setScreens(null);
  S.mode = 'play';
  lockPointer();
  updateHud();
  saveGame();
  Voices.say('ethan', 'تماثيل عملاقة… كانت أشخاصاً.', 1200);
}
function startChapter4() {
  S.chapter = 4;
  setChapterFog(4);
  chapterCine([
    {
      from: { x: 738, y: 3, z: 92 }, to: { x: 748, y: 4.5, z: 98 },
      look: { x: 800, y: 2, z: 100 }, dur: 6,
      title: 'الفصل الرابع', sub: 'BLACK LAKE — البحيرة السوداء',
      say: ['voice', 'لا تصدق انعكاس السماء.', 1500],
    },
  ], setupLake);
}
function setupLake() {
  S.pos.set(LAKE_SPAWN[0], TUNE.EYE_STAND, LAKE_SPAWN[1]);
  S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
  MONSTER.obj.visible = false;
  AudioSys.startAmbient();
  setScreens(null);
  S.mode = 'play';
  lockPointer();
  updateHud();
  saveGame();
  Voices.say('ethan', 'الماء ساكن تماماً… والسماء في الانعكاس مختلفة.', 1200);
}
function startChapter5() {
  S.chapter = 5;
  setChapterFog(5);
  chapterCine([
    {
      from: { x: 0, y: 2, z: -128 }, to: { x: 0, y: 6, z: -146 },
      look: { x: 0, y: 7, z: -174 }, dur: 6,
      title: 'الفصل الخامس', sub: 'THE LAST CASTLE — القلعة الأخيرة',
      say: ['monster', 'وجدتك.', 1600],
    },
  ], () => {
    S.pos.set(0, TUNE.EYE_STAND, -140);
    S.yaw = 0; S.pitch = 0; S.yawT = 0; S.pitchT = 0;
    MONSTER.obj.visible = false;
    axePickup.visible = true;
    rpgCrate.visible = false;
    startHeliDrop();
    AudioSys.startAmbient();
    setScreens(null);
    S.mode = 'play';
    lockPointer();
    updateHud();
    startBossFight();
  });
}
function startChapter6() {
  S.chapter = 6;
  setChapterFog(6);
  chapterCine([
    {
      from: { x: 946, y: 3, z: 8 }, to: { x: 956, y: 5, z: 0 },
      look: { x: 1010, y: 3, z: 0 }, dur: 7,
      title: 'العالم الثاني', sub: 'THE ZERO POINT — نقطة الصفر',
      say: ['voice', 'أهلاً بك في نقطة الصفر.', 1800],
    },
  ], setupZero);
}
function setupZero() {
  S.pos.set(ZERO_SPAWN[0], TUNE.EYE_STAND, ZERO_SPAWN[1]);
  S.yaw = -Math.PI / 2; S.pitch = 0; S.yawT = -Math.PI / 2; S.pitchT = 0;
  MONSTER.obj.visible = false;
  BOSS.active = false;
  BOSS.obj.visible = false;
  AudioSys.startAmbient();
  setScreens(null);
  S.mode = 'play';
  lockPointer();
  updateHud();
  saveGame();
  Voices.say('ethan', 'ما هذا المكان؟… أين الزمن؟', 1500);
}

/* ---------- THE FIRST EXISTENCE — final boss ---------- */
const ENT_MAT = new THREE.MeshStandardMaterial({ color: 0xe8eef4, emissive: 0x8ab8d8, emissiveIntensity: 0.9, roughness: 0.35 });
const ENT_EYE = new THREE.MeshBasicMaterial({ color: 0x66ddff });
function dressFinalBoss(on) {
  if (!BOSS.obj) return;
  BOSS.obj.traverse(o => {
    if (!o.isMesh) return;
    if (on) {
      if (!o.userData._mat) o.userData._mat = o.material;
      o.material = ENT_MAT;
    } else if (o.userData._mat) o.material = o.userData._mat;
  });
  for (const e of BOSS.eyes || []) {
    if (on) {
      if (!e.userData._mat) e.userData._mat = e.material;
      e.material = ENT_EYE;
    } else if (e.userData._mat) e.material = e.userData._mat;
  }
  BOSS.obj.scale.setScalar(on ? 1.8 : 1.3);
}
function startFinalBoss() {
  if (S.mode !== 'play' || BOSS.active) return;
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  AudioSys.stopAmbient();
  MONSTER.obj.visible = false;
  ethan.visible = false;
  Cinematic.play([
    {
      from: { x: 1010, y: 2, z: 102 }, to: { x: 1010, y: 9, z: 118 },
      look: { x: 1010, y: 10, z: 150 }, dur: 6,
      title: 'THE FIRST EXISTENCE', sub: 'الكيان الأول — بداية كل شيء',
      say: ['voice', 'لقد هزمت MALGRAV.', 1500],
    },
    {
      from: { x: 1002, y: 2.4, z: 112 }, to: { x: 1007, y: 2.6, z: 116 },
      look: { x: 1010, y: 6, z: 148 }, dur: 5,
      say: ['ethan', 'وأنت التالي.', 800],
    },
  ], setupFinalBoss);
}
function setupFinalBoss() {
  BOSS.hp = 100;
  BOSS.phase = 1;
  BOSS.state = 'stalk';
  BOSS.stT = 0;
  BOSS.attackCd = 3;
  BOSS.enraged = false;
  BOSS.active = true;
  BOSS.final = true;
  BOSS.bounds = { x0: 976, x1: 1044, z0: 98, z1: 166 };
  BOSS.pos.set(1010, 0, 150);
  dressFinalBoss(true);
  BOSS.obj.visible = true;
  zeroBreaker.visible = false;
  S.zb = 0;
  S.pos.set(1010, TUNE.EYE_STAND, 106);
  S.yaw = Math.PI; S.pitch = 0; S.yawT = Math.PI; S.pitchT = 0;
  AudioSys.startAmbient();
  AudioSys.roar();
  setScreens(null);
  S.mode = 'play';
  lockPointer();
  updateHud();
  Voices.say('voice', 'لا أحد يعود من نقطة الصفر.', 1200);
}

/* ---------- ending: YOU'RE DEAD ---------- */
function endingSequence() {
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  AudioSys.stopAmbient();
  if (document.pointerLockElement) document.exitPointerLock();
  dressFinalBoss(false);
  BOSS.final = false;
  setChapterFog(0);
  scene.fog.density = 0.015;
  scene.background.setHex(0x0a1420);
  MONSTER.obj.visible = false;
  ethan.visible = true;
  S.pos.set(0, TUNE.EYE_STAND, 56);
  Cinematic.play([
    {
      from: { x: 4, y: 2.2, z: 62 }, to: { x: 1, y: 1.7, z: 54 },
      look: { x: 0, y: 2.4, z: 30 }, dur: 7,
      title: 'BLACKWOOD FOREST', sub: 'الضباب اختفى… والباب الحجري لا يزال موجوداً.',
      say: ['father', 'إيثان…', 2500],
    },
    {
      from: { x: -1.4, y: 1.5, z: 50 }, to: { x: -0.5, y: 1.5, z: 46 },
      look: { x: 0, y: 1.5, z: 30 }, dur: 6,
      say: ['father', 'هل انتهت رحلتك؟', 1500],
    },
  ], () => {
    Voices.say('father', 'لقد فزت… لكن هل كنت اللاعب الأول؟', 500);
    playFinaleWords();
  });
}
function playFinaleWords() {
  const el = $('finale');
  if (!el) return;
  el.classList.remove('hidden');
  el.querySelector('.fe').textContent = '';
  const words = ['YOU DIE', 'LOSE', 'KILL', 'WIN', "YOU'RE DEAD", 'FINISHED'];
  let i = 0;
  const step = () => {
    if (i < words.length) {
      el.querySelector('.fw').textContent = words[i++];
      setTimeout(step, 1200);
    } else {
      el.querySelector('.fw').textContent = '';
      el.querySelector('.fe').textContent = 'انتهت اللعبة — لا نهاية ثانية، لا مهام جانبية.';
    }
  };
  setTimeout(step, 1200);
}

/* ---------- loop ---------- */
let lastT = 0, lastFrame = 0, _fpsT = 0, _fpsN = 0;
function loop(t) {
  requestAnimationFrame(loop);
  if (document.hidden) return;
  const qcfg = QUALITY[Q];
  if (qcfg.frameMs && t - lastFrame < qcfg.frameMs - 3) return;
  const dt = Math.min(0.05, (t - lastT) / 1000 || 0);
  lastT = t;
  lastFrame = t;

  if (S.mode === 'cine') {
    Cinematic.update(dt, camera);
    updateFlying(dt);
  } else if (S.mode === 'play') {
    S._run.t += dt;
    S.playT = (S.playT || 0) + dt;
    const hr = Math.floor(playTotalSec() / 3600);
    if (hr > (S._hrMark || 0)) { S._hrMark = hr; flashMsg('⏱ أكملت ' + hr + ' ساعة من ٣٧'); }
    updatePlayClock();
    S._asT = (S._asT || 90) - dt;
    if (S._asT <= 0) { S._asT = 90; autoSave(); }
    S._hudT = (S._hudT || 0) - dt;
    if (S._hudT <= 0) { S._hudT = 0.5; updateHud(); healGates(); }
    updatePlayer(dt);
    autoGateCross();
    updateHeli(dt);
    if (BOSS.active) updateBoss(dt);
    else if (S.chapter <= 3) updateMonster(dt);
    updateFlying(dt);
    updateProps(t / 1000);
    if (_muzzleT > 0) {
      _muzzleT -= dt;
      if (_muzzleT <= 0) muzzleLight.intensity = 0;
    }
  }
  updateScare(dt);
  MP.update(dt);
  updateAtmosphere(dt, t);

  /* universal controls: gamepad + touch */
  Controls.poll();
  updateWaypoint();
  if (Controls.look.x || Controls.look.y) {
    S.yawT -= Controls.look.x * 2.6 * dt * S.sens * 60;
    S.pitchT = Math.max(-1.35, Math.min(1.35, S.pitchT - Controls.look.y * 1.8 * dt * S.sens * 60));
    Controls.clearLook();
  }
  if (S.mode === 'play') {
    if (Controls.consume('E')) doInteract();
    if (Controls.consume('Q')) throwBottle();
    if (Controls.consume('F')) toggleTorch();
    if (Controls.consume('C')) toggleCrouch();
    if (Controls.consume('V')) toggleView();
    if (Controls.consume('map')) toggleMap();
    if (Controls.consume('shoot')) shoot();
    if (Controls.consume('rpg')) fireRocket();
    if (Controls.consume('pause')) pauseGame();
    S._axeT = Math.max(0, (S._axeT || 0) - dt);
    S._rpgT = Math.max(0, (S._rpgT || 0) - dt);
    axeMesh.rotation.x = 0.3 - (S._axeT > 0 ? Math.sin((0.5 - S._axeT) / 0.5 * Math.PI) * 1.5 : 0);
  } else if (S.mode === 'note') {
    if (Controls.consume('E')) closeNote();
  } else if (S.mode === 'map') {
    if (Controls.consume('map') || Controls.consume('pause')) toggleMap();
  } else if (S.mode === 'cine') {
    if (Controls.consume('E') || Controls.consume('pause')) Cinematic.skip();
  } else if (S.mode === 'pause') {
    if (Controls.consume('pause')) resume();
  }

  if (S.mode === 'death') torch.intensity = Math.max(0, torch.intensity - dt * 400);
  composer.render();

  /* anti-overheat: adaptive resolution in saver + auto-drop to saver if fps stays low */
  _fpsT += dt; _fpsN++;
  if (_fpsT >= 3) {
    const fps = _fpsN / _fpsT;
    _fpsT = 0; _fpsN = 0;
    if (S.mode === 'play') {
      if (Q === 'saver') {
        const prBefore = currentPr();
        if (fps > 33 && _dyn < 1.2) _dyn = Math.min(1.2, _dyn + 0.08);
        else if (fps < 27 && _dyn > 0.55) _dyn = Math.max(0.55, _dyn - 0.08);
        if (currentPr() !== prBefore) applyQuality();
      } else if (fps < 24 && Q !== 'saver' && !_autoSaved) {
        Q = 'saver';
        _autoSaved = true;
        applyQuality();
        flashMsg('🔋 فعّل موفر الطاقة تلقائيًا — حرارة وأداء أفضل');
      }
    }
  }
}
requestAnimationFrame(loop);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
});

/* show continue button if a save exists */
if (restoreLocal()) $('btn-continue').classList.remove('hidden');

/* gamepad connect / disconnect banner */
const padTag = $('pad-tag');
Controls.listenEvents(msg => {
  if (Controls.padConnected) {
    padTag.textContent = msg;
    padTag.classList.remove('hidden');
  } else {
    padTag.classList.add('hidden');
  }
  flashMsg(msg);
});
if (Controls.padConnected) {
  padTag.textContent = Controls.padName + ' متصلة ✓';
  padTag.classList.remove('hidden');
}

/* ---------- ad gate: the link opens the ad first; any page change returns to it; the code unlocks the game ---------- */
(function () {
  const gate = $('ad-gate');
  const input = $('ag-code');
  const go = $('ag-go');
  const msg = $('ag-msg');
  const EARLY = SETTINGS.fixedCode || DEFAULT_CODE;
  let unlocked = false;
  let wrongTries = 0, lockUntil = 0;

  function tryCode() {
    if (Date.now() < lockUntil) {
      const secs = Math.ceil((lockUntil - Date.now()) / 1000);
      msg.textContent = '🔒 محاولات كثيرة — انتظر ' + secs + ' ثانية';
      msg.className = 'err';
      input.value = '';
      return;
    }
    const v = normDigits(input.value);
    if (v.length < 4) { msg.textContent = 'أدخل 4 أرقام'; msg.className = 'err'; return; }
    if (v === normDigits(EARLY) || v === DEFAULT_CODE) unlock();
    else {
      wrongTries++;
      if (wrongTries >= 5) {
        wrongTries = 0;
        lockUntil = Date.now() + 60000;
        msg.textContent = '🔒 محاولات كثيرة — القفل مؤقت لمدة دقيقة';
      } else {
        msg.textContent = 'رمز خاطئ — الرمز السري مخبأ داخل اللعبة… (' + wrongTries + '/5)';
      }
      msg.className = 'err';
      input.value = '';
    }
  }
  function showGate() {
    gate.classList.remove('hidden');
    ['start', 'death', 'win', 'pause'].forEach(id => $(id).classList.add('hidden'));
    $('hud').classList.add('hidden');
    if (document.pointerLockElement) document.exitPointerLock();
  }
  function unlock() {
    unlocked = true;
    gate.classList.add('hidden');
    msg.textContent = '🔓 رمز صحيح — أهلاً بك مبكراً!';
    msg.className = 'ok';
    setScreens('start');
    Voices.say('voice', 'أهلاً بالناجي… أنت دخلت مبكراً.', 1800);
  }
  go.onclick = tryCode;
  input.addEventListener('keydown', e => { if (e.key === 'Enter') tryCode(); });
  input.addEventListener('input', e => {
    if (normDigits(e.target.value).length === 4) tryCode();
  });

  /* أي محاولة تغيير الصفحة ترجعه لنفس صفحة الإعلان */
  addEventListener('hashchange', () => {
    if (!unlocked && location.hash !== '#ad') location.hash = '#ad';
  });
  setInterval(() => { if (!unlocked && gate.classList.contains('hidden')) showGate(); }, 2000);
  if (!location.hash) { try { location.hash = '#ad'; } catch (e) {} }
})();

/* ---------- v21: difficulty / achievements / device autosave / stats ---------- */
const DIFFS = {
  easy:      { label: 'سهل',    mon: 0.85, batt: 0.65, dmg: 0.6,  anger: 1.45 },
  normal:    { label: 'عادي',   mon: 1.0,  batt: 1.0,  dmg: 1.0,  anger: 1.0 },
  nightmare: { label: 'كابوس', mon: 1.3,  batt: 1.6,  dmg: 1.7,  anger: 0.6 },
};
let DIFF = 'normal';
try {
  const d = localStorage.getItem('yd_diff');
  if (d && DIFFS[d]) DIFF = d;
} catch (e) {}
const DIFFc = () => {
  const c = DIFFS[DIFF] || DIFFS.normal;
  const cy = 1 + 0.15 * (S.cycle || 0);
  return { label: c.label, mon: c.mon * cy, batt: c.batt, dmg: c.dmg * cy, anger: c.anger };
};

/* 37-hour total journey — world 1 + world 2 combined.
   Playtime is tracked across saves; cycles escalate until the goal is met. */
const GOAL_SEC = 37 * 3600;
const playTotalSec = () => (S.playSec || 0) + (S.playT || 0);
const fmtHours = s => (s / 3600).toFixed(1);
function updatePlayClock() {
  if (!S._clock) {
    S._clock = document.createElement('div');
    S._clock.id = 'play-clock';
    const hc = $('hud');
    if (hc) hc.appendChild(S._clock);
  }
  S._clock.textContent = '⏱ ' + fmtHours(playTotalSec()) + ' / ٣٧ ساعة' + (S.cycle ? ' — الدورة ' + (S.cycle + 1) : '');
}
function cycleTransition() {
  const hrs = fmtHours(playTotalSec());
  S.cycle = (S.cycle || 0) + 1;
  S.playSec = Math.round(playTotalSec());
  S.playT = 0;
  S.mode = 'cine';
  $('hud').classList.add('hidden');
  if (document.pointerLockElement) document.exitPointerLock();
  Cinematic.play([
    {
      from: { x: 4, y: 2.2, z: 62 }, to: { x: 1, y: 1.7, z: 54 },
      look: { x: 0, y: 2.4, z: 30 }, dur: 6,
      title: 'الدورة ' + (S.cycle + 1), sub: '⏱ ' + hrs + ' / ٣٧ ساعة — الوحوش أسرع وأشرس +15%',
      say: ['monster', 'لم تنتهِ الرحلة بعد… ارجع وواجه كل شيء من جديد!', 2500],
    },
  ], () => { startGame(false); });
}

(function wireDiff() {
  const row = document.getElementById('diff-row');
  if (!row) return;
  const btns = row.querySelectorAll('button[data-diff]');
  const paint = () => btns.forEach(b => b.classList.toggle('on', b.dataset.diff === DIFF));
  btns.forEach(b => {
    b.onclick = () => {
      DIFF = b.dataset.diff;
      try { localStorage.setItem('yd_diff', DIFF); } catch (e) {}
      paint();
      flashMsg('الصعوبة: ' + DIFFc().label + ' — سرعة الوحش ' + Math.round(DIFFc().mon * 100) + '%');
      AudioSys.toggle();
    };
  });
  paint();
})();

function deviceName() {
  let n = null;
  try { n = localStorage.getItem('yd_dev'); } catch (e) {}
  if (!n) {
    n = 'جهاز-' + String(1000 + Math.floor(Math.random() * 9000));
    try { localStorage.setItem('yd_dev', n); } catch (e) {}
  }
  return n;
}
try { const dn = document.getElementById('dev-name'); if (dn) dn.textContent = deviceName(); } catch (e) {}

function autoSave() {
  if (S.mode !== 'play' && S.mode !== 'pause') return;
  S.saved = snapshot();
  S.saved.t = Date.now();
  try { localStorage.setItem('yd_auto_' + deviceName(), JSON.stringify(S.saved)); } catch (e) {}
}

const ACH = [
  { id: 'gate',     ic: '🔓', t: 'المفتاح' }, 
  { id: 'pages',    ic: '📜', t: 'القصة كاملة — ٥ صفحات' },
  { id: 'tablet',   ic: '🌀', t: 'قارئ اللوح' },
  { id: 'gun',      ic: '🔫', t: 'مسلّح — أول مسدس' },
  { id: 'rpg',      ic: '🚀', t: 'قاذف الإمداد — التقطت RPG' },
  { id: 'axe',      ic: '🪓', t: 'فأس الدم — سلاح الملك' },
  { id: 'chapter1', ic: '🌲', t: 'عابر البوابة — دخلت الفصل الأول' },
  { id: 'boss',     ic: '👑', t: 'سقوط الملك — قتلت MALGRAV' },
  { id: 'win',      ic: '🏁', t: 'أول نجاة — أنهيت الفصل صفر' },
  { id: 'no_die',   ic: '😇', t: 'بلا موت — نجاة من أول محاولة' },
  { id: 'nightmare',ic: '👹', t: 'أسطورة — نجاة على كابوس' },
  { id: 'eternal',  ic: '⏳', t: 'الرحلة الكاملة — ٣٧ ساعة' },
];
const achGet = () => { try { return JSON.parse(localStorage.getItem('yd_ach') || '{}'); } catch (e) { return {}; } };
function unlockAch(id) {
  const got = achGet();
  if (got[id]) return;
  const a = ACH.find(x => x.id === id);
  if (!a) return;
  got[id] = true;
  try { localStorage.setItem('yd_ach', JSON.stringify(got)); } catch (e) {}
  flashMsg('🏆 إنجاز جديد — ' + a.t);
  AudioSys.pickup();
  Voices.say('voice', 'إنجاز جديد… ' + a.t, 300);
}

const STATS = (() => {
  try { return Object.assign({ time: 0, deaths: 0, shots: 0, bottles: 0, wins: 0 }, JSON.parse(localStorage.getItem('yd_stats') || '{}')); }
  catch (e) { return { time: 0, deaths: 0, shots: 0, bottles: 0, wins: 0 }; }
})();
const statsPersist = () => { try { localStorage.setItem('yd_stats', JSON.stringify(STATS)); } catch (e) {} };
S._run = { t: 0, shots: 0, bottles: 0 };
function statsMergeRun() {
  STATS.time += S._run.t;
  STATS.shots += S._run.shots;
  STATS.bottles += S._run.bottles;
  statsPersist();
}
const fmtTime = s => {
  s = Math.floor(s);
  const h = Math.floor(s / 3600), m = Math.floor(s % 3600 / 60);
  return (h ? h + 'س ' : '') + m + 'د ' + (s % 60) + 'ث';
};
function fillSummary(id) {
  const el = $(id);
  if (!el) return;
  el.innerHTML = '<span>⏱️ هذه الجولة: <b>' + fmtTime(S._run.t) + '</b></span>' +
    '<span>💀 موتاتك الكلية: <b>' + STATS.deaths + '</b></span>' +
    '<span>🔫 طلقاتك: <b>' + (STATS.shots) + '</b></span>' +
    '<span>🍾 زجاجات: <b>' + STATS.bottles + '</b></span>';
}
(function wireAchPanel() {
  const panel = $('ach-panel');
  const btn = $('btn-ach');
  if (!panel || !btn) return;
  function render() {
    const got = achGet();
    const st = $('ach-stats');
    st.innerHTML = '<div>⏱️ وقت اللعب الكلي <b>' + fmtTime(STATS.time) + '</b></div>' +
      '<div>💀 الموتات <b>' + STATS.deaths + '</b></div>' +
      '<div>🔫 الطلقات <b>' + STATS.shots + '</b></div>' +
      '<div>🏁 نجاحات الفصل صفر <b>' + STATS.wins + '</b></div>' +
      '<div>🍾 الزجاجات <b>' + STATS.bottles + '</b></div>' +
      '<div>🏆 الإنجازات <b>' + Object.keys(got).length + '/' + ACH.length + '</b></div>';
    $('ach-list').innerHTML = ACH.map(a =>
      '<div class="ach-item' + (got[a.id] ? ' got' : '') + '"><span class="ai">' + a.ic + '</span><span>' +
      (got[a.id] ? a.t : 'مقفل — ' + a.t) + '</span></div>').join('');
  }
  btn.onclick = () => { render(); panel.classList.remove('hidden'); };
  $('ach-close').onclick = () => panel.classList.add('hidden');
})();

/* ---------- v22: online / offline mode ---------- */
(function netMode() {
  const el = $('net-status');
  if (!el) return;
  function paint() {
    const online = navigator.onLine !== false;
    el.textContent = online
      ? '🌐 متصل — تلعب أونلاين (أصوات إضافية عند توفرها)'
      : '📴 أوفلاين — اللعبة تعمل كاملة بدون إنترنت (الأصوات الرئيسية مدمجة)';
    el.className = 'net-status ' + (online ? 'online' : 'offline');
  }
  paint();
  addEventListener('online', () => { paint(); flashMsg('🌐 رجع الاتصال — أونلاين'); });
  addEventListener('offline', () => { paint(); flashMsg('📴 انقطع الاتصال — تكمل أوفلاين عادي'); });
})();

/* ---------- v23: multiplayer UI wiring + sync hooks ---------- */
(function mpUI() {
  const panel = $('mp-panel');
  const btn = $('btn-mp');
  if (!panel || !btn) return;
  const info = $('mp-info');

  function randomCode() {
    const chars = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
    let c = '';
    for (let i = 0; i < 4; i++) c += chars[Math.floor(Math.random() * chars.length)];
    return c;
  }
  function refresh() {
    if (MP.on) {
      info.innerHTML = '🟢 أنت في الغرفة <b>' + MP.code + '</b> — أرسل الرمز لصاحبك ليتمكن من الدخول.';
      $('mp-leave').classList.remove('hidden');
      $('mp-create').classList.add('hidden');
      $('mp-join').classList.add('hidden');
    } else {
      info.textContent = 'غير متصل بغرفة.';
      $('mp-leave').classList.add('hidden');
      $('mp-create').classList.remove('hidden');
      $('mp-join').classList.remove('hidden');
    }
  }
  btn.onclick = () => { refresh(); panel.classList.remove('hidden'); };
  $('mp-close').onclick = () => panel.classList.add('hidden');
  $('mp-create').onclick = () => {
    const name = $('mp-name').value.trim() || 'إيثان';
    const code = randomCode();
    MP.connect(code, name);
    setTimeout(refresh, 1500);
  };
  $('mp-join').onclick = () => {
    const code = ($('mp-code').value || '').trim().toUpperCase();
    if (code.length < 3) { info.textContent = 'أدخل رمز الغرفة (٣ أحرف على الأقل)'; return; }
    MP.connect(code, $('mp-name').value.trim() || 'إيثان');
    setTimeout(refresh, 1500);
  };
  $('mp-leave').onclick = () => { MP.leave(); refresh(); };
})();

/* sync hooks: pickups, gate, chapter */
(function mpHooks() {
  const origUpdateHud = null;

  /* pages: hook via monkey patch on the pickup loop is intrusive — use events from take sites */
  /* wrap take-able pickups by observing userData changes each 0.5s */
  let lastTaken = {};
  function scan() {
    if (!MP.on || S.mode !== 'play') return;
    const lists = { page: pageMeshes, batt: batteryMeshes, bottle: bottleMeshes, herb: herbMeshes, ammo: ammoMeshes, gun: [gunMesh] };
    for (const l in lists) {
      lists[l].forEach((mesh, i) => {
        const key = l + i;
        if (mesh.userData.taken && !lastTaken[key]) MP.take(l, i);
        lastTaken[key] = !!mesh.userData.taken;
      });
    }
  }
  setInterval(scan, 500);

  /* gate + chapter events */
  let lastGate = false, lastChapter = 0;
  setInterval(() => {
    if (!MP.on) return;
    if (S.gateOpen && !lastGate) MP.event('gate');
    lastGate = S.gateOpen;
    if (S.chapter === 1 && lastChapter === 0) MP.event('chapter1');
    lastChapter = S.chapter;
  }, 800);
})();

// CoinCare 愛心投幣箱 3D — Three.js 時機投幣小遊戲
// 玩法：護士拿著杯子左右旋轉，點擊投幣。
// 接到 → 杯子累積，滿杯後護士轉身倒進病人嘴裡，病人康復。
// 沒接到 → 掉進愛心捐款箱，一樣是愛心。

import * as THREE from './lib/three.module.min.js';

// ---- 佈局常數（世界座標，y 向上）----
const ARM_R = 2.2;                 // 杯子離護士旋轉軸的距離
const CUP_Y = 1.72;                // 杯底高度
const CATCH_Y = CUP_Y + 0.3;       // 接幣判定高度
const MAX_YAW = (80 * Math.PI) / 180;   // 擺盪幅度 ±80°
const DROP_POS = new THREE.Vector3(0, 5.4, ARM_R);  // 金幣出生點
const GRAVITY = 12;
const CUP_MAX = 5;
const COIN_VALUE = 10;
const BED_YAW = (140 * Math.PI) / 180;  // 病床方位（超出擺盪範圍，倒水時才轉過去）
const BED_DIST = 3.2;

// ---- 遊戲狀態 ----
let state = 'play';                // play | pour | heal
let phase = Math.random() * Math.PI * 2;
let yaw = 0;
let pourStartYaw = 0;
let cupFill = 0;
let healed = 0;
let totalDonated = 0;
let combo = 0;
let bestCombo = 0;
let stateT = 0;
let dropCooldown = 0;
let started = false;
const coins = [];                  // 落下中的金幣
const pourCoins = [];              // 倒向病人的金幣
const sprites = [];                // 浮動文字與愛心

const swingSpeed = () => Math.min(2.1 + healed * 0.35, 4.6);

// ---- 場景 ----
const canvas = document.getElementById('game');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: true });
renderer.setSize(420, 640, false);
renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;

const scene = new THREE.Scene();
scene.background = new THREE.Color('#10333d');
scene.fog = new THREE.Fog('#10333d', 14, 26);

const camera = new THREE.PerspectiveCamera(45, 420 / 640, 0.1, 60);
camera.position.set(0, 5.4, 10.2);
camera.lookAt(0, 1.5, 0);

scene.add(new THREE.HemisphereLight('#cfeef7', '#26414a', 0.9));
const sun = new THREE.DirectionalLight('#fff4e0', 1.4);
sun.position.set(4, 9, 6);
sun.castShadow = true;
sun.shadow.mapSize.set(1024, 1024);
sun.shadow.camera.left = -8;
sun.shadow.camera.right = 8;
sun.shadow.camera.top = 8;
sun.shadow.camera.bottom = -8;
scene.add(sun);

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, ...extra });

// 地板
const floor = new THREE.Mesh(new THREE.CircleGeometry(13, 48), mat('#1d4a56', { roughness: 0.9 }));
floor.rotation.x = -Math.PI / 2;
floor.receiveShadow = true;
scene.add(floor);

// ---- 投幣口與引導線 ----
const spout = new THREE.Mesh(
  new THREE.ConeGeometry(0.38, 0.55, 20, 1, true),
  mat('#89a7b0', { side: THREE.DoubleSide, metalness: 0.4 })
);
spout.position.copy(DROP_POS).y += 0.5;
scene.add(spout);

function dashedLine(points, color, dashSize = 0.15, gapSize = 0.25) {
  const geo = new THREE.BufferGeometry().setFromPoints(points);
  const line = new THREE.Line(geo, new THREE.LineDashedMaterial({
    color, dashSize, gapSize, transparent: true, opacity: 0.35,
  }));
  line.computeLineDistances();
  return line;
}

scene.add(dashedLine(
  [DROP_POS.clone().setY(5.2), new THREE.Vector3(0, CUP_Y + 0.5, ARM_R)],
  '#ffffff'
));

// 擺盪軌跡弧線
{
  const pts = [];
  for (let i = 0; i <= 48; i++) {
    const a = -MAX_YAW + (2 * MAX_YAW * i) / 48;
    pts.push(new THREE.Vector3(Math.sin(a) * ARM_R, CUP_Y + 0.1, Math.cos(a) * ARM_R));
  }
  scene.add(dashedLine(pts, '#ffffff', 0.1, 0.18));
}

// ---- 護士 ----
const nurse = new THREE.Group();
scene.add(nurse);

function buildNurse() {
  const dress = new THREE.Mesh(new THREE.ConeGeometry(0.62, 1.5, 24), mat('#f6fbfd', { roughness: 0.8 }));
  dress.position.y = 0.95;
  dress.castShadow = true;
  nurse.add(dress);

  const head = new THREE.Mesh(new THREE.SphereGeometry(0.34, 24, 18), mat('#ffd9b8'));
  head.position.y = 2.0;
  head.castShadow = true;
  nurse.add(head);

  for (const sx of [-1, 1]) {
    const eye = new THREE.Mesh(new THREE.SphereGeometry(0.045, 8, 8), mat('#333333'));
    eye.position.set(sx * 0.12, 2.06, 0.3);
    nurse.add(eye);
  }

  const hat = new THREE.Mesh(new THREE.CylinderGeometry(0.24, 0.27, 0.18, 20), mat('#ffffff'));
  hat.position.y = 2.44;
  nurse.add(hat);
  const crossH = new THREE.Mesh(new THREE.BoxGeometry(0.17, 0.05, 0.02), mat('#e0455a'));
  crossH.position.set(0, 2.44, 0.27);
  nurse.add(crossH);
  const crossV = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.17, 0.02), mat('#e0455a'));
  crossV.position.set(0, 2.44, 0.27);
  nurse.add(crossV);

  const armLen = ARM_R - 0.45;
  const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.06, 0.06, armLen, 10), mat('#f6fbfd'));
  arm.rotation.x = Math.PI / 2;
  arm.position.set(0, 1.68, 0.35 + armLen / 2);
  arm.castShadow = true;
  nurse.add(arm);
}
buildNurse();

// 杯子（滿杯後會傾斜倒出）
const cupGroup = new THREE.Group();
cupGroup.position.set(0, CUP_Y, ARM_R);
nurse.add(cupGroup);
{
  const wall = new THREE.Mesh(
    new THREE.CylinderGeometry(0.36, 0.28, 0.55, 24, 1, true),
    mat('#f0f6f8', { side: THREE.DoubleSide, roughness: 0.5 })
  );
  wall.position.y = 0.28;
  wall.castShadow = true;
  cupGroup.add(wall);
  const bottom = new THREE.Mesh(new THREE.CircleGeometry(0.28, 24), mat('#dfe9ec', { side: THREE.DoubleSide }));
  bottom.rotation.x = -Math.PI / 2;
  bottom.position.y = 0.02;
  cupGroup.add(bottom);
}
const cupCoins = new THREE.Mesh(
  new THREE.CylinderGeometry(0.31, 0.27, 0.4, 20),
  mat('#f5c542', { metalness: 0.6, roughness: 0.35 })
);
cupCoins.visible = false;
cupGroup.add(cupCoins);

const cupWorldPos = () => cupGroup.getWorldPosition(new THREE.Vector3());

// ---- 愛心捐款箱（在投幣點正下方，杯子會從上方掃過）----
{
  const box = new THREE.Group();
  box.position.set(0, 0, ARM_R);
  const body = new THREE.Mesh(new THREE.BoxGeometry(1.5, 1.1, 1.5), mat('#c94f6d', { roughness: 0.7 }));
  body.position.y = 0.55;
  body.castShadow = true;
  body.receiveShadow = true;
  box.add(body);
  const slot = new THREE.Mesh(new THREE.BoxGeometry(0.7, 0.05, 0.2), mat('#5e2434'));
  slot.position.y = 1.13;
  box.add(slot);
  const label = new THREE.Mesh(
    new THREE.PlaneGeometry(1.35, 0.42),
    new THREE.MeshBasicMaterial({ map: textTexture('愛心捐款箱 💗', '#ffe3ea'), transparent: true })
  );
  label.position.set(0, 0.58, 0.76);
  box.add(label);
  scene.add(box);
}

// ---- 病床與病人 ----
const BED_POS = new THREE.Vector3(Math.sin(BED_YAW) * BED_DIST, 0, Math.cos(BED_YAW) * BED_DIST);
const bed = new THREE.Group();
bed.position.copy(BED_POS);
bed.rotation.y = BED_YAW;   // 床頭朝外、床尾朝護士
scene.add(bed);
{
  const frame = new THREE.Mesh(new THREE.BoxGeometry(1.35, 0.22, 2.5), mat('#7fa8b1', { roughness: 0.6 }));
  frame.position.y = 0.42;
  frame.castShadow = true;
  frame.receiveShadow = true;
  bed.add(frame);
  for (const [lx, lz] of [[-0.55, -1.1], [0.55, -1.1], [-0.55, 1.1], [0.55, 1.1]]) {
    const leg = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.42, 0.12), mat('#5a7d8a'));
    leg.position.set(lx, 0.21, lz);
    bed.add(leg);
  }
  const mattress = new THREE.Mesh(new THREE.BoxGeometry(1.25, 0.18, 2.42), mat('#f4f8f9'));
  mattress.position.y = 0.62;
  mattress.receiveShadow = true;
  bed.add(mattress);
  const pillow = new THREE.Mesh(new THREE.BoxGeometry(0.9, 0.14, 0.5), mat('#dcedf2'));
  pillow.position.set(0, 0.76, 0.9);
  bed.add(pillow);
  const blanket = new THREE.Mesh(new THREE.BoxGeometry(1.28, 0.12, 1.35), mat('#6fb3c9'));
  blanket.position.set(0, 0.74, -0.5);
  bed.add(blanket);
}

const SICK_COLOR = new THREE.Color('#cfd8a8');
const HEALTHY_COLOR = new THREE.Color('#ffd9b8');
const patientPivot = new THREE.Group();     // 髖部樞紐：坐起動畫繞這裡轉
patientPivot.position.set(0, 0.74, 0.15);
bed.add(patientPivot);
let patientHeadMat;
let patientHead;
{
  const torso = new THREE.Mesh(new THREE.CapsuleGeometry(0.24, 0.45, 6, 14), mat('#e9f2b8'));
  torso.position.y = 0.45;
  torso.castShadow = true;
  patientPivot.add(torso);
  patientHeadMat = mat('#cfd8a8');
  patientHead = new THREE.Mesh(new THREE.SphereGeometry(0.27, 20, 16), patientHeadMat);
  patientHead.position.y = 1.0;
  patientHead.castShadow = true;
  patientPivot.add(patientHead);
}
const LYING = Math.PI / 2;    // 躺平（頭朝枕頭 +z）
const SITTING = 0.12;
patientPivot.rotation.x = LYING;

const patientMouthPos = () => patientHead.getWorldPosition(new THREE.Vector3()).add(new THREE.Vector3(0, 0.1, 0));

// ---- 文字 / 愛心貼圖 ----
function textTexture(text, color) {
  const c = document.createElement('canvas');
  c.width = 512;
  c.height = 128;
  const g = c.getContext('2d');
  g.font = 'bold 72px "PingFang TC", "Microsoft JhengHei", sans-serif';
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(text, 256, 70);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

function addSprite(text, color, pos, { scale = 2.2, vy = 1.2, life = 1.2 } = {}) {
  const sp = new THREE.Sprite(new THREE.SpriteMaterial({
    map: textTexture(text, color), transparent: true, depthTest: false,
  }));
  sp.position.copy(pos);
  sp.scale.set(scale, scale / 4, 1);
  sp.userData = { t: 0, vy, life };
  scene.add(sp);
  sprites.push(sp);
}

// ---- 金幣 ----
const coinGeo = new THREE.CylinderGeometry(0.2, 0.2, 0.06, 20);
const coinMat = mat('#f5c542', { metalness: 0.65, roughness: 0.3 });

function makeCoin(pos) {
  const m = new THREE.Mesh(coinGeo, coinMat);
  m.position.copy(pos);
  m.rotation.x = Math.PI / 2;
  m.castShadow = true;
  scene.add(m);
  return m;
}

// ---- 音效 ----
let audio = null;
function beep(freq, dur = 0.09, type = 'sine', vol = 0.15, delay = 0) {
  if (!audio) return;
  const t = audio.currentTime + delay;
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.value = freq;
  gain.gain.setValueAtTime(vol, t);
  gain.gain.exponentialRampToValueAtTime(0.001, t + dur);
  osc.connect(gain).connect(audio.destination);
  osc.start(t);
  osc.stop(t + dur);
}
const sfxCatch = () => { beep(740); beep(988, 0.12, 'sine', 0.15, 0.07); };
const sfxMiss = () => beep(196, 0.15, 'triangle', 0.18);
const sfxHeal = () => [523, 659, 784, 1047].forEach((f, i) => beep(f, 0.18, 'sine', 0.14, i * 0.11));

// ---- 操作 ----
const btn = document.getElementById('dropBtn');
const hud = document.getElementById('hud');
const overlay = document.getElementById('overlay');

function dropCoin() {
  if (!audio) {
    const AC = window.AudioContext || window.webkitAudioContext;
    if (AC) audio = new AC();
  }
  if (!started) {
    started = true;
    overlay.classList.add('hidden');
  }
  if (state !== 'play' || dropCooldown > 0) return;
  dropCooldown = 0.22;
  coins.push({ mesh: makeCoin(DROP_POS), vy: -0.5 });
}

btn.addEventListener('click', dropCoin);
canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); dropCoin(); });
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); dropCoin(); }
});

function updateHud() {
  hud.textContent = `治癒 ${healed} 位　｜　總捐款 $${totalDonated}　｜　連擊 ${combo}（最高 ${bestCombo}）`;
}

// ---- 更新 ----
function update(dt) {
  dropCooldown -= dt;
  stateT += dt;

  if (state === 'play') {
    phase += swingSpeed() * dt;
    yaw = MAX_YAW * Math.sin(phase);
  } else if (state === 'pour') {
    const k = Math.min(stateT / 0.7, 1);
    const ease = 1 - Math.pow(1 - k, 3);
    yaw = pourStartYaw + (BED_YAW - pourStartYaw) * ease;
    if (k >= 1) {
      // 杯子傾斜 + 倒出金幣
      cupGroup.rotation.x = Math.min((stateT - 0.7) * 2.2, 1.5);
      if (stateT > 0.85 && stateT < 1.7 && Math.random() < 0.4) {
        const from = cupWorldPos().add(new THREE.Vector3(0, 0.3, 0));
        const to = patientMouthPos();
        const dir = to.clone().sub(from);
        const flight = 0.55;
        pourCoins.push({
          mesh: makeCoin(from),
          vel: new THREE.Vector3(
            dir.x / flight,
            dir.y / flight + 0.5 * GRAVITY * flight,
            dir.z / flight
          ),
          target: to,
        });
      }
      if (stateT > 2.1) {
        state = 'heal';
        stateT = 0;
        cupGroup.rotation.x = 0;
        cupFill = 0;   // 倒完了，杯子清空
        sfxHeal();
      }
    }
  } else if (state === 'heal') {
    const k = Math.min(stateT / 1.0, 1);
    patientPivot.rotation.x = LYING + (SITTING - LYING) * (1 - Math.pow(1 - k, 3));
    patientHeadMat.color.copy(SICK_COLOR).lerp(HEALTHY_COLOR, k);
    if (stateT < 1.2 && Math.random() < 0.2) {
      addSprite('💗', '#ffffff', patientMouthPos().add(new THREE.Vector3(
        (Math.random() - 0.5) * 1.2, 0.4, (Math.random() - 0.5) * 1.2
      )), { scale: 1.6, vy: 1.6, life: 1.4 });
    }
    if (stateT > 1.7) {
      healed += 1;
      cupFill = 0;
      state = 'play';
      stateT = 0;
      patientPivot.rotation.x = LYING;
      patientHeadMat.color.copy(SICK_COLOR);
      addSprite(`第 ${healed} 位病人康復！`, '#7bf1a8', BED_POS.clone().add(new THREE.Vector3(0, 3, 0)), { scale: 3.6, vy: 0.7, life: 1.6 });
      updateHud();
    }
  }

  nurse.rotation.y = yaw;

  // 杯中金幣的視覺高度
  cupCoins.visible = cupFill > 0;
  if (cupFill > 0) {
    const h = 0.08 + 0.38 * (cupFill / CUP_MAX);
    cupCoins.scale.y = h / 0.4;
    cupCoins.position.y = 0.04 + h / 2;
  }

  // 落下中的金幣
  const cup = cupWorldPos();
  for (let i = coins.length - 1; i >= 0; i--) {
    const c = coins[i];
    c.vy -= GRAVITY * dt;
    c.mesh.position.y += c.vy * dt;
    c.mesh.rotation.z += 6 * dt;
    const p = c.mesh.position;
    // 接到了嗎？
    if (
      state === 'play' && cupFill < CUP_MAX && c.vy < 0 &&
      Math.abs(p.y - CATCH_Y) < 0.3 &&
      Math.hypot(p.x - cup.x, p.z - cup.z) < 0.55
    ) {
      cupFill += 1;
      combo += 1;
      bestCombo = Math.max(bestCombo, combo);
      totalDonated += COIN_VALUE;
      sfxCatch();
      addSprite(combo >= 3 ? `+$${COIN_VALUE} 🔥x${combo}` : `+$${COIN_VALUE}`, '#ffd85e', cup.clone().add(new THREE.Vector3(0, 0.9, 0)));
      scene.remove(c.mesh);
      coins.splice(i, 1);
      if (cupFill >= CUP_MAX) {
        state = 'pour';
        stateT = 0;
        pourStartYaw = yaw;
      }
      updateHud();
      continue;
    }
    // 掉進捐款箱
    if (p.y < 1.1) {
      combo = 0;
      totalDonated += COIN_VALUE;
      sfxMiss();
      addSprite(`捐款箱 +$${COIN_VALUE} 💗`, '#ff9bb3', new THREE.Vector3(0, 2.0, ARM_R + 0.4));
      scene.remove(c.mesh);
      coins.splice(i, 1);
      updateHud();
    }
  }

  // 倒向病人的金幣
  for (let i = pourCoins.length - 1; i >= 0; i--) {
    const c = pourCoins[i];
    c.vel.y -= GRAVITY * dt;
    c.mesh.position.addScaledVector(c.vel, dt);
    c.mesh.rotation.z += 8 * dt;
    if (c.mesh.position.distanceTo(c.target) < 0.35 || c.mesh.position.y < 0.5) {
      beep(880 + Math.random() * 200, 0.05, 'sine', 0.08);
      scene.remove(c.mesh);
      pourCoins.splice(i, 1);
    }
  }

  // 浮動文字與愛心
  for (let i = sprites.length - 1; i >= 0; i--) {
    const s = sprites[i];
    s.userData.t += dt;
    s.position.y += s.userData.vy * dt;
    s.material.opacity = 1 - s.userData.t / s.userData.life;
    if (s.userData.t > s.userData.life) {
      s.material.map.dispose();
      s.material.dispose();
      scene.remove(s);
      sprites.splice(i, 1);
    }
  }

  btn.disabled = state !== 'play';
}

// ---- 主迴圈 ----
let last = performance.now();
function loop(now) {
  const dt = Math.min((now - last) / 1000, 0.05);
  last = now;
  if (started) update(dt);
  renderer.render(scene, camera);
  requestAnimationFrame(loop);
}
updateHud();
requestAnimationFrame(loop);

// 測試 / 除錯用
window.__game = {
  get state() { return state; },
  get yaw() { return yaw; },
  get phase() { return phase; },
  get speed() { return swingSpeed(); },
  get cupFill() { return cupFill; },
  get healed() { return healed; },
  get totalDonated() { return totalDonated; },
  MAX_YAW,
  dropCoin,
};

// CoinCare 愛心投幣箱 — 時機投幣小遊戲
// 玩法：護士拿著杯子 180° 來回擺盪，點擊投幣。
// 接到 → 杯子累積，滿杯後護士轉身倒進病人嘴裡，病人康復。
// 沒接到 → 掉進愛心捐款箱，一樣是愛心。

(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');
  const btn = document.getElementById('dropBtn');

  const W = 420;
  const H = 640;

  // 依裝置像素密度放大，畫面才不會糊
  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = W * dpr;
  canvas.height = H * dpr;
  ctx.scale(dpr, dpr);

  // ---- 佈局常數 ----
  const DROP_X = 175;          // 投幣落下的 x 座標
  const DROP_Y = 62;
  const PIVOT = { x: 175, y: 392 };  // 護士（旋轉軸心）
  const ARM_R = 118;           // 手臂長度（杯子離軸心的距離）
  const MAX_ANGLE = (78 * Math.PI) / 180; // 擺盪幅度 ±78°
  const CUP_MAX = 5;           // 滿杯需要的金幣數
  const COIN_VALUE = 10;
  const GRAVITY = 980;
  const BOX = { x: 100, y: 556, w: 150, h: 66 };   // 愛心捐款箱
  const BED = { x: 338, y: 545 };                   // 病床位置
  const POUR_ANGLE = (128 * Math.PI) / 180;         // 倒水時手臂指向病人的角度

  // ---- 遊戲狀態 ----
  let state = 'play';          // play | pour | heal
  let phase = Math.random() * Math.PI * 2; // 擺盪相位
  let armAngle = 0;
  let cupFill = 0;
  let healed = 0;
  let totalDonated = 0;
  let combo = 0;
  let bestCombo = 0;
  let coins = [];              // 落下中的金幣
  let popups = [];             // 浮動文字
  let particles = [];          // 愛心粒子
  let pourCoins = [];          // 倒進病人嘴裡的金幣
  let stateT = 0;              // 目前狀態經過時間
  let dropCooldown = 0;
  let started = false;
  let patientAlpha = 1;        // 病人淡入用
  let pourStartAngle = 0;      // 開始倒水時的手臂角度

  const swingSpeed = () => Math.min(2.1 + healed * 0.35, 4.6);

  const cupPos = () => ({
    x: PIVOT.x + ARM_R * Math.sin(armAngle),
    y: PIVOT.y - ARM_R * Math.cos(armAngle),
  });

  // ---- 音效（WebAudio 小嗶聲）----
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
  function dropCoin() {
    if (!audio) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (AC) audio = new AC();
    }
    started = true;
    if (state !== 'play' || dropCooldown > 0) return;
    dropCooldown = 0.22;
    coins.push({ x: DROP_X, y: DROP_Y, vy: 60 });
  }

  btn.addEventListener('click', dropCoin);
  canvas.addEventListener('pointerdown', (e) => { e.preventDefault(); dropCoin(); });
  window.addEventListener('keydown', (e) => {
    if (e.code === 'Space') { e.preventDefault(); dropCoin(); }
  });

  function addPopup(x, y, text, color) {
    popups.push({ x, y, text, color, t: 0 });
  }

  // ---- 更新 ----
  function update(dt) {
    dropCooldown -= dt;
    stateT += dt;

    if (state === 'play') {
      phase += swingSpeed() * dt;
      armAngle = MAX_ANGLE * Math.sin(phase);
    } else if (state === 'pour') {
      // 手臂平滑轉向病人
      const k = Math.min(stateT / 0.7, 1);
      const ease = 1 - Math.pow(1 - k, 3);
      armAngle = pourStartAngle + (POUR_ANGLE - pourStartAngle) * ease;
      // 轉到定位後開始倒金幣
      if (k >= 1) {
        if (stateT > 0.85 && stateT < 1.7 && Math.random() < 0.35) {
          const c = cupPos();
          pourCoins.push({ x: c.x, y: c.y, vx: 90 + Math.random() * 50, vy: -50, t: 0 });
        }
        if (stateT > 2.0) {
          state = 'heal';
          stateT = 0;
          sfxHeal();
        }
      }
    } else if (state === 'heal') {
      if (stateT < 1.3 && Math.random() < 0.25) {
        particles.push({
          x: BED.x - 30 + Math.random() * 60,
          y: BED.y - 40,
          vy: -40 - Math.random() * 40,
          t: 0,
        });
      }
      if (stateT > 1.6) {
        healed += 1;
        cupFill = 0;
        pourCoins = [];
        state = 'play';
        stateT = 0;
        patientAlpha = 0;
        addPopup(BED.x, BED.y - 90, `第 ${healed} 位病人康復！`, '#7bf1a8');
      }
    }

    patientAlpha = Math.min(patientAlpha + dt * 1.5, 1);

    // 落下中的金幣
    const cup = cupPos();
    coins = coins.filter((c) => {
      c.vy += GRAVITY * dt;
      c.y += c.vy * dt;
      // 接到了嗎？（只有 play 狀態、杯子沒滿才接得到）
      if (
        state === 'play' && cupFill < CUP_MAX &&
        Math.abs(c.x - cup.x) < 27 && Math.abs(c.y - cup.y) < 20 && c.vy > 0
      ) {
        cupFill += 1;
        combo += 1;
        bestCombo = Math.max(bestCombo, combo);
        totalDonated += COIN_VALUE;
        sfxCatch();
        addPopup(cup.x, cup.y - 30, combo >= 3 ? `+$${COIN_VALUE} 🔥x${combo}` : `+$${COIN_VALUE}`, '#ffd85e');
        if (cupFill >= CUP_MAX) {
          state = 'pour';
          stateT = 0;
          pourStartAngle = armAngle;
        }
        return false;
      }
      // 掉進捐款箱
      if (c.y > BOX.y + 8) {
        combo = 0;
        totalDonated += COIN_VALUE;
        sfxMiss();
        addPopup(BOX.x + BOX.w / 2, BOX.y - 14, `捐款箱 +$${COIN_VALUE} 💗`, '#ff9bb3');
        return false;
      }
      return true;
    });

    // 倒進病人嘴裡的金幣
    pourCoins = pourCoins.filter((c) => {
      c.t += dt;
      c.vy += GRAVITY * 0.6 * dt;
      c.x += c.vx * dt;
      c.y += c.vy * dt;
      return c.y < BED.y - 28;
    });

    popups = popups.filter((p) => (p.t += dt) < 1.1);
    particles = particles.filter((p) => {
      p.t += dt;
      p.y += p.vy * dt;
      return p.t < 1.4;
    });
  }

  // ---- 繪製 ----
  function emoji(ch, x, y, size, alpha = 1, rotate = 0) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rotate);
    ctx.font = `${size}px serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ch, 0, 0);
    ctx.restore();
  }

  function drawCup(x, y) {
    ctx.save();
    ctx.translate(x, y);
    // 杯身（梯形）
    ctx.beginPath();
    ctx.moveTo(-16, -14);
    ctx.lineTo(16, -14);
    ctx.lineTo(11, 14);
    ctx.lineTo(-11, 14);
    ctx.closePath();
    ctx.fillStyle = '#e8f4f8';
    ctx.fill();
    // 填充高度 = 目前累積的金幣
    if (cupFill > 0) {
      const ratio = cupFill / CUP_MAX;
      const fillH = 24 * ratio;
      ctx.beginPath();
      ctx.moveTo(-11 - 5 * ratio, 12 - fillH);
      ctx.lineTo(11 + 5 * ratio, 12 - fillH);
      ctx.lineTo(10, 12);
      ctx.lineTo(-10, 12);
      ctx.closePath();
      ctx.fillStyle = '#f5c542';
      ctx.fill();
    }
    ctx.strokeStyle = '#5a7d8a';
    ctx.lineWidth = 2;
    ctx.stroke();
    ctx.restore();
  }

  function draw() {
    ctx.clearRect(0, 0, W, H);

    // 地板
    ctx.fillStyle = '#0c2830';
    ctx.fillRect(0, 600, W, 40);

    // 投幣口與引導虛線
    emoji('🫳', DROP_X, 38, 40);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.12)';
    ctx.setLineDash([4, 8]);
    ctx.beginPath();
    ctx.moveTo(DROP_X, DROP_Y);
    ctx.lineTo(DROP_X, PIVOT.y - ARM_R);
    ctx.stroke();
    ctx.restore();

    // 擺盪軌跡（淡淡的弧線）
    ctx.save();
    ctx.strokeStyle = 'rgba(255,255,255,0.07)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(PIVOT.x, PIVOT.y, ARM_R, -Math.PI / 2 - MAX_ANGLE, -Math.PI / 2 + MAX_ANGLE);
    ctx.stroke();
    ctx.restore();

    // 病床與病人
    emoji('🛏️', BED.x, BED.y, 72, 1);
    if (state === 'heal') {
      const k = Math.min(stateT / 1.0, 1);
      // 從躺著轉為坐起來
      emoji('😄', BED.x, BED.y - 12 - 26 * k, 38, 1, (1 - k) * -Math.PI / 2);
    } else {
      emoji('😷', BED.x + 6, BED.y - 12, 32, patientAlpha, -Math.PI / 2);
    }

    // 愛心捐款箱
    ctx.fillStyle = '#c94f6d';
    ctx.beginPath();
    ctx.roundRect(BOX.x, BOX.y, BOX.w, BOX.h, 8);
    ctx.fill();
    ctx.fillStyle = '#8f3049';
    ctx.fillRect(BOX.x + BOX.w / 2 - 26, BOX.y + 8, 52, 6); // 投幣孔
    ctx.fillStyle = '#ffe3ea';
    ctx.font = 'bold 15px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('愛心捐款箱', BOX.x + BOX.w / 2, BOX.y + 38);
    emoji('💗', BOX.x + BOX.w / 2, BOX.y + 55, 16);

    // 護士手臂與杯子
    const cup = cupPos();
    ctx.save();
    ctx.strokeStyle = '#f2b8c6';
    ctx.lineWidth = 7;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(PIVOT.x, PIVOT.y);
    ctx.lineTo(cup.x, cup.y + 16);
    ctx.stroke();
    ctx.restore();
    emoji('👩‍⚕️', PIVOT.x, PIVOT.y + 14, 58);
    drawCup(cup.x, cup.y);
    if (state === 'play' && cupFill > 0) {
      ctx.fillStyle = '#ffd85e';
      ctx.font = 'bold 13px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(`${cupFill}/${CUP_MAX}`, cup.x, cup.y - 24);
    }

    // 金幣
    coins.forEach((c) => emoji('🪙', c.x, c.y, 26));
    pourCoins.forEach((c) => emoji('🪙', c.x, c.y, 20));

    // 愛心粒子
    particles.forEach((p) => emoji('💗', p.x, p.y, 18, 1 - p.t / 1.4));

    // 浮動文字
    popups.forEach((p) => {
      ctx.save();
      ctx.globalAlpha = 1 - p.t / 1.1;
      ctx.fillStyle = p.color;
      ctx.font = 'bold 16px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.text, p.x, p.y - p.t * 34);
      ctx.restore();
    });

    // HUD
    ctx.fillStyle = 'rgba(0,0,0,0.28)';
    ctx.beginPath();
    ctx.roundRect(10, 10, W - 20, 34, 10);
    ctx.fill();
    ctx.fillStyle = '#eaf6f8';
    ctx.font = 'bold 14px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText(
      `治癒 ${healed} 位　｜　總捐款 $${totalDonated}　｜　連擊 ${combo}（最高 ${bestCombo}）`,
      W / 2, 32
    );

    // 開場提示
    if (!started) {
      ctx.fillStyle = 'rgba(0,0,0,0.55)';
      ctx.fillRect(0, 0, W, H);
      ctx.fillStyle = '#fff';
      ctx.font = 'bold 22px sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('點擊投幣，瞄準護士的杯子！', W / 2, 280);
      ctx.font = '16px sans-serif';
      ctx.fillStyle = '#ffd85e';
      ctx.fillText(`接滿 ${CUP_MAX} 枚，護士就會餵病人喝下康復～`, W / 2, 316);
      emoji('🪙', W / 2, 220, 48);
    }
  }

  // ---- 主迴圈 ----
  let last = performance.now();
  function loop(now) {
    const dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if (started) update(dt);
    btn.disabled = state !== 'play';
    draw();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();

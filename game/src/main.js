// Lantern Grand Prix — Moonlit Kart Cup
// An original pseudo-3D kart racer: eight karts on a lantern-lit mountain
// circuit at dusk, three laps, pick-up items (star-lantern boost, ink
// puddle, shield bell), a live position tower and a finish you can cross
// first. Static files only, no network, keyboard + mouse.
'use strict';

const W = 1280, H = 760;
const canvas = document.getElementById('game');
const ctx = canvas.getContext('2d');

// ---------- track ----------
const SEG = 200;              // segment length (world units)
const RUMBLE = 3;             // segments per rumble strip
const ROAD_W = 2100;          // road half-width
const LANES = 3;
const DRAW = 110;             // segments drawn ahead
const CAM_H = 1150;
const CAM_DEPTH = 0.84;
const PLAYER_Z = CAM_H * CAM_DEPTH;
const CENTRIFUGAL = 0.31;
const MAX_SPEED = SEG * 60;
const ACCEL = MAX_SPEED / 4.2;
const BRAKE = -MAX_SPEED * 0.9;
const DECEL = -MAX_SPEED / 6;
const OFFROAD_DECEL = -MAX_SPEED * 0.85;
const OFFROAD_LIMIT = MAX_SPEED / 4;
const TOTAL_LAPS = 3;

const segments = [];
const trackLength = () => segments.length * SEG;

function lastY() { return segments.length === 0 ? 0 : segments[segments.length - 1].p2.world.y; }
function addSegment(curve, y) {
  const n = segments.length;
  segments.push({
    index: n, curve,
    p1: { world: { y: lastY(), z: n * SEG }, camera: {}, screen: {} },
    p2: { world: { y, z: (n + 1) * SEG }, camera: {}, screen: {} },
    sprites: [], karts: [], items: [],
    color: Math.floor(n / RUMBLE) % 2 ? 'dark' : 'light',
  });
}
function addRoad(enter, hold, leave, curve, y) {
  const startY = lastY();
  const endY = startY + (y * SEG);
  const total = enter + hold + leave;
  for (let n = 0; n < enter; n++)
    addSegment(curve * (n / enter), startY + (endY - startY) * easeInOut(n / total));
  for (let n = 0; n < hold; n++)
    addSegment(curve, startY + (endY - startY) * easeInOut((enter + n) / total));
  for (let n = 0; n < leave; n++)
    addSegment(curve * (1 - n / leave), startY + (endY - startY) * easeInOut((enter + hold + n) / total));
}
const easeInOut = (t) => t * t * (3 - 2 * t);
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const overlap = (x1, w1, x2, w2, p = 1) => {
  const h1 = w1 * p / 2, h2 = w2 * p / 2;
  return !(x1 + h1 < x2 - h2 || x1 - h1 > x2 + h2);
};

function buildTrack() {
  segments.length = 0;
  addRoad(25, 25, 25, 0, 0);          // start straight
  addRoad(30, 30, 30, 2.2, 12);       // lantern bend, climbing
  addRoad(30, 30, 30, -3.4, -6);      // pine switchback
  addRoad(25, 25, 25, 0, 18);         // moonrise hill
  addRoad(35, 35, 35, 4.2, -14);      // shrine hairpin right
  addRoad(25, 25, 25, -1.6, 4);
  addRoad(30, 30, 30, -4.6, 10);      // festival sweeper left
  addRoad(25, 25, 25, 1.8, -22);      // downhill to the lake
  addRoad(30, 30, 30, 3.0, 6);
  addRoad(25, 25, 25, 0, -8);         // home straight
  // flatten the loop seam
  const dy = segments[segments.length - 1].p2.world.y;
  for (const s of segments) { /* keep as built; seam eased below */ }
  // roadside dressing: lanterns, pines, banners, rocks
  for (let n = 0; n < segments.length; n++) {
    const s = segments[n];
    if (n % 6 === 0) s.sprites.push({ kind: 'lantern', offset: -1.55 });
    if (n % 6 === 3) s.sprites.push({ kind: 'lantern', offset: 1.55 });
    if (n % 9 === 4) s.sprites.push({ kind: 'pine', offset: -2.6 - (n % 5) * 0.35 });
    if (n % 11 === 7) s.sprites.push({ kind: 'pine', offset: 2.7 + (n % 4) * 0.4 });
    if (n % 47 === 20) s.sprites.push({ kind: 'banner', offset: 0 });
    if (n % 31 === 12) s.sprites.push({ kind: 'rock', offset: (n % 2 ? -3.4 : 3.4) });
    if (n % 53 === 30) s.sprites.push({ kind: 'shrine', offset: -3.1 });
  }
  // item orbs: three lanes, spaced around the lap
  const itemKinds = ['boost', 'ink', 'shield'];
  for (let n = 40; n < segments.length; n += 46) {
    for (let lane = -1; lane <= 1; lane++)
      segments[n].items.push({ kind: itemKinds[(n / 46 + lane + 3) % 3 | 0], offset: lane * 0.55, taken: 0 });
  }
  segments[findSegment(PLAYER_Z).index + 2].color = 'start';
}
function findSegment(z) {
  return segments[Math.floor(z / SEG) % segments.length];
}

// ---------- racers ----------
const RIVALS = [
  { name: 'Momo',  color: '#ff5d8f', helmet: '#ffd166' },
  { name: 'Juno',  color: '#4cc9f0', helmet: '#f1fa8c' },
  { name: 'Pesto', color: '#80ed99', helmet: '#22577a' },
  { name: 'Vera',  color: '#b388ff', helmet: '#ffffff' },
  { name: 'Kite',  color: '#ffb703', helmet: '#9d0208' },
  { name: 'Sable', color: '#90a4ae', helmet: '#263238' },
  { name: 'Rin',   color: '#ff8fa3', helmet: '#4361ee' },
];
const player = {
  name: 'You', color: '#ffd60a', helmet: '#e63946',
  x: 0, z: 0, speed: 0, lap: 1, total: 0, item: null,
  boostT: 0, shieldT: 0, spinT: 0, finished: false, finishTime: 0,
};
let rivals = [];
function resetRace() {
  player.x = 0.55; player.z = trackLength() - SEG * 7; player.speed = 0; player.lap = 1;
  player.total = -SEG * 7; // last on the grid, behind the start line player.item = null; player.boostT = 0;
  player.shieldT = 0; player.spinT = 0; player.finished = false;
  rivals = RIVALS.map((r, i) => ({
    ...r,
    x: (i % 2 ? -0.55 : 0.0) + (i === 6 ? -0.0 : 0),
    z: (Math.floor(i / 2) + 1) * SEG * 2.2,
    speed: 0, lap: 1, total: (Math.floor(i / 2) + 1) * SEG * 2.2,
    skill: 0.90 + (i * 37 % 10) * 0.012,
    wobble: i * 1.7, slowT: 0, finished: false, finishTime: 0,
  }));
  // player starts last on the grid: a finish you have to earn
  for (const s of segments) for (const it of s.items) it.taken = 0;
  race.time = 0; race.countdown = 3.6; race.state = 'countdown';
  race.message = ''; race.messageT = 0;
}
const race = { state: 'title', time: 0, countdown: 0, message: '', messageT: 0, position: 8 };

// ---------- audio (synthesised, starts on first key/click) ----------
let audio = null, engineOsc = null, engineGain = null;
function initAudio() {
  if (audio) return;
  try {
    audio = new (window.AudioContext || window.webkitAudioContext)();
    engineOsc = audio.createOscillator();
    engineOsc.type = 'sawtooth';
    engineGain = audio.createGain();
    engineGain.gain.value = 0;
    const filter = audio.createBiquadFilter();
    filter.type = 'lowpass'; filter.frequency.value = 700;
    engineOsc.connect(filter).connect(engineGain).connect(audio.destination);
    engineOsc.start();
  } catch (e) { audio = null; }
}
function beep(freq, dur = 0.12, type = 'square', vol = 0.05) {
  if (!audio) return;
  const o = audio.createOscillator(), g = audio.createGain();
  o.type = type; o.frequency.value = freq;
  g.gain.setValueAtTime(vol, audio.currentTime);
  g.gain.exponentialRampToValueAtTime(0.0001, audio.currentTime + dur);
  o.connect(g).connect(audio.destination);
  o.start(); o.stop(audio.currentTime + dur);
}
const jingle = (notes) => notes.forEach((f, i) => setTimeout(() => beep(f, 0.16, 'triangle', 0.07), i * 110));

// ---------- input ----------
const keys = {};
addEventListener('keydown', (e) => {
  keys[e.key.toLowerCase()] = true;
  initAudio();
  if (['arrowup', 'arrowdown', 'arrowleft', 'arrowright', ' '].includes(e.key.toLowerCase()))
    e.preventDefault();
  if (race.state === 'title' && (e.key === 'Enter' || e.key === ' ')) startRace();
  else if (race.state === 'finished' && (e.key === 'Enter' || e.key.toLowerCase() === 'r')) startRace();
  else if (e.key === ' ' && race.state === 'racing') useItem();
  if (e.key.toLowerCase() === 'p' && (race.state === 'racing' || race.state === 'paused'))
    race.state = race.state === 'racing' ? 'paused' : 'racing';
});
addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
canvas.addEventListener('pointerdown', () => {
  initAudio();
  if (race.state === 'title' || race.state === 'finished') startRace();
});
function startRace() { resetRace(); }

function say(text) { race.message = text; race.messageT = 2.4; }

function useItem() {
  if (!player.item || player.finished) return;
  const kind = player.item; player.item = null;
  if (kind === 'boost') {
    player.boostT = 2.6; say('Star-lantern boost!');
    jingle([660, 880, 1320]);
  } else if (kind === 'shield') {
    player.shieldT = 6; say('Shield bell up!');
    beep(1180, 0.25, 'sine', 0.08);
  } else if (kind === 'ink') {
    // ink puddle dropped behind: the nearest rival behind spins
    const behind = rivals.filter((r) => !r.finished && r.total < player.total)
      .sort((a, b) => b.total - a.total)[0];
    if (behind) { behind.slowT = 2.2; say('Ink puddle! ' + behind.name + ' spins!'); }
    else say('Ink puddle dropped!');
    beep(220, 0.2, 'sawtooth', 0.05);
  }
}

// ---------- simulation ----------
function standings() {
  return [player, ...rivals].slice().sort((a, b) =>
    (b.finished - a.finished) ||
    (a.finished && b.finished ? a.finishTime - b.finishTime : b.total - a.total));
}
function update(dt) {
  if (race.messageT > 0) race.messageT -= dt;
  if (race.state === 'countdown') {
    const before = Math.ceil(race.countdown);
    race.countdown -= dt;
    const after = Math.ceil(race.countdown);
    if (after !== before && after >= 1) beep(440, 0.14);
    if (race.countdown <= 0) { race.state = 'racing'; beep(880, 0.35); say('GO!'); }
    return;
  }
  if (race.state !== 'racing') return;
  race.time += dt;

  const seg = findSegment(player.z + PLAYER_Z);
  const speedPct = player.speed / MAX_SPEED;
  const dx = dt * 2.1 * speedPct;
  const startZ = player.z;

  if (player.spinT > 0) {
    player.spinT -= dt;
    player.speed = Math.max(player.speed + BRAKE * 0.6 * dt, MAX_SPEED * 0.18);
  } else {
    if (keys['arrowleft'] || keys['a']) player.x -= dx;
    if (keys['arrowright'] || keys['d']) player.x += dx;
    player.x -= dx * speedPct * seg.curve * CENTRIFUGAL;
    const boosting = player.boostT > 0;
    if (boosting) player.boostT -= dt;
    const top = boosting ? MAX_SPEED * 1.38 : MAX_SPEED;
    if (keys['arrowup'] || keys['w'])
      player.speed += (boosting ? ACCEL * 1.7 : ACCEL) * dt;
    else if (keys['arrowdown'] || keys['s'])
      player.speed += BRAKE * dt;
    else
      player.speed += DECEL * dt;
    if (boosting && player.speed < MAX_SPEED) player.speed += ACCEL * 1.2 * dt;
    player.speed = clamp(player.speed, 0, top);
    if (Math.abs(player.x) > 1 && player.speed > OFFROAD_LIMIT)
      player.speed += OFFROAD_DECEL * dt;
  }
  player.x = clamp(player.x, -2.4, 2.4);
  player.z = (player.z + player.speed * dt) % trackLength();
  player.total += player.speed * dt;
  if (player.z < startZ && player.speed > 0 && player.total > SEG * 10) { // crossed the line
    if (player.lap >= TOTAL_LAPS && !player.finished) {
      player.finished = true; player.finishTime = race.time;
      race.state = 'finished';
      jingle([523, 659, 784, 1046]);
    } else {
      player.lap++;
      say(player.lap === TOTAL_LAPS ? 'Final lap!' : 'Lap ' + player.lap + ' / ' + TOTAL_LAPS);
      beep(990, 0.15, 'triangle', 0.07);
    }
  }
  if (player.shieldT > 0) player.shieldT -= dt;

  // item pickups + rival collisions on the player's segment
  const pSeg = findSegment(player.z + PLAYER_Z);
  for (const it of pSeg.items) {
    if (!it.taken && overlap(player.x, 0.62, it.offset, 0.42)) {
      it.taken = 6; // respawns after a few seconds
      if (!player.item) {
        player.item = it.kind;
        say('Got ' + itemName(it.kind) + ' — SPACE to use');
        beep(1560, 0.12, 'sine', 0.07);
      }
    }
  }
  for (const r of rivals) {
    const rel = ((r.z - player.z) % trackLength() + trackLength()) % trackLength();
    if (rel < SEG * 0.9 && overlap(player.x, 0.66, r.x, 0.66, 0.85) &&
        player.speed > r.speed && player.spinT <= 0) {
      if (player.shieldT > 0) { r.slowT = Math.max(r.slowT, 1.4); say('Shield bell! ' + r.name + ' bounces off!'); }
      else {
        player.speed = r.speed * 0.82;
        player.x += (player.x < r.x ? -0.22 : 0.22);
        beep(160, 0.15, 'sawtooth', 0.06);
      }
    }
  }

  // rivals: follow the racing line, rubber-band gently toward the player
  for (const r of rivals) {
    if (r.finished) { r.speed = Math.max(0, r.speed - ACCEL * dt); }
    else {
      const rSeg = findSegment(r.z + PLAYER_Z);
      let target = MAX_SPEED * r.skill * (1 - Math.min(0.34, Math.abs(rSeg.curve) * 0.055));
      const gap = r.total - player.total;
      target *= clamp(1 - gap / (SEG * 220), 0.94, 1.06);
      if (r.slowT > 0) { r.slowT -= dt; target = MAX_SPEED * 0.22; }
      r.speed += clamp(target - r.speed, -MAX_SPEED * dt, ACCEL * 0.85 * dt);
      const lineX = clamp(-rSeg.curve * 0.14, -0.62, 0.62) + Math.sin(race.time * 0.7 + r.wobble) * 0.18;
      r.x += clamp(lineX - r.x, -dt * 0.9, dt * 0.9);
    }
    const rz = r.z;
    r.z = (r.z + r.speed * dt) % trackLength();
    r.total += r.speed * dt;
    if (r.z < rz && r.speed > 0 && !r.finished) {
      if (r.lap >= TOTAL_LAPS) { r.finished = true; r.finishTime = race.time; }
      else r.lap++;
    }
  }
  for (const s of segments) for (const it of s.items) if (it.taken > 0) it.taken -= dt;
  race.position = standings().indexOf(player) + 1;

  if (engineOsc) {
    engineOsc.frequency.value = 55 + speedPct * 165 + (player.boostT > 0 ? 40 : 0);
    engineGain.gain.value = race.state === 'racing' ? 0.012 + speedPct * 0.02 : 0;
  }
}
function itemName(kind) {
  return { boost: 'a Star Lantern', ink: 'an Ink Puddle', shield: 'a Shield Bell' }[kind];
}

// ---------- rendering ----------
function project(p, cameraX, cameraY, cameraZ) {
  p.camera.x = (p.world.x || 0) - cameraX;
  p.camera.y = p.world.y - cameraY;
  p.camera.z = p.world.z - cameraZ;
  p.screen.scale = CAM_DEPTH / Math.max(1, p.camera.z);
  p.screen.x = Math.round(W / 2 + (p.screen.scale * p.camera.x * W / 2));
  p.screen.y = Math.round(H / 2 - (p.screen.scale * p.camera.y * H / 2));
  p.screen.w = Math.round(p.screen.scale * ROAD_W * W / 2);
}
function polygon(x1, y1, x2, y2, x3, y3, x4, y4, color) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.lineTo(x3, y3); ctx.lineTo(x4, y4);
  ctx.closePath(); ctx.fill();
}
const COLORS = {
  light: { road: '#5b5470', grass: '#2e5d4b', rumble: '#e8e3d9', lane: '#f5f0e1' },
  dark:  { road: '#524b66', grass: '#1f4433', rumble: '#c73e54', lane: '#524b66' },
  start: { road: '#6b6284', grass: '#2e5d4b', rumble: '#ffd60a', lane: '#ffffff' },
};

let skyOffset = 0;
function renderSky(curveShift) {
  skyOffset = (skyOffset + curveShift) % W;
  const grad = ctx.createLinearGradient(0, 0, 0, H * 0.62);
  grad.addColorStop(0, '#1d1445');
  grad.addColorStop(0.45, '#4a2a6d');
  grad.addColorStop(0.78, '#b3546e');
  grad.addColorStop(1, '#f2a65a');
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, W, H);
  // stars
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  for (let i = 0; i < 90; i++) {
    const sx = (i * 173 + 41) % W, sy = (i * 97 + 13) % 240;
    ctx.globalAlpha = 0.25 + ((i * 29) % 10) / 14;
    ctx.fillRect(sx, sy, 2, 2);
  }
  ctx.globalAlpha = 1;
  // moon
  const mx = W * 0.8 - skyOffset * 0.12, my = 108;
  ctx.fillStyle = '#fdf6d8';
  ctx.beginPath(); ctx.arc(mx, my, 42, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(242,214,150,0.5)';
  ctx.beginPath(); ctx.arc(mx - 14, my - 8, 8, 0, Math.PI * 2); ctx.fill();
  ctx.beginPath(); ctx.arc(mx + 16, my + 14, 6, 0, Math.PI * 2); ctx.fill();
  // mountain layers
  mountainLayer(H * 0.52, 150, '#3a2560', skyOffset * 0.35, 7);
  mountainLayer(H * 0.58, 105, '#2a1b4a', skyOffset * 0.7, 11);
  // festival lanterns strung over the horizon
  for (let i = 0; i < 14; i++) {
    const lx = ((i * 137 - skyOffset * 1.4) % (W + 160) + W + 160) % (W + 160) - 80;
    const ly = 150 + Math.sin(i * 2.3) * 26 + (i % 3) * 18;
    lanternGlow(lx, ly, 13, ['#ffb703', '#ff5d8f', '#4cc9f0', '#80ed99'][i % 4]);
  }
}
function mountainLayer(base, amp, color, off, seed) {
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(0, base);
  for (let x = 0; x <= W; x += 32) {
    const y = base - Math.abs(Math.sin((x + off) * 0.006 + seed)) * amp
      - Math.sin((x + off) * 0.021 + seed * 2) * amp * 0.22;
    ctx.lineTo(x, y);
  }
  ctx.lineTo(W, H); ctx.lineTo(0, H);
  ctx.closePath(); ctx.fill();
}
function lanternGlow(x, y, r, color) {
  const g = ctx.createRadialGradient(x, y, 1, x, y, r * 2.6);
  g.addColorStop(0, color);
  g.addColorStop(0.35, color + 'aa');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.beginPath(); ctx.arc(x, y, r * 2.6, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#fff3d6';
  ctx.beginPath(); ctx.ellipse(x, y, r * 0.55, r * 0.75, 0, 0, Math.PI * 2); ctx.fill();
  ctx.strokeStyle = 'rgba(90,40,20,0.8)';
  ctx.lineWidth = Math.max(1, r * 0.12);
  ctx.stroke();
}

function drawKart(cx, cy, w, color, helmet, opts = {}) {
  const h = w * 0.62;
  ctx.save();
  ctx.translate(cx, cy);
  if (opts.spin) ctx.rotate(opts.spin);
  if (opts.lean) ctx.rotate(opts.lean);
  // shadow
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath(); ctx.ellipse(0, h * 0.06, w * 0.52, h * 0.16, 0, 0, Math.PI * 2); ctx.fill();
  // rear wheels
  ctx.fillStyle = '#17141f';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.ellipse(s * w * 0.40, -h * 0.16, w * 0.13, h * 0.30, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#cfd8dc';
    ctx.beginPath(); ctx.arc(s * w * 0.40, -h * 0.16, w * 0.05, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#17141f';
    // front wheels
    ctx.beginPath();
    ctx.ellipse(s * w * 0.34, -h * 0.52, w * 0.085, h * 0.20, 0, 0, Math.PI * 2);
    ctx.fill();
  }
  // body
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.moveTo(-w * 0.38, -h * 0.10);
  ctx.quadraticCurveTo(-w * 0.42, -h * 0.62, -w * 0.16, -h * 0.70);
  ctx.lineTo(w * 0.16, -h * 0.70);
  ctx.quadraticCurveTo(w * 0.42, -h * 0.62, w * 0.38, -h * 0.10);
  ctx.quadraticCurveTo(0, h * 0.04, -w * 0.38, -h * 0.10);
  ctx.fill();
  // nose stripe + seat back
  ctx.fillStyle = 'rgba(255,255,255,0.85)';
  ctx.fillRect(-w * 0.055, -h * 0.70, w * 0.11, h * 0.52);
  ctx.fillStyle = '#263238';
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.66, w * 0.21, h * 0.20, 0, 0, Math.PI * 2);
  ctx.fill();
  // driver torso + arms to the wheel
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.ellipse(0, -h * 0.78, w * 0.17, h * 0.24, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = w * 0.075;
  ctx.lineCap = 'round';
  for (const s of [-1, 1]) {
    ctx.beginPath();
    ctx.moveTo(s * w * 0.15, -h * 0.82);
    ctx.lineTo(s * w * 0.10, -h * 0.62);
    ctx.stroke();
  }
  // steering wheel
  ctx.strokeStyle = '#17141f';
  ctx.lineWidth = w * 0.045;
  ctx.beginPath(); ctx.ellipse(0, -h * 0.62, w * 0.13, h * 0.11, 0, 0, Math.PI * 2); ctx.stroke();
  // helmet
  ctx.fillStyle = helmet;
  ctx.beginPath(); ctx.arc(0, -h * 1.06, w * 0.165, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.beginPath(); ctx.arc(-w * 0.05, -h * 1.13, w * 0.055, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = color;
  ctx.fillRect(-w * 0.165, -h * 1.02, w * 0.33, h * 0.07);
  // exhaust flames when boosting
  if (opts.boost) {
    for (const s of [-1, 1]) {
      const fl = w * (0.20 + Math.random() * 0.16);
      const g = ctx.createLinearGradient(s * w * 0.18, 0, s * w * 0.18, fl);
      g.addColorStop(0, '#fff3b0'); g.addColorStop(0.4, '#ffb703'); g.addColorStop(1, 'rgba(251,86,7,0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.moveTo(s * w * 0.13, -h * 0.05);
      ctx.lineTo(s * w * 0.23, -h * 0.05);
      ctx.lineTo(s * w * 0.18, fl);
      ctx.closePath(); ctx.fill();
    }
  }
  if (opts.shield) {
    ctx.strokeStyle = 'rgba(140,220,255,0.85)';
    ctx.lineWidth = Math.max(2, w * 0.03);
    ctx.beginPath(); ctx.ellipse(0, -h * 0.55, w * 0.58, h * 0.78, 0, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = 'rgba(140,220,255,0.12)';
    ctx.fill();
  }
  ctx.restore();
  if (opts.name) {
    ctx.font = `700 ${Math.max(11, w * 0.16)}px system-ui, sans-serif`;
    ctx.textAlign = 'center';
    ctx.fillStyle = 'rgba(10,6,24,0.55)';
    const tw = ctx.measureText(opts.name).width;
    ctx.fillRect(cx - tw / 2 - 6, cy - h * 1.52, tw + 12, Math.max(16, w * 0.22));
    ctx.fillStyle = '#fff';
    ctx.fillText(opts.name, cx, cy - h * 1.52 + Math.max(13, w * 0.17));
  }
}

function drawSprite(kind, x, y, roadHalfW) {
  const s = roadHalfW;
  if (kind === 'lantern') {
    const hgt = s * 0.16;
    ctx.strokeStyle = '#3a2a1a';
    ctx.lineWidth = Math.max(1, s * 0.008);
    ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - hgt); ctx.stroke();
    lanternGlow(x, y - hgt, Math.max(2, s * 0.028), '#ffb703');
  } else if (kind === 'pine') {
    const hgt = s * 0.42;
    ctx.fillStyle = '#4a3220';
    ctx.fillRect(x - s * 0.012, y - hgt * 0.25, s * 0.024, hgt * 0.25);
    ctx.fillStyle = '#1d4a38';
    for (let i = 0; i < 3; i++) {
      const wdt = s * (0.17 - i * 0.04), yy = y - hgt * (0.22 + i * 0.26);
      ctx.beginPath();
      ctx.moveTo(x - wdt, yy); ctx.lineTo(x + wdt, yy); ctx.lineTo(x, yy - hgt * 0.42);
      ctx.closePath(); ctx.fill();
    }
  } else if (kind === 'rock') {
    ctx.fillStyle = '#5d5470';
    ctx.beginPath();
    ctx.moveTo(x - s * 0.09, y); ctx.lineTo(x - s * 0.03, y - s * 0.10);
    ctx.lineTo(x + s * 0.05, y - s * 0.07); ctx.lineTo(x + s * 0.10, y);
    ctx.closePath(); ctx.fill();
  } else if (kind === 'shrine') {
    const wdt = s * 0.22, hgt = s * 0.26;
    ctx.fillStyle = '#8d2f39';
    ctx.fillRect(x - wdt / 2, y - hgt, s * 0.03, hgt);
    ctx.fillRect(x + wdt / 2 - s * 0.03, y - hgt, s * 0.03, hgt);
    ctx.fillRect(x - wdt * 0.62, y - hgt - s * 0.035, wdt * 1.24, s * 0.035);
    ctx.fillRect(x - wdt * 0.5, y - hgt * 0.78, wdt, s * 0.025);
    lanternGlow(x, y - hgt * 0.45, Math.max(2, s * 0.03), '#ff8fa3');
  } else if (kind === 'banner') {
    // handled as an arch over the road in renderRoad
  }
}
function drawItemOrb(kind, x, y, r, t) {
  r = Math.max(3, r);
  const bob = Math.sin(t * 3 + x) * r * 0.25;
  const colors = { boost: '#ffb703', ink: '#7b2cbf', shield: '#4cc9f0' };
  lanternGlow(x, y - r * 1.6 + bob, r, colors[kind]);
  ctx.fillStyle = '#fff';
  ctx.font = `700 ${r * 1.15}px system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.fillText({ boost: '★', ink: '●', shield: '◆' }[kind], x, y - r * 1.6 + bob + r * 0.4);
}

function renderRoad() {
  const base = findSegment(player.z);
  const basePct = (player.z % SEG) / SEG;
  const playerSeg = findSegment(player.z + PLAYER_Z);
  const playerPct = ((player.z + PLAYER_Z) % SEG) / SEG;
  const playerY = lerp(playerSeg.p1.world.y, playerSeg.p2.world.y, playerPct);
  let maxY = H;
  let x = 0, dx = -(base.curve * basePct);
  renderSky(base.curve * (player.speed / MAX_SPEED) * 0.9);

  // place rivals + items into segments for this frame
  for (const s of segments) s.karts.length = 0;
  for (const r of rivals) findSegment(r.z).karts.push(r);

  const drawn = [];
  for (let n = 0; n < DRAW; n++) {
    const seg = segments[(base.index + n) % segments.length];
    seg.looped = seg.index < base.index;
    seg.fog = Math.pow(n / DRAW, 2);
    seg.clip = maxY;
    const camZ = player.z - (seg.looped ? trackLength() : 0);
    project(seg.p1, player.x * ROAD_W - x, playerY + CAM_H, camZ);
    project(seg.p2, player.x * ROAD_W - x - dx, playerY + CAM_H, camZ);
    x += dx; dx += seg.curve;
    seg.p1.world.x = 0; seg.p2.world.x = 0;
    if (seg.p1.camera.z <= CAM_DEPTH || seg.p2.screen.y >= seg.p1.screen.y || seg.p2.screen.y >= maxY)
      continue;
    const c = COLORS[seg.color];
    const x1 = seg.p1.screen.x, y1 = seg.p1.screen.y, w1 = seg.p1.screen.w;
    const x2 = seg.p2.screen.x, y2 = seg.p2.screen.y, w2 = seg.p2.screen.w;
    ctx.fillStyle = c.grass;
    ctx.fillRect(0, y2, W, y1 - y2);
    const r1 = w1 / 7, r2 = w2 / 7;
    polygon(x1 - w1 - r1, y1, x1 - w1, y1, x2 - w2, y2, x2 - w2 - r2, y2, c.rumble);
    polygon(x1 + w1 + r1, y1, x1 + w1, y1, x2 + w2, y2, x2 + w2 + r2, y2, c.rumble);
    polygon(x1 - w1, y1, x1 + w1, y1, x2 + w2, y2, x2 - w2, y2, c.road);
    if (seg.color === 'light') {
      const lw1 = w1 / 36, lw2 = w2 / 36;
      for (let lane = 1; lane < LANES; lane++) {
        const lx1 = x1 - w1 + (2 * w1 * lane / LANES);
        const lx2 = x2 - w2 + (2 * w2 * lane / LANES);
        polygon(lx1 - lw1, y1, lx1 + lw1, y1, lx2 + lw2, y2, lx2 - lw2, y2, c.lane);
      }
    }
    if (seg.color === 'start') {  // chequered start/finish line
      const cells = 10;
      for (let i = 0; i < cells; i++) {
        ctx.fillStyle = i % 2 ? '#14101f' : '#ffffff';
        const cx1 = x1 - w1 + (2 * w1 * i / cells), cx2 = x1 - w1 + (2 * w1 * (i + 1) / cells);
        const dx1 = x2 - w2 + (2 * w2 * i / cells), dx2 = x2 - w2 + (2 * w2 * (i + 1) / cells);
        polygon(cx1, y1, cx2, y1, dx2, y2, dx1, y2, ctx.fillStyle);
      }
    }
    drawn.push(seg);
    maxY = y1;
  }
  // sprites, items and rival karts, far to near
  for (let n = drawn.length - 1; n >= 0; n--) {
    const seg = drawn[n];
    for (const sp of seg.sprites) {
      const scale = seg.p1.screen.scale;
      const sx = seg.p1.screen.x + scale * sp.offset * ROAD_W * W / 2;
      const sy = seg.p1.screen.y;
      if (sp.kind === 'banner') {
        const bw = seg.p1.screen.w * 1.5, bh = seg.p1.screen.w * 0.85;
        ctx.strokeStyle = '#8d2f39';
        ctx.lineWidth = Math.max(2, seg.p1.screen.w * 0.05);
        ctx.beginPath();
        ctx.moveTo(sx - bw, sy); ctx.lineTo(sx - bw, sy - bh);
        ctx.moveTo(sx + bw, sy); ctx.lineTo(sx + bw, sy - bh);
        ctx.moveTo(sx - bw * 1.08, sy - bh); ctx.lineTo(sx + bw * 1.08, sy - bh);
        ctx.stroke();
        for (let i = 0; i < 7; i++)
          lanternGlow(sx - bw + (2 * bw * i / 6), sy - bh + seg.p1.screen.w * 0.1,
            Math.max(2, seg.p1.screen.w * 0.07),
            ['#ffb703', '#ff5d8f', '#4cc9f0'][i % 3]);
      } else {
        drawSprite(sp.kind, sx, sy, seg.p1.screen.w);
      }
    }
    for (const it of seg.items) {
      if (it.taken > 0) continue;
      const scale = seg.p1.screen.scale;
      const sx = seg.p1.screen.x + scale * it.offset * ROAD_W * W / 2;
      drawItemOrb(it.kind, sx, seg.p1.screen.y, seg.p1.screen.w * 0.055, race.time);
    }
    for (const r of seg.karts) {
      const pct = (r.z % SEG) / SEG;
      const scale = lerp(seg.p1.screen.scale, seg.p2.screen.scale, pct);
      const sx = lerp(seg.p1.screen.x, seg.p2.screen.x, pct) + scale * r.x * ROAD_W * W / 2;
      const sy = lerp(seg.p1.screen.y, seg.p2.screen.y, pct);
      const kw = lerp(seg.p1.screen.w, seg.p2.screen.w, pct) * 0.20;
      if (kw > 4)
        drawKart(sx, sy, kw, r.color, r.helmet, {
          name: kw > 46 ? r.name : null,
          spin: r.slowT > 0 ? Math.sin(race.time * 14) * 0.5 : 0,
        });
    }
  }
  // the player's kart, chase view (title screen shows the full grid instead)
  if (race.state === 'title') return;
  const bounce = Math.sin(race.time * 22) * (player.speed / MAX_SPEED) * 2.2;
  const lean = ((keys['arrowleft'] || keys['a']) ? -0.07 : 0) +
               ((keys['arrowright'] || keys['d']) ? 0.07 : 0);
  drawKart(W / 2, H - 38 + bounce, 215, player.color, player.helmet, {
    lean, boost: player.boostT > 0, shield: player.shieldT > 0,
    spin: player.spinT > 0 ? Math.sin(race.time * 16) * 0.6 : 0,
  });
}

function panel(x, y, w, h, alpha = 0.55) {
  ctx.fillStyle = `rgba(16,10,36,${alpha})`;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 14);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,214,120,0.35)';
  ctx.lineWidth = 1.5;
  ctx.stroke();
}
function fmtTime(t) {
  const m = Math.floor(t / 60), s = t - m * 60;
  return m + ':' + s.toFixed(1).padStart(4, '0');
}
function renderHUD() {
  ctx.textAlign = 'left';
  // position + lap, top left
  panel(24, 22, 252, 104);
  ctx.fillStyle = '#ffd60a';
  ctx.font = '800 54px system-ui, sans-serif';
  ctx.fillText(race.position + ordinal(race.position), 44, 82);
  ctx.fillStyle = '#fff';
  ctx.font = '700 24px system-ui, sans-serif';
  ctx.fillText('LAP ' + Math.min(player.lap, TOTAL_LAPS) + ' / ' + TOTAL_LAPS, 150, 58);
  ctx.font = '600 20px system-ui, sans-serif';
  ctx.fillStyle = '#cfc7ea';
  ctx.fillText(fmtTime(race.time), 150, 90);
  // speed, bottom right
  const kmh = Math.round(player.speed / MAX_SPEED * 118);
  panel(W - 236, H - 128, 212, 104);
  ctx.textAlign = 'right';
  ctx.fillStyle = player.boostT > 0 ? '#ffb703' : '#fff';
  ctx.font = '800 56px system-ui, sans-serif';
  ctx.fillText(String(kmh), W - 92, H - 66);
  ctx.font = '700 20px system-ui, sans-serif';
  ctx.fillStyle = '#cfc7ea';
  ctx.fillText('km/h', W - 44, H - 66);
  // item slot, bottom left
  panel(24, H - 128, 212, 104);
  ctx.textAlign = 'left';
  ctx.font = '700 17px system-ui, sans-serif';
  ctx.fillStyle = '#cfc7ea';
  ctx.fillText('ITEM  [SPACE]', 44, H - 96);
  if (player.item) {
    drawItemOrb(player.item, 78, H - 24, 21, race.time);
    ctx.textAlign = 'left';
    ctx.fillStyle = '#fff';
    ctx.font = '800 23px system-ui, sans-serif';
    ctx.fillText(itemName(player.item).replace(/^(a|an) /, ''), 112, H - 52);
  } else {
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.font = '600 20px system-ui, sans-serif';
    ctx.fillText('— empty —', 44, H - 52);
  }
  // position tower, top right
  const order = standings();
  ctx.textAlign = 'left';
  panel(W - 236, 22, 212, 34 + order.length * 30);
  ctx.font = '700 18px system-ui, sans-serif';
  order.forEach((r, i) => {
    const y = 58 + i * 30;
    ctx.fillStyle = r.color;
    ctx.fillRect(W - 218, y - 14, 14, 14);
    ctx.fillStyle = r === player ? '#ffd60a' : '#fff';
    ctx.fillText((i + 1) + '.  ' + r.name + (r.finished ? '  🏁' : ''), W - 196, y);
  });
  // centre message
  if (race.messageT > 0 && race.message) {
    ctx.textAlign = 'center';
    ctx.font = '800 40px system-ui, sans-serif';
    ctx.fillStyle = 'rgba(16,10,36,0.6)';
    const tw = ctx.measureText(race.message).width;
    ctx.beginPath(); ctx.roundRect(W / 2 - tw / 2 - 26, 118, tw + 52, 62, 16); ctx.fill();
    ctx.fillStyle = '#ffe9a8';
    ctx.fillText(race.message, W / 2, 162);
  }
}
const ordinal = (n) => ['th', 'st', 'nd', 'rd'][n] || 'th';

function renderTitle() {
  ctx.textAlign = 'center';
  panel(W / 2 - 430, 64, 860, 300, 0.62);
  ctx.fillStyle = '#ffd60a';
  ctx.font = '900 84px system-ui, sans-serif';
  ctx.fillText('LANTERN', W / 2, 168);
  ctx.fillStyle = '#ff8fa3';
  ctx.fillText('GRAND PRIX', W / 2, 256);
  ctx.fillStyle = '#fff';
  ctx.font = '700 27px system-ui, sans-serif';
  ctx.fillText('Moonlit Kart Cup · 8 karts · 3 laps · one chequered flag', W / 2, 308);
  ctx.font = '600 21px system-ui, sans-serif';
  ctx.fillStyle = '#cfc7ea';
  ctx.fillText('↑ / W drive · ← → steer · ↓ brake · SPACE use item · P pause', W / 2, 342);
  // the grid, karts lined up under the banner
  const grid = [player, ...rivals];
  grid.forEach((r, i) => {
    const col = i % 4, row = Math.floor(i / 4);
    drawKart(W / 2 - 330 + col * 220, 560 + row * 128, 150, r.color, r.helmet,
      { name: r.name });
  });
  ctx.fillStyle = '#ffe9a8';
  ctx.font = '800 30px system-ui, sans-serif';
  if (Math.floor(performance.now() / 550) % 2 === 0 || shotMode)
    ctx.fillText('Press ENTER or click to race', W / 2, H - 26);
}
function renderCountdown() {
  ctx.textAlign = 'center';
  const n = Math.ceil(race.countdown);
  ctx.font = '900 190px system-ui, sans-serif';
  ctx.fillStyle = 'rgba(16,10,36,0.45)';
  ctx.beginPath(); ctx.arc(W / 2, H / 2 - 40, 150, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffd60a';
  ctx.fillText(String(Math.max(1, n)), W / 2, H / 2 + 28);
  ctx.font = '700 26px system-ui, sans-serif';
  ctx.fillStyle = '#fff';
  ctx.fillText('On the grid — hold ↑ to launch!', W / 2, H / 2 + 150);
}
function renderFinished() {
  const order = standings();
  const place = order.indexOf(player) + 1;
  panel(W / 2 - 330, 92, 660, 520, 0.72);
  ctx.textAlign = 'center';
  ctx.fillStyle = place === 1 ? '#ffd60a' : '#fff';
  ctx.font = '900 64px system-ui, sans-serif';
  ctx.fillText(place === 1 ? '🏆 YOU WIN!' : 'FINISH — ' + place + ordinal(place), W / 2, 176);
  ctx.font = '700 25px system-ui, sans-serif';
  ctx.fillStyle = '#cfc7ea';
  ctx.fillText('Your time ' + fmtTime(player.finishTime) + ' · 3 laps of the Moonlit Circuit', W / 2, 220);
  ctx.textAlign = 'left';
  ctx.font = '700 26px system-ui, sans-serif';
  order.forEach((r, i) => {
    const y = 278 + i * 40;
    ctx.fillStyle = r.color;
    ctx.fillRect(W / 2 - 250, y - 20, 20, 20);
    ctx.fillStyle = r === player ? '#ffd60a' : '#fff';
    ctx.fillText((i + 1) + '.  ' + r.name, W / 2 - 214, y);
    ctx.textAlign = 'right';
    ctx.fillStyle = '#cfc7ea';
    ctx.fillText(r.finished ? fmtTime(r.finishTime) : 'lap ' + Math.min(r.lap, TOTAL_LAPS), W / 2 + 250, y);
    ctx.textAlign = 'left';
  });
  ctx.textAlign = 'center';
  ctx.fillStyle = '#ffe9a8';
  ctx.font = '800 27px system-ui, sans-serif';
  ctx.fillText('ENTER / R — race again', W / 2, 586);
}

// ---------- boot, staged screenshots, main loop ----------
buildTrack();
resetRace();
race.state = 'title';

const shotMode = new URLSearchParams(location.search).get('shot');
if (shotMode === 'grid') {
  race.state = 'countdown'; race.countdown = 2.4;
} else if (shotMode === 'race' || shotMode === 'item') {
  race.state = 'racing'; race.time = 74.3;
  player.z = SEG * 372; player.total = SEG * 372 + trackLength();
  player.lap = 2; player.x = -0.18; player.speed = MAX_SPEED * 0.86;
  player.item = 'boost';
  rivals.forEach((r, i) => {
    r.z = player.z + SEG * (3 + i * 4.5);
    r.x = [-0.5, 0.35, -0.1, 0.6, -0.65, 0.1, 0.45][i];
    r.total = player.total + SEG * (3 + i * 4.5) - (i > 3 ? SEG * 30 : 0);
    r.lap = 2; r.speed = MAX_SPEED * 0.8;
  });
  if (shotMode === 'item') {
    player.boostT = 2.0; player.item = 'shield';
    say('Star-lantern boost!');
  } else {
    say('Lap 2 / 3');
  }
  race.position = standings().indexOf(player) + 1;
} else if (shotMode === 'finish') {
  race.state = 'finished'; race.time = 196.4;
  player.finished = true; player.finishTime = 196.4; player.lap = 3;
  player.z = SEG * 30; player.speed = MAX_SPEED * 0.5;
  rivals.forEach((r, i) => {
    r.finished = i < 4;
    r.finishTime = 199.2 + i * 3.7;
    r.lap = 3;
    r.z = player.z + SEG * (6 + i * 7);
    r.x = [-0.5, 0.4, -0.15, 0.62, -0.6, 0.2, 0.5][i];
    r.total = player.total - SEG * (4 + i * 6);
  });
  race.position = 1;
}

let last = performance.now();
function frame(now) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  if (!shotMode) update(dt);
  renderRoad();
  if (race.state === 'title') renderTitle();
  else if (race.state === 'countdown') { renderHUD(); renderCountdown(); }
  else if (race.state === 'finished') { renderHUD(); renderFinished(); }
  else if (race.state === 'paused') {
    renderHUD();
    ctx.textAlign = 'center';
    ctx.font = '900 72px system-ui, sans-serif';
    ctx.fillStyle = '#fff';
    ctx.fillText('PAUSED', W / 2, H / 2);
  } else renderHUD();
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// exposed for automated play-testing
window.__kart = { player, rivals: () => rivals, race, startRace, useItem, MAX_SPEED };

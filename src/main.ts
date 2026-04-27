// --- CrazyGames SDK ---
let cgSdk = null;
async function initCrazySdk() {
  try {
    if (typeof CrazyGames !== 'undefined') {
      cgSdk = await CrazyGames.CrazySDK.getInstance();
    }
  } catch (e) {
    console.debug('CrazyGames SDK not available:', e);
  }
}
initCrazySdk();

async function showRewardedAd() {
  if (!cgSdk) return false;
  try {
    await cgSdk.ad.requestAd('rewarded');
    return true;
  } catch (e) {
    return false;
  }
}

// Sitelock
const hostname = window.location.hostname;
const allowed = ['localhost', '127.0.0.1', 'tommyato.com', 'gravity-dash.web.app', 'gravity-dash.firebaseapp.com', 'www.crazygames.com', 'developer.crazygames.com'];
if (!allowed.some(h => hostname.includes(h))) {
  document.body.innerHTML = '<h1 style="color:#fff;text-align:center;margin-top:20vh;font-family:system-ui">Play this game at crazygames.com</h1>';
}

const canvas = document.getElementById('c');
const ctx = canvas.getContext('2d');
const pauseBtn = document.getElementById('pauseBtn');
const adOfferBtn = document.getElementById('adOfferBtn');

adOfferBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  adOfferBtn.style.display = 'none';
  const rewarded = await showRewardedAd();
  startGame();
  if (rewarded) {
    shieldActive = true;
  }
});

// --- Username + Leaderboard ---
const GD_LEADERBOARD_URL = 'https://api.tommyato.com/games/gravity-dash/leaderboards/high-score';
const USERNAME_KEY = 'cc-username';
const GD_ADJECTIVES = ['Brave','Swift','Bold','Calm','Keen','Vast','Warm','Cool','Wise','Fair',
  'Pure','Agile','Bright','Clear','Deep','Epic','Fierce','Grand','Hardy','Iron'];
const GD_ANIMALS = ['Otter','Crane','Lynx','Raven','Finch','Bison','Gecko','Ibis','Stoat',
  'Robin','Okapi','Quail','Moose','Heron','Viper','Dingo','Egret','Lemur','Macaw','Panda'];

function generateCoolName() {
  const adj = GD_ADJECTIVES[Math.floor(Math.random() * GD_ADJECTIVES.length)];
  const animal = GD_ANIMALS[Math.floor(Math.random() * GD_ANIMALS.length)];
  return `${adj}-${animal}-${10 + Math.floor(Math.random() * 90)}`;
}

function getLocalUsername() {
  try {
    const stored = localStorage.getItem(USERNAME_KEY);
    if (stored && stored.trim().length > 0) return stored;
  } catch {}
  const name = generateCoolName();
  try { localStorage.setItem(USERNAME_KEY, name); } catch {}
  return name;
}

function setLocalUsername(name) {
  const clean = name.trim().replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 16).trim();
  if (!clean) return;
  try { localStorage.setItem(USERNAME_KEY, clean); } catch {}
}

// leaderboardData: null=loading, 'offline'=failed, Array=entries
let leaderboardData = null;

async function fetchLeaderboard() {
  leaderboardData = null;
  try {
    const resp = await fetch(GD_LEADERBOARD_URL + '?limit=10', {
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) { leaderboardData = 'offline'; return; }
    const json = await resp.json();
    if (!Array.isArray(json)) { leaderboardData = 'offline'; return; }
    leaderboardData = json.map((raw, i) => ({
      rank: i + 1,
      username: (typeof raw.username === 'string' && raw.username.trim()) || 'Player',
      score: typeof raw.score === 'number' ? Math.max(0, Math.floor(raw.score)) : 0,
    }));
  } catch {
    leaderboardData = 'offline';
  }
}

function submitScore(username, score) {
  if (!username || !username.trim() || score <= 0) return;
  fetch(GD_LEADERBOARD_URL, {
    method: 'POST',
    mode: 'cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), score }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
}

// --- Daily Challenge ---
const GD_DAILY_PREFIX = 'gd-daily-';

function getDailyDateStr() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

function getDailyDateLabel() {
  const d = new Date();
  return ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][d.getMonth()] + ' ' + d.getDate();
}

// FNV-1a 32-bit hash — deterministic seed from a date string
function hashStr(str) {
  let h = 0x811c9dc5 >>> 0;
  for (let i = 0; i < str.length; i++) { h ^= str.charCodeAt(i); h = Math.imul(h, 0x01000193) >>> 0; }
  return h;
}

// mulberry32 LCG — fast, well-distributed, reproducible
function makeMulberry32(seed) {
  let s = seed >>> 0;
  return function() {
    s |= 0; s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

let dailyMode = false;
let dailySeed = 0;
let _seededRng = null;
let dailyDateStr = '';
let dailyDateLabel = '';

// --- Harness state (activated by ?_harness=1) ---
let harnessMode = false;
let _harnessRng = null;
let _harnessTickCount = 0;

// rng(): harness > daily > free  (priority order)
function rng() {
  if (harnessMode && _harnessRng) return _harnessRng();
  return (dailyMode && _seededRng) ? _seededRng() : Math.random();
}

function getDailyLocalScore() {
  try { const v = localStorage.getItem(GD_DAILY_PREFIX + getDailyDateStr()); return v !== null ? parseInt(v, 10) : null; } catch { return null; }
}

function setDailyLocalScore(newScore) {
  try { localStorage.setItem(GD_DAILY_PREFIX + getDailyDateStr(), String(newScore)); } catch {}
}

function cleanOldDailyScores() {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  try {
    const keys = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(GD_DAILY_PREFIX)) keys.push(k); }
    for (const k of keys) { const d = new Date(k.slice(GD_DAILY_PREFIX.length)); if (!isNaN(d.getTime()) && d.getTime() < cutoff) localStorage.removeItem(k); }
  } catch {}
}

let dailyLeaderboardData = null;

async function fetchDailyLeaderboard() {
  dailyLeaderboardData = null;
  try {
    const resp = await fetch(`https://api.tommyato.com/games/gravity-dash/leaderboards/daily-${getDailyDateStr()}?limit=10`, { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) { dailyLeaderboardData = 'offline'; return; }
    const json = await resp.json();
    if (!Array.isArray(json)) { dailyLeaderboardData = 'offline'; return; }
    dailyLeaderboardData = json.map((raw, i) => ({
      rank: i + 1,
      username: (typeof raw.username === 'string' && raw.username.trim()) || 'Player',
      score: typeof raw.score === 'number' ? Math.max(0, Math.floor(raw.score)) : 0,
    }));
  } catch { dailyLeaderboardData = 'offline'; }
}

function submitDailyScore(username, score) {
  if (!username || !username.trim() || score <= 0) return;
  fetch(`https://api.tommyato.com/games/gravity-dash/leaderboards/daily-${getDailyDateStr()}`, {
    method: 'POST', mode: 'cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), score }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
}

function drawDailyButton(x, y, w, h, label) {
  ctx.save();
  ctx.fillStyle = 'rgba(8, 12, 26, 0.82)';
  ctx.strokeStyle = 'rgba(255, 153, 51, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.shadowColor = 'rgba(255, 153, 51, 0.35)';
  ctx.shadowBlur = 8;
  ctx.beginPath(); ctx.roundRect(x, y, w, h, 8); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ff9933';
  ctx.font = 'bold 14px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 5);
  ctx.restore();
}

function drawDailyLeaderboardPanel(cx, panelY, maxRows) {
  const entries = Array.isArray(dailyLeaderboardData) ? dailyLeaderboardData.slice(0, maxRows) : [];
  const rowH = 20, headerH = 26, padV = 8, panelW = 260;
  const panelX = cx - panelW / 2;
  let displayRows = entries.length, statusText = null;
  if (dailyLeaderboardData === null) { displayRows = 0; statusText = 'Loading\u2026'; }
  else if (dailyLeaderboardData === 'offline') { displayRows = 0; statusText = 'Leaderboard offline'; }
  else if (!entries.length) { displayRows = 0; statusText = 'No scores yet \u2014 be first!'; }
  const panelH = headerH + padV * 2 + maxRows * rowH;
  const localName = getLocalUsername();
  ctx.save();
  ctx.fillStyle = 'rgba(4, 4, 18, 0.88)';
  ctx.beginPath(); ctx.roundRect(panelX, panelY, panelW, panelH, 8); ctx.fill();
  ctx.strokeStyle = 'rgba(255,153,51,0.32)'; ctx.lineWidth = 1; ctx.stroke();
  ctx.fillStyle = '#ff9933'; ctx.font = 'bold 11px system-ui'; ctx.textAlign = 'center';
  ctx.shadowColor = '#ff9933'; ctx.shadowBlur = 5;
  ctx.fillText("TODAY'S SCORES", cx, panelY + padV + 11);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = 'rgba(255,153,51,0.2)'; ctx.beginPath();
  ctx.moveTo(panelX + 8, panelY + headerH); ctx.lineTo(panelX + panelW - 8, panelY + headerH); ctx.stroke();
  if (statusText) {
    ctx.fillStyle = 'rgba(100,136,160,0.85)'; ctx.font = '11px system-ui'; ctx.textAlign = 'center';
    ctx.fillText(statusText, cx, panelY + headerH + padV + maxRows * rowH / 2 + 4);
  } else {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i], rowY = panelY + headerH + padV + i * rowH + 13;
      const isMe = e.username === localName;
      ctx.fillStyle = i === 0 ? '#ffcc00' : i === 1 ? '#aaaacc' : i === 2 ? '#cc8844' : 'rgba(100,136,160,0.8)';
      ctx.font = 'bold 10px monospace'; ctx.textAlign = 'left';
      ctx.fillText(`#${e.rank}`, panelX + 8, rowY);
      ctx.fillStyle = isMe ? '#ff9933' : 'rgba(180,210,230,0.88)';
      ctx.font = isMe ? 'bold 10px system-ui' : '10px system-ui'; ctx.textAlign = 'left';
      ctx.fillText(e.username.length > 16 ? e.username.slice(0, 15) + '\u2026' : e.username, panelX + 36, rowY);
      ctx.fillStyle = isMe ? '#ff9933' : 'rgba(180,210,230,0.8)';
      ctx.font = '10px monospace'; ctx.textAlign = 'right';
      ctx.fillText(e.score.toLocaleString(), panelX + panelW - 8, rowY);
    }
    // Placeholder dashes for empty rows below real entries
    for (let i = entries.length; i < maxRows; i++) {
      const rowY = panelY + headerH + padV + i * rowH + 13;
      ctx.fillStyle = 'rgba(100,136,160,0.2)';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('\u2014', cx, rowY);
    }
  }
  ctx.restore();
}

function startDailyChallenge() {
  dailyMode = true;
  dailyDateStr = getDailyDateStr();
  dailyDateLabel = getDailyDateLabel();
  dailySeed = hashStr(dailyDateStr);
  _seededRng = makeMulberry32(dailySeed);
  startGame();
}

const usernameInput = document.getElementById('usernameInput');
usernameInput.value = getLocalUsername();

usernameInput.addEventListener('input', () => { setLocalUsername(usernameInput.value); });
usernameInput.addEventListener('click', (e) => { e.stopPropagation(); });
usernameInput.addEventListener('keydown', (e) => { e.stopPropagation(); });
usernameInput.addEventListener('touchstart', (e) => { e.stopPropagation(); }, { passive: true });

function drawLeaderboardPanel(cx, panelY, maxRows) {
  const entries = Array.isArray(leaderboardData) ? leaderboardData.slice(0, maxRows) : [];
  const rowH = 20;
  const headerH = 26;
  const padV = 8;
  const panelW = 260;
  const panelX = cx - panelW / 2;

  let displayRows = entries.length;
  let statusText = null;
  if (leaderboardData === null) { displayRows = 0; statusText = 'Loading leaderboard\u2026'; }
  else if (leaderboardData === 'offline') { displayRows = 0; statusText = 'Leaderboard offline'; }
  else if (entries.length === 0) { displayRows = 0; statusText = 'No scores yet'; }

  const panelH = headerH + padV * 2 + maxRows * rowH;

  ctx.save();

  // Panel bg
  ctx.fillStyle = 'rgba(4, 4, 18, 0.88)';
  ctx.beginPath();
  ctx.roundRect(panelX, panelY, panelW, panelH, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,255,204,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Header label
  ctx.fillStyle = '#00ffcc';
  ctx.font = 'bold 11px system-ui';
  ctx.textAlign = 'center';
  ctx.shadowColor = '#00ffcc';
  ctx.shadowBlur = 5;
  ctx.fillText('TOP SCORES', cx, panelY + padV + 11);
  ctx.shadowBlur = 0;

  // Divider
  ctx.strokeStyle = 'rgba(0,255,204,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(panelX + 8, panelY + headerH);
  ctx.lineTo(panelX + panelW - 8, panelY + headerH);
  ctx.stroke();

  const localName = getLocalUsername();

  if (statusText) {
    ctx.fillStyle = 'rgba(100,136,160,0.85)';
    ctx.font = '11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(statusText, cx, panelY + headerH + padV + maxRows * rowH / 2 + 4);
  } else {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const rowY = panelY + headerH + padV + i * rowH + 13;
      const isMe = e.username === localName;

      // Rank color: gold/silver/bronze/dim
      const rankColor = i === 0 ? '#ffcc00' : i === 1 ? '#aaaacc' : i === 2 ? '#cc8844' : 'rgba(100,136,160,0.8)';
      ctx.fillStyle = rankColor;
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`#${e.rank}`, panelX + 8, rowY);

      // Name
      ctx.fillStyle = isMe ? '#00ffcc' : 'rgba(180,210,230,0.88)';
      ctx.font = isMe ? 'bold 10px system-ui' : '10px system-ui';
      ctx.textAlign = 'left';
      const nameText = e.username.length > 16 ? e.username.slice(0, 15) + '\u2026' : e.username;
      ctx.fillText(nameText, panelX + 36, rowY);

      // Score
      ctx.fillStyle = isMe ? '#00ffcc' : 'rgba(180,210,230,0.8)';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
      ctx.fillText(e.score.toLocaleString(), panelX + panelW - 8, rowY);
    }
    // Placeholder dashes for empty rows below real entries
    for (let i = entries.length; i < maxRows; i++) {
      const rowY = panelY + headerH + padV + i * rowH + 13;
      ctx.fillStyle = 'rgba(100,136,160,0.2)';
      ctx.font = '10px monospace';
      ctx.textAlign = 'center';
      ctx.fillText('\u2014', cx, rowY);
    }
  }

  ctx.restore();
}

function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}
resize();
window.addEventListener('resize', resize);

// --- Audio Engine (Web Audio API, fully procedural) ---
const AudioCtx = window.AudioContext || window.webkitAudioContext;
let audioCtx = null;
let masterGain = null;
let ambientOsc1 = null, ambientOsc2 = null, ambientGain = null;
let lastAmbientFreq = null;

function initAudio() {
  if (audioCtx) return;
  audioCtx = new AudioCtx();
  masterGain = audioCtx.createGain();
  masterGain.gain.value = 0.5;
  masterGain.connect(audioCtx.destination);
}

function startAmbient() {
  const ambientTheme = BIOMES[currentBiomeIndex] || BIOMES[0];
  if (!audioCtx) return;
  if (ambientOsc1 && ambientOsc2 && ambientGain) {
    updateAmbientForBiome(ambientTheme);
    ambientGain.gain.setTargetAtTime(0.08, audioCtx.currentTime, 1.5);
    return;
  }
  ambientGain = audioCtx.createGain();
  ambientGain.gain.value = 0;
  ambientGain.connect(masterGain);

  ambientOsc1 = audioCtx.createOscillator();
  ambientOsc1.type = 'sine';
  ambientOsc1.frequency.value = ambientTheme.ambientFreq;
  const f1 = audioCtx.createBiquadFilter();
  f1.type = 'lowpass';
  f1.frequency.value = 120;
  ambientOsc1.connect(f1);
  f1.connect(ambientGain);
  ambientOsc1.start();

  ambientOsc2 = audioCtx.createOscillator();
  ambientOsc2.type = 'sine';
  ambientOsc2.frequency.value = ambientTheme.ambientFreq * 1.4975;
  const f2 = audioCtx.createBiquadFilter();
  f2.type = 'lowpass';
  f2.frequency.value = 150;
  ambientOsc2.connect(f2);
  f2.connect(ambientGain);
  ambientOsc2.start();

  lastAmbientFreq = ambientTheme.ambientFreq;
  ambientGain.gain.setTargetAtTime(0.08, audioCtx.currentTime, 1.5);
}

function updateAmbientForBiome(theme) {
  if (!audioCtx || !ambientOsc1 || !ambientOsc2) return;
  if (lastAmbientFreq !== null && Math.abs(lastAmbientFreq - theme.ambientFreq) < 0.25) return;
  ambientOsc1.frequency.setTargetAtTime(theme.ambientFreq, audioCtx.currentTime, 0.4);
  ambientOsc2.frequency.setTargetAtTime(theme.ambientFreq * 1.4975, audioCtx.currentTime, 0.4);
  lastAmbientFreq = theme.ambientFreq;
}

function stopAmbient() {
  if (ambientGain) {
    ambientGain.gain.setTargetAtTime(0, audioCtx.currentTime, 0.3);
  }
}

function playFlipSound() {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sine';
  const base = gravityDir > 0 ? 600 : 800;
  osc.frequency.setValueAtTime(base, audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(base * 1.5, audioCtx.currentTime + 0.08);
  osc.frequency.exponentialRampToValueAtTime(base * 0.8, audioCtx.currentTime + 0.15);
  g.gain.setValueAtTime(0.15, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.15);
  osc.connect(g);
  g.connect(masterGain);
  osc.start();
  osc.stop(audioCtx.currentTime + 0.16);
}

function playScoreSound() {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(880, audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(1100, audioCtx.currentTime + 0.1);
  g.gain.setValueAtTime(0.12, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.2);
  osc.connect(g);
  g.connect(masterGain);
  osc.start();
  osc.stop(audioCtx.currentTime + 0.21);
}

function playDeathSound() {
  if (!audioCtx) return;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sawtooth';
  const filt = audioCtx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(2000, audioCtx.currentTime);
  filt.frequency.exponentialRampToValueAtTime(80, audioCtx.currentTime + 0.6);
  osc.frequency.setValueAtTime(200, audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(50, audioCtx.currentTime + 0.5);
  g.gain.setValueAtTime(0.2, audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.6);
  osc.connect(filt);
  filt.connect(g);
  g.connect(masterGain);
  osc.start();
  osc.stop(audioCtx.currentTime + 0.65);

  // Low thud
  const osc2 = audioCtx.createOscillator();
  const g2 = audioCtx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(80, audioCtx.currentTime);
  osc2.frequency.exponentialRampToValueAtTime(30, audioCtx.currentTime + 0.3);
  g2.gain.setValueAtTime(0.25, audioCtx.currentTime);
  g2.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.35);
  osc2.connect(g2);
  g2.connect(masterGain);
  osc2.start();
  osc2.stop(audioCtx.currentTime + 0.36);
}

function playShieldPickupSound() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(540, now);
  osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(0.18, now + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  osc.connect(g);
  g.connect(masterGain);
  osc.start(now);
  osc.stop(now + 0.25);
}

function playShieldBreakSound() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const noise = audioCtx.createBufferSource();
  const buffer = audioCtx.createBuffer(1, audioCtx.sampleRate * 0.18, audioCtx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < channel.length; i++) {
    channel[i] = (Math.random() * 2 - 1) * (1 - i / channel.length);
  }
  const filter = audioCtx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1200, now);
  const g = audioCtx.createGain();
  g.gain.setValueAtTime(0.2, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  noise.buffer = buffer;
  noise.connect(filter);
  filter.connect(g);
  g.connect(masterGain);
  noise.start(now);
  noise.stop(now + 0.19);
}

function playSlowMoSound() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const lfo = audioCtx.createOscillator();
  const lfoGain = audioCtx.createGain();
  const g = audioCtx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(660, now);
  osc.frequency.exponentialRampToValueAtTime(220, now + 0.35);
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(10, now);
  lfoGain.gain.value = 35;
  lfo.connect(lfoGain);
  lfoGain.connect(osc.frequency);
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(0.14, now + 0.03);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
  osc.connect(g);
  g.connect(masterGain);
  osc.start(now);
  lfo.start(now);
  osc.stop(now + 0.42);
  lfo.stop(now + 0.42);
}

function playMagnetSound() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const freqs = [1000, 1300, 1600, 1900];
  for (let i = 0; i < freqs.length; i++) {
    const osc = audioCtx.createOscillator();
    const g = audioCtx.createGain();
    const start = now + i * 0.05;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freqs[i], start);
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(0.11, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
    osc.connect(g);
    g.connect(masterGain);
    osc.start(start);
    osc.stop(start + 0.15);
  }
}

function playPhaseBurstSound() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const osc = audioCtx.createOscillator();
  const osc2 = audioCtx.createOscillator();
  const g = audioCtx.createGain();
  osc.type = 'sine';
  osc2.type = 'triangle';
  osc.frequency.setValueAtTime(380, now);
  osc.frequency.exponentialRampToValueAtTime(1400, now + 0.32);
  osc2.frequency.setValueAtTime(760, now);
  osc2.frequency.exponentialRampToValueAtTime(2800, now + 0.32);
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(0.13, now + 0.04);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
  osc.connect(g);
  osc2.connect(g);
  g.connect(masterGain);
  osc.start(now); osc2.start(now);
  osc.stop(now + 0.44); osc2.stop(now + 0.44);
}

function playAchievementChime() {
  if (!audioCtx) return;
  const now = audioCtx.currentTime;
  const notes = [880, 1320];
  for (let i = 0; i < notes.length; i++) {
    const start = now + i * 0.07;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(notes[i], start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.05, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.06);
    osc.connect(gain);
    gain.connect(masterGain);
    osc.start(start);
    osc.stop(start + 0.08);
  }
}

// --- Constants ---
const GRAVITY = 1200;
const PLAYER_SIZE = 18;
const GAP_MIN = 140;
const GAP_MAX = 220;
const OBSTACLE_WIDTH = 40;
const BASE_SPEED = 200;
const FLIP_GRACE_MS = 150;
const MAX_PARTICLES = 200;
const POWER_UP_SIZE = 16;
const POWER_UP_SPAWN_CHANCE = 0.25;
const SLOW_MO_DURATION = 5;
const MAGNET_DURATION = 6;
const BIOME_INTERVAL = 500;
const BIOME_BLEND_DISTANCE = 50;
const SPIKE_HITBOX_RADIUS = 20;
const PHASE_BURST_DURATION = 3;
const BIOMES = [
  {
    name: 'Deep Space',
    bgGradient: [
      { stop: 0, color: 'rgb(4, 8, 22)' },
      { stop: 0.52, color: 'rgb(10, 16, 38)' },
      { stop: 1, color: 'rgb(5, 7, 18)' },
    ],
    obstacleColor: 'rgb(0, 255, 204)',
    accent: 'rgb(102, 247, 255)',
    parallaxTint: 'rgb(0, 255, 204)',
    ambientFreq: 55,
  },
  {
    name: 'Lava Corridor',
    bgGradient: [
      { stop: 0, color: 'rgb(34, 6, 10)' },
      { stop: 0.52, color: 'rgb(78, 18, 18)' },
      { stop: 1, color: 'rgb(20, 4, 8)' },
    ],
    obstacleColor: 'rgb(255, 122, 48)',
    accent: 'rgb(255, 88, 72)',
    parallaxTint: 'rgb(255, 140, 54)',
    ambientFreq: 63,
  },
  {
    name: 'Electric Grid',
    bgGradient: [
      { stop: 0, color: 'rgb(22, 8, 44)' },
      { stop: 0.52, color: 'rgb(34, 18, 82)' },
      { stop: 1, color: 'rgb(12, 6, 28)' },
    ],
    obstacleColor: 'rgb(194, 118, 255)',
    accent: 'rgb(104, 247, 255)',
    parallaxTint: 'rgb(184, 132, 255)',
    ambientFreq: 72,
  },
  {
    name: 'Ice Drift',
    bgGradient: [
      { stop: 0, color: 'rgb(8, 22, 34)' },
      { stop: 0.52, color: 'rgb(18, 44, 66)' },
      { stop: 1, color: 'rgb(5, 16, 24)' },
    ],
    obstacleColor: 'rgb(184, 232, 255)',
    accent: 'rgb(236, 250, 255)',
    parallaxTint: 'rgb(160, 224, 255)',
    ambientFreq: 58,
  },
  {
    name: 'Neon City',
    bgGradient: [
      { stop: 0, color: 'rgb(30, 8, 38)' },
      { stop: 0.52, color: 'rgb(64, 14, 70)' },
      { stop: 1, color: 'rgb(12, 6, 20)' },
    ],
    obstacleColor: 'rgb(255, 82, 214)',
    accent: 'rgb(102, 247, 255)',
    parallaxTint: 'rgb(255, 96, 205)',
    ambientFreq: 78,
  },
];

const BIOME_OBSTACLE_CONFIG = [
  { spikeChance: 0.05 },   // 0: Deep Space — sparse, wells signature
  { spikeChance: 0.28 },   // 1: Lava — dense bursts, spikes common
  { spikeChance: 0.10 },   // 2: Electric Grid — gap-wall heavy
  { spikeChance: 0.18 },   // 3: Ice Drift — laser dominant
  { spikeChance: 0.32 },   // 4: Neon City — chaos
];

function getBiomeObstacleInterval() {
  const base = Math.max(0.8, 2.2 - Math.log2(1 + speed * 0.005));
  switch (currentBiomeIndex) {
    case 0: return base * 1.45;  // Deep Space: sparse
    case 1: return base * 0.72;  // Lava: dense bursts
    case 2: return base * 0.88;  // Electric Grid: slightly dense
    case 3: return base * 1.05;  // Ice Drift: normal, lasers dominate
    case 4: return base * 0.62;  // Neon City: chaos
    default: return base;
  }
}

function getBiomeLaserInterval() {
  switch (currentBiomeIndex) {
    case 0: return 9 + rng() * 4;     // Deep Space: very rare
    case 1: return 5 + rng() * 2.5;   // Lava: occasional
    case 2: return 3 + rng() * 2;     // Electric Grid: normal
    case 3: return 1.5 + rng() * 0.8; // Ice Drift: frequent
    case 4: return 1.1 + rng() * 0.7; // Neon City: very frequent
    default: return 3 + rng() * 2;
  }
}

function getBiomeWellInterval() {
  switch (currentBiomeIndex) {
    case 0: return 2 + rng() * 1.5;  // Deep Space: frequent (signature)
    case 1: return 9 + rng() * 4;    // Lava: very rare
    case 2: return 7 + rng() * 3;    // Electric Grid: rare
    case 3: return 10 + rng() * 4;   // Ice Drift: very rare
    case 4: return 3 + rng() * 2;    // Neon City: occasional
    default: return 4 + rng() * 3;
  }
}

const ACHIEVEMENTS = [
  {
    id: 'FIRST_FLIGHT',
    name: 'First Flight',
    desc: 'Survive 30 seconds in one run.',
  },
  {
    id: 'SPEED_DEMON',
    name: 'Speed Demon',
    desc: 'Hit 3.0\u00d7 speed in a single run.',
  },
  {
    id: 'ORB_HOARDER',
    name: 'Orb Hoarder',
    desc: 'Collect 50 score orbs.',
    counter: 'orbs',
  },
  {
    id: 'UNTOUCHABLE',
    name: 'Untouchable',
    desc: 'Reach score 1000 with no absorbs.',
  },
  {
    id: 'WELL_RUNNER',
    name: 'Well Runner',
    desc: 'Pass through 10 gravity wells.',
    counter: 'wells',
  },
  {
    id: 'SHIELD_BREAKER',
    name: 'Shield Breaker',
    desc: 'Absorb 5 collisions with a shield.',
    counter: 'shieldhits',
  },
  {
    id: 'CENTURION',
    name: 'Centurion',
    desc: 'Reach 500 score under 20 flips.',
  },
  {
    id: 'BIOME_TRAVELER',
    name: 'Biome Traveler',
    desc: 'See all 5 biomes in one run.',
  },
];

const ACHIEVEMENT_BY_ID = new Map(ACHIEVEMENTS.map((ach) => [ach.id, ach]));
const ACHIEVEMENT_KEY_PREFIX = 'gd-ach-';
const ACHIEVEMENT_COUNTER_PREFIX = 'gd-ach-counter-';

function readStorageNumber(key) {
  try {
    const raw = localStorage.getItem(key);
    const num = raw === null ? 0 : Number(raw);
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

function writeStorageNumber(key, value) {
  try {
    localStorage.setItem(key, String(Math.max(0, Math.floor(value))));
  } catch {}
}

function isAchievementUnlocked(id) {
  try {
    return localStorage.getItem(ACHIEVEMENT_KEY_PREFIX + id) === '1';
  } catch {
    return false;
  }
}

function unlockAchievement(id) {
  if (isAchievementUnlocked(id)) return false;
  try {
    localStorage.setItem(ACHIEVEMENT_KEY_PREFIX + id, '1');
  } catch {
    return false;
  }
  const def = ACHIEVEMENT_BY_ID.get(id);
  if (def) {
    achievementToastQueue.push({ id, name: def.name, phase: 'enter', timer: 0 });
  }
  return true;
}

function incrementAchievementCounter(name, amount = 1) {
  const key = ACHIEVEMENT_COUNTER_PREFIX + name;
  const next = readStorageNumber(key) + amount;
  writeStorageNumber(key, next);
  return next;
}

function getAchievementCounter(name) {
  return readStorageNumber(ACHIEVEMENT_COUNTER_PREFIX + name);
}

function pointInRect(x, y, rect) {
  return !!rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

function easeOutCubic(t) {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

function easeInCubic(t) {
  const x = clamp01(t);
  return x * x * x;
}

function drawNeonButton(x, y, w, h, label, active) {
  ctx.save();
  ctx.shadowColor = active ? '#00ffcc' : 'rgba(0,255,204,0.18)';
  ctx.shadowBlur = active ? 14 : 4;
  ctx.fillStyle = active ? 'rgba(0, 255, 204, 0.12)' : 'rgba(8, 12, 26, 0.82)';
  ctx.strokeStyle = active ? '#00ffcc' : 'rgba(0,255,204,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = active ? '#00ffcc' : 'rgba(180,210,230,0.9)';
  ctx.font = 'bold 14px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 5);
  ctx.restore();
}

function drawAchievementIcon(ach, x, y, size, unlocked) {
  const color = unlocked ? '#0ff' : 'rgba(0,255,204,0.55)';
  ctx.save();
  ctx.translate(x, y);
  ctx.strokeStyle = color;
  ctx.fillStyle = color;
  ctx.lineWidth = 2;
  ctx.shadowColor = unlocked ? '#00ffcc' : 'transparent';
  ctx.shadowBlur = unlocked ? 10 : 0;

  if (ach.id === 'FIRST_FLIGHT') {
    ctx.beginPath();
    ctx.arc(size * 0.5, size * 0.5, 15, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(size * 0.5, size * 0.5);
    ctx.lineTo(size * 0.5, size * 0.22);
    ctx.moveTo(size * 0.5, size * 0.5);
    ctx.lineTo(size * 0.68, size * 0.58);
    ctx.stroke();
  } else if (ach.id === 'SPEED_DEMON') {
    ctx.beginPath();
    ctx.moveTo(19, 5);
    ctx.lineTo(30, 5);
    ctx.lineTo(18, 22);
    ctx.lineTo(28, 22);
    ctx.lineTo(10, 43);
    ctx.lineTo(15, 27);
    ctx.lineTo(6, 27);
    ctx.closePath();
    ctx.fill();
  } else if (ach.id === 'ORB_HOARDER') {
    for (const [ox, oy, r] of [[14, 15, 5], [30, 16, 6], [22, 31, 5]]) {
      ctx.beginPath();
      ctx.arc(ox, oy, r, 0, Math.PI * 2);
      ctx.stroke();
    }
  } else if (ach.id === 'UNTOUCHABLE') {
    ctx.beginPath();
    ctx.arc(24, 24, 13, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(24, 24, 7, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(24, 9);
    ctx.lineTo(24, 3);
    ctx.stroke();
  } else if (ach.id === 'WELL_RUNNER') {
    ctx.beginPath();
    ctx.arc(24, 24, 15, Math.PI * 0.2, Math.PI * 1.7);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(24, 24, 8, Math.PI * 0.5, Math.PI * 2.2);
    ctx.stroke();
  } else if (ach.id === 'SHIELD_BREAKER') {
    ctx.beginPath();
    ctx.moveTo(24, 6);
    ctx.lineTo(38, 12);
    ctx.lineTo(35, 29);
    ctx.lineTo(24, 42);
    ctx.lineTo(13, 29);
    ctx.lineTo(10, 12);
    ctx.closePath();
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(20, 14);
    ctx.lineTo(28, 24);
    ctx.lineTo(22, 24);
    ctx.lineTo(28, 35);
    ctx.stroke();
  } else if (ach.id === 'CENTURION') {
    ctx.font = 'bold 18px monospace';
    ctx.textAlign = 'center';
    ctx.fillText('100', 24, 29);
  } else if (ach.id === 'BIOME_TRAVELER') {
    for (const r of [16, 11, 6]) {
      ctx.beginPath();
      ctx.moveTo(24, 8 + (16 - r));
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 3 * i + Math.PI / 6;
        ctx.lineTo(24 + Math.cos(a) * r, 24 + Math.sin(a) * r);
      }
      ctx.closePath();
      ctx.stroke();
    }
  }

  ctx.restore();
}

function drawAchievementToast() {
  if (!activeAchievementToast) return;
  const t = activeAchievementToast;
  const panelW = Math.min(360, canvas.width - 24);
  const panelH = 64;
  const x = (canvas.width - panelW) / 2;
  const targetY = canvas.height - panelH - 20;
  let y = targetY;
  let alpha = 1;

  if (t.phase === 'enter') {
    const p = easeOutCubic(t.timer / 0.25);
    y = targetY + (1 - p) * 78;
    alpha = p;
  } else if (t.phase === 'hold') {
    y = targetY;
  } else if (t.phase === 'exit') {
    const p = easeInCubic(t.timer / 0.4);
    y = targetY + p * 12;
    alpha = 1 - p;
  }

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.shadowColor = '#00ffcc';
  ctx.shadowBlur = 10;
  ctx.fillStyle = 'rgba(0,0,0,0.85)';
  ctx.strokeStyle = '#00ffcc';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, panelW, panelH, 8);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = 'rgba(210,255,255,0.72)';
  ctx.font = '11px system-ui, -apple-system, sans-serif';
  ctx.textAlign = 'center';
  ctx.fillText('ACHIEVEMENT UNLOCKED', x + panelW / 2, y + 23);
  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 18px system-ui, -apple-system, sans-serif';
  ctx.fillText(t.name, x + panelW / 2, y + 46);
  ctx.restore();
}

function drawAchievementGallery() {
  const pad = 22;
  const panelW = Math.min(canvas.width - 24, 720);
  const panelH = Math.min(canvas.height - 28, 520);
  const x = (canvas.width - panelW) / 2;
  const y = (canvas.height - panelH) / 2;
  const closeW = 34;
  const closeRect = { x: x + panelW - closeW - 14, y: y + 12, w: closeW, h: closeW };
  const compact = panelH < 420;
  const gapX = compact ? 10 : 14;
  const gapY = compact ? 8 : 12;
  const gridTop = y + 74;
  const gridLeft = x + pad;
  const gridW = panelW - pad * 2;
  const gridH = panelH - (gridTop - y) - 22;
  const tileW = (gridW - gapX) / 2;
  const tileH = Math.max(48, Math.floor((gridH - gapY * 3) / 4));
  const iconSize = 48;
  const nameFont = compact ? 12 : 14;
  const descFont = compact ? 10 : 12;

  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.56)';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.shadowColor = '#00ffcc';
  ctx.shadowBlur = 18;
  ctx.fillStyle = 'rgba(5, 8, 18, 0.96)';
  ctx.strokeStyle = 'rgba(0,255,204,0.45)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.roundRect(x, y, panelW, panelH, 10);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;

  ctx.fillStyle = '#00ffcc';
  ctx.font = 'bold 22px system-ui';
  ctx.textAlign = 'left';
  ctx.fillText('ACHIEVEMENTS', x + pad, y + 32);
  ctx.fillStyle = 'rgba(170,200,220,0.75)';
  ctx.font = '12px system-ui';
  ctx.fillText(`${ACHIEVEMENTS.filter((ach) => isAchievementUnlocked(ach.id)).length}/${ACHIEVEMENTS.length} unlocked`, x + pad, y + 51);

  ctx.fillStyle = 'rgba(0,255,204,0.12)';
  ctx.strokeStyle = 'rgba(0,255,204,0.55)';
  ctx.lineWidth = 1.2;
  ctx.beginPath();
  ctx.roundRect(closeRect.x, closeRect.y, closeRect.w, closeRect.h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#00ffcc';
  ctx.font = 'bold 18px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText('X', closeRect.x + closeRect.w / 2, closeRect.y + 23);
  galleryCloseRect = closeRect;

  achievementTileRects = [];

  for (let i = 0; i < ACHIEVEMENTS.length; i++) {
    const ach = ACHIEVEMENTS[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const tx = gridLeft + col * (tileW + gapX);
    const ty = gridTop + row * (tileH + gapY);
    const unlocked = isAchievementUnlocked(ach.id);
    achievementTileRects.push({ x: tx, y: ty, w: tileW, h: tileH, id: ach.id });

    ctx.save();
    ctx.globalAlpha = unlocked ? 1 : 0.35;
    ctx.shadowColor = unlocked ? '#00ffcc' : 'transparent';
    ctx.shadowBlur = unlocked ? 8 : 0;
    ctx.fillStyle = 'rgba(8, 12, 26, 0.9)';
    ctx.strokeStyle = unlocked ? 'rgba(0,255,204,0.6)' : 'rgba(90,120,140,0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.roundRect(tx, ty, tileW, tileH, 8);
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;

    const iconY = ty + Math.max(3, Math.floor((tileH - iconSize) / 2));
    drawAchievementIcon(ach, tx + 8, iconY, iconSize, unlocked);

    ctx.fillStyle = '#ffffff';
    ctx.font = `bold ${nameFont}px system-ui`;
    ctx.textAlign = 'left';
    ctx.fillText(ach.name, tx + iconSize + 18, ty + 22);
    ctx.fillStyle = 'rgba(180,210,230,0.75)';
    ctx.font = `${descFont}px system-ui`;
    ctx.fillText(ach.desc, tx + iconSize + 18, ty + 41);
    ctx.restore();
  }

  ctx.fillStyle = 'rgba(150,170,190,0.75)';
  ctx.font = '12px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText('ESC or X to close', x + panelW / 2, y + panelH - 14);

  // Focus ring on the keyboard/gamepad-selected tile
  if (!harnessMode && gallerySelectedIndex >= 0 && gallerySelectedIndex < achievementTileRects.length) {
    const tr = achievementTileRects[gallerySelectedIndex];
    ctx.globalAlpha = 1;
    drawFocusRing(tr.x, tr.y, tr.w, tr.h);
  }

  ctx.restore();
}

function advanceAchievementToast(dt) {
  if (!activeAchievementToast && achievementToastQueue.length > 0) {
    activeAchievementToast = achievementToastQueue.shift();
    activeAchievementToast.timer = 0;
    activeAchievementToast.phase = 'enter';
    playAchievementChime();
  }
  if (!activeAchievementToast) return;
  activeAchievementToast.timer += dt;
  if (activeAchievementToast.phase === 'enter' && activeAchievementToast.timer >= 0.25) {
    activeAchievementToast.phase = 'hold';
    activeAchievementToast.timer = 0;
  } else if (activeAchievementToast.phase === 'hold' && activeAchievementToast.timer >= 2.5) {
    activeAchievementToast.phase = 'exit';
    activeAchievementToast.timer = 0;
  } else if (activeAchievementToast.phase === 'exit' && activeAchievementToast.timer >= 0.4) {
    activeAchievementToast = null;
  }
}

function clamp01(value) {
  return Math.max(0, Math.min(1, value));
}

function parseRgbColor(color) {
  if (typeof color !== 'string') return [0, 0, 0];
  const hex = color.trim();
  if (hex.startsWith('#')) {
    const normalized = hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex;
    const num = Number.parseInt(normalized.slice(1), 16);
    if (Number.isNaN(num)) return [0, 0, 0];
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }
  const match = hex.match(/rgba?\(\s*(\d+)[^\d]+(\d+)[^\d]+(\d+)/i);
  if (!match) return [0, 0, 0];
  return [
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10),
    Number.parseInt(match[3], 10),
  ];
}

function rgbStringToRgba(rgb, alpha) {
  const [r, g, b] = parseRgbColor(rgb);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

function lerpColor(rgbA, rgbB, t) {
  const a = parseRgbColor(rgbA);
  const b = parseRgbColor(rgbB);
  const mix = clamp01(t);
  const r = Math.round(a[0] + (b[0] - a[0]) * mix);
  const g = Math.round(a[1] + (b[1] - a[1]) * mix);
  const bl = Math.round(a[2] + (b[2] - a[2]) * mix);
  return `rgb(${r}, ${g}, ${bl})`;
}

function mixBiomeConfigs(left, right, t) {
  const mix = clamp01(t);
  return {
    name: `${left.name} to ${right.name}`,
    bgGradient: left.bgGradient.map((stop, i) => ({
      stop: stop.stop,
      color: lerpColor(stop.color, right.bgGradient[i].color, mix),
    })),
    obstacleColor: lerpColor(left.obstacleColor, right.obstacleColor, mix),
    accent: lerpColor(left.accent, right.accent, mix),
    parallaxTint: lerpColor(left.parallaxTint, right.parallaxTint, mix),
    ambientFreq: left.ambientFreq + (right.ambientFreq - left.ambientFreq) * mix,
  };
}

// --- Star Field ---
let stars = [];
function initStars() {
  stars = [];
  for (let i = 0; i < 80; i++) {
    stars.push({
      x: Math.random() * canvas.width,
      y: Math.random() * canvas.height,
      size: 0.5 + Math.random() * 1.5,
      speed: 0.2 + Math.random() * 0.6,
      brightness: 0.3 + Math.random() * 0.7,
      twinkleSpeed: 1 + Math.random() * 3,
      twinkleOffset: Math.random() * Math.PI * 2,
    });
  }
}
initStars();

// Parallax layers
const bgLayers = [
  { speed: 0.1, shapes: [] },
  { speed: 0.25, shapes: [] },
  { speed: 0.5, shapes: [] },
];
function initBgLayers() {
  for (const layer of bgLayers) {
    layer.shapes = [];
    const count = 4 + Math.floor(Math.random() * 3);
    for (let i = 0; i < count; i++) {
      layer.shapes.push({
        x: Math.random() * canvas.width * 1.5,
        y: 50 + Math.random() * (canvas.height - 100),
        w: 60 + Math.random() * 200,
        h: 2 + Math.random() * 4,
        alpha: 0.02 + Math.random() * 0.04,
      });
    }
  }
}
initBgLayers();

// --- State ---
let state = 'loading';
let score = 0;
let displayScore = 0;
let highScore = parseInt(localStorage.getItem('gravityDashHigh') || '0');
let showNewHighBanner = false; // only true when a prior high existed and this run beat it
let distance = 0;
let scoreExtra = 0;
let speed = BASE_SPEED;
let paused = false;
let playerX = 0;
let playerY = 0;
let playerVY = 0;
let gravityDir = 1;
let isFlipping = false;
let flipTimer = 0;
let rotation = 0;
let graceTimer = 0;

let obstacles = [];
let powerUps = [];
let particles = [];
let trail = [];
let scorePopups = [];
let screenShake = 0;
let runElapsed = 0;
let flipCount = 0;
let runHadAbsorb = false;
let seenBiomes = new Set();
let achievementToastQueue = [];
let activeAchievementToast = null;
let titleButtonRects = { play: null, achievements: null, daily: null };
let achievementTileRects = [];
let galleryCloseRect = null;
// --- Menu keyboard/gamepad navigation state ---
// Indices: 0=PLAY 1=DAILY 2=ACHIEVEMENTS on title screen
let menuSelectedIndex = 0;
let gallerySelectedIndex = 0;
let menuNavSuppressFrames = 0;
const _navKeyDown = new Set();
const _menuNavCur  = { up: false, down: false, left: false, right: false, confirm: false, cancel: false };
const _menuNavPrev = { up: false, down: false, left: false, right: false, confirm: false, cancel: false };
// --- Polish-pass state ---
let distanceMarkers = [];
let nextMarkerDist = 100;
let currentBiomeIndex = 0;
let nextBiomeIndex = 1;
let biomeBlend = 1;
let biomeBand = -1;
let dyingTimer = 0;
let dyingZoom = 1;
let deathPosX = 0, deathPosY = 0;
let touchHintActive = false;
let touchHintTimer = 0;
let touchStartX = 0;
let touchStartY = 0;
let flashAlpha = 0;
let flashColor = '#00ffcc';
let obstacleTimer = 0;
let shieldActive = false;
let slowMoTimer = 0;
let magnetActive = false;
let magnetTimer = 0;
let laserGates = [];
let laserTimer = 0;
let gravityWells = [];
let wellTimer = 0;
let scoreOrbs = [];
let orbTimer = 0;
let spikes = [];
let phaseBurstTimer = 0;

// Countdown
let countdownValue = 0;
let countdownTimer = 0;
let countdownActive = false;

// Touch feedback
let touchRipples = [];

// Loading
let loadProgress = 0;
let loadComplete = false;

function updateBiomeTheme() {
  const biomeCount = BIOMES.length;
  const band = Math.max(0, Math.floor(distance / BIOME_INTERVAL));
  const bandOffset = distance - band * BIOME_INTERVAL;

  if (band !== biomeBand) {
    biomeBand = band;
  }

  if (band === 0) {
    currentBiomeIndex = 0;
    nextBiomeIndex = 1 % biomeCount;
    biomeBlend = 1;
    return BIOMES[currentBiomeIndex];
  }

  const incoming = band % biomeCount;
  const outgoing = (incoming - 1 + biomeCount) % biomeCount;
  if (bandOffset < BIOME_BLEND_DISTANCE) {
    currentBiomeIndex = outgoing;
    nextBiomeIndex = incoming;
    biomeBlend = bandOffset / BIOME_BLEND_DISTANCE;
  } else {
    currentBiomeIndex = incoming;
    nextBiomeIndex = (incoming + 1) % biomeCount;
    biomeBlend = 1;
  }

  if (biomeBlend >= 1) {
    return BIOMES[currentBiomeIndex];
  }
  return mixBiomeConfigs(BIOMES[currentBiomeIndex], BIOMES[nextBiomeIndex], biomeBlend);
}

const __debugModule = (() => {
  const params = new URLSearchParams(window.location.search);
  const targetScreen = params.get('_screen');
  const mockRaw = params.get('_mockData');
  const mockData = mockRaw ? JSON.parse(mockRaw) : {};

  // Merge individual _key=value params into mockData
  for (const [key, value] of params) {
    if (key === '_screen' || key === '_mockData' || key === '_mock') continue;
    if (key.startsWith('_')) {
      const cleanKey = key.slice(1);
      mockData[cleanKey] = isNaN(Number(value)) ? value : Number(value);
    }
  }

  const screens = {};

  const debug = {
    isDebugMode: !!targetScreen,

    register(name, handler) {
      screens[name] = handler;
    },

    // Call after all screens are registered. Returns true if a screen was activated.
    init() {
      if (!targetScreen) return false;
      const handler = screens[targetScreen];
      if (handler) {
        try { handler(mockData); } catch (e) { console.error('[GameDebug] Screen handler error:', e); }
        return true;
      }
      console.warn('[GameDebug] Unknown screen: "' + targetScreen + '". Available: ' + Object.keys(screens).join(', '));
      return false;
    },

    // For programmatic use by tools
    screens: () => Object.keys(screens),
    go(name, data) {
      const handler = screens[name];
      if (handler) { handler(data || {}); return true; }
      return false;
    }
  };

  window.__gameDebug = debug;
  return debug;
})();

// --- Score Popups ---
function addScorePopup(x, y, text, color) {
  scorePopups.push({
    x, y,
    text,
    color,
    life: 1,
    vy: -2,
    scale: 1.5,
  });
}

// --- Init/Load ---
function simulateLoad() {
  loadProgress += 0.02 + Math.random() * 0.03;
  if (loadProgress >= 1) {
    loadProgress = 1;
    loadComplete = true;
    state = 'title';
    menuSelectedIndex = 0;
    menuNavSuppressFrames = 2;
    cleanOldDailyScores();
    fetchLeaderboard();
  }
}

function startGame() {
  resetGameState();
  initAudio();
  startAmbient();

  countdownActive = true;
  countdownValue = 3;
  countdownTimer = 1;
  state = 'countdown';
  pauseBtn.style.display = 'block';
  adOfferBtn.style.display = 'none';
  if (!localStorage.getItem('gd-played')) {
    localStorage.setItem('gd-played', '1');
    touchHintActive = true; // timer fires when playing begins
  }
}

function resetGameState() {
  score = 0;
  showNewHighBanner = false;
  displayScore = 0;
  distance = 0;
  scoreExtra = 0;
  speed = BASE_SPEED;
  playerX = canvas.width * 0.25;
  playerY = canvas.height / 2;
  playerVY = 0;
  gravityDir = 1;
  isFlipping = false;
  flipTimer = 0;
  rotation = 0;
  graceTimer = 0;
  obstacles = [];
  powerUps = [];
  particles = [];
  trail = [];
  scorePopups = [];
  screenShake = 0;
  flashAlpha = 0;
  flashColor = '#00ffcc';
  obstacleTimer = 0;
  shieldActive = false;
  slowMoTimer = 0;
  magnetActive = false;
  magnetTimer = 0;
  laserGates = [];
  laserTimer = 3;
  gravityWells = [];
  wellTimer = 4;
  scoreOrbs = [];
  orbTimer = 2;
  spikes = [];
  phaseBurstTimer = 0;
  distanceMarkers = [];
  nextMarkerDist = 100;
  currentBiomeIndex = 0;
  nextBiomeIndex = 1;
  biomeBlend = 1;
  biomeBand = -1;
  dyingTimer = 0;
  dyingZoom = 1;
  touchHintActive = false;
  touchHintTimer = 0;
  paused = false;
  lastAmbientFreq = null;
  runElapsed = 0;
  flipCount = 0;
  runHadAbsorb = false;
  seenBiomes = new Set();
  achievementToastQueue = [];
  activeAchievementToast = null;
  // Re-seed RNG at the top of every daily run so replays start from the same seed
  if (dailyMode && dailySeed) {
    _seededRng = makeMulberry32(dailySeed);
  }
}

function beginRunState() {
  runElapsed = 0;
  flipCount = 0;
  runHadAbsorb = false;
  seenBiomes = new Set([BIOMES[0].name]);
}

function trackBiomeSeen() {
  const currentBiome = BIOMES[currentBiomeIndex];
  if (currentBiome) seenBiomes.add(currentBiome.name);
  const nextBiome = BIOMES[nextBiomeIndex];
  if (biomeBlend < 1 && nextBiome) seenBiomes.add(nextBiome.name);
}

function checkAchievementProgress() {
  if (runElapsed >= 30) unlockAchievement('FIRST_FLIGHT');
  if (speed / BASE_SPEED >= 3) unlockAchievement('SPEED_DEMON');
  if (score >= 500 && flipCount < 20) unlockAchievement('CENTURION');
  if (score >= 1000 && !runHadAbsorb) unlockAchievement('UNTOUCHABLE');
  if (seenBiomes.size >= 5) unlockAchievement('BIOME_TRAVELER');
  if (getAchievementCounter('orbs') >= 50) unlockAchievement('ORB_HOARDER');
  if (getAchievementCounter('wells') >= 10) unlockAchievement('WELL_RUNNER');
  if (getAchievementCounter('shieldhits') >= 5) unlockAchievement('SHIELD_BREAKER');
}

function flipGravity() {
  if (state !== 'playing' || paused) return;
  flipCount++;
  gravityDir *= -1;
  isFlipping = true;
  flipTimer = 0.3;
  graceTimer = FLIP_GRACE_MS / 1000;
  playerVY = gravityDir * -300;

  playFlipSound();
  if (navigator.vibrate) navigator.vibrate(20);
  if (touchHintActive) touchHintActive = false;

  // Flip particles
  const count = Math.min(12, MAX_PARTICLES - particles.length);
  for (let i = 0; i < count; i++) {
    particles.push({
      x: playerX, y: playerY,
      vx: (Math.random() - 0.5) * 5,
      vy: -gravityDir * (2 + Math.random() * 5),
      life: 1, decay: 0.025 + Math.random() * 0.015,
      size: 2 + Math.random() * 3,
      color: gravityDir > 0 ? '#00ffcc' : '#ff44ff',
      type: 'spark',
    });
  }
}

function spawnObstacle() {
  const spikeChance = BIOME_OBSTACLE_CONFIG[currentBiomeIndex]?.spikeChance ?? 0;
  if (rng() < spikeChance) {
    spawnSpike();
    return;
  }
  const gapSize = GAP_MIN + rng() * (GAP_MAX - GAP_MIN);
  // Progressive difficulty: gap narrows with log curve, not linear
  const difficultyFactor = Math.log2(1 + (speed - BASE_SPEED) * 0.01);
  const adjustedGap = Math.max(95, gapSize - difficultyFactor * 20);
  const gapY = 80 + rng() * (canvas.height - 160 - adjustedGap);

  const obstacle = {
    x: canvas.width + OBSTACLE_WIDTH,
    gapY,
    gapH: adjustedGap,
    scored: false,
    color: `hsl(${(distance * 0.5) % 360}, 60%, 50%)`,
    glow: `hsl(${(distance * 0.5) % 360}, 70%, 60%)`,
  };
  obstacles.push(obstacle);
  spawnPowerUp(obstacle);
}

function spawnPowerUp(obstacle) {
  if (rng() >= POWER_UP_SPAWN_CHANCE) {
    return;
  }
  const pw = rng();
  const type = pw < 0.31 ? 'shield' : pw < 0.58 ? 'slow' : pw < 0.85 ? 'magnet' : 'phase_burst';
  const margin = 26;
  const availableHeight = Math.max(0, obstacle.gapH - margin * 2);
  const y = availableHeight > 0
    ? obstacle.gapY + margin + rng() * availableHeight
    : obstacle.gapY + obstacle.gapH * 0.5;
  powerUps.push({
    type,
    x: obstacle.x + OBSTACLE_WIDTH * 0.5,
    y,
    size: POWER_UP_SIZE,
    rotation: rng() * Math.PI * 2,
    spin: (rng() > 0.5 ? 1 : -1) * (1.4 + rng() * 1.6),
    bobOffset: rng() * Math.PI * 2,
  });
}

function getSpeedMultiplier() {
  if (slowMoTimer > 0) {
    return 0.6;
  }
  return 1;
}

function spawnShieldBreakParticles(x, y, color) {
  const burstCount = Math.min(18, MAX_PARTICLES - particles.length);
  for (let i = 0; i < burstCount; i++) {
    const angle = (i / burstCount) * Math.PI * 2 + Math.random() * 0.4;
    const velocity = 2 + Math.random() * 5;
    particles.push({
      x,
      y,
      vx: Math.cos(angle) * velocity,
      vy: Math.sin(angle) * velocity,
      life: 1,
      decay: 0.025 + Math.random() * 0.015,
      size: 2 + Math.random() * 3,
      color,
      type: 'burst',
    });
  }
}

function absorbHit(normalY) {
  shieldActive = false;
  runHadAbsorb = true;
  incrementAchievementCounter('shieldhits');
  graceTimer = 0.45;
  gravityDir = normalY < 0 ? -1 : 1;
  playerVY = normalY * 320;
  isFlipping = true;
  flipTimer = 0.18;
  flashColor = '#66f7ff';
  flashAlpha = 0.22;
  screenShake = Math.max(screenShake, 0.55);
  playShieldBreakSound();
  spawnShieldBreakParticles(playerX, playerY, '#66f7ff');
  addScorePopup(playerX, playerY - 24, 'SHIELD BREAK', '#66f7ff');
}

function handlePlayerHit(normalY) {
  if (phaseBurstTimer > 0) return false;
  if (shieldActive) {
    absorbHit(normalY);
    return false;
  }
  gameOver();
  return true;
}

function collectPowerUp(powerUp) {
  if (powerUp.type === 'shield') {
    shieldActive = true;
    flashColor = '#66f7ff';
    playShieldPickupSound();
    addScorePopup(powerUp.x, powerUp.y - 18, 'SHIELD', '#66f7ff');
  } else if (powerUp.type === 'slow') {
    slowMoTimer = SLOW_MO_DURATION;
    flashColor = '#cc88ff';
    playSlowMoSound();
    addScorePopup(powerUp.x, powerUp.y - 18, 'SLOW-MO!', '#cc88ff');
  } else if (powerUp.type === 'magnet') {
    magnetActive = true;
    magnetTimer = MAGNET_DURATION;
    flashColor = '#ffee00';
    playMagnetSound();
    addScorePopup(powerUp.x, powerUp.y - 18, 'MAGNET!', '#ffee00');
  } else if (powerUp.type === 'phase_burst') {
    phaseBurstTimer = PHASE_BURST_DURATION;
    flashColor = '#00ccff';
    playPhaseBurstSound();
    addScorePopup(powerUp.x, powerUp.y - 18, 'PHASE!', '#00ccff');
  }

  checkAchievementProgress();
  flashAlpha = 0.22;
  const burstColor = powerUp.type === 'shield' ? '#66f7ff' : powerUp.type === 'slow' ? '#cc88ff' : powerUp.type === 'phase_burst' ? '#00ccff' : '#ffee00';
  const sparkCount = Math.min(10, MAX_PARTICLES - particles.length);
  for (let i = 0; i < sparkCount; i++) {
    particles.push({
      x: powerUp.x,
      y: powerUp.y,
      vx: (Math.random() - 0.5) * 5,
      vy: (Math.random() - 0.5) * 5,
      life: 1,
      decay: 0.03,
      size: 2 + Math.random() * 2,
      color: burstColor,
      type: 'spark',
    });
  }
}

function drawPowerUp(powerUp) {
  const bob = Math.sin(gameTime * 4 + powerUp.bobOffset) * 4;
  const y = powerUp.y + bob;
  ctx.save();
  ctx.translate(powerUp.x, y);
  ctx.rotate(powerUp.rotation);

  if (powerUp.type === 'shield') {
    ctx.strokeStyle = '#66f7ff';
    ctx.lineWidth = 3;
    ctx.shadowColor = '#66f7ff';
    ctx.shadowBlur = 14;
    ctx.beginPath();
    ctx.arc(0, 0, powerUp.size, 0, Math.PI * 2);
    ctx.stroke();
    ctx.globalAlpha = 0.45;
    ctx.beginPath();
    ctx.arc(0, 0, powerUp.size * 0.55, 0, Math.PI * 2);
    ctx.stroke();
  } else if (powerUp.type === 'slow') {
    // Purple hourglass
    ctx.fillStyle = '#cc88ff';
    ctx.shadowColor = '#cc88ff';
    ctx.shadowBlur = 16;
    const s = powerUp.size;
    ctx.beginPath();
    ctx.moveTo(-s * 0.85, -s);
    ctx.lineTo(s * 0.85, -s);
    ctx.lineTo(s * 0.2, 0);
    ctx.lineTo(s * 0.85, s);
    ctx.lineTo(-s * 0.85, s);
    ctx.lineTo(-s * 0.2, 0);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = 'rgba(10, 10, 26, 0.45)';
    ctx.beginPath();
    ctx.arc(0, 0, s * 0.22, 0, Math.PI * 2);
    ctx.fill();
  } else if (powerUp.type === 'phase_burst') {
    // Cyan diamond with inner wave
    ctx.shadowColor = '#00ccff';
    ctx.shadowBlur = 18;
    ctx.strokeStyle = '#00ccff';
    ctx.fillStyle = 'rgba(0, 200, 255, 0.18)';
    ctx.lineWidth = 2.5;
    const s = powerUp.size * 1.1;
    ctx.beginPath();
    ctx.moveTo(0, -s); ctx.lineTo(s * 0.7, 0); ctx.lineTo(0, s); ctx.lineTo(-s * 0.7, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.globalAlpha = 0.55;
    ctx.strokeStyle = '#00eeff';
    ctx.lineWidth = 1;
    for (let wi = -1; wi <= 1; wi++) {
      const wy = wi * s * 0.3;
      ctx.beginPath();
      ctx.moveTo(-s * 0.45, wy);
      ctx.quadraticCurveTo(0, wy + Math.sin(gameTime * 7 + wi) * 4, s * 0.45, wy);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
  } else {
    // Yellow magnet
    ctx.shadowColor = '#ffee00';
    ctx.shadowBlur = 16;
    ctx.strokeStyle = '#ffee00';
    ctx.lineWidth = 3.5;
    ctx.lineCap = 'round';
    const s2 = powerUp.size * 0.65;
    ctx.beginPath();
    ctx.arc(0, s2 * 0.4, s2, Math.PI, 0);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(-s2, s2 * 0.4);
    ctx.lineTo(-s2, -s2 * 0.9);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(s2, s2 * 0.4);
    ctx.lineTo(s2, -s2 * 0.9);
    ctx.stroke();
    ctx.fillStyle = '#ff4444';
    ctx.fillRect(-s2 - 4, -s2 * 1.3, 6, 8);
    ctx.fillStyle = '#4444ff';
    ctx.fillRect(s2 - 2, -s2 * 1.3, 6, 8);
  }

  ctx.restore();
}

function spawnLaser() {
  const gapSize = GAP_MIN + rng() * (GAP_MAX - GAP_MIN);
  const difficultyFactor = Math.log2(1 + (speed - BASE_SPEED) * 0.01);
  const adjustedGap = Math.max(110, gapSize - difficultyFactor * 15);
  const gapY = 80 + rng() * (canvas.height - 160 - adjustedGap);
  laserGates.push({
    x: canvas.width + OBSTACLE_WIDTH,
    gapY,
    gapH: adjustedGap,
    beamY: gapY + adjustedGap / 2,
    beamH: 8,
    phase: rng() < 0.5 ? 'on' : 'off',
    phaseTimer: 0.4 + rng() * 0.8,
    scored: false,
  });
}

function spawnWell() {
  gravityWells.push({
    x: canvas.width + 80,
    y: 150 + rng() * (canvas.height - 300),
    radius: 70,
    pullStrength: 200,
    particleTimer: 0,
    counted: false,
  });
}

function spawnSpike() {
  const bobPeriod = 1.5 + rng() * 0.5;
  const minBobAmp = 40;
  const maxBobAmp = Math.min(canvas.height * 0.15, (canvas.height - 160) / 2 - 10);
  const bobAmp = minBobAmp + rng() * Math.max(0, maxBobAmp - minBobAmp);
  const centerY = (80 + bobAmp) + rng() * Math.max(0, canvas.height - 160 - bobAmp * 2);
  spikes.push({
    x: canvas.width + OBSTACLE_WIDTH,
    centerY,
    bobPhase: rng() * Math.PI * 2,
    bobPeriod,
    bobAmp,
    scored: false,
  });
}

function addScoreOrb(x, y) {
  scoreOrbs.push({ x, y });
}

function gameOver() {
  if (harnessMode) { state = 'gameover'; return; }
  deathPosX = playerX;
  deathPosY = playerY;
  dyingTimer = 0.35;
  dyingZoom = 1;
  state = 'dying';
  paused = false;
  touchHintActive = false;
  pauseBtn.style.display = 'none';
  screenShake = 1;

  playDeathSound();
  stopAmbient();
  cgSdk?.game?.gameplayStop();

  // Death burst - varied particle types
  const burstCount = Math.min(40, MAX_PARTICLES - particles.length);
  for (let i = 0; i < burstCount; i++) {
    const angle = (i / burstCount) * Math.PI * 2 + Math.random() * 0.3;
    const vel = 3 + Math.random() * 9;
    particles.push({
      x: playerX, y: playerY,
      vx: Math.cos(angle) * vel,
      vy: Math.sin(angle) * vel,
      life: 1, decay: 0.01 + Math.random() * 0.01,
      size: 2 + Math.random() * 6,
      color: i % 3 === 0 ? '#ff4444' : i % 3 === 1 ? '#ff8844' : '#ffcc44',
      type: 'burst',
      gravity: 0.1,
    });
  }
}

function finalizeGameOver() {
  state = 'gameover';
  menuNavSuppressFrames = 3; // prevent instant replay from the same key that caused death
  if (harnessMode) return;
  dyingZoom = 1;
  const hadPriorHigh = localStorage.getItem('gravityDashHigh') !== null;
  const isNewHigh = score > highScore;
  showNewHighBanner = hadPriorHigh && isNewHigh; // first run sets silently; banner only on genuine improvement
  if (isNewHigh) {
    highScore = score;
    localStorage.setItem('gravityDashHigh', String(highScore));
  }
  if (isNewHigh && cgSdk?.game?.happytime) cgSdk.game.happytime();

  if (dailyMode) {
    // Daily mode: no rewarded-ad shield, only post if it's a new personal best for the day
    adOfferBtn.style.display = 'none';
    const prevDailyScore = getDailyLocalScore();
    if (prevDailyScore === null || score > prevDailyScore) {
      setDailyLocalScore(score);
      submitDailyScore(usernameInput.value.trim(), score);
    }
    fetchDailyLeaderboard();
  } else {
    if (cgSdk) adOfferBtn.style.display = 'block';
    submitScore(usernameInput.value.trim(), score);
    fetchLeaderboard();
  }
}

function togglePause() {
  if (state !== 'playing') return;
  paused = !paused;
  pauseBtn.innerHTML = paused ? '&#9654;' : '&#9646;&#9646;';
  if (paused && ambientGain) {
    ambientGain.gain.setTargetAtTime(0.02, audioCtx.currentTime, 0.2);
  } else if (!paused && ambientGain) {
    ambientGain.gain.setTargetAtTime(0.08, audioCtx.currentTime, 0.3);
  }
}

function openAchievementsGallery() {
  state = 'achievements';
  gallerySelectedIndex = 0;
  menuNavSuppressFrames = 2; // prevent A-press that opened gallery from immediately activating close
  paused = false;
  pauseBtn.style.display = 'none';
  adOfferBtn.style.display = 'none';
}

function closeAchievementsGallery() {
  state = 'title';
  menuSelectedIndex = 2; // restore cursor to ACHIEVEMENTS button
  galleryCloseRect = null;
}

// --- Debug / QA Screens ---
__debugModule.register('title', () => {
  loadProgress = 1;
  loadComplete = true;
  state = 'title';
  paused = false;
  countdownActive = false;
  pauseBtn.style.display = 'none';
  adOfferBtn.style.display = 'none';
  fetchLeaderboard();
});

__debugModule.register('countdown', () => {
  loadProgress = 1;
  loadComplete = true;
  resetGameState();
  countdownActive = true;
  countdownValue = 3;
  countdownTimer = 1;
  state = 'countdown';
  paused = false;
  pauseBtn.style.display = 'block';
  adOfferBtn.style.display = 'none';
});

__debugModule.register('gameplay', (data = {}) => {
  loadProgress = 1;
  loadComplete = true;
  resetGameState();
  state = 'playing';
  beginRunState();
  paused = false;
  countdownActive = false;
  pauseBtn.style.display = 'block';
  adOfferBtn.style.display = 'none';
  score = data.score ?? 2200;
  displayScore = score;
  distance = data.distance ?? 4200;
  scoreExtra = data.scoreExtra ?? 0;
  speed = data.speed ?? (BASE_SPEED + 120);
  gravityDir = 1;
  playerX = data.playerX ?? canvas.width * 0.32;
  playerY = data.playerY ?? canvas.height * 0.45;
  playerVY = 0;
  shieldActive = true;
  slowMoTimer = data.slowMoTimer ?? 0.75;
  magnetActive = true;
  magnetTimer = data.magnetTimer ?? 1.6;
  obstacles = [
    { x: canvas.width * 0.75, gapY: canvas.height * 0.18, gapH: 190, scored: false, color: '#00ffcc', glow: '#66f7ff' },
    { x: canvas.width * 1.15, gapY: canvas.height * 0.4, gapH: 170, scored: false, color: '#ff44ff', glow: '#cc88ff' },
  ];
  powerUps = [
    { type: 'shield', x: canvas.width * 0.95, y: canvas.height * 0.38, size: POWER_UP_SIZE, rotation: 0.2, spin: 1.4, bobOffset: 0 },
  ];
  laserGates = [
    { x: canvas.width * 1.35, gapY: canvas.height * 0.3, gapH: 160, beamY: canvas.height * 0.38, beamH: 8, phase: 'on', phaseTimer: 0.6, scored: false },
  ];
  gravityWells = [
    { x: canvas.width * 1.5, y: canvas.height * 0.68, radius: 70, pullStrength: 200, particleTimer: 0 },
  ];
  scoreOrbs = [
    { x: canvas.width * 0.82, y: canvas.height * 0.52 },
    { x: canvas.width * 1.02, y: canvas.height * 0.27 },
  ];
  particles = [];
  trail = [];
  scorePopups = [];
  flashAlpha = 0.08;
  obstacleTimer = 0;
  currentScore = score;
  checkAchievementProgress();
});

__debugModule.register('pause', () => {
  loadProgress = 1;
  loadComplete = true;
  state = 'playing';
  paused = true;
  pauseBtn.style.display = 'block';
  adOfferBtn.style.display = 'none';
  pauseBtn.innerHTML = '&#9654;';
});

__debugModule.register('game-over', (data = {}) => {
  loadProgress = 1;
  loadComplete = true;
  resetGameState();
  score = data.score ?? 6480;
  displayScore = score;
  distance = data.distance ?? 9500;
  state = 'gameover';
  paused = false;
  playerX = data.playerX ?? canvas.width * 0.42;
  playerY = data.playerY ?? canvas.height * 0.62;
  playerVY = 0;
  gravityDir = 1;
  shieldActive = false;
  flashAlpha = 0.15;
  pauseBtn.style.display = 'none';
  adOfferBtn.style.display = 'block';
  gameOver();
});

__debugModule.init();
// --- Input ---
function handleInput(x = null, y = null, dy = null) {
  initAudio();
  if (state === 'loading') return;
  if (state === 'achievements') {
    if (typeof x === 'number' && typeof y === 'number' && pointInRect(x, y, galleryCloseRect)) {
      closeAchievementsGallery();
    } else if (typeof x !== 'number' || typeof y !== 'number') {
      closeAchievementsGallery();
    }
    return;
  }
  if (state === 'title') {
    if (typeof x === 'number' && typeof y === 'number' && pointInRect(x, y, titleButtonRects.achievements)) {
      openAchievementsGallery();
      return;
    }
    if (typeof x === 'number' && typeof y === 'number' && pointInRect(x, y, titleButtonRects.daily)) {
      startDailyChallenge();
      return;
    }
    dailyMode = false;
    _seededRng = null;
    startGame();
    return;
  }
  if (state === 'playing' && paused) {
    togglePause();
    return;
  }
  if (state === 'playing') {
    if (typeof dy === 'number') {
      if (Math.abs(dy) >= 40) {
        if (dy < 0 && gravityDir > 0) flipGravity();
        else if (dy > 0 && gravityDir < 0) flipGravity();
      } else {
        flipGravity();
      }
    } else {
      flipGravity();
    }
    return;
  }
  if (state === 'gameover') {
    adOfferBtn.style.display = 'none';
    if (dailyMode) { startDailyChallenge(); } else { startGame(); }
  }
}

function addTouchFeedback(x, y) {
  touchRipples.push({ x, y, radius: 0, maxRadius: 60, life: 1 });
}

window.addEventListener('keydown', (e) => {
  // Track nav keys first (before any early returns) for menu navigation edge detection
  const _nk = getNavKey(e.key);
  if (_nk) _navKeyDown.add(_nk);

  // Achievements Escape: prevent default and let updateMenuNav fire the close via _navKeyDown
  if (state === 'achievements' && e.key === 'Escape') {
    e.preventDefault();
    return;
  }
  if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') {
    e.preventDefault();
    togglePause();
    return;
  }
  if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'ArrowDown' || e.key === 'w' || e.key === 's') {
    e.preventDefault();
    // Only pass through to gameplay flip-gravity; menu states are handled by updateMenuNav
    if (state === 'playing') {
      handleInput(e);
    }
  }
});

window.addEventListener('keyup', (e) => {
  const _nk = getNavKey(e.key);
  if (_nk) _navKeyDown.delete(_nk);
});

canvas.addEventListener('click', (e) => {
  addTouchFeedback(e.clientX, e.clientY);
  handleInput(e.clientX, e.clientY);
});

// Keep mouse cursor and keyboard/gamepad selection in sync (acceptance criterion rule 4).
// Updates menuSelectedIndex / gallerySelectedIndex when the pointer enters a button rect so that
// a subsequent keyboard Enter activates whichever button the mouse is hovering over.
canvas.addEventListener('mousemove', (e) => {
  if (state === 'title') {
    const { play: pr, daily: dr, achievements: ar } = titleButtonRects;
    if (pointInRect(e.clientX, e.clientY, pr)) menuSelectedIndex = 0;
    else if (pointInRect(e.clientX, e.clientY, dr)) menuSelectedIndex = 1;
    else if (pointInRect(e.clientX, e.clientY, ar)) menuSelectedIndex = 2;
  } else if (state === 'achievements') {
    for (let i = 0; i < achievementTileRects.length; i++) {
      if (pointInRect(e.clientX, e.clientY, achievementTileRects[i])) {
        gallerySelectedIndex = i;
        break;
      }
    }
  }
});

canvas.addEventListener('touchstart', (e) => {
  e.preventDefault();
  const touch = e.touches[0];
  if (touch) {
    touchStartY = touch.clientY;
    touchStartX = touch.clientX;
    addTouchFeedback(touch.clientX, touch.clientY);
  }
  initAudio();
  if (state === 'loading') return;
  if (state === 'playing' && paused) { togglePause(); return; }
  // playing (not paused): handled by touchend for tap vs swipe
}, { passive: false });

canvas.addEventListener('touchend', (e) => {
  e.preventDefault();
  const touch = e.changedTouches[0];
  if (!touch) return;
  if (state === 'title' || state === 'achievements' || state === 'gameover') {
    handleInput(touch.clientX, touch.clientY);
    return;
  }
  if (state !== 'playing' || paused) return;
  const dy = touch.clientY - touchStartY;
  handleInput(touch.clientX, touch.clientY, dy);
}, { passive: false });

pauseBtn.addEventListener('click', (e) => {
  e.stopPropagation();
  togglePause();
});

pauseBtn.addEventListener('touchstart', (e) => {
  e.preventDefault();
  e.stopPropagation();
  togglePause();
}, { passive: false });

// --- Menu navigation helpers ---

function getNavKey(key) {
  switch (key) {
    case 'ArrowUp':    case 'w': case 'W': return 'up';
    case 'ArrowDown':  case 's': case 'S': return 'down';
    case 'ArrowLeft':  case 'a': case 'A': return 'left';
    case 'ArrowRight': case 'd': case 'D': return 'right';
    case ' ': case 'Enter': return 'confirm';
    case 'Escape': return 'cancel';
    default: return null;
  }
}

function pollMenuInput() {
  // Snapshot prev
  _menuNavPrev.up      = _menuNavCur.up;
  _menuNavPrev.down    = _menuNavCur.down;
  _menuNavPrev.left    = _menuNavCur.left;
  _menuNavPrev.right   = _menuNavCur.right;
  _menuNavPrev.confirm = _menuNavCur.confirm;
  _menuNavPrev.cancel  = _menuNavCur.cancel;

  // Keyboard
  _menuNavCur.up      = _navKeyDown.has('up');
  _menuNavCur.down    = _navKeyDown.has('down');
  _menuNavCur.left    = _navKeyDown.has('left');
  _menuNavCur.right   = _navKeyDown.has('right');
  _menuNavCur.confirm = _navKeyDown.has('confirm');
  _menuNavCur.cancel  = _navKeyDown.has('cancel');

  // Gamepad — d-pad + left stick (0.6 threshold for edge detection, per universal rule 4)
  const gps = navigator.getGamepads ? navigator.getGamepads() : [];
  const gp = Array.from(gps).find(g => g && g.connected) || null;
  if (gp) {
    const sx = Math.abs(gp.axes[0] || 0) > 0.15 ? (gp.axes[0] || 0) : 0;
    const sy = Math.abs(gp.axes[1] || 0) > 0.15 ? (gp.axes[1] || 0) : 0;
    if (Boolean(gp.buttons[12]?.pressed) || sy < -0.6) _menuNavCur.up      = true;
    if (Boolean(gp.buttons[13]?.pressed) || sy >  0.6) _menuNavCur.down    = true;
    if (Boolean(gp.buttons[14]?.pressed) || sx < -0.6) _menuNavCur.left    = true;
    if (Boolean(gp.buttons[15]?.pressed) || sx >  0.6) _menuNavCur.right   = true;
    if (Boolean(gp.buttons[0]?.pressed))               _menuNavCur.confirm = true;
    if (Boolean(gp.buttons[1]?.pressed))               _menuNavCur.cancel  = true;
  }
}

function menuNavJustPressed(dir) {
  return _menuNavCur[dir] && !_menuNavPrev[dir];
}

function updateMenuNav() {
  if (harnessMode) return;

  if (menuNavSuppressFrames > 0) {
    menuNavSuppressFrames--;
    return;
  }

  if (state === 'title') {
    const count = 3; // PLAY=0, DAILY=1, ACHIEVEMENTS=2
    if (menuNavJustPressed('down')) {
      menuSelectedIndex = (menuSelectedIndex + 1) % count;
    } else if (menuNavJustPressed('up')) {
      menuSelectedIndex = (menuSelectedIndex - 1 + count) % count;
    }
    if (menuNavJustPressed('confirm')) {
      if (menuSelectedIndex === 0) { dailyMode = false; _seededRng = null; startGame(); }
      else if (menuSelectedIndex === 1) { startDailyChallenge(); }
      else if (menuSelectedIndex === 2) { openAchievementsGallery(); }
    }
  }

  if (state === 'achievements') {
    const cols = 2;
    const count = ACHIEVEMENTS.length;
    const rows = Math.ceil(count / cols);
    const col = gallerySelectedIndex % cols;
    const row = Math.floor(gallerySelectedIndex / cols);

    if (menuNavJustPressed('right')) {
      gallerySelectedIndex = row * cols + (col + 1) % cols;
    } else if (menuNavJustPressed('left')) {
      gallerySelectedIndex = row * cols + (col - 1 + cols) % cols;
    } else if (menuNavJustPressed('down')) {
      const nextRow = (row + 1) % rows;
      const nextIdx = nextRow * cols + col;
      gallerySelectedIndex = nextIdx < count ? nextIdx : nextRow * cols;
    } else if (menuNavJustPressed('up')) {
      const prevRow = (row - 1 + rows) % rows;
      const prevIdx = prevRow * cols + col;
      gallerySelectedIndex = prevIdx < count ? prevIdx : prevRow * cols;
    }
    if (menuNavJustPressed('cancel')) {
      closeAchievementsGallery();
    }
  }

  if (state === 'gameover') {
    if (menuNavJustPressed('confirm')) {
      adOfferBtn.style.display = 'none';
      if (dailyMode) { startDailyChallenge(); } else { startGame(); }
    }
  }
}

function endMenuNavFrame() {
  // prev state is already captured at the start of pollMenuInput each frame — nothing extra needed here
}

function drawFocusRing(x, y, w, h) {
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 14;
  ctx.beginPath();
  ctx.roundRect(x - 4, y - 4, w + 8, h + 8, 11);
  ctx.stroke();
  ctx.restore();
}

// --- Loop ---
let lastTime = 0;
let gameTime = 0;

function loop(timestamp) {
  const dt = Math.min((timestamp - lastTime) / 1000, 0.05);
  lastTime = timestamp;
  gameTime += dt;

  // Username input visibility: shown on title and game-over, hidden during play
  const _wantInput = (state === 'title' || state === 'gameover') ? 'block' : 'none';
  if (usernameInput.style.display !== _wantInput) usernameInput.style.display = _wantInput;

  // Loading
  if (state === 'loading') {
    simulateLoad();
  }

  // Countdown
  if (state === 'countdown') {
    countdownTimer -= dt;
    if (countdownTimer <= 0) {
      countdownValue--;
      if (countdownValue <= 0) {
        countdownActive = false;
        state = 'playing';
        beginRunState();
        if (touchHintActive) touchHintTimer = 3;
        startAmbient();
        cgSdk?.game?.gameplayStart();
      } else {
        countdownTimer = 1;
      }
    }
  }

  // Menu keyboard/gamepad navigation — runs every frame, gated inside on harness+state
  pollMenuInput();
  updateMenuNav();

  playing: if (state === 'playing' && !paused && !harnessMode) {
    runElapsed += dt;
    if (slowMoTimer > 0) {
      slowMoTimer = Math.max(0, slowMoTimer - dt);
    }
    if (phaseBurstTimer > 0) {
      phaseBurstTimer = Math.max(0, phaseBurstTimer - dt);
    }
    if (magnetTimer > 0) {
      magnetTimer = Math.max(0, magnetTimer - dt);
      magnetActive = magnetTimer > 0;
    }

    speed = BASE_SPEED + 50 * Math.log2(1 + distance * 0.08);
    const speedMultiplier = getSpeedMultiplier();
    const activeSpeed = speed * speedMultiplier;

    // Physics
    playerVY += GRAVITY * gravityDir * dt;
    playerY += playerVY * dt;

    distance += activeSpeed * dt * 0.01;
    score = Math.floor(distance) + scoreExtra;

    // Distance markers
    while (distance >= nextMarkerDist) {
      distanceMarkers.push({ x: canvas.width + OBSTACLE_WIDTH, label: nextMarkerDist + 'm' });
      nextMarkerDist += 100;
    }
    for (const m of distanceMarkers) m.x -= activeSpeed * dt;
    distanceMarkers = distanceMarkers.filter(m => m.x > -10);

    // Touch hint auto-dismiss timer
    if (touchHintActive) {
      touchHintTimer -= dt;
      if (touchHintTimer <= 0) touchHintActive = false;
    }

    // Grace timer
    if (graceTimer > 0) graceTimer -= dt;

    // Flip animation
    if (isFlipping) {
      flipTimer -= dt;
      if (flipTimer <= 0) isFlipping = false;
    }
    const targetRot = gravityDir > 0 ? 0 : Math.PI;
    rotation += (targetRot - rotation) * 8 * dt;

    // Ceiling/floor collision
    if (playerY < PLAYER_SIZE) {
      playerY = PLAYER_SIZE + 2;
      if (handlePlayerHit(1)) {
        break playing;
      }
    }
    if (playerY > canvas.height - PLAYER_SIZE) {
      playerY = canvas.height - PLAYER_SIZE - 2;
      if (handlePlayerHit(-1)) {
        break playing;
      }
    }

    // Spawn obstacles
    obstacleTimer -= dt;
    if (obstacleTimer <= 0) {
      spawnObstacle();
      obstacleTimer = getBiomeObstacleInterval();
    }

    // Move obstacles
    for (const obs of obstacles) {
      obs.x -= activeSpeed * dt;
    }

    for (const powerUp of powerUps) {
      powerUp.x -= activeSpeed * dt;
      powerUp.rotation += powerUp.spin * dt;
    }

    // Collision + scoring
    for (const obs of obstacles) {
      if (obs.x < -OBSTACLE_WIDTH * 2) continue;

      // Score when passing
      if (!obs.scored && obs.x + OBSTACLE_WIDTH < playerX) {
        obs.scored = true;
        scoreExtra += 10;
        flashColor = '#00ffcc';
        flashAlpha = 0.08;

        playScoreSound();

        // Score popup
        addScorePopup(obs.x + OBSTACLE_WIDTH / 2, obs.gapY + obs.gapH / 2, '+10', '#00ffcc');

        // Score particles
        const sparkCount = Math.min(6, MAX_PARTICLES - particles.length);
        for (let i = 0; i < sparkCount; i++) {
          particles.push({
            x: obs.x + OBSTACLE_WIDTH / 2,
            y: obs.gapY + obs.gapH / 2,
            vx: (Math.random() - 0.5) * 6,
            vy: (Math.random() - 0.5) * 6,
            life: 1, decay: 0.03,
            size: 2 + Math.random() * 2,
            color: '#00ffcc',
            type: 'spark',
          });
        }
      }

      // Collision check (skip during grace period)
      if (graceTimer <= 0 && playerX + PLAYER_SIZE * 0.6 > obs.x && playerX - PLAYER_SIZE * 0.6 < obs.x + OBSTACLE_WIDTH) {
        if (playerY - PLAYER_SIZE * 0.6 < obs.gapY || playerY + PLAYER_SIZE * 0.6 > obs.gapY + obs.gapH) {
          const collisionNormal = playerY < obs.gapY ? 1 : -1;
          if (handlePlayerHit(collisionNormal)) {
            break playing;
          }
        }
      }
    }

    for (let i = powerUps.length - 1; i >= 0; i--) {
      const powerUp = powerUps[i];
      const bobY = powerUp.y + Math.sin(gameTime * 4 + powerUp.bobOffset) * 4;
      const dx = playerX - powerUp.x;
      const dy = playerY - bobY;
      const pickupRadius = PLAYER_SIZE * 0.75 + powerUp.size;
      if (dx * dx + dy * dy <= pickupRadius * pickupRadius) {
        collectPowerUp(powerUp);
        powerUps.splice(i, 1);
      }
    }

    // Remove off-screen obstacles
    obstacles = obstacles.filter(o => o.x > -OBSTACLE_WIDTH * 2);
    powerUps = powerUps.filter(p => p.x > -POWER_UP_SIZE * 3);

    // Shield particle trail (cyan sparks behind player)
    if (shieldActive && particles.length < MAX_PARTICLES - 2) {
      particles.push({
        x: playerX + (Math.random() - 0.5) * PLAYER_SIZE,
        y: playerY + (Math.random() - 0.5) * PLAYER_SIZE,
        vx: (Math.random() - 0.5) * 1.5 - activeSpeed * 0.006,
        vy: (Math.random() - 0.5) * 1.5,
        life: 1, decay: 0.07,
        size: 1.5 + Math.random() * 2,
        color: '#66f7ff',
        type: 'spark',
      });
    }

    // Score orbs (fuel for magnet)
    orbTimer -= dt;
    if (orbTimer <= 0) {
      addScoreOrb(canvas.width + 20, 80 + rng() * (canvas.height - 160));
      orbTimer = 1.8 + rng() * 1.5;
    }
    for (let i = scoreOrbs.length - 1; i >= 0; i--) {
      const orb = scoreOrbs[i];
      orb.x -= activeSpeed * dt;
      if (magnetActive) {
        const odx = playerX - orb.x;
        const ody = playerY - orb.y;
        const odist = Math.sqrt(odx * odx + ody * ody);
        if (odist < 120 && odist > 1) {
          orb.x += (odx / odist) * 220 * dt;
          orb.y += (ody / odist) * 220 * dt;
        }
      }
      const odx = playerX - orb.x;
      const ody = playerY - orb.y;
      if (odx * odx + ody * ody < (PLAYER_SIZE + 8) * (PLAYER_SIZE + 8)) {
        scoreExtra += 3;
        incrementAchievementCounter('orbs');
        playScoreSound();
        addScorePopup(orb.x, orb.y, '+3', '#ffee00');
        scoreOrbs.splice(i, 1);
        checkAchievementProgress();
        continue;
      }
      if (orb.x < -20) { scoreOrbs.splice(i, 1); }
    }

    // Laser gates (active from score 500+)
    if (score >= 500) {
      laserTimer -= dt;
      if (laserTimer <= 0) {
        spawnLaser();
        laserTimer = getBiomeLaserInterval();
      }
    }
    for (let i = laserGates.length - 1; i >= 0; i--) {
      const laser = laserGates[i];
      laser.x -= activeSpeed * dt;
      laser.phaseTimer -= dt;
      if (laser.phaseTimer <= 0) {
        laser.phase = laser.phase === 'on' ? 'off' : 'on';
        laser.phaseTimer = laser.phase === 'on' ? 1.5 : 1.0;
      }
      if (laser.x < -OBSTACLE_WIDTH * 2) { laserGates.splice(i, 1); continue; }
      if (!laser.scored && laser.x + OBSTACLE_WIDTH < playerX) {
        laser.scored = true;
        scoreExtra += 10;
        playScoreSound();
        addScorePopup(laser.x + OBSTACLE_WIDTH / 2, laser.beamY, '+10', '#ff8888');
      }
      if (graceTimer <= 0 && playerX + PLAYER_SIZE * 0.6 > laser.x && playerX - PLAYER_SIZE * 0.6 < laser.x + OBSTACLE_WIDTH) {
        const outsideGap = playerY - PLAYER_SIZE * 0.6 < laser.gapY || playerY + PLAYER_SIZE * 0.6 > laser.gapY + laser.gapH;
        const hitBeam = laser.phase === 'on' && Math.abs(playerY - laser.beamY) < laser.beamH / 2 + PLAYER_SIZE * 0.5;
        if (outsideGap || hitBeam) {
          const normal = (outsideGap && playerY < laser.gapY + laser.gapH / 2) || hitBeam ? 1 : -1;
          if (handlePlayerHit(normal)) { break playing; }
        }
      }
    }

    // Gravity wells (active from score 1000+)
    if (score >= 1000) {
      wellTimer -= dt;
      if (wellTimer <= 0) {
        spawnWell();
        wellTimer = getBiomeWellInterval();
      }
    }
    for (let i = gravityWells.length - 1; i >= 0; i--) {
      const well = gravityWells[i];
      well.x -= activeSpeed * dt;
      if (!well.counted && playerX > well.x + well.radius) {
        well.counted = true;
        incrementAchievementCounter('wells');
      }
      if (well.x < -150) { gravityWells.splice(i, 1); continue; }
      const wdx = well.x - playerX;
      const wdy = well.y - playerY;
      const wdist = Math.sqrt(wdx * wdx + wdy * wdy);
      if (wdist < well.radius * 2.5 && wdist > 1) {
        const pull = well.pullStrength * Math.max(0, 1 - wdist / (well.radius * 2.5));
        playerVY += (wdy / wdist) * pull * dt;
      }
      well.particleTimer -= dt;
      if (well.particleTimer <= 0 && particles.length < MAX_PARTICLES - 2) {
        well.particleTimer = 0.06;
        const angle = Math.random() * Math.PI * 2;
        const r = well.radius * (0.5 + Math.random() * 0.5);
        particles.push({
          x: well.x + Math.cos(angle) * r,
          y: well.y + Math.sin(angle) * r,
          vx: -Math.sin(angle) * 1.2,
          vy: Math.cos(angle) * 1.2,
          life: 1, decay: 0.035,
          size: 2 + Math.random() * 2,
          color: '#cc44ff',
          type: 'spark',
        });
      }
    }

    // Moving spikes
    for (let i = spikes.length - 1; i >= 0; i--) {
      const sp = spikes[i];
      sp.x -= activeSpeed * dt;
      sp.bobPhase += (Math.PI * 2 / sp.bobPeriod) * dt;
      if (sp.x < -OBSTACLE_WIDTH * 2) { spikes.splice(i, 1); continue; }

      const spY = sp.centerY + Math.sin(sp.bobPhase) * sp.bobAmp;

      if (!sp.scored && sp.x + OBSTACLE_WIDTH < playerX) {
        sp.scored = true;
        scoreExtra += 20;
        playScoreSound();
        addScorePopup(sp.x + OBSTACLE_WIDTH / 2, spY, '+20', '#ffe44d');
        const sparkCount = Math.min(6, MAX_PARTICLES - particles.length);
        for (let j = 0; j < sparkCount; j++) {
          particles.push({
            x: sp.x + OBSTACLE_WIDTH / 2, y: spY,
            vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8,
            life: 1, decay: 0.025, size: 2 + Math.random() * 3,
            color: '#ffe44d', type: 'spark',
          });
        }
      }

      if (graceTimer <= 0 && playerX + PLAYER_SIZE * 0.6 > sp.x && playerX - PLAYER_SIZE * 0.6 < sp.x + OBSTACLE_WIDTH) {
        const spY2 = sp.centerY + Math.sin(sp.bobPhase) * sp.bobAmp;
        const dy = playerY - spY2;
        if (dy * dy < SPIKE_HITBOX_RADIUS * SPIKE_HITBOX_RADIUS) {
          if (handlePlayerHit(dy > 0 ? -1 : 1)) { break playing; }
        }
      }
    }

    // Trail
    trail.push({ x: playerX, y: playerY, life: 1 });
    if (trail.length > 30) trail.shift();
    for (const t of trail) t.life -= dt * 3;
    trail = trail.filter(t => t.life > 0);

    checkAchievementProgress();
  }

  // Dying animation (slow-mo + zoom toward death position)
  if (state === 'dying') {
    dyingTimer -= dt;
    dyingZoom += (1.22 - dyingZoom) * 5 * dt;
    const sf = 0.15;
    for (const obs of obstacles) obs.x -= speed * sf * dt;
    for (const lg of laserGates) lg.x -= speed * sf * dt;
    for (const sc of scoreOrbs) sc.x -= speed * sf * dt;
    for (const m of distanceMarkers) m.x -= speed * sf * dt;
    for (const sp of spikes) sp.x -= speed * sf * dt;
    if (dyingTimer <= 0) finalizeGameOver();
  }

  // Smooth score counter
  if (displayScore < score) {
    displayScore += Math.max(1, Math.ceil((score - displayScore) * 0.15));
    if (displayScore > score) displayScore = score;
  }

  // Particles update
  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.x += p.vx;
    p.y += p.vy;
    if (p.gravity) p.vy += p.gravity;
    p.vx *= 0.98;
    p.vy *= 0.98;
    p.life -= p.decay;
    if (p.life <= 0) { particles.splice(i, 1); }
  }
  // Hard cap
  if (particles.length > MAX_PARTICLES) {
    particles.splice(0, particles.length - MAX_PARTICLES);
  }

  // Score popups update
  for (let i = scorePopups.length - 1; i >= 0; i--) {
    const p = scorePopups[i];
    p.y += p.vy;
    p.life -= dt * 1.5;
    p.scale += (1 - p.scale) * 0.1;
    if (p.life <= 0) scorePopups.splice(i, 1);
  }

  // Touch ripples
  for (let i = touchRipples.length - 1; i >= 0; i--) {
    const r = touchRipples[i];
    r.radius += 3;
    r.life -= dt * 3;
    if (r.life <= 0) touchRipples.splice(i, 1);
  }

  // Decay
  if (screenShake > 0) { screenShake *= 0.88; if (screenShake < 0.01) screenShake = 0; }
  if (flashAlpha > 0) { flashAlpha *= 0.9; if (flashAlpha < 0.01) flashAlpha = 0; }

  // Stars drift
  for (const s of stars) {
    s.x -= s.speed * (state === 'playing' && !paused ? (speed * getSpeedMultiplier()) / BASE_SPEED : 0.5);
    if (s.x < -5) { s.x = canvas.width + 5; s.y = Math.random() * canvas.height; }
  }

  // Parallax layers drift
  if (state === 'playing' && !paused) {
    for (const layer of bgLayers) {
      for (const sh of layer.shapes) {
        sh.x -= layer.speed * speed * getSpeedMultiplier() * dt;
        if (sh.x + sh.w < 0) {
          sh.x = canvas.width + Math.random() * 200;
          sh.y = 50 + Math.random() * (canvas.height - 100);
        }
      }
    }
  }

  const biomeTheme = updateBiomeTheme();
  updateAmbientForBiome(biomeTheme);
  if (state === 'playing' || state === 'dying') {
    trackBiomeSeen();
    checkAchievementProgress();
  }
  advanceAchievementToast(dt);

  // --- Draw ---
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  // BG gradient
  const grad = ctx.createLinearGradient(0, 0, 0, canvas.height);
  for (const stop of biomeTheme.bgGradient) {
    grad.addColorStop(stop.stop, stop.color);
  }
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  // Stars
  for (const s of stars) {
    const twinkle = 0.5 + 0.5 * Math.sin(gameTime * s.twinkleSpeed + s.twinkleOffset);
    ctx.globalAlpha = s.brightness * twinkle;
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(s.x, s.y, s.size, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // Parallax layers
  for (const layer of bgLayers) {
    for (const sh of layer.shapes) {
      ctx.fillStyle = rgbStringToRgba(biomeTheme.parallaxTint, sh.alpha);
      ctx.fillRect(sh.x, sh.y, sh.w, sh.h);
    }
  }

  // Slow-mo visual: purple tint + horizontal speed streaks
  if (slowMoTimer > 0) {
    ctx.fillStyle = 'rgba(50, 0, 80, 0.09)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 1;
    for (let j = 0; j < 12; j++) {
      const lineY = (j * 57 + gameTime * 35) % canvas.height;
      const lineAlpha = 0.07 + 0.06 * Math.sin(gameTime * 4 + j);
      ctx.strokeStyle = `rgba(200, 100, 255, ${lineAlpha})`;
      ctx.beginPath();
      ctx.moveTo(0, lineY);
      ctx.lineTo(canvas.width, lineY);
      ctx.stroke();
    }
  }

  // Subtle horizontal lines (speed perception)
  ctx.strokeStyle = 'rgba(40, 40, 80, 0.2)';
  ctx.lineWidth = 1;
  const lineOffset = (distance * 10) % 40;
  for (let x = -40 + lineOffset; x < canvas.width + 40; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x - 20, canvas.height);
    ctx.stroke();
  }

  // Speed vignette (ramps from 0 at base speed to 0.35 at high speed)
  if (state === 'playing' || state === 'dying') {
    const vigAlpha = Math.min(0.35, Math.max(0, (speed - BASE_SPEED) / 350));
    if (vigAlpha > 0.005) {
      const vg = ctx.createRadialGradient(
        canvas.width / 2, canvas.height / 2, canvas.height * 0.28,
        canvas.width / 2, canvas.height / 2, Math.max(canvas.width, canvas.height) * 0.72
      );
      vg.addColorStop(0, 'rgba(0,0,0,0)');
      vg.addColorStop(1, rgbStringToRgba(lerpColor('rgb(0, 0, 0)', biomeTheme.accent, 0.38), vigAlpha.toFixed(3)));
      ctx.fillStyle = vg;
      ctx.fillRect(0, 0, canvas.width, canvas.height);
    }
  }

  ctx.save();
  if (state === 'dying' && dyingZoom > 1) {
    ctx.translate(deathPosX, deathPosY);
    ctx.scale(dyingZoom, dyingZoom);
    ctx.translate(-deathPosX, -deathPosY);
  }
  if (screenShake > 0) {
    ctx.translate((Math.random() - 0.5) * screenShake * 15, (Math.random() - 0.5) * screenShake * 15);
  }

  // Ceiling/floor lines
  const boundGlow = 0.1 + 0.05 * Math.sin(gameTime * 2);
  ctx.fillStyle = rgbStringToRgba(biomeTheme.accent, boundGlow);
  ctx.fillRect(0, 0, canvas.width, 3);
  ctx.fillRect(0, canvas.height - 3, canvas.width, 3);

  // Distance markers (full-height dashed lines scrolling with world)
  if (distanceMarkers.length > 0) {
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1;
    for (const m of distanceMarkers) {
      const isMajor = parseInt(m.label) % 500 === 0;
      ctx.globalAlpha = 0.25;
      ctx.strokeStyle = isMajor ? biomeTheme.accent : rgbStringToRgba(biomeTheme.parallaxTint, 0.72);
      ctx.beginPath();
      ctx.moveTo(m.x, 0);
      ctx.lineTo(m.x, canvas.height);
      ctx.stroke();
      ctx.globalAlpha = 0.55;
      ctx.fillStyle = isMajor ? biomeTheme.accent : rgbStringToRgba(biomeTheme.parallaxTint, 0.9);
      ctx.font = '10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(m.label, m.x + 4, 16);
    }
    ctx.setLineDash([]);
    ctx.restore();
  }

  // Obstacles
  for (const obs of obstacles) {
    // Obstacles are driven by the active biome so blends stay visually coherent.
    const obstacleEdge = lerpColor(biomeTheme.obstacleColor, biomeTheme.accent, 0.35);
    // Top section
    ctx.fillStyle = biomeTheme.obstacleColor;
    ctx.fillRect(obs.x, 0, OBSTACLE_WIDTH, obs.gapY);
    // Bottom section
    ctx.fillRect(obs.x, obs.gapY + obs.gapH, OBSTACLE_WIDTH, canvas.height - obs.gapY - obs.gapH);

    // Edge glow
    ctx.shadowColor = obstacleEdge;
    ctx.shadowBlur = 10;
    ctx.strokeStyle = obstacleEdge;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(obs.x, obs.gapY);
    ctx.lineTo(obs.x + OBSTACLE_WIDTH, obs.gapY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(obs.x, obs.gapY + obs.gapH);
    ctx.lineTo(obs.x + OBSTACLE_WIDTH, obs.gapY + obs.gapH);
    ctx.stroke();
    ctx.shadowBlur = 0;

    // Corner accents
    ctx.fillStyle = obstacleEdge;
    ctx.globalAlpha = 0.5;
    ctx.fillRect(obs.x, obs.gapY - 5, 3, 5);
    ctx.fillRect(obs.x + OBSTACLE_WIDTH - 3, obs.gapY - 5, 3, 5);
    ctx.fillRect(obs.x, obs.gapY + obs.gapH, 3, 5);
    ctx.fillRect(obs.x + OBSTACLE_WIDTH - 3, obs.gapY + obs.gapH, 3, 5);
    ctx.globalAlpha = 1;
  }

  for (const powerUp of powerUps) {
    drawPowerUp(powerUp);
  }

  // Laser gates
  for (const laser of laserGates) {
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#4a1520';
    ctx.fillRect(laser.x, 0, OBSTACLE_WIDTH, laser.gapY);
    ctx.fillRect(laser.x, laser.gapY + laser.gapH, OBSTACLE_WIDTH, canvas.height - laser.gapY - laser.gapH);
    ctx.shadowColor = '#ff2244';
    ctx.shadowBlur = 8;
    ctx.strokeStyle = '#cc2233';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(laser.x, laser.gapY);
    ctx.lineTo(laser.x + OBSTACLE_WIDTH, laser.gapY);
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(laser.x, laser.gapY + laser.gapH);
    ctx.lineTo(laser.x + OBSTACLE_WIDTH, laser.gapY + laser.gapH);
    ctx.stroke();
    ctx.shadowBlur = 0;
    const beamOn = laser.phase === 'on';
    const beamL = Math.max(0, laser.x - 44);
    const beamR = Math.min(canvas.width, laser.x + OBSTACLE_WIDTH + 44);
    ctx.shadowColor = beamOn ? '#ff2244' : '#551122';
    ctx.shadowBlur = beamOn ? 20 : 4;
    ctx.fillStyle = beamOn ? '#ff3355' : '#330a12';
    ctx.globalAlpha = beamOn ? 1 : 0.4;
    ctx.fillRect(beamL, laser.beamY - laser.beamH / 2, beamR - beamL, laser.beamH);
    if (beamOn) {
      ctx.fillStyle = 'rgba(255, 200, 200, 0.85)';
      ctx.fillRect(beamL, laser.beamY - 1, beamR - beamL, 2);
    }
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }

  // Gravity wells
  for (const well of gravityWells) {
    const wellGrad = ctx.createRadialGradient(well.x, well.y, 0, well.x, well.y, well.radius * 2.5);
    wellGrad.addColorStop(0, 'rgba(180, 40, 255, 0.18)');
    wellGrad.addColorStop(0.5, 'rgba(100, 0, 200, 0.07)');
    wellGrad.addColorStop(1, 'rgba(80, 0, 160, 0)');
    ctx.fillStyle = wellGrad;
    ctx.beginPath();
    ctx.arc(well.x, well.y, well.radius * 2.5, 0, Math.PI * 2);
    ctx.fill();
    const wpulse = 0.6 + 0.4 * Math.sin(gameTime * 4);
    ctx.shadowColor = '#cc44ff';
    ctx.shadowBlur = 22;
    ctx.strokeStyle = `rgba(180, 60, 255, ${wpulse})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(well.x, well.y, well.radius, 0, Math.PI * 2);
    ctx.stroke();
    ctx.strokeStyle = 'rgba(220, 140, 255, 0.55)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(well.x, well.y, well.radius * 0.35, 0, Math.PI * 2);
    ctx.stroke();
    ctx.shadowBlur = 0;
  }

  // Score orbs
  for (const orb of scoreOrbs) {
    const orbBob = Math.sin(gameTime * 3.5 + orb.x * 0.01) * 3;
    ctx.shadowColor = '#ffee00';
    ctx.shadowBlur = 12;
    ctx.fillStyle = '#ffee00';
    ctx.globalAlpha = 0.9;
    ctx.beginPath();
    ctx.arc(orb.x, orb.y + orbBob, 6, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255, 255, 255, 0.6)';
    ctx.globalAlpha = 0.6;
    ctx.beginPath();
    ctx.arc(orb.x - 2, orb.y + orbBob - 2, 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;
  }

  // Moving spikes
  for (const sp of spikes) {
    const spY = sp.centerY + Math.sin(sp.bobPhase) * sp.bobAmp;
    ctx.save();
    ctx.translate(sp.x + OBSTACLE_WIDTH / 2, spY);
    ctx.shadowColor = '#ffe44d';
    ctx.shadowBlur = 18;
    ctx.fillStyle = '#ffe44d';
    ctx.strokeStyle = 'rgba(255, 255, 180, 0.9)';
    ctx.lineWidth = 1.5;
    const sh = 20, sw = 14;
    ctx.beginPath();
    ctx.moveTo(0, -sh);
    ctx.lineTo(sw, 0);
    ctx.lineTo(0, sh);
    ctx.lineTo(-sw, 0);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.shadowBlur = 0;
    // Inner highlight
    ctx.fillStyle = 'rgba(255, 255, 220, 0.5)';
    ctx.beginPath();
    ctx.moveTo(0, -sh * 0.5);
    ctx.lineTo(sw * 0.5, 0);
    ctx.lineTo(0, sh * 0.5);
    ctx.lineTo(-sw * 0.5, 0);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  // Trail
  for (let i = 0; i < trail.length; i++) {
    const t = trail[i];
    if (phaseBurstTimer > 0) {
      ctx.globalAlpha = t.life * 0.55;
      ctx.fillStyle = '#00ccff';
      ctx.shadowColor = '#00ccff';
      ctx.shadowBlur = 6;
      const gs = 3 + (i / trail.length) * 9;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y - gs); ctx.lineTo(t.x + gs * 0.65, t.y);
      ctx.lineTo(t.x, t.y + gs); ctx.lineTo(t.x - gs * 0.65, t.y);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      ctx.globalAlpha = t.life * 0.4;
      ctx.fillStyle = gravityDir > 0 ? '#00ffcc' : '#ff44ff';
      const s = 3 + (i / trail.length) * 3;
      ctx.fillRect(t.x - s / 2, t.y - s / 2, s, s);
    }
  }
  ctx.globalAlpha = 1;

  // Player
  if (state === 'playing' || state === 'countdown') {
    ctx.save();
    ctx.translate(playerX, playerY);
    ctx.rotate(rotation);

    const pColor = gravityDir > 0 ? '#00ffcc' : '#ff44ff';

    // Grace period visual - brief shield ring
    if (graceTimer > 0) {
      ctx.globalAlpha = Math.min(1, graceTimer / (FLIP_GRACE_MS / 1000)) * 0.5;
      ctx.strokeStyle = pColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_SIZE * 1.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (shieldActive) {
      ctx.strokeStyle = '#66f7ff';
      ctx.lineWidth = 2.5;
      ctx.shadowColor = '#66f7ff';
      ctx.shadowBlur = 14;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_SIZE * 1.25, 0, Math.PI * 2);
      ctx.stroke();
      ctx.shadowBlur = 0;
    }

    // Glow
    ctx.shadowColor = pColor;
    ctx.shadowBlur = isFlipping ? 25 : 12;

    // Phase burst: semi-transparent pulsing body
    if (phaseBurstTimer > 0) {
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(gameTime * 18);
    }

    // Body - diamond shape
    ctx.fillStyle = pColor;
    ctx.beginPath();
    ctx.moveTo(0, -PLAYER_SIZE);
    ctx.lineTo(PLAYER_SIZE * 0.7, 0);
    ctx.lineTo(0, PLAYER_SIZE);
    ctx.lineTo(-PLAYER_SIZE * 0.7, 0);
    ctx.closePath();
    ctx.fill();

    // Inner
    ctx.fillStyle = '#0a0a1a';
    ctx.beginPath();
    ctx.moveTo(0, -PLAYER_SIZE * 0.5);
    ctx.lineTo(PLAYER_SIZE * 0.35, 0);
    ctx.lineTo(0, PLAYER_SIZE * 0.5);
    ctx.lineTo(-PLAYER_SIZE * 0.35, 0);
    ctx.closePath();
    ctx.fill();

    ctx.globalAlpha = 1;
    ctx.shadowBlur = 0;
    ctx.restore();
  }

  // Particles
  for (const p of particles) {
    ctx.globalAlpha = p.life * 0.8;
    ctx.fillStyle = p.color;
    ctx.shadowColor = p.color;
    ctx.shadowBlur = p.type === 'burst' ? 8 : 6;
    if (p.type === 'burst') {
      // Round burst particles
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size * p.life, 0, Math.PI * 2);
      ctx.fill();
    } else {
      ctx.fillRect(p.x - p.size / 2, p.y - p.size / 2, p.size, p.size);
    }
    ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = 1;

  // Score popups
  for (const p of scorePopups) {
    ctx.globalAlpha = Math.min(1, p.life * 2);
    ctx.fillStyle = p.color;
    ctx.font = `bold ${Math.floor(16 * p.scale)}px system-ui`;
    ctx.textAlign = 'center';
    ctx.shadowColor = p.color;
    ctx.shadowBlur = 8;
    ctx.fillText(p.text, p.x, p.y);
    ctx.shadowBlur = 0;
  }
  ctx.globalAlpha = 1;

  // Touch ripples
  for (const r of touchRipples) {
    ctx.globalAlpha = r.life * 0.3;
    ctx.strokeStyle = '#00ffcc';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.arc(r.x, r.y, r.radius, 0, Math.PI * 2);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;

  ctx.restore();

  // Flash
  if (flashAlpha > 0) {
    const flashRgb = flashColor === '#cc88ff'
      ? '200, 136, 255'
      : flashColor === '#ffee00'
        ? '255, 238, 0'
        : flashColor === '#66f7ff'
          ? '102, 247, 255'
          : flashColor === '#00ccff'
            ? '0, 204, 255'
            : '0, 255, 204';
    ctx.fillStyle = `rgba(${flashRgb}, ${flashAlpha})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // HUD
  ctx.textAlign = 'center';

  if (state === 'playing' && !paused) {
    // Daily mode badge — top-center, above score
    if (dailyMode) {
      ctx.fillStyle = '#ff9933';
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.shadowColor = '#ff9933';
      ctx.shadowBlur = 5;
      ctx.fillText('DAILY \u00b7 ' + dailyDateLabel, canvas.width / 2, 16);
      ctx.shadowBlur = 0;
    }

    // Score
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui';
    ctx.fillText(String(displayScore), canvas.width / 2, 45);

    // Gravity indicator
    ctx.fillStyle = gravityDir > 0 ? '#00ffcc' : '#ff44ff';
    ctx.font = '14px system-ui';
    ctx.fillText(gravityDir > 0 ? '\u25BC GRAVITY DOWN' : '\u25B2 GRAVITY UP', canvas.width / 2, 70);

    const hudRight = canvas.width - 72;
    const hudTop = 24;
    if (shieldActive) {
      ctx.save();
      ctx.translate(hudRight - 18, hudTop + 8);
      ctx.strokeStyle = '#66f7ff';
      ctx.lineWidth = 3;
      ctx.shadowColor = '#66f7ff';
      ctx.shadowBlur = 10;
      ctx.beginPath();
      ctx.arc(0, 0, 10, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }
    if (slowMoTimer > 0) {
      const barW = 90;
      const barH = 8;
      const barX = hudRight - barW;
      const barY = shieldActive ? hudTop + 26 : hudTop + 4;
      ctx.fillStyle = 'rgba(200, 136, 255, 0.18)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = '#cc88ff';
      ctx.fillRect(barX, barY, barW * (slowMoTimer / SLOW_MO_DURATION), barH);
      ctx.strokeStyle = 'rgba(200, 136, 255, 0.5)';
      ctx.strokeRect(barX, barY, barW, barH);
    }
    if (magnetActive) {
      const barW = 90;
      const barH = 8;
      const barX = hudRight - barW;
      let barY = hudTop + 4;
      if (shieldActive) { barY += 22; }
      if (slowMoTimer > 0) { barY += 22; }
      ctx.fillStyle = 'rgba(255, 238, 0, 0.15)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = '#ffee00';
      ctx.fillRect(barX, barY, barW * (magnetTimer / MAGNET_DURATION), barH);
      ctx.strokeStyle = 'rgba(255, 238, 0, 0.4)';
      ctx.strokeRect(barX, barY, barW, barH);
      ctx.font = '10px system-ui';
      ctx.fillStyle = '#ffee00';
      ctx.textAlign = 'right';
      ctx.fillText('MAGNET', barX - 4, barY + 7);
      ctx.textAlign = 'center';
    }
    if (phaseBurstTimer > 0) {
      const barW = 90;
      const barH = 8;
      const barX = hudRight - barW;
      let barY = hudTop + 4;
      if (shieldActive) { barY += 22; }
      if (slowMoTimer > 0) { barY += 22; }
      if (magnetActive) { barY += 22; }
      ctx.fillStyle = 'rgba(0, 200, 255, 0.15)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = '#00ccff';
      ctx.shadowColor = '#00ccff';
      ctx.shadowBlur = 6;
      ctx.fillRect(barX, barY, barW * (phaseBurstTimer / PHASE_BURST_DURATION), barH);
      ctx.shadowBlur = 0;
      ctx.strokeStyle = 'rgba(0, 200, 255, 0.5)';
      ctx.strokeRect(barX, barY, barW, barH);
      ctx.font = '10px system-ui';
      ctx.fillStyle = '#00ccff';
      ctx.textAlign = 'right';
      ctx.fillText('PHASE', barX - 4, barY + 7);
      ctx.textAlign = 'center';
    }

    // Best score
    if (highScore > 0) {
      ctx.fillStyle = 'rgba(150, 150, 180, 0.3)';
      ctx.font = '12px system-ui';
      ctx.fillText(`BEST: ${highScore}`, canvas.width / 2, canvas.height - 15);
    }

    // Speedometer (bottom-left, small neon)
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(0,255,204,0.55)';
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 4;
    ctx.fillText('SPEED ' + (speed / BASE_SPEED).toFixed(1) + '\u00d7', 10, canvas.height - 10);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
  }

  // First-play touch hint
  if (touchHintActive && state === 'playing' && touchHintTimer > 0) {
    const hintFade = touchHintTimer > 0.5 ? 1 : Math.max(0, touchHintTimer / 0.5);
    const hcx = canvas.width / 2;
    const hcy = Math.floor(canvas.height * 0.72);
    ctx.globalAlpha = hintFade * 0.88;
    ctx.fillStyle = 'rgba(0,0,20,0.72)';
    ctx.fillRect(hcx - 112, hcy - 30, 224, 58);
    ctx.fillStyle = '#00ffcc';
    ctx.font = 'bold 14px system-ui';
    ctx.textAlign = 'center';
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 8;
    ctx.fillText('TAP to flip gravity', hcx, hcy - 4);
    ctx.shadowBlur = 0;
    ctx.fillStyle = 'rgba(102,247,255,0.8)';
    ctx.font = '12px system-ui';
    ctx.fillText('\u2191\u2193 Swipe for direction', hcx, hcy + 18);
    ctx.globalAlpha = 1;
  }

  // Pause overlay
  if (state === 'playing' && paused) {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.85)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    ctx.fillStyle = '#00ffcc';
    ctx.font = 'bold 36px system-ui';
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 15;
    ctx.fillText('PAUSED', cx, cy - 20);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#668899';
    ctx.font = '16px system-ui';
    ctx.fillText(`Score: ${displayScore}`, cx, cy + 20);

    ctx.fillStyle = '#445566';
    ctx.font = '14px system-ui';
    const pulse = 0.4 + Math.sin(Date.now() * 0.003) * 0.6;
    ctx.globalAlpha = pulse;
    ctx.fillText('TAP or press P to resume', cx, cy + 60);
    ctx.globalAlpha = 1;
  }

  // Countdown
  if (state === 'countdown') {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.6)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const scale = 1 + (1 - countdownTimer) * 0.5;
    ctx.globalAlpha = countdownTimer;
    ctx.fillStyle = '#00ffcc';
    ctx.font = `bold ${Math.floor(72 * scale)}px system-ui`;
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 30;
    ctx.fillText(String(countdownValue), cx, cy + 20);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#668899';
    ctx.font = '16px system-ui';
    ctx.fillText('GET READY', cx, cy - 60);
  }

  // Loading screen
  if (state === 'loading') {
    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    ctx.fillStyle = '#00ffcc';
    ctx.font = 'bold 36px system-ui';
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 15;
    ctx.fillText('GRAVITY DASH', cx, cy - 40);
    ctx.shadowBlur = 0;

    // Loading bar
    const barW = 200;
    const barH = 6;
    const barX = cx - barW / 2;
    const barY = cy + 10;
    ctx.fillStyle = 'rgba(0, 255, 204, 0.15)';
    ctx.fillRect(barX, barY, barW, barH);
    ctx.fillStyle = '#00ffcc';
    ctx.fillRect(barX, barY, barW * loadProgress, barH);

    ctx.fillStyle = '#445566';
    ctx.font = '14px system-ui';
    ctx.fillText('LOADING...', cx, cy + 40);
  }

  // Title screen
  if (state === 'title') {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.8)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    titleButtonRects = { play: null, achievements: null, daily: null };
    const roomyTitle = canvas.height >= 560;
    const titleRows = roomyTitle ? 5 : 3;

    // Title with subtle bob
    const titleBob = Math.sin(gameTime * 1.5) * 4;
    ctx.fillStyle = '#00ffcc';
    ctx.font = 'bold 44px system-ui';
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 20;
    ctx.fillText('GRAVITY DASH', cx, cy - 50 + titleBob);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#668899';
    ctx.font = '16px system-ui';
    ctx.fillText('Flip gravity to dodge obstacles', cx, cy);

    ctx.fillStyle = '#556677';
    ctx.font = '14px system-ui';
    ctx.fillText('TAP / SPACE to flip gravity', cx, cy + 30);
    if (roomyTitle) {
      ctx.fillText('P / ESC to pause', cx, cy + 50);
    }

    // Button layout: PLAY (top), DAILY CHALLENGE, optional score line, ACHIEVEMENTS
    const titlePanelH = 26 + 16 + titleRows * 20;
    const btnH = roomyTitle ? 38 : 34;
    const showScoreInfo = roomyTitle;
    const scoreInfoLineH = showScoreInfo ? 22 : 0;
    const btnGap = 8;
    // Three buttons: PLAY + gap + DAILY + scoreInfo + gap + ACHIEVEMENTS
    const btnsBlockH = btnH + btnGap + btnH + scoreInfoLineH + btnGap + btnH;
    const hintBottom = (roomyTitle ? cy + 50 : cy + 30) + 14;
    const stackTop = Math.max(hintBottom, canvas.height - 8 - btnsBlockH - 8 - titlePanelH);

    const playBtnY  = stackTop;
    const dailyBtnY = stackTop + btnH + btnGap;
    const scoreInfoBaseY = dailyBtnY + btnH + 4;
    const achBtnY   = dailyBtnY + btnH + scoreInfoLineH + btnGap;
    const titleLbY  = achBtnY + btnH + 8;
    const btnW = 230;

    // PLAY button (index 0)
    const playRect = { x: cx - btnW / 2, y: playBtnY, w: btnW, h: btnH };
    drawNeonButton(playRect.x, playRect.y, playRect.w, playRect.h, 'PLAY', menuSelectedIndex === 0 && !harnessMode);
    if (menuSelectedIndex === 0 && !harnessMode) drawFocusRing(playRect.x, playRect.y, playRect.w, playRect.h);

    // Daily challenge button (index 1)
    const todayScore = getDailyLocalScore();
    const dailyLabel = todayScore !== null
      ? 'DAILY \u00b7 YOUR SCORE: ' + todayScore
      : 'DAILY CHALLENGE';
    const dailyRect = { x: cx - btnW / 2, y: dailyBtnY, w: btnW, h: btnH };
    drawDailyButton(dailyRect.x, dailyRect.y, dailyRect.w, dailyRect.h, dailyLabel);
    if (menuSelectedIndex === 1 && !harnessMode) drawFocusRing(dailyRect.x, dailyRect.y, dailyRect.w, dailyRect.h);

    // Score info line (roomy screens only)
    if (showScoreInfo) {
      const infoText = todayScore !== null
        ? `Today: ${todayScore} \u00b7 Best ever: ${highScore > 0 ? highScore : '\u2014'}`
        : (highScore > 0 ? `Best ever: ${highScore}` : null);
      if (infoText) {
        ctx.fillStyle = 'rgba(255,153,51,0.6)';
        ctx.font = '11px system-ui';
        ctx.textAlign = 'center';
        ctx.fillText(infoText, cx, scoreInfoBaseY + 12);
      }
    }

    // Achievements button (index 2)
    const achRect = { x: cx - btnW / 2, y: achBtnY, w: btnW, h: btnH };
    drawNeonButton(achRect.x, achRect.y, achRect.w, achRect.h, 'ACHIEVEMENTS', false);
    if (menuSelectedIndex === 2 && !harnessMode) drawFocusRing(achRect.x, achRect.y, achRect.w, achRect.h);
    titleButtonRects = { play: playRect, achievements: achRect, daily: dailyRect };

    // Top leaderboard panel
    drawLeaderboardPanel(cx, titleLbY, titleRows);

    if (highScore > 0 && titleLbY + titlePanelH + 18 < canvas.height) {
      ctx.fillStyle = '#334455';
      ctx.font = '14px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(`Best: ${highScore}`, cx, titleLbY + titlePanelH + 18);
    }
  }

  if (state === 'achievements') {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.8)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const titleBob = Math.sin(gameTime * 1.5) * 4;
    ctx.fillStyle = '#00ffcc';
    ctx.font = 'bold 44px system-ui';
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 20;
    ctx.fillText('GRAVITY DASH', cx, cy - 50 + titleBob);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#668899';
    ctx.font = '16px system-ui';
    ctx.fillText('Flip gravity to dodge obstacles', cx, cy);
    ctx.fillStyle = '#556677';
    ctx.font = '14px system-ui';
    ctx.fillText('TAP / SPACE to flip gravity', cx, cy + 30);
    ctx.fillText('P / ESC to pause', cx, cy + 50);
    drawAchievementGallery();
  }

  // Game Over screen
  if (state === 'gameover') {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.75)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    // Daily mode badge above GAME OVER
    if (dailyMode) {
      ctx.fillStyle = '#ff9933';
      ctx.font = 'bold 13px system-ui';
      ctx.textAlign = 'center';
      ctx.shadowColor = '#ff9933';
      ctx.shadowBlur = 8;
      ctx.fillText('DAILY CHALLENGE \u00b7 ' + dailyDateLabel, cx, cy - 62);
      ctx.shadowBlur = 0;
    }

    ctx.fillStyle = '#ff4455';
    ctx.font = 'bold 40px system-ui';
    ctx.shadowColor = '#ff4455';
    ctx.shadowBlur = 15;
    ctx.fillText('GAME OVER', cx, dailyMode ? cy - 36 : cy - 40);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui';
    ctx.fillText(`Score: ${displayScore}`, cx, cy + 10);

    if (showNewHighBanner && displayScore >= highScore) {
      ctx.fillStyle = '#ffcc00';
      ctx.font = 'bold 18px system-ui';
      ctx.shadowColor = '#ffcc00';
      ctx.shadowBlur = 10;
      ctx.fillText('NEW HIGH SCORE!', cx, cy + 50);
      ctx.shadowBlur = 0;
    }

    if (dailyMode) {
      // No shields notice (replaces the ad offer button area)
      ctx.fillStyle = 'rgba(255,153,51,0.65)';
      ctx.font = '12px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText('Daily Challenge \u2014 no shields', cx, cy + 75);
    }

    ctx.fillStyle = '#668899';
    ctx.font = '14px system-ui';
    const pulse = 0.4 + Math.sin(Date.now() * 0.003) * 0.6;
    ctx.globalAlpha = pulse;
    ctx.fillText('TAP TO PLAY AGAIN', cx, dailyMode ? cy + 95 : cy + 100);
    ctx.globalAlpha = 1;

    // Leaderboard panel — daily or all-time
    const goLbStartY = cy + (dailyMode ? 112 : 118);
    const goAvailH = canvas.height - goLbStartY - 8;
    const goMaxRows = Math.max(3, Math.min(10, Math.floor((goAvailH - 42) / 20)));
    if (dailyMode) {
      drawDailyLeaderboardPanel(cx, goLbStartY, goMaxRows);
    } else {
      drawLeaderboardPanel(cx, goLbStartY, goMaxRows);
    }
  }

  drawAchievementToast();
  endMenuNavFrame();

  requestAnimationFrame(loop);
}

requestAnimationFrame(loop);

// =============================================================================
// QA Harness — activated by ?_harness=1
// Exposes window.__harness matching Shatter Drift's Harness interface contract.
// =============================================================================
function createHarness() {
  const FIXED_DT = 1 / 60;
  const HARNESS_W = 800;
  const HARNESS_H = 600;

  // Invariant tracking (reset alongside game state)
  let _lastScore = 0;
  let _aliveWentFalse = false;

  // --- Utilities ---
  function _roundFloat(v) { return Math.round(v * 1e6) / 1e6; }
  function _canonicalise(val) {
    if (val === null || val === undefined) return val;
    if (typeof val === 'boolean') return val;
    if (typeof val === 'number') {
      if (Number.isNaN(val)) return '__NaN__';
      if (!Number.isFinite(val)) return '__Inf__';
      return _roundFloat(val);
    }
    if (Array.isArray(val)) return val.map(_canonicalise);
    if (typeof val === 'object') {
      const keys = Object.keys(val).filter(k => !/time|timestamp|Date/i.test(k)).sort();
      const out = {};
      for (const k of keys) out[k] = _canonicalise(val[k]);
      return out;
    }
    return val;
  }
  function _hasNaN(val) {
    if (typeof val === 'number') return Number.isNaN(val);
    if (Array.isArray(val)) return val.some(_hasNaN);
    if (val !== null && typeof val === 'object') return Object.values(val).some(_hasNaN);
    return false;
  }

  // --- State snapshot ---
  function _getState() {
    return {
      tick: _harnessTickCount,
      alive: state === 'playing',
      score,
      distance,
      playerX,
      playerY,
      playerVY,
      gravityDir,
      obstacles: obstacles.map(o => ({ x: o.x, gapY: o.gapY, gapW: o.gapH, passed: o.scored })),
      orbs: scoreOrbs.map(o => ({ x: o.x, y: o.y })),
      powerups: powerUps.map(p => ({ x: p.x, y: p.y, type: p.type })),
      shieldActive,
      slowMoTime: slowMoTimer,
      magnetTime: magnetTimer,
      spikes: spikes.map(s => ({ x: s.x, bobPhase: s.bobPhase, scored: s.scored })),
      phaseBurstTime: phaseBurstTimer,
    };
  }

  // Reuse hashStr (FNV-1a already in file) for state hash
  function _computeHash() {
    return '0x' + hashStr(JSON.stringify(_canonicalise(_getState()))).toString(16).padStart(8, '0');
  }

  // --- Reset ---
  function _resetHarness(seed) {
    const s = seed !== undefined ? seed : 42;
    _harnessRng = makeMulberry32(s);
    _harnessTickCount = 0;
    gameTime = 0;
    canvas.width = HARNESS_W;
    canvas.height = HARNESS_H;
    harnessMode = true;
    resetGameState();
    state = 'playing';
    beginRunState();
    _lastScore = 0;
    _aliveWentFalse = false;
    return _getState();
  }

  // --- Headless tick (physics only, no rendering) ---
  function _tickGameplay(dt, actionBit) {
    if (state !== 'playing') return;

    if (actionBit === 1) flipGravity();
    if (state !== 'playing') return;

    runElapsed += dt;
    if (slowMoTimer > 0) slowMoTimer = Math.max(0, slowMoTimer - dt);
    if (phaseBurstTimer > 0) phaseBurstTimer = Math.max(0, phaseBurstTimer - dt);
    if (magnetTimer > 0) { magnetTimer = Math.max(0, magnetTimer - dt); magnetActive = magnetTimer > 0; }

    speed = BASE_SPEED + 50 * Math.log2(1 + distance * 0.08);
    const spdMult = getSpeedMultiplier();
    const aktSpd = speed * spdMult;

    playerVY += GRAVITY * gravityDir * dt;
    playerY += playerVY * dt;
    distance += aktSpd * dt * 0.01;
    score = Math.floor(distance) + scoreExtra;

    while (distance >= nextMarkerDist) nextMarkerDist += 100;
    if (graceTimer > 0) graceTimer -= dt;
    if (isFlipping) { flipTimer -= dt; if (flipTimer <= 0) isFlipping = false; }

    // Ceiling / floor
    if (playerY < PLAYER_SIZE) {
      playerY = PLAYER_SIZE + 2;
      if (handlePlayerHit(1)) return;
    }
    if (playerY > canvas.height - PLAYER_SIZE) {
      playerY = canvas.height - PLAYER_SIZE - 2;
      if (handlePlayerHit(-1)) return;
    }

    // Spawn obstacles
    obstacleTimer -= dt;
    if (obstacleTimer <= 0) {
      spawnObstacle();
      obstacleTimer = getBiomeObstacleInterval();
    }

    for (const obs of obstacles) obs.x -= aktSpd * dt;
    for (const pu of powerUps) { pu.x -= aktSpd * dt; pu.rotation += pu.spin * dt; }

    // Obstacle collision + scoring
    for (const obs of obstacles) {
      if (obs.x < -OBSTACLE_WIDTH * 2) continue;
      if (!obs.scored && obs.x + OBSTACLE_WIDTH < playerX) { obs.scored = true; scoreExtra += 10; }
      if (graceTimer <= 0 && playerX + PLAYER_SIZE * 0.6 > obs.x && playerX - PLAYER_SIZE * 0.6 < obs.x + OBSTACLE_WIDTH) {
        if (playerY - PLAYER_SIZE * 0.6 < obs.gapY || playerY + PLAYER_SIZE * 0.6 > obs.gapY + obs.gapH) {
          if (handlePlayerHit(playerY < obs.gapY ? 1 : -1)) return;
        }
      }
    }

    // Powerup collection (uses gameTime for bob — deterministic since gameTime is reset to 0)
    for (let i = powerUps.length - 1; i >= 0; i--) {
      const pu = powerUps[i];
      const bobY = pu.y + Math.sin(gameTime * 4 + pu.bobOffset) * 4;
      const dx = playerX - pu.x, dy2 = playerY - bobY;
      const pr = PLAYER_SIZE * 0.75 + pu.size;
      if (dx * dx + dy2 * dy2 <= pr * pr) { collectPowerUp(pu); powerUps.splice(i, 1); }
    }

    obstacles = obstacles.filter(o => o.x > -OBSTACLE_WIDTH * 2);
    powerUps = powerUps.filter(p => p.x > -POWER_UP_SIZE * 3);

    // Score orbs
    orbTimer -= dt;
    if (orbTimer <= 0) {
      addScoreOrb(canvas.width + 20, 80 + rng() * (canvas.height - 160));
      orbTimer = 1.8 + rng() * 1.5;
    }
    for (let i = scoreOrbs.length - 1; i >= 0; i--) {
      const orb = scoreOrbs[i];
      orb.x -= aktSpd * dt;
      if (magnetActive) {
        const odx = playerX - orb.x, ody = playerY - orb.y;
        const od = Math.sqrt(odx * odx + ody * ody);
        if (od < 120 && od > 1) { orb.x += (odx / od) * 220 * dt; orb.y += (ody / od) * 220 * dt; }
      }
      const odx = playerX - orb.x, ody = playerY - orb.y;
      if (odx * odx + ody * ody < (PLAYER_SIZE + 8) * (PLAYER_SIZE + 8)) {
        scoreExtra += 3; scoreOrbs.splice(i, 1); continue;
      }
      if (orb.x < -20) scoreOrbs.splice(i, 1);
    }

    // Laser gates (active from score 500+)
    if (score >= 500) {
      laserTimer -= dt;
      if (laserTimer <= 0) { spawnLaser(); laserTimer = getBiomeLaserInterval(); }
    }
    for (let i = laserGates.length - 1; i >= 0; i--) {
      const laser = laserGates[i];
      laser.x -= aktSpd * dt;
      laser.phaseTimer -= dt;
      if (laser.phaseTimer <= 0) { laser.phase = laser.phase === 'on' ? 'off' : 'on'; laser.phaseTimer = laser.phase === 'on' ? 1.5 : 1.0; }
      if (laser.x < -OBSTACLE_WIDTH * 2) { laserGates.splice(i, 1); continue; }
      if (!laser.scored && laser.x + OBSTACLE_WIDTH < playerX) { laser.scored = true; scoreExtra += 10; }
      if (graceTimer <= 0 && playerX + PLAYER_SIZE * 0.6 > laser.x && playerX - PLAYER_SIZE * 0.6 < laser.x + OBSTACLE_WIDTH) {
        const outside = playerY - PLAYER_SIZE * 0.6 < laser.gapY || playerY + PLAYER_SIZE * 0.6 > laser.gapY + laser.gapH;
        const hitBeam = laser.phase === 'on' && Math.abs(playerY - laser.beamY) < laser.beamH / 2 + PLAYER_SIZE * 0.5;
        if (outside || hitBeam) {
          if (handlePlayerHit((outside && playerY < laser.gapY + laser.gapH / 2) || hitBeam ? 1 : -1)) return;
        }
      }
    }

    // Gravity wells (active from score 1000+)
    if (score >= 1000) {
      wellTimer -= dt;
      if (wellTimer <= 0) { spawnWell(); wellTimer = getBiomeWellInterval(); }
    }
    for (let i = gravityWells.length - 1; i >= 0; i--) {
      const well = gravityWells[i];
      well.x -= aktSpd * dt;
      if (well.x < -150) { gravityWells.splice(i, 1); continue; }
      const wdx = well.x - playerX, wdy = well.y - playerY;
      const wd = Math.sqrt(wdx * wdx + wdy * wdy);
      if (wd < well.radius * 2.5 && wd > 1) {
        playerVY += (wdy / wd) * well.pullStrength * Math.max(0, 1 - wd / (well.radius * 2.5)) * dt;
      }
    }

    // Moving spikes (harness)
    for (let i = spikes.length - 1; i >= 0; i--) {
      const sp = spikes[i];
      sp.x -= aktSpd * dt;
      sp.bobPhase += (Math.PI * 2 / sp.bobPeriod) * dt;
      if (sp.x < -OBSTACLE_WIDTH * 2) { spikes.splice(i, 1); continue; }
      if (!sp.scored && sp.x + OBSTACLE_WIDTH < playerX) { sp.scored = true; scoreExtra += 20; }
      if (graceTimer <= 0 && playerX + PLAYER_SIZE * 0.6 > sp.x && playerX - PLAYER_SIZE * 0.6 < sp.x + OBSTACLE_WIDTH) {
        const spY = sp.centerY + Math.sin(sp.bobPhase) * sp.bobAmp;
        const dy = playerY - spY;
        if (dy * dy < SPIKE_HITBOX_RADIUS * SPIKE_HITBOX_RADIUS) {
          if (handlePlayerHit(dy > 0 ? -1 : 1)) return;
        }
      }
    }
  }

  // --- Step n ticks ---
  function _stepN(n, action) {
    const actionFn = typeof action === 'function' ? action : (_t) => (typeof action === 'number' ? action : 0);
    for (let i = 0; i < n; i++) {
      const a = actionFn(_harnessTickCount);
      _tickGameplay(FIXED_DT, a ? 1 : 0);
      gameTime += FIXED_DT;
      _harnessTickCount++;
      if (state !== 'playing') _aliveWentFalse = true;
      if (score > _lastScore) _lastScore = score;
    }
    return _getState();
  }

  // --- Invariants ---
  function _runInvariants() {
    const st = _getState();
    const res = [];
    const nanOk = !_hasNaN(st);
    res.push({ name: 'no-nan-in-state', ok: nanOk, msg: nanOk ? undefined : 'NaN detected in state object' });
    const scoreOk = st.score >= _lastScore;
    res.push({ name: 'score-monotonic', ok: scoreOk, msg: scoreOk ? undefined : `score decreased: ${_lastScore} → ${st.score}` });
    if (!st.alive) _aliveWentFalse = true;
    const aliveOk = !(_aliveWentFalse && st.alive);
    res.push({ name: 'alive-is-one-way', ok: aliveOk, msg: aliveOk ? undefined : 'alive flipped from false back to true without reset()' });
    const distOk = st.distance >= 0;
    res.push({ name: 'distance-non-negative', ok: distOk, msg: distOk ? undefined : `distance is negative: ${st.distance}` });
    _lastScore = st.score;
    return res;
  }

  // --- Canned scripts ---
  const SCRIPTS = {
    'idle-60s'() {
      _resetHarness(42);
      const st = _stepN(3600, 0);
      return { state: st, invariants: _runInvariants(), ticks: 3600 };
    },
    'survive-30s'() {
      _resetHarness(42);
      const switchEvery = 30; // flip every 30 ticks (~0.5s)
      const actionFn = (tick) => Math.floor(tick / switchEvery) % 2 === 0 ? 0 : 1;
      const st = _stepN(1800, actionFn);
      return { state: st, invariants: _runInvariants(), ticks: 1800 };
    },
    'determinism'() {
      const TICKS = 1800;
      const switchEvery = 30;
      // Pre-compute action tape so both runs see identical sequence
      const tape = Array.from({ length: TICKS }, (_, t) => Math.floor(t / switchEvery) % 2 === 0 ? 0 : 1);
      const actionFn = (t) => tape[t];

      // Run A
      _resetHarness(42);
      _stepN(TICKS, actionFn);
      const hashA = _computeHash();
      const stateA = _getState();

      // Run B — identical seed + tape
      _resetHarness(42);
      _stepN(TICKS, actionFn);
      const hashB = _computeHash();

      const deterOk = hashA === hashB;
      return {
        state: stateA,
        invariants: [
          ..._runInvariants(),
          { name: 'determinism-check', ok: deterOk, msg: deterOk ? `hash ${hashA} matches` : `hash mismatch: A=${hashA} B=${hashB} — sim is non-deterministic` },
        ],
        ticks: TICKS,
      };
    },
  };

  return {
    reset(seed) { return _resetHarness(seed); },
    step(n, action) { return _stepN(n, action); },
    getState() { return _getState(); },
    getStateHash() { return _computeHash(); },
    invariants() { return _runInvariants(); },
    runScript(name) {
      const s = SCRIPTS[name];
      if (!s) throw new Error(`Unknown harness script: "${name}". Available: ${Object.keys(SCRIPTS).join(', ')}`);
      return s();
    },
    listScripts() { return Object.keys(SCRIPTS); },
  };
}

// Boot wiring — runs after all game functions are defined
if (new URLSearchParams(location.search).get('_harness') === '1') {
  harnessMode = true;
  _harnessRng = makeMulberry32(42);
  // Skip the loading screen so the harness controls state from the start
  loadProgress = 1;
  loadComplete = true;
  state = 'title';
  window.__harness = createHarness();
  window.__harnessReady = true;
  console.log('[harness] ready, scripts:', window.__harness.listScripts().join(', '));
}

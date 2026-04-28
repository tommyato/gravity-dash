// Deterministic QA harness — activated by ?_harness=1.
//
// Mirrors the Shatter Drift Harness contract (reset/step/getState/getStateHash/
// invariants/runScript/listScripts) so the same QA scripts run cross-game.
// Gameplay functions are injected at construction so this module stays free of
// circular deps with main.ts (which owns those functions).

import { S } from "./state";
import { hashStr, makeMulberry32, rng } from "./utils";
import { canvas } from "./dom";
import {
  BASE_SPEED, GRAVITY, OBSTACLE_WIDTH, PLAYER_SIZE, POWER_UP_SIZE, SPIKE_HITBOX_RADIUS,
} from "./constants";
import {
  getBiomeObstacleInterval, getBiomeLaserInterval, getBiomeWellInterval,
} from "./biomes";

export interface HarnessDeps {
  resetGameState: () => void;
  beginRunState: () => void;
  flipGravity: () => void;
  getSpeedMultiplier: () => number;
  handlePlayerHit: (sign: number) => boolean;
  spawnObstacle: () => void;
  spawnLaser: () => void;
  spawnWell: () => void;
  addScoreOrb: (x: number, y: number) => void;
  collectPowerUp: (pu: any) => void;
}

export function createHarness(deps: HarnessDeps) {
  const {
    resetGameState, beginRunState, flipGravity, getSpeedMultiplier,
    handlePlayerHit, spawnObstacle, spawnLaser, spawnWell, addScoreOrb, collectPowerUp,
  } = deps;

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
      tick: S._harnessTickCount,
      alive: S.state === 'playing',
      score: S.score,
      distance: S.distance,
      playerX: S.playerX,
      playerY: S.playerY,
      playerVY: S.playerVY,
      gravityDir: S.gravityDir,
      obstacles: S.obstacles.map(o => ({ x: o.x, gapY: o.gapY, gapW: o.gapH, passed: o.scored })),
      orbs: S.scoreOrbs.map(o => ({ x: o.x, y: o.y })),
      powerups: S.powerUps.map(p => ({ x: p.x, y: p.y, type: p.type })),
      shieldActive: S.shieldActive,
      slowMoTime: S.slowMoTimer,
      magnetTime: S.magnetTimer,
      spikes: S.spikes.map(s => ({ x: s.x, bobPhase: s.bobPhase, scored: s.scored })),
      phaseBurstTime: S.phaseBurstTimer,
    };
  }

  // Reuse hashStr (FNV-1a already in utils) for state hash
  function _computeHash() {
    return '0x' + hashStr(JSON.stringify(_canonicalise(_getState()))).toString(16).padStart(8, '0');
  }

  // --- Reset ---
  function _resetHarness(seed) {
    const s = seed !== undefined ? seed : 42;
    S._harnessRng = makeMulberry32(s);
    S._harnessTickCount = 0;
    S.gameTime = 0;
    canvas.width = HARNESS_W;
    canvas.height = HARNESS_H;
    S.harnessMode = true;
    resetGameState();
    S.state = 'playing';
    beginRunState();
    _lastScore = 0;
    _aliveWentFalse = false;
    return _getState();
  }

  // --- Headless tick (physics only, no rendering) ---
  function _tickGameplay(dt, actionBit) {
    if (S.state !== 'playing') return;

    if (actionBit === 1) flipGravity();
    if (S.state !== 'playing') return;

    S.runElapsed += dt;
    if (S.slowMoTimer > 0) S.slowMoTimer = Math.max(0, S.slowMoTimer - dt);
    if (S.phaseBurstTimer > 0) S.phaseBurstTimer = Math.max(0, S.phaseBurstTimer - dt);
    if (S.magnetTimer > 0) { S.magnetTimer = Math.max(0, S.magnetTimer - dt); S.magnetActive = S.magnetTimer > 0; }

    S.speed = BASE_SPEED + 50 * Math.log2(1 + S.distance * 0.08);
    const spdMult = getSpeedMultiplier();
    const aktSpd = S.speed * spdMult;

    S.playerVY += GRAVITY * S.gravityDir * dt;
    S.playerY += S.playerVY * dt;
    S.distance += aktSpd * dt * 0.01;
    S.score = Math.floor(S.distance) + S.scoreExtra;

    while (S.distance >= S.nextMarkerDist) S.nextMarkerDist += 100;
    if (S.graceTimer > 0) S.graceTimer -= dt;
    if (S.isFlipping) { S.flipTimer -= dt; if (S.flipTimer <= 0) S.isFlipping = false; }

    // Ceiling / floor
    if (S.playerY < PLAYER_SIZE) {
      S.playerY = PLAYER_SIZE + 2;
      if (handlePlayerHit(1)) return;
    }
    if (S.playerY > canvas.height - PLAYER_SIZE) {
      S.playerY = canvas.height - PLAYER_SIZE - 2;
      if (handlePlayerHit(-1)) return;
    }

    // Spawn obstacles
    S.obstacleTimer -= dt;
    if (S.obstacleTimer <= 0) {
      spawnObstacle();
      S.obstacleTimer = getBiomeObstacleInterval();
    }

    for (const obs of S.obstacles) obs.x -= aktSpd * dt;
    for (const pu of S.powerUps) { pu.x -= aktSpd * dt; pu.rotation += pu.spin * dt; }

    // Obstacle collision + scoring
    for (const obs of S.obstacles) {
      if (obs.x < -OBSTACLE_WIDTH * 2) continue;
      if (!obs.scored && obs.x + OBSTACLE_WIDTH < S.playerX) { obs.scored = true; S.scoreExtra += 10; }
      if (S.graceTimer <= 0 && S.playerX + PLAYER_SIZE * 0.6 > obs.x && S.playerX - PLAYER_SIZE * 0.6 < obs.x + OBSTACLE_WIDTH) {
        if (S.playerY - PLAYER_SIZE * 0.6 < obs.gapY || S.playerY + PLAYER_SIZE * 0.6 > obs.gapY + obs.gapH) {
          if (handlePlayerHit(S.playerY < obs.gapY ? 1 : -1)) return;
        }
      }
    }

    // Powerup collection (uses gameTime for bob — deterministic since gameTime is reset to 0)
    for (let i = S.powerUps.length - 1; i >= 0; i--) {
      const pu = S.powerUps[i];
      const bobY = pu.y + Math.sin(S.gameTime * 4 + pu.bobOffset) * 4;
      const dx = S.playerX - pu.x, dy2 = S.playerY - bobY;
      const pr = PLAYER_SIZE * 0.75 + pu.size;
      if (dx * dx + dy2 * dy2 <= pr * pr) { collectPowerUp(pu); S.powerUps.splice(i, 1); }
    }

    S.obstacles = S.obstacles.filter(o => o.x > -OBSTACLE_WIDTH * 2);
    S.powerUps = S.powerUps.filter(p => p.x > -POWER_UP_SIZE * 3);

    // Score orbs
    S.orbTimer -= dt;
    if (S.orbTimer <= 0) {
      addScoreOrb(canvas.width + 20, 80 + rng() * (canvas.height - 160));
      S.orbTimer = 1.8 + rng() * 1.5;
    }
    for (let i = S.scoreOrbs.length - 1; i >= 0; i--) {
      const orb = S.scoreOrbs[i];
      orb.x -= aktSpd * dt;
      if (S.magnetActive) {
        const odx = S.playerX - orb.x, ody = S.playerY - orb.y;
        const od = Math.sqrt(odx * odx + ody * ody);
        if (od < 120 && od > 1) { orb.x += (odx / od) * 220 * dt; orb.y += (ody / od) * 220 * dt; }
      }
      const odx = S.playerX - orb.x, ody = S.playerY - orb.y;
      if (odx * odx + ody * ody < (PLAYER_SIZE + 8) * (PLAYER_SIZE + 8)) {
        S.scoreExtra += 3; S.scoreOrbs.splice(i, 1); continue;
      }
      if (orb.x < -20) S.scoreOrbs.splice(i, 1);
    }

    // Laser gates (active from score 500+)
    if (S.score >= 500) {
      S.laserTimer -= dt;
      if (S.laserTimer <= 0) { spawnLaser(); S.laserTimer = getBiomeLaserInterval(); }
    }
    for (let i = S.laserGates.length - 1; i >= 0; i--) {
      const laser = S.laserGates[i];
      laser.x -= aktSpd * dt;
      laser.phaseTimer -= dt;
      if (laser.phaseTimer <= 0) { laser.phase = laser.phase === 'on' ? 'off' : 'on'; laser.phaseTimer = laser.phase === 'on' ? 1.5 : 1.0; }
      if (laser.x < -OBSTACLE_WIDTH * 2) { S.laserGates.splice(i, 1); continue; }
      if (!laser.scored && laser.x + OBSTACLE_WIDTH < S.playerX) { laser.scored = true; S.scoreExtra += 10; }
      if (S.graceTimer <= 0 && S.playerX + PLAYER_SIZE * 0.6 > laser.x && S.playerX - PLAYER_SIZE * 0.6 < laser.x + OBSTACLE_WIDTH) {
        const outside = S.playerY - PLAYER_SIZE * 0.6 < laser.gapY || S.playerY + PLAYER_SIZE * 0.6 > laser.gapY + laser.gapH;
        const hitBeam = laser.phase === 'on' && Math.abs(S.playerY - laser.beamY) < laser.beamH / 2 + PLAYER_SIZE * 0.5;
        if (outside || hitBeam) {
          if (handlePlayerHit((outside && S.playerY < laser.gapY + laser.gapH / 2) || hitBeam ? 1 : -1)) return;
        }
      }
    }

    // Gravity wells (active from score 1000+)
    if (S.score >= 1000) {
      S.wellTimer -= dt;
      if (S.wellTimer <= 0) { spawnWell(); S.wellTimer = getBiomeWellInterval(); }
    }
    for (let i = S.gravityWells.length - 1; i >= 0; i--) {
      const well = S.gravityWells[i];
      well.x -= aktSpd * dt;
      if (well.x < -150) { S.gravityWells.splice(i, 1); continue; }
      const wdx = well.x - S.playerX, wdy = well.y - S.playerY;
      const wd = Math.sqrt(wdx * wdx + wdy * wdy);
      if (wd < well.radius * 2.5 && wd > 1) {
        S.playerVY += (wdy / wd) * well.pullStrength * Math.max(0, 1 - wd / (well.radius * 2.5)) * dt;
      }
    }

    // Moving spikes (harness)
    for (let i = S.spikes.length - 1; i >= 0; i--) {
      const sp = S.spikes[i];
      sp.x -= aktSpd * dt;
      sp.bobPhase += (Math.PI * 2 / sp.bobPeriod) * dt;
      if (sp.x < -OBSTACLE_WIDTH * 2) { S.spikes.splice(i, 1); continue; }
      if (!sp.scored && sp.x + OBSTACLE_WIDTH < S.playerX) { sp.scored = true; S.scoreExtra += 20; }
      if (S.graceTimer <= 0 && S.playerX + PLAYER_SIZE * 0.6 > sp.x && S.playerX - PLAYER_SIZE * 0.6 < sp.x + OBSTACLE_WIDTH) {
        const spY = sp.centerY + Math.sin(sp.bobPhase) * sp.bobAmp;
        const dy = S.playerY - spY;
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
      const a = actionFn(S._harnessTickCount);
      _tickGameplay(FIXED_DT, a ? 1 : 0);
      S.gameTime += FIXED_DT;
      S._harnessTickCount++;
      if (S.state !== 'playing') _aliveWentFalse = true;
      if (S.score > _lastScore) _lastScore = S.score;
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

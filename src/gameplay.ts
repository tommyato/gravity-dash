// Player physics, collision, spawn helpers, and achievement progress.
//
// Combined into one module because the call graph is dense:
// collectPowerUp → checkAchievementProgress; handlePlayerHit → absorbHit →
// spawnShieldBreakParticles → addScorePopup; spawnObstacle → spawnSpike +
// spawnPowerUp. Splitting into player/world/powerups would force a circular
// import or a redundant deps object.
//
// gameOver lives here because handlePlayerHit calls it; we accept a callback
// from main.ts (setGameOverCallback) so this module stays free of lifecycle.ts.

import { S } from "./state";
import { ctx, canvas } from "./dom";
import { rng } from "./utils";
import {
  GRAVITY, PLAYER_SIZE, GAP_MIN, GAP_MAX, OBSTACLE_WIDTH, BASE_SPEED,
  FLIP_GRACE_MS, MAX_PARTICLES, POWER_UP_SIZE, POWER_UP_SPAWN_CHANCE,
  SLOW_MO_DURATION, MAGNET_DURATION, PHASE_BURST_DURATION,
} from "./constants";
import { BIOME_OBSTACLE_CONFIG, BIOMES } from "./biomes";
import {
  unlockAchievement, incrementAchievementCounter, getAchievementCounter,
} from "./achievements";
import { addScorePopup } from "./render";
import {
  playFlipSound, playShieldBreakSound,
  playShieldPickupSound, playSlowMoSound, playMagnetSound, playPhaseBurstSound,
} from "./audio";

// Lifecycle.ts wires this up at boot so handlePlayerHit can trigger gameOver
// without main.ts having to know about player physics.
let _gameOver: () => void = () => {};
export function setGameOverCallback(fn: () => void) { _gameOver = fn; }

export function flipGravity() {
  if (S.state !== 'playing' || S.paused) return;
  S.flipCount++;
  S.gravityDir *= -1;
  S.isFlipping = true;
  S.flipTimer = 0.3;
  S.graceTimer = FLIP_GRACE_MS / 1000;
  S.playerVY = S.gravityDir * -300;

  playFlipSound();
  if (navigator.vibrate) navigator.vibrate(20);
  if (S.touchHintActive) S.touchHintActive = false;

  // Flip particles
  const count = Math.min(12, MAX_PARTICLES - S.particles.length);
  for (let i = 0; i < count; i++) {
    S.particles.push({
      x: S.playerX, y: S.playerY,
      vx: (Math.random() - 0.5) * 5,
      vy: -S.gravityDir * (2 + Math.random() * 5),
      life: 1, decay: 0.025 + Math.random() * 0.015,
      size: 2 + Math.random() * 3,
      color: S.gravityDir > 0 ? '#00ffcc' : '#ff44ff',
      type: 'spark',
    });
  }
}

export function spawnObstacle() {
  const spikeChance = BIOME_OBSTACLE_CONFIG[S.currentBiomeIndex]?.spikeChance ?? 0;
  if (rng() < spikeChance) {
    spawnSpike();
    return;
  }
  const gapSize = GAP_MIN + rng() * (GAP_MAX - GAP_MIN);
  // Progressive difficulty: gap narrows with log curve, not linear
  const difficultyFactor = Math.log2(1 + (S.speed - BASE_SPEED) * 0.01);
  const adjustedGap = Math.max(95, gapSize - difficultyFactor * 20);
  const gapY = 80 + rng() * (canvas.height - 160 - adjustedGap);

  const obstacle = {
    x: canvas.width + OBSTACLE_WIDTH,
    gapY,
    gapH: adjustedGap,
    scored: false,
    color: `hsl(${(S.distance * 0.5) % 360}, 60%, 50%)`,
    glow: `hsl(${(S.distance * 0.5) % 360}, 70%, 60%)`,
  };
  S.obstacles.push(obstacle);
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
  S.powerUps.push({
    type,
    x: obstacle.x + OBSTACLE_WIDTH * 0.5,
    y,
    size: POWER_UP_SIZE,
    rotation: rng() * Math.PI * 2,
    spin: (rng() > 0.5 ? 1 : -1) * (1.4 + rng() * 1.6),
    bobOffset: rng() * Math.PI * 2,
  });
}

export function getSpeedMultiplier() {
  if (S.slowMoTimer > 0) {
    return 0.6;
  }
  return 1;
}

function spawnShieldBreakParticles(x, y, color) {
  const burstCount = Math.min(18, MAX_PARTICLES - S.particles.length);
  for (let i = 0; i < burstCount; i++) {
    const angle = (i / burstCount) * Math.PI * 2 + Math.random() * 0.4;
    const velocity = 2 + Math.random() * 5;
    S.particles.push({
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
  S.shieldActive = false;
  S.runHadAbsorb = true;
  incrementAchievementCounter('shieldhits');
  S.graceTimer = 0.45;
  S.gravityDir = normalY < 0 ? -1 : 1;
  S.playerVY = normalY * 320;
  S.isFlipping = true;
  S.flipTimer = 0.18;
  S.flashColor = '#66f7ff';
  S.flashAlpha = 0.22;
  S.screenShake = Math.max(S.screenShake, 0.55);
  playShieldBreakSound();
  spawnShieldBreakParticles(S.playerX, S.playerY, '#66f7ff');
  addScorePopup(S.playerX, S.playerY - 24, 'SHIELD BREAK', '#66f7ff');
}

export function handlePlayerHit(normalY) {
  if (S.phaseBurstTimer > 0) return false;
  if (S.shieldActive) {
    absorbHit(normalY);
    return false;
  }
  _gameOver();
  return true;
}

export function checkAchievementProgress() {
  if (S.runElapsed >= 30) unlockAchievement('FIRST_FLIGHT');
  if (S.speed / BASE_SPEED >= 3) unlockAchievement('SPEED_DEMON');
  if (S.score >= 500 && S.flipCount < 20) unlockAchievement('CENTURION');
  if (S.score >= 1000 && !S.runHadAbsorb) unlockAchievement('UNTOUCHABLE');
  if (S.seenBiomes.size >= 5) unlockAchievement('BIOME_TRAVELER');
  if (getAchievementCounter('orbs') >= 50) unlockAchievement('ORB_HOARDER');
  if (getAchievementCounter('wells') >= 10) unlockAchievement('WELL_RUNNER');
  if (getAchievementCounter('shieldhits') >= 5) unlockAchievement('SHIELD_BREAKER');
}

export function trackBiomeSeen() {
  const currentBiome = BIOMES[S.currentBiomeIndex];
  if (currentBiome) S.seenBiomes.add(currentBiome.name);
  const nextBiome = BIOMES[S.nextBiomeIndex];
  if (S.biomeBlend < 1 && nextBiome) S.seenBiomes.add(nextBiome.name);
}

export function collectPowerUp(powerUp) {
  if (powerUp.type === 'shield') {
    S.shieldActive = true;
    S.flashColor = '#66f7ff';
    playShieldPickupSound();
    addScorePopup(powerUp.x, powerUp.y - 18, 'SHIELD', '#66f7ff');
  } else if (powerUp.type === 'slow') {
    S.slowMoTimer = SLOW_MO_DURATION;
    S.flashColor = '#cc88ff';
    playSlowMoSound();
    addScorePopup(powerUp.x, powerUp.y - 18, 'SLOW-MO!', '#cc88ff');
  } else if (powerUp.type === 'magnet') {
    S.magnetActive = true;
    S.magnetTimer = MAGNET_DURATION;
    S.flashColor = '#ffee00';
    playMagnetSound();
    addScorePopup(powerUp.x, powerUp.y - 18, 'MAGNET!', '#ffee00');
  } else if (powerUp.type === 'phase_burst') {
    S.phaseBurstTimer = PHASE_BURST_DURATION;
    S.flashColor = '#00ccff';
    playPhaseBurstSound();
    addScorePopup(powerUp.x, powerUp.y - 18, 'PHASE!', '#00ccff');
  }

  checkAchievementProgress();
  S.flashAlpha = 0.22;
  const burstColor = powerUp.type === 'shield' ? '#66f7ff' : powerUp.type === 'slow' ? '#cc88ff' : powerUp.type === 'phase_burst' ? '#00ccff' : '#ffee00';
  const sparkCount = Math.min(10, MAX_PARTICLES - S.particles.length);
  for (let i = 0; i < sparkCount; i++) {
    S.particles.push({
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

export function spawnLaser() {
  const gapSize = GAP_MIN + rng() * (GAP_MAX - GAP_MIN);
  const difficultyFactor = Math.log2(1 + (S.speed - BASE_SPEED) * 0.01);
  const adjustedGap = Math.max(110, gapSize - difficultyFactor * 15);
  const gapY = 80 + rng() * (canvas.height - 160 - adjustedGap);
  S.laserGates.push({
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

export function spawnWell() {
  S.gravityWells.push({
    x: canvas.width + 80,
    y: 150 + rng() * (canvas.height - 300),
    radius: 70,
    pullStrength: 200,
    particleTimer: 0,
    counted: false,
  });
}

export function spawnSpike() {
  const bobPeriod = 1.5 + rng() * 0.5;
  const minBobAmp = 40;
  const maxBobAmp = Math.min(canvas.height * 0.15, (canvas.height - 160) / 2 - 10);
  const bobAmp = minBobAmp + rng() * Math.max(0, maxBobAmp - minBobAmp);
  const centerY = (80 + bobAmp) + rng() * Math.max(0, canvas.height - 160 - bobAmp * 2);
  S.spikes.push({
    x: canvas.width + OBSTACLE_WIDTH,
    centerY,
    bobPhase: rng() * Math.PI * 2,
    bobPeriod,
    bobAmp,
    scored: false,
  });
}

export function addScoreOrb(x, y) {
  S.scoreOrbs.push({ x, y });
}

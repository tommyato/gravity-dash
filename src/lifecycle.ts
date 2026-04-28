// Game lifecycle: load → title → countdown → playing → dying → gameover.
//
// Owns state transitions and the game-over flow (score posting, daily-mode
// branch, leaderboard refresh). Wires its gameOver into gameplay.ts via
// setGameOverCallback so the gameplay module can trigger death without
// importing this file (one-way dependency).

import { S } from "./state";
import { canvas, pauseBtn, adOfferBtn, usernameInput } from "./dom";
import { BASE_SPEED, MAX_PARTICLES } from "./constants";
import { BIOMES } from "./biomes";
import { makeMulberry32 } from "./utils";
import {
  cleanOldDailyScores, fetchDailyLeaderboard, submitDailyScore,
  getDailyLocalScore, setDailyLocalScore,
  startDailyChallenge as _startDailyChallengeImpl,
} from "./daily";
import { fetchLeaderboard, submitScore } from "./leaderboard";
import { initAudio, startAmbient, stopAmbient } from "./audio";
import { playDeathSound } from "./audio";
import { setGameOverCallback } from "./gameplay";

export function simulateLoad() {
  S.loadProgress += 0.02 + Math.random() * 0.03;
  if (S.loadProgress >= 1) {
    S.loadProgress = 1;
    S.loadComplete = true;
    S.state = 'title';
    S.menuSelectedIndex = 0;
    S.menuNavSuppressFrames = 2;
    cleanOldDailyScores();
    fetchLeaderboard();
  }
}

export function startGame() {
  resetGameState();
  initAudio();
  startAmbient();

  S.countdownActive = true;
  S.countdownValue = 3;
  S.countdownTimer = 1;
  S.state = 'countdown';
  pauseBtn.style.display = 'block';
  adOfferBtn.style.display = 'none';
  if (!localStorage.getItem('gd-played')) {
    localStorage.setItem('gd-played', '1');
    S.touchHintActive = true; // timer fires when playing begins
  }
}

export function resetGameState() {
  S.score = 0;
  S.showNewHighBanner = false;
  S.displayScore = 0;
  S.distance = 0;
  S.scoreExtra = 0;
  S.speed = BASE_SPEED;
  S.playerX = canvas.width * 0.25;
  S.playerY = canvas.height / 2;
  S.playerVY = 0;
  S.gravityDir = 1;
  S.isFlipping = false;
  S.flipTimer = 0;
  S.rotation = 0;
  S.graceTimer = 0;
  S.obstacles = [];
  S.powerUps = [];
  S.particles = [];
  S.trail = [];
  S.scorePopups = [];
  S.screenShake = 0;
  S.flashAlpha = 0;
  S.flashColor = '#00ffcc';
  S.obstacleTimer = 0;
  S.shieldActive = false;
  S.slowMoTimer = 0;
  S.magnetActive = false;
  S.magnetTimer = 0;
  S.laserGates = [];
  S.laserTimer = 3;
  S.gravityWells = [];
  S.wellTimer = 4;
  S.scoreOrbs = [];
  S.orbTimer = 2;
  S.spikes = [];
  S.phaseBurstTimer = 0;
  S.distanceMarkers = [];
  S.nextMarkerDist = 100;
  S.currentBiomeIndex = 0;
  S.nextBiomeIndex = 1;
  S.biomeBlend = 1;
  S.biomeBand = -1;
  S.dyingTimer = 0;
  S.dyingZoom = 1;
  S.touchHintActive = false;
  S.touchHintTimer = 0;
  S.paused = false;
  S.lastAmbientFreq = null;
  S.runElapsed = 0;
  S.flipCount = 0;
  S.runHadAbsorb = false;
  S.seenBiomes = new Set();
  S.achievementToastQueue = [];
  S.activeAchievementToast = null;
  // Re-seed RNG at the top of every daily run so replays start from the same seed
  if (S.dailyMode && S.dailySeed) {
    S._seededRng = makeMulberry32(S.dailySeed);
  }
}

export function beginRunState() {
  S.runElapsed = 0;
  S.flipCount = 0;
  S.runHadAbsorb = false;
  S.seenBiomes = new Set([BIOMES[0].name]);
}

export function gameOver() {
  if (S.harnessMode) { S.state = 'gameover'; return; }
  S.deathPosX = S.playerX;
  S.deathPosY = S.playerY;
  S.dyingTimer = 0.35;
  S.dyingZoom = 1;
  S.state = 'dying';
  S.paused = false;
  S.touchHintActive = false;
  pauseBtn.style.display = 'none';
  S.screenShake = 1;

  playDeathSound();
  stopAmbient();
  S.cgSdk?.game?.gameplayStop();

  // Death burst - varied particle types
  const burstCount = Math.min(40, MAX_PARTICLES - S.particles.length);
  for (let i = 0; i < burstCount; i++) {
    const angle = (i / burstCount) * Math.PI * 2 + Math.random() * 0.3;
    const vel = 3 + Math.random() * 9;
    S.particles.push({
      x: S.playerX, y: S.playerY,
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

export function finalizeGameOver() {
  S.state = 'gameover';
  S.menuNavSuppressFrames = 3; // prevent instant replay from the same key that caused death
  if (S.harnessMode) return;
  S.dyingZoom = 1;
  const hadPriorHigh = localStorage.getItem('gravityDashHigh') !== null;
  const isNewHigh = S.score > S.highScore;
  S.showNewHighBanner = hadPriorHigh && isNewHigh; // first run sets silently; banner only on genuine improvement
  if (isNewHigh) {
    S.highScore = S.score;
    localStorage.setItem('gravityDashHigh', String(S.highScore));
  }
  if (isNewHigh && S.cgSdk?.game?.happytime) S.cgSdk.game.happytime();

  if (S.dailyMode) {
    // Daily mode: no rewarded-ad shield, only post if it's a new personal best for the day
    adOfferBtn.style.display = 'none';
    const prevDailyScore = getDailyLocalScore();
    if (prevDailyScore === null || S.score > prevDailyScore) {
      setDailyLocalScore(S.score);
      submitDailyScore(usernameInput.value.trim(), S.score);
    }
    fetchDailyLeaderboard();
  } else {
    if (S.cgSdk) adOfferBtn.style.display = 'block';
    submitScore(usernameInput.value.trim(), S.score);
    fetchLeaderboard();
  }
}

export function togglePause() {
  if (S.state !== 'playing') return;
  S.paused = !S.paused;
  pauseBtn.innerHTML = S.paused ? '&#9654;' : '&#9646;&#9646;';
  if (S.paused && S.ambientGain) {
    S.ambientGain.gain.setTargetAtTime(0.02, S.audioCtx.currentTime, 0.2);
  } else if (!S.paused && S.ambientGain) {
    S.ambientGain.gain.setTargetAtTime(0.08, S.audioCtx.currentTime, 0.3);
  }
}

export function openAchievementsGallery() {
  S.state = 'achievements';
  S.gallerySelectedIndex = 0;
  S.menuNavSuppressFrames = 2; // prevent A-press that opened gallery from immediately activating close
  S.paused = false;
  pauseBtn.style.display = 'none';
  adOfferBtn.style.display = 'none';
}

export function closeAchievementsGallery() {
  S.state = 'title';
  S.menuSelectedIndex = 2; // restore cursor to ACHIEVEMENTS button
  S.galleryCloseRect = null;
}

// startDailyChallenge composes the daily-mode setup with this file's startGame
export function startDailyChallenge() { _startDailyChallengeImpl(startGame); }

// Wire gameplay's gameOver hook to point at our gameOver(). Called once at boot.
export function wireGameOverHook() { setGameOverCallback(gameOver); }

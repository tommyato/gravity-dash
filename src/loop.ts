// Main game loop. Single requestAnimationFrame-driven function that runs
// every state — loading, title, countdown, playing, dying, gameover. Called
// once from main.ts via startLoop() after boot wiring + optional harness boot.
//
// All gameplay/render helpers are imported. The loop only owns frame-level
// orchestration: dt computation, biome blending, particle/marker advancement,
// state-conditioned draw calls. Behavior is byte-identical to pre-split
// (verified via QA harness FNV-1a state hashes).

import { S } from "./state";
import { ctx, canvas, usernameInput, pauseBtn, adOfferBtn } from "./dom";
import {
  rng, easeOutCubic, easeInCubic, clamp01,
  parseRgbColor, rgbStringToRgba, lerpColor,
} from "./utils";
import {
  GRAVITY, PLAYER_SIZE, GAP_MIN, GAP_MAX, OBSTACLE_WIDTH, BASE_SPEED,
  FLIP_GRACE_MS, MAX_PARTICLES, POWER_UP_SIZE, POWER_UP_SPAWN_CHANCE,
  SLOW_MO_DURATION, MAGNET_DURATION, BIOME_INTERVAL, BIOME_BLEND_DISTANCE,
  SPIKE_HITBOX_RADIUS, PHASE_BURST_DURATION,
} from "./constants";
import {
  BIOMES, BIOME_OBSTACLE_CONFIG,
  getBiomeObstacleInterval, getBiomeLaserInterval, getBiomeWellInterval,
  mixBiomeConfigs, updateBiomeTheme,
} from "./biomes";
import {
  ACHIEVEMENTS, ACHIEVEMENT_BY_ID,
  isAchievementUnlocked, unlockAchievement,
  incrementAchievementCounter, getAchievementCounter,
} from "./achievements";
import {
  drawNeonButton, drawAchievementIcon, drawAchievementToast, drawAchievementGallery,
  advanceAchievementToast, drawPowerUp, addScorePopup, drawFocusRing, bgLayers,
} from "./render";
import {
  drawDailyButton, drawDailyLeaderboardPanel, getDailyLocalScore,
} from "./daily";
import { drawLeaderboardPanel } from "./leaderboard";
import {
  startAmbient, updateAmbientForBiome, playScoreSound,
} from "./audio";
import {
  flipGravity, spawnObstacle, spawnLaser, spawnWell, spawnSpike, addScoreOrb,
  getSpeedMultiplier, handlePlayerHit, collectPowerUp,
  checkAchievementProgress, trackBiomeSeen,
} from "./gameplay";
import {
  simulateLoad, beginRunState, finalizeGameOver,
} from "./lifecycle";
import { pollMenuInput, updateMenuNav, endMenuNavFrame } from "./input";

function loop(timestamp) {
  const dt = Math.min((timestamp - S.lastTime) / 1000, 0.05);
  S.lastTime = timestamp;
  S.gameTime += dt;

  // Username input visibility: shown on title and game-over, hidden during play
  const _wantInput = (S.state === 'title' || S.state === 'gameover') ? 'block' : 'none';
  if (usernameInput.style.display !== _wantInput) usernameInput.style.display = _wantInput;

  // Loading
  if (S.state === 'loading') {
    simulateLoad();
  }

  // Countdown
  if (S.state === 'countdown') {
    S.countdownTimer -= dt;
    if (S.countdownTimer <= 0) {
      S.countdownValue--;
      if (S.countdownValue <= 0) {
        S.countdownActive = false;
        S.state = 'playing';
        beginRunState();
        if (S.touchHintActive) S.touchHintTimer = 3;
        startAmbient();
        S.cgSdk?.game?.gameplayStart();
      } else {
        S.countdownTimer = 1;
      }
    }
  }

  // Menu keyboard/gamepad navigation — runs every frame, gated inside on harness+state
  pollMenuInput();
  updateMenuNav();

  playing: if (S.state === 'playing' && !S.paused && !S.harnessMode) {
    S.runElapsed += dt;
    if (S.slowMoTimer > 0) {
      S.slowMoTimer = Math.max(0, S.slowMoTimer - dt);
    }
    if (S.phaseBurstTimer > 0) {
      S.phaseBurstTimer = Math.max(0, S.phaseBurstTimer - dt);
    }
    if (S.magnetTimer > 0) {
      S.magnetTimer = Math.max(0, S.magnetTimer - dt);
      S.magnetActive = S.magnetTimer > 0;
    }

    S.speed = BASE_SPEED + 50 * Math.log2(1 + S.distance * 0.08);
    const speedMultiplier = getSpeedMultiplier();
    const activeSpeed = S.speed * speedMultiplier;

    // Physics
    S.playerVY += GRAVITY * S.gravityDir * dt;
    S.playerY += S.playerVY * dt;

    S.distance += activeSpeed * dt * 0.01;
    S.score = Math.floor(S.distance) + S.scoreExtra;

    // Distance markers
    while (S.distance >= S.nextMarkerDist) {
      S.distanceMarkers.push({ x: canvas.width + OBSTACLE_WIDTH, label: S.nextMarkerDist + 'm' });
      S.nextMarkerDist += 100;
    }
    for (const m of S.distanceMarkers) m.x -= activeSpeed * dt;
    S.distanceMarkers = S.distanceMarkers.filter(m => m.x > -10);

    // Touch hint auto-dismiss timer
    if (S.touchHintActive) {
      S.touchHintTimer -= dt;
      if (S.touchHintTimer <= 0) S.touchHintActive = false;
    }

    // Grace timer
    if (S.graceTimer > 0) S.graceTimer -= dt;

    // Flip animation
    if (S.isFlipping) {
      S.flipTimer -= dt;
      if (S.flipTimer <= 0) S.isFlipping = false;
    }
    const targetRot = S.gravityDir > 0 ? 0 : Math.PI;
    S.rotation += (targetRot - S.rotation) * 8 * dt;

    // Ceiling/floor collision
    if (S.playerY < PLAYER_SIZE) {
      S.playerY = PLAYER_SIZE + 2;
      if (handlePlayerHit(1)) {
        break playing;
      }
    }
    if (S.playerY > canvas.height - PLAYER_SIZE) {
      S.playerY = canvas.height - PLAYER_SIZE - 2;
      if (handlePlayerHit(-1)) {
        break playing;
      }
    }

    // Spawn obstacles
    S.obstacleTimer -= dt;
    if (S.obstacleTimer <= 0) {
      spawnObstacle();
      S.obstacleTimer = getBiomeObstacleInterval();
    }

    // Move obstacles
    for (const obs of S.obstacles) {
      obs.x -= activeSpeed * dt;
    }

    for (const powerUp of S.powerUps) {
      powerUp.x -= activeSpeed * dt;
      powerUp.rotation += powerUp.spin * dt;
    }

    // Collision + scoring
    for (const obs of S.obstacles) {
      if (obs.x < -OBSTACLE_WIDTH * 2) continue;

      // Score when passing
      if (!obs.scored && obs.x + OBSTACLE_WIDTH < S.playerX) {
        obs.scored = true;
        S.scoreExtra += 10;
        S.flashColor = '#00ffcc';
        S.flashAlpha = 0.08;

        playScoreSound();

        // Score popup
        addScorePopup(obs.x + OBSTACLE_WIDTH / 2, obs.gapY + obs.gapH / 2, '+10', '#00ffcc');

        // Score particles
        const sparkCount = Math.min(6, MAX_PARTICLES - S.particles.length);
        for (let i = 0; i < sparkCount; i++) {
          S.particles.push({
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
      if (S.graceTimer <= 0 && S.playerX + PLAYER_SIZE * 0.6 > obs.x && S.playerX - PLAYER_SIZE * 0.6 < obs.x + OBSTACLE_WIDTH) {
        if (S.playerY - PLAYER_SIZE * 0.6 < obs.gapY || S.playerY + PLAYER_SIZE * 0.6 > obs.gapY + obs.gapH) {
          const collisionNormal = S.playerY < obs.gapY ? 1 : -1;
          if (handlePlayerHit(collisionNormal)) {
            break playing;
          }
        }
      }
    }

    for (let i = S.powerUps.length - 1; i >= 0; i--) {
      const powerUp = S.powerUps[i];
      const bobY = powerUp.y + Math.sin(S.gameTime * 4 + powerUp.bobOffset) * 4;
      const dx = S.playerX - powerUp.x;
      const dy = S.playerY - bobY;
      const pickupRadius = PLAYER_SIZE * 0.75 + powerUp.size;
      if (dx * dx + dy * dy <= pickupRadius * pickupRadius) {
        collectPowerUp(powerUp);
        S.powerUps.splice(i, 1);
      }
    }

    // Remove off-screen obstacles
    S.obstacles = S.obstacles.filter(o => o.x > -OBSTACLE_WIDTH * 2);
    S.powerUps = S.powerUps.filter(p => p.x > -POWER_UP_SIZE * 3);

    // Shield particle trail (cyan sparks behind player)
    if (S.shieldActive && S.particles.length < MAX_PARTICLES - 2) {
      S.particles.push({
        x: S.playerX + (Math.random() - 0.5) * PLAYER_SIZE,
        y: S.playerY + (Math.random() - 0.5) * PLAYER_SIZE,
        vx: (Math.random() - 0.5) * 1.5 - activeSpeed * 0.006,
        vy: (Math.random() - 0.5) * 1.5,
        life: 1, decay: 0.07,
        size: 1.5 + Math.random() * 2,
        color: '#66f7ff',
        type: 'spark',
      });
    }

    // Score orbs (fuel for magnet)
    S.orbTimer -= dt;
    if (S.orbTimer <= 0) {
      addScoreOrb(canvas.width + 20, 80 + rng() * (canvas.height - 160));
      S.orbTimer = 1.8 + rng() * 1.5;
    }
    for (let i = S.scoreOrbs.length - 1; i >= 0; i--) {
      const orb = S.scoreOrbs[i];
      orb.x -= activeSpeed * dt;
      if (S.magnetActive) {
        const odx = S.playerX - orb.x;
        const ody = S.playerY - orb.y;
        const odist = Math.sqrt(odx * odx + ody * ody);
        if (odist < 120 && odist > 1) {
          orb.x += (odx / odist) * 220 * dt;
          orb.y += (ody / odist) * 220 * dt;
        }
      }
      const odx = S.playerX - orb.x;
      const ody = S.playerY - orb.y;
      if (odx * odx + ody * ody < (PLAYER_SIZE + 8) * (PLAYER_SIZE + 8)) {
        S.scoreExtra += 3;
        incrementAchievementCounter('orbs');
        playScoreSound();
        addScorePopup(orb.x, orb.y, '+3', '#ffee00');
        S.scoreOrbs.splice(i, 1);
        checkAchievementProgress();
        continue;
      }
      if (orb.x < -20) { S.scoreOrbs.splice(i, 1); }
    }

    // Laser gates (active from score 500+)
    if (S.score >= 500) {
      S.laserTimer -= dt;
      if (S.laserTimer <= 0) {
        spawnLaser();
        S.laserTimer = getBiomeLaserInterval();
      }
    }
    for (let i = S.laserGates.length - 1; i >= 0; i--) {
      const laser = S.laserGates[i];
      laser.x -= activeSpeed * dt;
      laser.phaseTimer -= dt;
      if (laser.phaseTimer <= 0) {
        laser.phase = laser.phase === 'on' ? 'off' : 'on';
        laser.phaseTimer = laser.phase === 'on' ? 1.5 : 1.0;
      }
      if (laser.x < -OBSTACLE_WIDTH * 2) { S.laserGates.splice(i, 1); continue; }
      if (!laser.scored && laser.x + OBSTACLE_WIDTH < S.playerX) {
        laser.scored = true;
        S.scoreExtra += 10;
        playScoreSound();
        addScorePopup(laser.x + OBSTACLE_WIDTH / 2, laser.beamY, '+10', '#ff8888');
      }
      if (S.graceTimer <= 0 && S.playerX + PLAYER_SIZE * 0.6 > laser.x && S.playerX - PLAYER_SIZE * 0.6 < laser.x + OBSTACLE_WIDTH) {
        const outsideGap = S.playerY - PLAYER_SIZE * 0.6 < laser.gapY || S.playerY + PLAYER_SIZE * 0.6 > laser.gapY + laser.gapH;
        const hitBeam = laser.phase === 'on' && Math.abs(S.playerY - laser.beamY) < laser.beamH / 2 + PLAYER_SIZE * 0.5;
        if (outsideGap || hitBeam) {
          const normal = (outsideGap && S.playerY < laser.gapY + laser.gapH / 2) || hitBeam ? 1 : -1;
          if (handlePlayerHit(normal)) { break playing; }
        }
      }
    }

    // Gravity wells (active from score 1000+)
    if (S.score >= 1000) {
      S.wellTimer -= dt;
      if (S.wellTimer <= 0) {
        spawnWell();
        S.wellTimer = getBiomeWellInterval();
      }
    }
    for (let i = S.gravityWells.length - 1; i >= 0; i--) {
      const well = S.gravityWells[i];
      well.x -= activeSpeed * dt;
      if (!well.counted && S.playerX > well.x + well.radius) {
        well.counted = true;
        incrementAchievementCounter('wells');
      }
      if (well.x < -150) { S.gravityWells.splice(i, 1); continue; }
      const wdx = well.x - S.playerX;
      const wdy = well.y - S.playerY;
      const wdist = Math.sqrt(wdx * wdx + wdy * wdy);
      if (wdist < well.radius * 2.5 && wdist > 1) {
        const pull = well.pullStrength * Math.max(0, 1 - wdist / (well.radius * 2.5));
        S.playerVY += (wdy / wdist) * pull * dt;
      }
      well.particleTimer -= dt;
      if (well.particleTimer <= 0 && S.particles.length < MAX_PARTICLES - 2) {
        well.particleTimer = 0.06;
        const angle = Math.random() * Math.PI * 2;
        const r = well.radius * (0.5 + Math.random() * 0.5);
        S.particles.push({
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
    for (let i = S.spikes.length - 1; i >= 0; i--) {
      const sp = S.spikes[i];
      sp.x -= activeSpeed * dt;
      sp.bobPhase += (Math.PI * 2 / sp.bobPeriod) * dt;
      if (sp.x < -OBSTACLE_WIDTH * 2) { S.spikes.splice(i, 1); continue; }

      const spY = sp.centerY + Math.sin(sp.bobPhase) * sp.bobAmp;

      if (!sp.scored && sp.x + OBSTACLE_WIDTH < S.playerX) {
        sp.scored = true;
        S.scoreExtra += 20;
        playScoreSound();
        addScorePopup(sp.x + OBSTACLE_WIDTH / 2, spY, '+20', '#ffe44d');
        const sparkCount = Math.min(6, MAX_PARTICLES - S.particles.length);
        for (let j = 0; j < sparkCount; j++) {
          S.particles.push({
            x: sp.x + OBSTACLE_WIDTH / 2, y: spY,
            vx: (Math.random() - 0.5) * 8, vy: (Math.random() - 0.5) * 8,
            life: 1, decay: 0.025, size: 2 + Math.random() * 3,
            color: '#ffe44d', type: 'spark',
          });
        }
      }

      if (S.graceTimer <= 0 && S.playerX + PLAYER_SIZE * 0.6 > sp.x && S.playerX - PLAYER_SIZE * 0.6 < sp.x + OBSTACLE_WIDTH) {
        const spY2 = sp.centerY + Math.sin(sp.bobPhase) * sp.bobAmp;
        const dy = S.playerY - spY2;
        if (dy * dy < SPIKE_HITBOX_RADIUS * SPIKE_HITBOX_RADIUS) {
          if (handlePlayerHit(dy > 0 ? -1 : 1)) { break playing; }
        }
      }
    }

    // Trail
    S.trail.push({ x: S.playerX, y: S.playerY, life: 1 });
    if (S.trail.length > 30) S.trail.shift();
    for (const t of S.trail) t.life -= dt * 3;
    S.trail = S.trail.filter(t => t.life > 0);

    checkAchievementProgress();
  }

  // Dying animation (slow-mo + zoom toward death position)
  if (S.state === 'dying') {
    S.dyingTimer -= dt;
    S.dyingZoom += (1.22 - S.dyingZoom) * 5 * dt;
    const sf = 0.15;
    for (const obs of S.obstacles) obs.x -= S.speed * sf * dt;
    for (const lg of S.laserGates) lg.x -= S.speed * sf * dt;
    for (const sc of S.scoreOrbs) sc.x -= S.speed * sf * dt;
    for (const m of S.distanceMarkers) m.x -= S.speed * sf * dt;
    for (const sp of S.spikes) sp.x -= S.speed * sf * dt;
    if (S.dyingTimer <= 0) finalizeGameOver();
  }

  // Smooth score counter
  if (S.displayScore < S.score) {
    S.displayScore += Math.max(1, Math.ceil((S.score - S.displayScore) * 0.15));
    if (S.displayScore > S.score) S.displayScore = S.score;
  }

  // Particles update
  for (let i = S.particles.length - 1; i >= 0; i--) {
    const p = S.particles[i];
    p.x += p.vx;
    p.y += p.vy;
    if (p.gravity) p.vy += p.gravity;
    p.vx *= 0.98;
    p.vy *= 0.98;
    p.life -= p.decay;
    if (p.life <= 0) { S.particles.splice(i, 1); }
  }
  // Hard cap
  if (S.particles.length > MAX_PARTICLES) {
    S.particles.splice(0, S.particles.length - MAX_PARTICLES);
  }

  // Score popups update
  for (let i = S.scorePopups.length - 1; i >= 0; i--) {
    const p = S.scorePopups[i];
    p.y += p.vy;
    p.life -= dt * 1.5;
    p.scale += (1 - p.scale) * 0.1;
    if (p.life <= 0) S.scorePopups.splice(i, 1);
  }

  // Touch ripples
  for (let i = S.touchRipples.length - 1; i >= 0; i--) {
    const r = S.touchRipples[i];
    r.radius += 3;
    r.life -= dt * 3;
    if (r.life <= 0) S.touchRipples.splice(i, 1);
  }

  // Decay
  if (S.screenShake > 0) { S.screenShake *= 0.88; if (S.screenShake < 0.01) S.screenShake = 0; }
  if (S.flashAlpha > 0) { S.flashAlpha *= 0.9; if (S.flashAlpha < 0.01) S.flashAlpha = 0; }

  // Stars drift
  for (const s of S.stars) {
    s.x -= s.speed * (S.state === 'playing' && !S.paused ? (S.speed * getSpeedMultiplier()) / BASE_SPEED : 0.5);
    if (s.x < -5) { s.x = canvas.width + 5; s.y = Math.random() * canvas.height; }
  }

  // Parallax layers drift
  if (S.state === 'playing' && !S.paused) {
    for (const layer of bgLayers) {
      for (const sh of layer.shapes) {
        sh.x -= layer.speed * S.speed * getSpeedMultiplier() * dt;
        if (sh.x + sh.w < 0) {
          sh.x = canvas.width + Math.random() * 200;
          sh.y = 50 + Math.random() * (canvas.height - 100);
        }
      }
    }
  }

  const biomeTheme = updateBiomeTheme();
  updateAmbientForBiome(biomeTheme);
  if (S.state === 'playing' || S.state === 'dying') {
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
  for (const s of S.stars) {
    const twinkle = 0.5 + 0.5 * Math.sin(S.gameTime * s.twinkleSpeed + s.twinkleOffset);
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
  if (S.slowMoTimer > 0) {
    ctx.fillStyle = 'rgba(50, 0, 80, 0.09)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.lineWidth = 1;
    for (let j = 0; j < 12; j++) {
      const lineY = (j * 57 + S.gameTime * 35) % canvas.height;
      const lineAlpha = 0.07 + 0.06 * Math.sin(S.gameTime * 4 + j);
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
  const lineOffset = (S.distance * 10) % 40;
  for (let x = -40 + lineOffset; x < canvas.width + 40; x += 40) {
    ctx.beginPath();
    ctx.moveTo(x, 0);
    ctx.lineTo(x - 20, canvas.height);
    ctx.stroke();
  }

  // Speed vignette (ramps from 0 at base speed to 0.35 at high speed)
  if (S.state === 'playing' || S.state === 'dying') {
    const vigAlpha = Math.min(0.35, Math.max(0, (S.speed - BASE_SPEED) / 350));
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
  if (S.state === 'dying' && S.dyingZoom > 1) {
    ctx.translate(S.deathPosX, S.deathPosY);
    ctx.scale(S.dyingZoom, S.dyingZoom);
    ctx.translate(-S.deathPosX, -S.deathPosY);
  }
  if (S.screenShake > 0) {
    ctx.translate((Math.random() - 0.5) * S.screenShake * 15, (Math.random() - 0.5) * S.screenShake * 15);
  }

  // Ceiling/floor lines
  const boundGlow = 0.1 + 0.05 * Math.sin(S.gameTime * 2);
  ctx.fillStyle = rgbStringToRgba(biomeTheme.accent, boundGlow);
  ctx.fillRect(0, 0, canvas.width, 3);
  ctx.fillRect(0, canvas.height - 3, canvas.width, 3);

  // Distance markers (full-height dashed lines scrolling with world)
  if (S.distanceMarkers.length > 0) {
    ctx.save();
    ctx.setLineDash([4, 6]);
    ctx.lineWidth = 1;
    for (const m of S.distanceMarkers) {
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
  for (const obs of S.obstacles) {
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

  for (const powerUp of S.powerUps) {
    drawPowerUp(powerUp);
  }

  // Laser gates
  for (const laser of S.laserGates) {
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
  for (const well of S.gravityWells) {
    const wellGrad = ctx.createRadialGradient(well.x, well.y, 0, well.x, well.y, well.radius * 2.5);
    wellGrad.addColorStop(0, 'rgba(180, 40, 255, 0.18)');
    wellGrad.addColorStop(0.5, 'rgba(100, 0, 200, 0.07)');
    wellGrad.addColorStop(1, 'rgba(80, 0, 160, 0)');
    ctx.fillStyle = wellGrad;
    ctx.beginPath();
    ctx.arc(well.x, well.y, well.radius * 2.5, 0, Math.PI * 2);
    ctx.fill();
    const wpulse = 0.6 + 0.4 * Math.sin(S.gameTime * 4);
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
  for (const orb of S.scoreOrbs) {
    const orbBob = Math.sin(S.gameTime * 3.5 + orb.x * 0.01) * 3;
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
  for (const sp of S.spikes) {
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
  for (let i = 0; i < S.trail.length; i++) {
    const t = S.trail[i];
    if (S.phaseBurstTimer > 0) {
      ctx.globalAlpha = t.life * 0.55;
      ctx.fillStyle = '#00ccff';
      ctx.shadowColor = '#00ccff';
      ctx.shadowBlur = 6;
      const gs = 3 + (i / S.trail.length) * 9;
      ctx.beginPath();
      ctx.moveTo(t.x, t.y - gs); ctx.lineTo(t.x + gs * 0.65, t.y);
      ctx.lineTo(t.x, t.y + gs); ctx.lineTo(t.x - gs * 0.65, t.y);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
    } else {
      ctx.globalAlpha = t.life * 0.4;
      ctx.fillStyle = S.gravityDir > 0 ? '#00ffcc' : '#ff44ff';
      const s = 3 + (i / S.trail.length) * 3;
      ctx.fillRect(t.x - s / 2, t.y - s / 2, s, s);
    }
  }
  ctx.globalAlpha = 1;

  // Player
  if (S.state === 'playing' || S.state === 'countdown') {
    ctx.save();
    ctx.translate(S.playerX, S.playerY);
    ctx.rotate(S.rotation);

    const pColor = S.gravityDir > 0 ? '#00ffcc' : '#ff44ff';

    // Grace period visual - brief shield ring
    if (S.graceTimer > 0) {
      ctx.globalAlpha = Math.min(1, S.graceTimer / (FLIP_GRACE_MS / 1000)) * 0.5;
      ctx.strokeStyle = pColor;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, PLAYER_SIZE * 1.4, 0, Math.PI * 2);
      ctx.stroke();
      ctx.globalAlpha = 1;
    }
    if (S.shieldActive) {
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
    ctx.shadowBlur = S.isFlipping ? 25 : 12;

    // Phase burst: semi-transparent pulsing body
    if (S.phaseBurstTimer > 0) {
      ctx.globalAlpha = 0.35 + 0.35 * Math.sin(S.gameTime * 18);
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
  for (const p of S.particles) {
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
  for (const p of S.scorePopups) {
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
  for (const r of S.touchRipples) {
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
  if (S.flashAlpha > 0) {
    const flashRgb = S.flashColor === '#cc88ff'
      ? '200, 136, 255'
      : S.flashColor === '#ffee00'
        ? '255, 238, 0'
        : S.flashColor === '#66f7ff'
          ? '102, 247, 255'
          : S.flashColor === '#00ccff'
            ? '0, 204, 255'
            : '0, 255, 204';
    ctx.fillStyle = `rgba(${flashRgb}, ${S.flashAlpha})`;
    ctx.fillRect(0, 0, canvas.width, canvas.height);
  }

  // HUD
  ctx.textAlign = 'center';

  if (S.state === 'playing' && !S.paused) {
    // Daily mode badge — top-center, above score
    if (S.dailyMode) {
      ctx.fillStyle = '#ff9933';
      ctx.font = 'bold 11px system-ui';
      ctx.textAlign = 'center';
      ctx.shadowColor = '#ff9933';
      ctx.shadowBlur = 5;
      ctx.fillText('DAILY \u00b7 ' + S.dailyDateLabel, canvas.width / 2, 16);
      ctx.shadowBlur = 0;
    }

    // Score
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui';
    ctx.fillText(String(S.displayScore), canvas.width / 2, 45);

    // Gravity indicator
    ctx.fillStyle = S.gravityDir > 0 ? '#00ffcc' : '#ff44ff';
    ctx.font = '14px system-ui';
    ctx.fillText(S.gravityDir > 0 ? '\u25BC GRAVITY DOWN' : '\u25B2 GRAVITY UP', canvas.width / 2, 70);

    const hudRight = canvas.width - 72;
    const hudTop = 24;
    if (S.shieldActive) {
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
    if (S.slowMoTimer > 0) {
      const barW = 90;
      const barH = 8;
      const barX = hudRight - barW;
      const barY = S.shieldActive ? hudTop + 26 : hudTop + 4;
      ctx.fillStyle = 'rgba(200, 136, 255, 0.18)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = '#cc88ff';
      ctx.fillRect(barX, barY, barW * (S.slowMoTimer / SLOW_MO_DURATION), barH);
      ctx.strokeStyle = 'rgba(200, 136, 255, 0.5)';
      ctx.strokeRect(barX, barY, barW, barH);
    }
    if (S.magnetActive) {
      const barW = 90;
      const barH = 8;
      const barX = hudRight - barW;
      let barY = hudTop + 4;
      if (S.shieldActive) { barY += 22; }
      if (S.slowMoTimer > 0) { barY += 22; }
      ctx.fillStyle = 'rgba(255, 238, 0, 0.15)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = '#ffee00';
      ctx.fillRect(barX, barY, barW * (S.magnetTimer / MAGNET_DURATION), barH);
      ctx.strokeStyle = 'rgba(255, 238, 0, 0.4)';
      ctx.strokeRect(barX, barY, barW, barH);
      ctx.font = '10px system-ui';
      ctx.fillStyle = '#ffee00';
      ctx.textAlign = 'right';
      ctx.fillText('MAGNET', barX - 4, barY + 7);
      ctx.textAlign = 'center';
    }
    if (S.phaseBurstTimer > 0) {
      const barW = 90;
      const barH = 8;
      const barX = hudRight - barW;
      let barY = hudTop + 4;
      if (S.shieldActive) { barY += 22; }
      if (S.slowMoTimer > 0) { barY += 22; }
      if (S.magnetActive) { barY += 22; }
      ctx.fillStyle = 'rgba(0, 200, 255, 0.15)';
      ctx.fillRect(barX, barY, barW, barH);
      ctx.fillStyle = '#00ccff';
      ctx.shadowColor = '#00ccff';
      ctx.shadowBlur = 6;
      ctx.fillRect(barX, barY, barW * (S.phaseBurstTimer / PHASE_BURST_DURATION), barH);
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
    if (S.highScore > 0) {
      ctx.fillStyle = 'rgba(150, 150, 180, 0.3)';
      ctx.font = '12px system-ui';
      ctx.fillText(`BEST: ${S.highScore}`, canvas.width / 2, canvas.height - 15);
    }

    // Speedometer (bottom-left, small neon)
    ctx.font = '12px monospace';
    ctx.textAlign = 'left';
    ctx.fillStyle = 'rgba(0,255,204,0.55)';
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 4;
    ctx.fillText('SPEED ' + (S.speed / BASE_SPEED).toFixed(1) + '\u00d7', 10, canvas.height - 10);
    ctx.shadowBlur = 0;
    ctx.textAlign = 'center';
  }

  // First-play touch hint
  if (S.touchHintActive && S.state === 'playing' && S.touchHintTimer > 0) {
    const hintFade = S.touchHintTimer > 0.5 ? 1 : Math.max(0, S.touchHintTimer / 0.5);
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
  if (S.state === 'playing' && S.paused) {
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
    ctx.fillText(`Score: ${S.displayScore}`, cx, cy + 20);

    ctx.fillStyle = '#445566';
    ctx.font = '14px system-ui';
    const pulse = 0.4 + Math.sin(Date.now() * 0.003) * 0.6;
    ctx.globalAlpha = pulse;
    ctx.fillText('TAP or press P to resume', cx, cy + 60);
    ctx.globalAlpha = 1;
  }

  // Countdown
  if (S.state === 'countdown') {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.6)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const scale = 1 + (1 - S.countdownTimer) * 0.5;
    ctx.globalAlpha = S.countdownTimer;
    ctx.fillStyle = '#00ffcc';
    ctx.font = `bold ${Math.floor(72 * scale)}px system-ui`;
    ctx.shadowColor = '#00ffcc';
    ctx.shadowBlur = 30;
    ctx.fillText(String(S.countdownValue), cx, cy + 20);
    ctx.shadowBlur = 0;
    ctx.globalAlpha = 1;

    ctx.fillStyle = '#668899';
    ctx.font = '16px system-ui';
    ctx.fillText('GET READY', cx, cy - 60);
  }

  // Loading screen
  if (S.state === 'loading') {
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
    ctx.fillRect(barX, barY, barW * S.loadProgress, barH);

    ctx.fillStyle = '#445566';
    ctx.font = '14px system-ui';
    ctx.fillText('LOADING...', cx, cy + 40);
  }

  // Title screen
  if (S.state === 'title') {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.8)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    S.titleButtonRects = { play: null, achievements: null, daily: null };
    const roomyTitle = canvas.height >= 560;
    const titleRows = roomyTitle ? 5 : 3;

    // Title with subtle bob
    const titleBob = Math.sin(S.gameTime * 1.5) * 4;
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
    drawNeonButton(playRect.x, playRect.y, playRect.w, playRect.h, 'PLAY', S.menuSelectedIndex === 0 && !S.harnessMode);
    if (S.menuSelectedIndex === 0 && !S.harnessMode) drawFocusRing(playRect.x, playRect.y, playRect.w, playRect.h);

    // Daily challenge button (index 1)
    const todayScore = getDailyLocalScore();
    const dailyLabel = todayScore !== null
      ? 'DAILY \u00b7 YOUR SCORE: ' + todayScore
      : 'DAILY CHALLENGE';
    const dailyRect = { x: cx - btnW / 2, y: dailyBtnY, w: btnW, h: btnH };
    drawDailyButton(dailyRect.x, dailyRect.y, dailyRect.w, dailyRect.h, dailyLabel);
    if (S.menuSelectedIndex === 1 && !S.harnessMode) drawFocusRing(dailyRect.x, dailyRect.y, dailyRect.w, dailyRect.h);

    // Score info line (roomy screens only)
    if (showScoreInfo) {
      const infoText = todayScore !== null
        ? `Today: ${todayScore} \u00b7 Best ever: ${S.highScore > 0 ? S.highScore : '\u2014'}`
        : (S.highScore > 0 ? `Best ever: ${S.highScore}` : null);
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
    if (S.menuSelectedIndex === 2 && !S.harnessMode) drawFocusRing(achRect.x, achRect.y, achRect.w, achRect.h);
    S.titleButtonRects = { play: playRect, achievements: achRect, daily: dailyRect };

    // Top leaderboard panel
    drawLeaderboardPanel(cx, titleLbY, titleRows);

    if (S.highScore > 0 && titleLbY + titlePanelH + 18 < canvas.height) {
      ctx.fillStyle = '#334455';
      ctx.font = '14px system-ui';
      ctx.textAlign = 'center';
      ctx.fillText(`Best: ${S.highScore}`, cx, titleLbY + titlePanelH + 18);
    }
  }

  if (S.state === 'achievements') {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.8)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;
    const titleBob = Math.sin(S.gameTime * 1.5) * 4;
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
  if (S.state === 'gameover') {
    ctx.fillStyle = 'rgba(10, 10, 26, 0.75)';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const cx = canvas.width / 2;
    const cy = canvas.height / 2;

    // Daily mode badge above GAME OVER
    if (S.dailyMode) {
      ctx.fillStyle = '#ff9933';
      ctx.font = 'bold 13px system-ui';
      ctx.textAlign = 'center';
      ctx.shadowColor = '#ff9933';
      ctx.shadowBlur = 8;
      ctx.fillText('DAILY CHALLENGE \u00b7 ' + S.dailyDateLabel, cx, cy - 62);
      ctx.shadowBlur = 0;
    }

    ctx.fillStyle = '#ff4455';
    ctx.font = 'bold 40px system-ui';
    ctx.shadowColor = '#ff4455';
    ctx.shadowBlur = 15;
    ctx.fillText('GAME OVER', cx, S.dailyMode ? cy - 36 : cy - 40);
    ctx.shadowBlur = 0;

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px system-ui';
    ctx.fillText(`Score: ${S.displayScore}`, cx, cy + 10);

    if (S.showNewHighBanner && S.displayScore >= S.highScore) {
      ctx.fillStyle = '#ffcc00';
      ctx.font = 'bold 18px system-ui';
      ctx.shadowColor = '#ffcc00';
      ctx.shadowBlur = 10;
      ctx.fillText('NEW HIGH SCORE!', cx, cy + 50);
      ctx.shadowBlur = 0;
    }

    if (S.dailyMode) {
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
    ctx.fillText('TAP TO PLAY AGAIN', cx, S.dailyMode ? cy + 95 : cy + 100);
    ctx.globalAlpha = 1;

    // Leaderboard panel — daily or all-time
    const goLbStartY = cy + (S.dailyMode ? 112 : 118);
    const goAvailH = canvas.height - goLbStartY - 8;
    const goMaxRows = Math.max(3, Math.min(10, Math.floor((goAvailH - 42) / 20)));
    if (S.dailyMode) {
      drawDailyLeaderboardPanel(cx, goLbStartY, goMaxRows);
    } else {
      drawLeaderboardPanel(cx, goLbStartY, goMaxRows);
    }
  }

  drawAchievementToast();
  endMenuNavFrame();

  requestAnimationFrame(loop);
}

export function startLoop() {
  requestAnimationFrame(loop);
}

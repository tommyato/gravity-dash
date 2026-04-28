// Debug / QA screen handlers — activated by ?_screen=<name>.
//
// Lets QA jump straight to a specific game state (title, countdown, gameplay
// with seeded actors, pause overlay, game-over panel) without playing through.
// Each handler accepts an optional mockData object overlaid on the URL params.
// Handlers must mutate S directly — they bypass the lifecycle module's normal
// transitions on purpose.

import { S } from "./state";
import { canvas, pauseBtn, adOfferBtn } from "./dom";
import { BASE_SPEED, POWER_UP_SIZE } from "./constants";
import { fetchLeaderboard } from "./leaderboard";
import { resetGameState, beginRunState, gameOver } from "./lifecycle";
import { checkAchievementProgress } from "./gameplay";

export function initDebug() {
  const params = new URLSearchParams(window.location.search);
  const targetScreen = params.get('_screen');
  const mockRaw = params.get('_mockData');
  const mockData: any = mockRaw ? JSON.parse(mockRaw) : {};

  // Merge individual _key=value params into mockData
  for (const [key, value] of params) {
    if (key === '_screen' || key === '_mockData' || key === '_mock') continue;
    if (key.startsWith('_')) {
      const cleanKey = key.slice(1);
      mockData[cleanKey] = isNaN(Number(value)) ? value : Number(value);
    }
  }

  const screens: Record<string, (data?: any) => void> = {};

  const debug = {
    isDebugMode: !!targetScreen,

    register(name: string, handler: (data?: any) => void) {
      screens[name] = handler;
    },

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

    screens: () => Object.keys(screens),
    go(name: string, data?: any) {
      const handler = screens[name];
      if (handler) { handler(data || {}); return true; }
      return false;
    }
  };

  (window as any).__gameDebug = debug;

  debug.register('title', () => {
    S.loadProgress = 1;
    S.loadComplete = true;
    S.state = 'title';
    S.paused = false;
    S.countdownActive = false;
    pauseBtn.style.display = 'none';
    adOfferBtn.style.display = 'none';
    fetchLeaderboard();
  });

  debug.register('countdown', () => {
    S.loadProgress = 1;
    S.loadComplete = true;
    resetGameState();
    S.countdownActive = true;
    S.countdownValue = 3;
    S.countdownTimer = 1;
    S.state = 'countdown';
    S.paused = false;
    pauseBtn.style.display = 'block';
    adOfferBtn.style.display = 'none';
  });

  debug.register('gameplay', (data: any = {}) => {
    S.loadProgress = 1;
    S.loadComplete = true;
    resetGameState();
    S.state = 'playing';
    beginRunState();
    S.paused = false;
    S.countdownActive = false;
    pauseBtn.style.display = 'block';
    adOfferBtn.style.display = 'none';
    S.score = data.score ?? 2200;
    S.displayScore = S.score;
    S.distance = data.distance ?? 4200;
    S.scoreExtra = data.scoreExtra ?? 0;
    S.speed = data.speed ?? (BASE_SPEED + 120);
    S.gravityDir = 1;
    S.playerX = data.playerX ?? canvas.width * 0.32;
    S.playerY = data.playerY ?? canvas.height * 0.45;
    S.playerVY = 0;
    S.shieldActive = true;
    S.slowMoTimer = data.slowMoTimer ?? 0.75;
    S.magnetActive = true;
    S.magnetTimer = data.magnetTimer ?? 1.6;
    S.obstacles = [
      { x: canvas.width * 0.75, gapY: canvas.height * 0.18, gapH: 190, scored: false, color: '#00ffcc', glow: '#66f7ff' },
      { x: canvas.width * 1.15, gapY: canvas.height * 0.4, gapH: 170, scored: false, color: '#ff44ff', glow: '#cc88ff' },
    ];
    S.powerUps = [
      { type: 'shield', x: canvas.width * 0.95, y: canvas.height * 0.38, size: POWER_UP_SIZE, rotation: 0.2, spin: 1.4, bobOffset: 0 },
    ];
    S.laserGates = [
      { x: canvas.width * 1.35, gapY: canvas.height * 0.3, gapH: 160, beamY: canvas.height * 0.38, beamH: 8, phase: 'on', phaseTimer: 0.6, scored: false },
    ];
    S.gravityWells = [
      { x: canvas.width * 1.5, y: canvas.height * 0.68, radius: 70, pullStrength: 200, particleTimer: 0 },
    ];
    S.scoreOrbs = [
      { x: canvas.width * 0.82, y: canvas.height * 0.52 },
      { x: canvas.width * 1.02, y: canvas.height * 0.27 },
    ];
    S.particles = [];
    S.trail = [];
    S.scorePopups = [];
    S.flashAlpha = 0.08;
    S.obstacleTimer = 0;
    checkAchievementProgress();
  });

  debug.register('pause', () => {
    S.loadProgress = 1;
    S.loadComplete = true;
    S.state = 'playing';
    S.paused = true;
    pauseBtn.style.display = 'block';
    adOfferBtn.style.display = 'none';
    pauseBtn.innerHTML = '&#9654;';
  });

  debug.register('game-over', (data: any = {}) => {
    S.loadProgress = 1;
    S.loadComplete = true;
    resetGameState();
    S.score = data.score ?? 6480;
    S.displayScore = S.score;
    S.distance = data.distance ?? 9500;
    S.state = 'gameover';
    S.paused = false;
    S.playerX = data.playerX ?? canvas.width * 0.42;
    S.playerY = data.playerY ?? canvas.height * 0.62;
    S.playerVY = 0;
    S.gravityDir = 1;
    S.shieldActive = false;
    S.flashAlpha = 0.15;
    pauseBtn.style.display = 'none';
    adOfferBtn.style.display = 'block';
    gameOver();
  });

  debug.init();
}

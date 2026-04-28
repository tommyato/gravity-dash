// Shared mutable state holder.
//
// All cross-module mutable game state lives on this single `S` object.
// Modules import `{ S }` and read/write `S.fieldName`. This avoids ESM
// live-binding issues with `let`-exports being read-only at import sites,
// and keeps the migration off the original 3873-line single-closure design
// mechanical and reviewable.
//
// Initial values mirror the original `let X = ...` declarations from
// the pre-refactor main.ts.

export const S: any = {
  // Audio engine
  audioCtx: null,
  masterGain: null,
  ambientOsc1: null,
  ambientOsc2: null,
  ambientGain: null,
  lastAmbientFreq: null,

  // Game state core
  score: 0,
  displayScore: 0,
  highScore: (() => {
    try { return parseInt(localStorage.getItem('gravityDashHigh') || '0'); } catch { return 0; }
  })(),
  showNewHighBanner: false,
  distance: 0,
  scoreExtra: 0,
  speed: 200, // BASE_SPEED — overwritten on every reset/tick
  paused: false,

  // Player
  playerX: 0,
  playerY: 0,
  playerVY: 0,
  gravityDir: 1,
  isFlipping: false,
  flipTimer: 0,
  rotation: 0,
  graceTimer: 0,

  // Collections
  obstacles: [],
  powerUps: [],
  particles: [],
  trail: [],
  scorePopups: [],
  distanceMarkers: [],
  screenShake: 0,
  runElapsed: 0,
  flipCount: 0,
  runHadAbsorb: false,
  seenBiomes: new Set(),

  // Achievements
  achievementToastQueue: [],
  activeAchievementToast: null,
  achievementTileRects: [],
  galleryCloseRect: null,
  titleButtonRects: { play: null, achievements: null, daily: null },

  // Menu nav
  menuSelectedIndex: 0,
  gallerySelectedIndex: 0,
  menuNavSuppressFrames: 0,

  // Distance / biome
  nextMarkerDist: 100,
  currentBiomeIndex: 0,
  nextBiomeIndex: 1,
  biomeBlend: 1,
  biomeBand: -1,

  // Death animation
  dyingTimer: 0,
  dyingZoom: 1,
  deathPosX: 0,
  deathPosY: 0,

  // Touch
  touchHintActive: false,
  touchHintTimer: 0,
  touchStartX: 0,
  touchStartY: 0,

  // Visual fx
  flashAlpha: 0,
  flashColor: '#00ffcc',
  obstacleTimer: 0,

  // Powerups
  shieldActive: false,
  slowMoTimer: 0,
  magnetActive: false,
  magnetTimer: 0,

  // Hazards
  laserGates: [],
  laserTimer: 0,
  gravityWells: [],
  wellTimer: 0,
  scoreOrbs: [],
  orbTimer: 0,
  spikes: [],
  phaseBurstTimer: 0,

  // Countdown
  countdownValue: 0,
  countdownTimer: 0,
  countdownActive: false,

  // Misc
  touchRipples: [],
  loadProgress: 0,
  loadComplete: false,
  lastTime: 0,
  gameTime: 0,

  // Harness / daily
  harnessMode: false,
  _harnessRng: null,
  _harnessTickCount: 0,
  dailyMode: false,
  dailySeed: 0,
  _seededRng: null,
  dailyDateStr: '',
  dailyDateLabel: '',

  // Network state
  leaderboardData: null,
  dailyLeaderboardData: null,

  // SDK / world
  cgSdk: null,
  stars: [],

  // Game-state machine string: 'loading' | 'menu' | 'playing' | 'gameover' | 'paused' | 'achievements' | 'daily' | 'dying'
  state: 'loading',
};

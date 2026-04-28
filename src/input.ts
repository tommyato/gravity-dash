// Mouse, touch, keyboard, and gamepad input.
//
// Owns the addEventListener wiring for canvas + window. installInput() is the
// composition root — main.ts calls it once at boot. All callbacks run against
// imported lifecycle/gameplay functions so this module is self-contained.

import { S } from "./state";
import { canvas, pauseBtn, adOfferBtn } from "./dom";
import { pointInRect } from "./utils";
import { ACHIEVEMENTS } from "./achievements";
import { initAudio } from "./audio";
import { flipGravity } from "./gameplay";
import {
  togglePause, startGame, openAchievementsGallery, closeAchievementsGallery,
  startDailyChallenge,
} from "./lifecycle";

// --- Menu keyboard/gamepad navigation state ---
// Indices: 0=PLAY 1=DAILY 2=ACHIEVEMENTS on title screen
const _navKeyDown = new Set<string>();
const _menuNavCur  = { up: false, down: false, left: false, right: false, confirm: false, cancel: false };
const _menuNavPrev = { up: false, down: false, left: false, right: false, confirm: false, cancel: false };

export function handleInput(x: number | null = null, y: number | null = null, dy: number | null = null) {
  initAudio();
  if (S.state === 'loading') return;
  if (S.state === 'achievements') {
    if (typeof x === 'number' && typeof y === 'number' && pointInRect(x, y, S.galleryCloseRect)) {
      closeAchievementsGallery();
    } else if (typeof x !== 'number' || typeof y !== 'number') {
      closeAchievementsGallery();
    }
    return;
  }
  if (S.state === 'title') {
    if (typeof x === 'number' && typeof y === 'number' && pointInRect(x, y, S.titleButtonRects.achievements)) {
      openAchievementsGallery();
      return;
    }
    if (typeof x === 'number' && typeof y === 'number' && pointInRect(x, y, S.titleButtonRects.daily)) {
      startDailyChallenge();
      return;
    }
    S.dailyMode = false;
    S._seededRng = null;
    startGame();
    return;
  }
  if (S.state === 'playing' && S.paused) {
    togglePause();
    return;
  }
  if (S.state === 'playing') {
    if (typeof dy === 'number') {
      if (Math.abs(dy) >= 40) {
        if (dy < 0 && S.gravityDir > 0) flipGravity();
        else if (dy > 0 && S.gravityDir < 0) flipGravity();
      } else {
        flipGravity();
      }
    } else {
      flipGravity();
    }
    return;
  }
  if (S.state === 'gameover') {
    adOfferBtn.style.display = 'none';
    if (S.dailyMode) { startDailyChallenge(); } else { startGame(); }
  }
}

function addTouchFeedback(x: number, y: number) {
  S.touchRipples.push({ x, y, radius: 0, maxRadius: 60, life: 1 });
}

function getNavKey(key: string) {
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

export function pollMenuInput() {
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

function menuNavJustPressed(dir: 'up' | 'down' | 'left' | 'right' | 'confirm' | 'cancel') {
  return _menuNavCur[dir] && !_menuNavPrev[dir];
}

export function updateMenuNav() {
  if (S.harnessMode) return;

  if (S.menuNavSuppressFrames > 0) {
    S.menuNavSuppressFrames--;
    return;
  }

  if (S.state === 'title') {
    const count = 3; // PLAY=0, DAILY=1, ACHIEVEMENTS=2
    if (menuNavJustPressed('down')) {
      S.menuSelectedIndex = (S.menuSelectedIndex + 1) % count;
    } else if (menuNavJustPressed('up')) {
      S.menuSelectedIndex = (S.menuSelectedIndex - 1 + count) % count;
    }
    if (menuNavJustPressed('confirm')) {
      if (S.menuSelectedIndex === 0) { S.dailyMode = false; S._seededRng = null; startGame(); }
      else if (S.menuSelectedIndex === 1) { startDailyChallenge(); }
      else if (S.menuSelectedIndex === 2) { openAchievementsGallery(); }
    }
  }

  if (S.state === 'achievements') {
    const cols = 2;
    const count = ACHIEVEMENTS.length;
    const rows = Math.ceil(count / cols);
    const col = S.gallerySelectedIndex % cols;
    const row = Math.floor(S.gallerySelectedIndex / cols);

    if (menuNavJustPressed('right')) {
      S.gallerySelectedIndex = row * cols + (col + 1) % cols;
    } else if (menuNavJustPressed('left')) {
      S.gallerySelectedIndex = row * cols + (col - 1 + cols) % cols;
    } else if (menuNavJustPressed('down')) {
      const nextRow = (row + 1) % rows;
      const nextIdx = nextRow * cols + col;
      S.gallerySelectedIndex = nextIdx < count ? nextIdx : nextRow * cols;
    } else if (menuNavJustPressed('up')) {
      const prevRow = (row - 1 + rows) % rows;
      const prevIdx = prevRow * cols + col;
      S.gallerySelectedIndex = prevIdx < count ? prevIdx : prevRow * cols;
    }
    if (menuNavJustPressed('cancel')) {
      closeAchievementsGallery();
    }
  }

  if (S.state === 'gameover') {
    if (menuNavJustPressed('confirm')) {
      adOfferBtn.style.display = 'none';
      if (S.dailyMode) { startDailyChallenge(); } else { startGame(); }
    }
  }
}

export function endMenuNavFrame() {
  // prev state is already captured at the start of pollMenuInput each frame — nothing extra needed here
}

// Composition root — main.ts calls this once at boot.
export function installInput() {
  window.addEventListener('keydown', (e) => {
    // Track nav keys first (before any early returns) for menu navigation edge detection
    const _nk = getNavKey(e.key);
    if (_nk) _navKeyDown.add(_nk);

    // Achievements Escape: prevent default and let updateMenuNav fire the close via _navKeyDown
    if (S.state === 'achievements' && e.key === 'Escape') {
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
      if (S.state === 'playing') {
        handleInput(null, null, null);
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
    if (S.state === 'title') {
      const { play: pr, daily: dr, achievements: ar } = S.titleButtonRects;
      if (pointInRect(e.clientX, e.clientY, pr)) S.menuSelectedIndex = 0;
      else if (pointInRect(e.clientX, e.clientY, dr)) S.menuSelectedIndex = 1;
      else if (pointInRect(e.clientX, e.clientY, ar)) S.menuSelectedIndex = 2;
    } else if (S.state === 'achievements') {
      for (let i = 0; i < S.achievementTileRects.length; i++) {
        if (pointInRect(e.clientX, e.clientY, S.achievementTileRects[i])) {
          S.gallerySelectedIndex = i;
          break;
        }
      }
    }
  });

  canvas.addEventListener('touchstart', (e) => {
    e.preventDefault();
    const touch = e.touches[0];
    if (touch) {
      S.touchStartY = touch.clientY;
      S.touchStartX = touch.clientX;
      addTouchFeedback(touch.clientX, touch.clientY);
    }
    initAudio();
    if (S.state === 'loading') return;
    if (S.state === 'playing' && S.paused) { togglePause(); return; }
    // playing (not paused): handled by touchend for tap vs swipe
  }, { passive: false });

  canvas.addEventListener('touchend', (e) => {
    e.preventDefault();
    const touch = e.changedTouches[0];
    if (!touch) return;
    if (S.state === 'title' || S.state === 'achievements' || S.state === 'gameover') {
      handleInput(touch.clientX, touch.clientY);
      return;
    }
    if (S.state !== 'playing' || S.paused) return;
    const dy = touch.clientY - S.touchStartY;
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
}

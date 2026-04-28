// Entry point. Wires DOM listeners, kicks off the game loop, and (optionally)
// installs the QA harness. All gameplay logic lives in sibling modules.

import { S } from "./state";
import { makeMulberry32 } from "./utils";
import { adOfferBtn, usernameInput } from "./dom";
import { getLocalUsername, setLocalUsername } from "./leaderboard";
import { createHarness } from "./harness";
import { resize, initStars, initBgLayers } from "./render";
import {
  flipGravity, getSpeedMultiplier, handlePlayerHit,
  spawnObstacle, spawnLaser, spawnWell, addScoreOrb, collectPowerUp,
} from "./gameplay";
import {
  startGame, resetGameState, beginRunState, wireGameOverHook,
} from "./lifecycle";
import { installInput } from "./input";
import { initDebug } from "./debug";
import { startLoop } from "./loop";

// --- CrazyGames SDK ---

async function initCrazySdk() {
  try {
    if (typeof CrazyGames !== 'undefined') {
      S.cgSdk = await CrazyGames.CrazySDK.getInstance();
    }
  } catch (e) {
    console.debug('CrazyGames SDK not available:', e);
  }
}
initCrazySdk();

async function showRewardedAd() {
  if (!S.cgSdk) return false;
  try {
    await S.cgSdk.ad.requestAd('rewarded');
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

adOfferBtn.addEventListener('click', async (e) => {
  e.stopPropagation();
  adOfferBtn.style.display = 'none';
  const rewarded = await showRewardedAd();
  startGame();
  if (rewarded) {
    S.shieldActive = true;
  }
});

usernameInput.value = getLocalUsername();

usernameInput.addEventListener('input', () => { setLocalUsername(usernameInput.value); });
usernameInput.addEventListener('click', (e) => { e.stopPropagation(); });
usernameInput.addEventListener('keydown', (e) => { e.stopPropagation(); });
usernameInput.addEventListener('touchstart', (e) => { e.stopPropagation(); }, { passive: true });

// --- Boot wiring ---

resize();
window.addEventListener('resize', resize);

initStars();
initBgLayers();

wireGameOverHook();    // gameplay.handlePlayerHit → lifecycle.gameOver
installInput();        // canvas + window event listeners
initDebug();           // ?_screen=<name> debug screens (no-op if not set)
startLoop();           // begin the requestAnimationFrame loop

// =============================================================================
// QA Harness — activated by ?_harness=1 (factory in src/harness.ts)
// =============================================================================
if (new URLSearchParams(location.search).get('_harness') === '1') {
  S.harnessMode = true;
  S._harnessRng = makeMulberry32(42);
  // Skip the loading screen so the harness controls state from the start
  S.loadProgress = 1;
  S.loadComplete = true;
  S.state = 'title';
  window.__harness = createHarness({
    resetGameState, beginRunState, flipGravity, getSpeedMultiplier,
    handlePlayerHit, spawnObstacle, spawnLaser, spawnWell, addScoreOrb, collectPowerUp,
  });
  window.__harnessReady = true;
  console.log('[harness] ready, scripts:', window.__harness.listScripts().join(', '));
}

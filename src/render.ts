// Drawing helpers, score popups, starfield, and parallax layers.
//
// Pure rendering — reads from S/ctx/canvas, never mutates gameplay state
// (except the few rect-stash slots galleryCloseRect/achievementTileRects/
// titleButtonRects, which exist so input.ts can hit-test the same regions).

import { S } from "./state";
import { ctx, canvas } from "./dom";
import { easeOutCubic, easeInCubic } from "./utils";
import { ACHIEVEMENTS, isAchievementUnlocked } from "./achievements";
import { playAchievementChime } from "./audio";

export function resize() {
  canvas.width = window.innerWidth;
  canvas.height = window.innerHeight;
}

export function drawNeonButton(x, y, w, h, label, active) {
  ctx.save();
  ctx.shadowColor = active ? '#00ffcc' : 'rgba(0,255,204,0.18)';
  ctx.shadowBlur = active ? 14 : 4;
  ctx.fillStyle = active ? 'rgba(0, 255, 204, 0.12)' : 'rgba(8, 12, 26, 0.82)';
  ctx.strokeStyle = active ? '#00ffcc' : 'rgba(0,255,204,0.35)';
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  (ctx as any).roundRect(x, y, w, h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = active ? '#00ffcc' : 'rgba(180,210,230,0.9)';
  ctx.font = 'bold 14px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 5);
  ctx.restore();
}

export function drawAchievementIcon(ach, x, y, size, unlocked) {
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

export function drawAchievementToast() {
  if (!S.activeAchievementToast) return;
  const t = S.activeAchievementToast;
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
  (ctx as any).roundRect(x, y, panelW, panelH, 8);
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

export function drawAchievementGallery() {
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
  (ctx as any).roundRect(x, y, panelW, panelH, 10);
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
  (ctx as any).roundRect(closeRect.x, closeRect.y, closeRect.w, closeRect.h, 8);
  ctx.fill();
  ctx.stroke();
  ctx.fillStyle = '#00ffcc';
  ctx.font = 'bold 18px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText('X', closeRect.x + closeRect.w / 2, closeRect.y + 23);
  S.galleryCloseRect = closeRect;

  S.achievementTileRects = [];

  for (let i = 0; i < ACHIEVEMENTS.length; i++) {
    const ach = ACHIEVEMENTS[i];
    const col = i % 2;
    const row = Math.floor(i / 2);
    const tx = gridLeft + col * (tileW + gapX);
    const ty = gridTop + row * (tileH + gapY);
    const unlocked = isAchievementUnlocked(ach.id);
    S.achievementTileRects.push({ x: tx, y: ty, w: tileW, h: tileH, id: ach.id });

    ctx.save();
    ctx.globalAlpha = unlocked ? 1 : 0.35;
    ctx.shadowColor = unlocked ? '#00ffcc' : 'transparent';
    ctx.shadowBlur = unlocked ? 8 : 0;
    ctx.fillStyle = 'rgba(8, 12, 26, 0.9)';
    ctx.strokeStyle = unlocked ? 'rgba(0,255,204,0.6)' : 'rgba(90,120,140,0.35)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    (ctx as any).roundRect(tx, ty, tileW, tileH, 8);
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
  if (!S.harnessMode && S.gallerySelectedIndex >= 0 && S.gallerySelectedIndex < S.achievementTileRects.length) {
    const tr = S.achievementTileRects[S.gallerySelectedIndex];
    ctx.globalAlpha = 1;
    drawFocusRing(tr.x, tr.y, tr.w, tr.h);
  }

  ctx.restore();
}

export function advanceAchievementToast(dt) {
  if (!S.activeAchievementToast && S.achievementToastQueue.length > 0) {
    S.activeAchievementToast = S.achievementToastQueue.shift();
    S.activeAchievementToast.timer = 0;
    S.activeAchievementToast.phase = 'enter';
    playAchievementChime();
  }
  if (!S.activeAchievementToast) return;
  S.activeAchievementToast.timer += dt;
  if (S.activeAchievementToast.phase === 'enter' && S.activeAchievementToast.timer >= 0.25) {
    S.activeAchievementToast.phase = 'hold';
    S.activeAchievementToast.timer = 0;
  } else if (S.activeAchievementToast.phase === 'hold' && S.activeAchievementToast.timer >= 2.5) {
    S.activeAchievementToast.phase = 'exit';
    S.activeAchievementToast.timer = 0;
  } else if (S.activeAchievementToast.phase === 'exit' && S.activeAchievementToast.timer >= 0.4) {
    S.activeAchievementToast = null;
  }
}

export function drawPowerUp(powerUp) {
  const bob = Math.sin(S.gameTime * 4 + powerUp.bobOffset) * 4;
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
      ctx.quadraticCurveTo(0, wy + Math.sin(S.gameTime * 7 + wi) * 4, s * 0.45, wy);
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

export function addScorePopup(x, y, text, color) {
  S.scorePopups.push({
    x, y,
    text,
    color,
    life: 1,
    vy: -2,
    scale: 1.5,
  });
}

export function drawFocusRing(x, y, w, h) {
  ctx.save();
  ctx.strokeStyle = '#ffffff';
  ctx.lineWidth = 2.5;
  ctx.shadowColor = '#ffffff';
  ctx.shadowBlur = 14;
  ctx.beginPath();
  (ctx as any).roundRect(x - 4, y - 4, w + 8, h + 8, 11);
  ctx.stroke();
  ctx.restore();
}

// --- Star Field ---

export function initStars() {
  S.stars = [];
  for (let i = 0; i < 80; i++) {
    S.stars.push({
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

// Parallax layers
export const bgLayers: { speed: number; shapes: any[] }[] = [
  { speed: 0.1, shapes: [] },
  { speed: 0.25, shapes: [] },
  { speed: 0.5, shapes: [] },
];

export function initBgLayers() {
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

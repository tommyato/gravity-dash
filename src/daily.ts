// Daily challenge mode — date-seeded RNG, per-day local best, daily leaderboard.
//
// startDailyChallenge takes the lifecycle's startGame as a callback so this
// module stays free of the gameplay loop. Date string drives both the
// localStorage key and the Mulberry32 seed (via FNV-1a hash).

import { S } from "./state";
import { ctx } from "./dom";
import { hashStr, makeMulberry32 } from "./utils";
import { getLocalUsername } from "./leaderboard";

export const GD_DAILY_PREFIX = 'gd-daily-';

export function getDailyDateStr(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export function getDailyDateLabel(): string {
  const d = new Date();
  return ['JAN','FEB','MAR','APR','MAY','JUN','JUL','AUG','SEP','OCT','NOV','DEC'][d.getMonth()] + ' ' + d.getDate();
}

export function getDailyLocalScore(): number | null {
  try { const v = localStorage.getItem(GD_DAILY_PREFIX + getDailyDateStr()); return v !== null ? parseInt(v, 10) : null; } catch { return null; }
}

export function setDailyLocalScore(newScore: number): void {
  try { localStorage.setItem(GD_DAILY_PREFIX + getDailyDateStr(), String(newScore)); } catch {}
}

export function cleanOldDailyScores(): void {
  const cutoff = Date.now() - 7 * 24 * 60 * 60 * 1000;
  try {
    const keys: string[] = [];
    for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k && k.startsWith(GD_DAILY_PREFIX)) keys.push(k); }
    for (const k of keys) { const d = new Date(k.slice(GD_DAILY_PREFIX.length)); if (!isNaN(d.getTime()) && d.getTime() < cutoff) localStorage.removeItem(k); }
  } catch {}
}

export async function fetchDailyLeaderboard(): Promise<void> {
  S.dailyLeaderboardData = null;
  try {
    const resp = await fetch(`https://api.tommyato.com/games/gravity-dash/leaderboards/daily-${getDailyDateStr()}?limit=10`, { signal: AbortSignal.timeout(5000) });
    if (!resp.ok) { S.dailyLeaderboardData = 'offline'; return; }
    const json = await resp.json();
    if (!Array.isArray(json)) { S.dailyLeaderboardData = 'offline'; return; }
    S.dailyLeaderboardData = json.map((raw: any, i: number) => ({
      rank: i + 1,
      username: (typeof raw.username === 'string' && raw.username.trim()) || 'Player',
      score: typeof raw.score === 'number' ? Math.max(0, Math.floor(raw.score)) : 0,
    }));
  } catch { S.dailyLeaderboardData = 'offline'; }
}

export function submitDailyScore(username: string, scoreVal: number): void {
  if (!username || !username.trim() || scoreVal <= 0) return;
  fetch(`https://api.tommyato.com/games/gravity-dash/leaderboards/daily-${getDailyDateStr()}`, {
    method: 'POST', mode: 'cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), score: scoreVal }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
}

export function drawDailyButton(x: number, y: number, w: number, h: number, label: string): void {
  ctx.save();
  ctx.fillStyle = 'rgba(8, 12, 26, 0.82)';
  ctx.strokeStyle = 'rgba(255, 153, 51, 0.55)';
  ctx.lineWidth = 1.5;
  ctx.shadowColor = 'rgba(255, 153, 51, 0.35)';
  ctx.shadowBlur = 8;
  ctx.beginPath(); (ctx as any).roundRect(x, y, w, h, 8); ctx.fill(); ctx.stroke();
  ctx.shadowBlur = 0;
  ctx.fillStyle = '#ff9933';
  ctx.font = 'bold 14px system-ui';
  ctx.textAlign = 'center';
  ctx.fillText(label, x + w / 2, y + h / 2 + 5);
  ctx.restore();
}

export function drawDailyLeaderboardPanel(cx: number, panelY: number, maxRows: number): void {
  const entries = Array.isArray(S.dailyLeaderboardData) ? S.dailyLeaderboardData.slice(0, maxRows) : [];
  const rowH = 20, headerH = 26, padV = 8, panelW = 260;
  const panelX = cx - panelW / 2;
  let displayRows = entries.length, statusText = null;
  if (S.dailyLeaderboardData === null) { displayRows = 0; statusText = 'Loading\u2026'; }
  else if (S.dailyLeaderboardData === 'offline') { displayRows = 0; statusText = 'Leaderboard offline'; }
  else if (!entries.length) { displayRows = 0; statusText = 'No scores yet \u2014 be first!'; }
  const panelH = headerH + padV * 2 + maxRows * rowH;
  const localName = getLocalUsername();
  ctx.save();
  ctx.fillStyle = 'rgba(4, 4, 18, 0.88)';
  ctx.beginPath(); (ctx as any).roundRect(panelX, panelY, panelW, panelH, 8); ctx.fill();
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

// Activates daily mode, then hands off to the supplied startGame callback.
export function startDailyChallenge(startGame: () => void): void {
  S.dailyMode = true;
  S.dailyDateStr = getDailyDateStr();
  S.dailyDateLabel = getDailyDateLabel();
  S.dailySeed = hashStr(S.dailyDateStr);
  S._seededRng = makeMulberry32(S.dailySeed);
  startGame();
}

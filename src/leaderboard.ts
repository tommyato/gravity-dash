// Global high-score leaderboard + the cool-name username pool.
//
// Username is shared with src/daily.ts (for the daily-leaderboard panel) so
// it lives here as the canonical source. Storage key matches the
// pre-refactor `cc-username` so existing players keep their handle.

import { S } from "./state";
import { ctx } from "./dom";

export const GD_LEADERBOARD_URL = 'https://api.tommyato.com/games/gravity-dash/leaderboards/high-score';
export const USERNAME_KEY = 'cc-username';

export const GD_ADJECTIVES = ['Brave','Swift','Bold','Calm','Keen','Vast','Warm','Cool','Wise','Fair',
  'Pure','Agile','Bright','Clear','Deep','Epic','Fierce','Grand','Hardy','Iron'];
export const GD_ANIMALS = ['Otter','Crane','Lynx','Raven','Finch','Bison','Gecko','Ibis','Stoat',
  'Robin','Okapi','Quail','Moose','Heron','Viper','Dingo','Egret','Lemur','Macaw','Panda'];

export function generateCoolName(): string {
  const adj = GD_ADJECTIVES[Math.floor(Math.random() * GD_ADJECTIVES.length)];
  const animal = GD_ANIMALS[Math.floor(Math.random() * GD_ANIMALS.length)];
  return `${adj}-${animal}-${10 + Math.floor(Math.random() * 90)}`;
}

export function getLocalUsername(): string {
  try {
    const stored = localStorage.getItem(USERNAME_KEY);
    if (stored && stored.trim().length > 0) return stored;
  } catch {}
  const name = generateCoolName();
  try { localStorage.setItem(USERNAME_KEY, name); } catch {}
  return name;
}

export function setLocalUsername(name: string): void {
  const clean = name.trim().replace(/[^A-Za-z0-9 _-]/g, '').slice(0, 16).trim();
  if (!clean) return;
  try { localStorage.setItem(USERNAME_KEY, clean); } catch {}
}

// leaderboardData: null=loading, 'offline'=failed, Array=entries
export async function fetchLeaderboard(): Promise<void> {
  S.leaderboardData = null;
  try {
    const resp = await fetch(GD_LEADERBOARD_URL + '?limit=10', {
      signal: AbortSignal.timeout(5000),
    });
    if (!resp.ok) { S.leaderboardData = 'offline'; return; }
    const json = await resp.json();
    if (!Array.isArray(json)) { S.leaderboardData = 'offline'; return; }
    S.leaderboardData = json.map((raw: any, i: number) => ({
      rank: i + 1,
      username: (typeof raw.username === 'string' && raw.username.trim()) || 'Player',
      score: typeof raw.score === 'number' ? Math.max(0, Math.floor(raw.score)) : 0,
    }));
  } catch {
    S.leaderboardData = 'offline';
  }
}

export function submitScore(username: string, scoreVal: number): void {
  if (!username || !username.trim() || scoreVal <= 0) return;
  fetch(GD_LEADERBOARD_URL, {
    method: 'POST',
    mode: 'cors',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username: username.trim(), score: scoreVal }),
    signal: AbortSignal.timeout(5000),
  }).catch(() => {});
}

export function drawLeaderboardPanel(cx: number, panelY: number, maxRows: number): void {
  const entries = Array.isArray(S.leaderboardData) ? S.leaderboardData.slice(0, maxRows) : [];
  const rowH = 20;
  const headerH = 26;
  const padV = 8;
  const panelW = 260;
  const panelX = cx - panelW / 2;

  let displayRows = entries.length;
  let statusText = null;
  if (S.leaderboardData === null) { displayRows = 0; statusText = 'Loading leaderboard\u2026'; }
  else if (S.leaderboardData === 'offline') { displayRows = 0; statusText = 'Leaderboard offline'; }
  else if (entries.length === 0) { displayRows = 0; statusText = 'No scores yet'; }

  const panelH = headerH + padV * 2 + maxRows * rowH;

  ctx.save();

  // Panel bg
  ctx.fillStyle = 'rgba(4, 4, 18, 0.88)';
  ctx.beginPath();
  (ctx as any).roundRect(panelX, panelY, panelW, panelH, 8);
  ctx.fill();
  ctx.strokeStyle = 'rgba(0,255,204,0.28)';
  ctx.lineWidth = 1;
  ctx.stroke();

  // Header label
  ctx.fillStyle = '#00ffcc';
  ctx.font = 'bold 11px system-ui';
  ctx.textAlign = 'center';
  ctx.shadowColor = '#00ffcc';
  ctx.shadowBlur = 5;
  ctx.fillText('TOP SCORES', cx, panelY + padV + 11);
  ctx.shadowBlur = 0;

  // Divider
  ctx.strokeStyle = 'rgba(0,255,204,0.18)';
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(panelX + 8, panelY + headerH);
  ctx.lineTo(panelX + panelW - 8, panelY + headerH);
  ctx.stroke();

  const localName = getLocalUsername();

  if (statusText) {
    ctx.fillStyle = 'rgba(100,136,160,0.85)';
    ctx.font = '11px system-ui';
    ctx.textAlign = 'center';
    ctx.fillText(statusText, cx, panelY + headerH + padV + maxRows * rowH / 2 + 4);
  } else {
    for (let i = 0; i < entries.length; i++) {
      const e = entries[i];
      const rowY = panelY + headerH + padV + i * rowH + 13;
      const isMe = e.username === localName;

      // Rank color: gold/silver/bronze/dim
      const rankColor = i === 0 ? '#ffcc00' : i === 1 ? '#aaaacc' : i === 2 ? '#cc8844' : 'rgba(100,136,160,0.8)';
      ctx.fillStyle = rankColor;
      ctx.font = 'bold 10px monospace';
      ctx.textAlign = 'left';
      ctx.fillText(`#${e.rank}`, panelX + 8, rowY);

      // Name
      ctx.fillStyle = isMe ? '#00ffcc' : 'rgba(180,210,230,0.88)';
      ctx.font = isMe ? 'bold 10px system-ui' : '10px system-ui';
      ctx.textAlign = 'left';
      const nameText = e.username.length > 16 ? e.username.slice(0, 15) + '\u2026' : e.username;
      ctx.fillText(nameText, panelX + 36, rowY);

      // Score
      ctx.fillStyle = isMe ? '#00ffcc' : 'rgba(180,210,230,0.8)';
      ctx.font = '10px monospace';
      ctx.textAlign = 'right';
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

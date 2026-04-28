// Stateless helpers + the seeded RNG entry point.
//
// `rng()` is the canonical random source for everything that must be
// deterministic under the harness. It picks: harness > daily > Math.random.
// This file lives one layer up from `state.ts`: it imports `S` to drive the
// RNG choice but otherwise has no game-domain knowledge.

import { S } from "./state";

// FNV-1a 32-bit hash. Used for harness state hashing.
export function hashStr(str: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

// Mulberry32 LCG factory. Deterministic given a seed.
export function makeMulberry32(seed: number): () => number {
  let s = seed >>> 0;
  return function() {
    s |= 0; s = s + 0x6D2B79F5 | 0;
    let t = Math.imul(s ^ s >>> 15, 1 | s);
    t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t;
    return ((t ^ t >>> 14) >>> 0) / 4294967296;
  };
}

// rng(): harness > daily > free random
export function rng(): number {
  if (S.harnessMode && S._harnessRng) return S._harnessRng();
  return (S.dailyMode && S._seededRng) ? S._seededRng() : Math.random();
}

// Geometry / easing
export function pointInRect(x: number, y: number, rect: any): boolean {
  return !!rect && x >= rect.x && x <= rect.x + rect.w && y >= rect.y && y <= rect.y + rect.h;
}

export function clamp01(value: number): number {
  return Math.max(0, Math.min(1, value));
}

export function easeOutCubic(t: number): number {
  const x = clamp01(t);
  return 1 - Math.pow(1 - x, 3);
}

export function easeInCubic(t: number): number {
  const x = clamp01(t);
  return x * x * x;
}

// Color helpers
export function parseRgbColor(color: string): [number, number, number] {
  if (typeof color !== 'string') return [0, 0, 0];
  const hex = color.trim();
  if (hex.startsWith('#')) {
    const normalized = hex.length === 4
      ? `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`
      : hex;
    const num = Number.parseInt(normalized.slice(1), 16);
    if (Number.isNaN(num)) return [0, 0, 0];
    return [(num >> 16) & 255, (num >> 8) & 255, num & 255];
  }
  const match = hex.match(/rgba?\(\s*(\d+)[^\d]+(\d+)[^\d]+(\d+)/i);
  if (!match) return [0, 0, 0];
  return [
    Number.parseInt(match[1], 10),
    Number.parseInt(match[2], 10),
    Number.parseInt(match[3], 10),
  ];
}

export function rgbStringToRgba(rgb: string, alpha: number): string {
  const [r, g, b] = parseRgbColor(rgb);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function lerpColor(rgbA: string, rgbB: string, t: number): string {
  const a = parseRgbColor(rgbA);
  const b = parseRgbColor(rgbB);
  const mix = clamp01(t);
  const r = Math.round(a[0] + (b[0] - a[0]) * mix);
  const g = Math.round(a[1] + (b[1] - a[1]) * mix);
  const bl = Math.round(a[2] + (b[2] - a[2]) * mix);
  return `rgb(${r}, ${g}, ${bl})`;
}

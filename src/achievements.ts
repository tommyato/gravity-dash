// Achievement definitions, persistent counters, and unlock side effects.
//
// Persistence is localStorage. On unlock we push to S.achievementToastQueue;
// drawing/animating the toast lives in main.ts (which owns the canvas ctx).

import { S } from "./state";

export const ACHIEVEMENTS = [
  {
    id: 'FIRST_FLIGHT',
    name: 'First Flight',
    desc: 'Survive 30 seconds in one run.',
  },
  {
    id: 'SPEED_DEMON',
    name: 'Speed Demon',
    desc: 'Hit 3.0\u00d7 speed in a single run.',
  },
  {
    id: 'ORB_HOARDER',
    name: 'Orb Hoarder',
    desc: 'Collect 50 score orbs.',
    counter: 'orbs',
  },
  {
    id: 'UNTOUCHABLE',
    name: 'Untouchable',
    desc: 'Reach score 1000 with no absorbs.',
  },
  {
    id: 'WELL_RUNNER',
    name: 'Well Runner',
    desc: 'Pass through 10 gravity wells.',
    counter: 'wells',
  },
  {
    id: 'SHIELD_BREAKER',
    name: 'Shield Breaker',
    desc: 'Absorb 5 collisions with a shield.',
    counter: 'shieldhits',
  },
  {
    id: 'CENTURION',
    name: 'Centurion',
    desc: 'Reach 500 score under 20 flips.',
  },
  {
    id: 'BIOME_TRAVELER',
    name: 'Biome Traveler',
    desc: 'See all 5 biomes in one run.',
  },
];

export const ACHIEVEMENT_BY_ID = new Map(ACHIEVEMENTS.map((ach) => [ach.id, ach]));
export const ACHIEVEMENT_KEY_PREFIX = 'gd-ach-';
export const ACHIEVEMENT_COUNTER_PREFIX = 'gd-ach-counter-';

export function readStorageNumber(key: string): number {
  try {
    const raw = localStorage.getItem(key);
    const num = raw === null ? 0 : Number(raw);
    return Number.isFinite(num) ? num : 0;
  } catch {
    return 0;
  }
}

export function writeStorageNumber(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(Math.max(0, Math.floor(value))));
  } catch {}
}

export function isAchievementUnlocked(id: string): boolean {
  try {
    return localStorage.getItem(ACHIEVEMENT_KEY_PREFIX + id) === '1';
  } catch {
    return false;
  }
}

export function unlockAchievement(id: string): boolean {
  if (isAchievementUnlocked(id)) return false;
  try {
    localStorage.setItem(ACHIEVEMENT_KEY_PREFIX + id, '1');
  } catch {
    return false;
  }
  const def = ACHIEVEMENT_BY_ID.get(id);
  if (def) {
    S.achievementToastQueue.push({ id, name: def.name, phase: 'enter', timer: 0 });
  }
  return true;
}

export function incrementAchievementCounter(name: string, amount = 1): number {
  const key = ACHIEVEMENT_COUNTER_PREFIX + name;
  const next = readStorageNumber(key) + amount;
  writeStorageNumber(key, next);
  return next;
}

export function getAchievementCounter(name: string): number {
  return readStorageNumber(ACHIEVEMENT_COUNTER_PREFIX + name);
}

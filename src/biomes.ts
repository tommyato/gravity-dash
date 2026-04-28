// 5-biome rotation: data tables, blending, theme resolution, per-biome timing.
//
// Reads `S.distance` and `S.speed` to drive theme/interval selection;
// writes `S.currentBiomeIndex`, `S.nextBiomeIndex`, `S.biomeBlend`,
// `S.biomeBand` from `updateBiomeTheme()`.

import { S } from "./state";
import { rng, clamp01, lerpColor } from "./utils";
import { BIOME_INTERVAL, BIOME_BLEND_DISTANCE } from "./constants";

export const BIOMES = [
  {
    name: 'Deep Space',
    bgGradient: [
      { stop: 0, color: 'rgb(4, 8, 22)' },
      { stop: 0.52, color: 'rgb(10, 16, 38)' },
      { stop: 1, color: 'rgb(5, 7, 18)' },
    ],
    obstacleColor: 'rgb(0, 255, 204)',
    accent: 'rgb(102, 247, 255)',
    parallaxTint: 'rgb(0, 255, 204)',
    ambientFreq: 55,
  },
  {
    name: 'Lava Corridor',
    bgGradient: [
      { stop: 0, color: 'rgb(34, 6, 10)' },
      { stop: 0.52, color: 'rgb(78, 18, 18)' },
      { stop: 1, color: 'rgb(20, 4, 8)' },
    ],
    obstacleColor: 'rgb(255, 122, 48)',
    accent: 'rgb(255, 88, 72)',
    parallaxTint: 'rgb(255, 140, 54)',
    ambientFreq: 63,
  },
  {
    name: 'Electric Grid',
    bgGradient: [
      { stop: 0, color: 'rgb(22, 8, 44)' },
      { stop: 0.52, color: 'rgb(34, 18, 82)' },
      { stop: 1, color: 'rgb(12, 6, 28)' },
    ],
    obstacleColor: 'rgb(194, 118, 255)',
    accent: 'rgb(104, 247, 255)',
    parallaxTint: 'rgb(184, 132, 255)',
    ambientFreq: 72,
  },
  {
    name: 'Ice Drift',
    bgGradient: [
      { stop: 0, color: 'rgb(8, 22, 34)' },
      { stop: 0.52, color: 'rgb(18, 44, 66)' },
      { stop: 1, color: 'rgb(5, 16, 24)' },
    ],
    obstacleColor: 'rgb(184, 232, 255)',
    accent: 'rgb(236, 250, 255)',
    parallaxTint: 'rgb(160, 224, 255)',
    ambientFreq: 58,
  },
  {
    name: 'Neon City',
    bgGradient: [
      { stop: 0, color: 'rgb(30, 8, 38)' },
      { stop: 0.52, color: 'rgb(64, 14, 70)' },
      { stop: 1, color: 'rgb(12, 6, 20)' },
    ],
    obstacleColor: 'rgb(255, 82, 214)',
    accent: 'rgb(102, 247, 255)',
    parallaxTint: 'rgb(255, 96, 205)',
    ambientFreq: 78,
  },
];

export const BIOME_OBSTACLE_CONFIG = [
  { spikeChance: 0.05 },   // 0: Deep Space — sparse, wells signature
  { spikeChance: 0.28 },   // 1: Lava — dense bursts, spikes common
  { spikeChance: 0.10 },   // 2: Electric Grid — gap-wall heavy
  { spikeChance: 0.18 },   // 3: Ice Drift — laser dominant
  { spikeChance: 0.32 },   // 4: Neon City — chaos
];

export function getBiomeObstacleInterval(): number {
  const base = Math.max(0.8, 2.2 - Math.log2(1 + S.speed * 0.005));
  switch (S.currentBiomeIndex) {
    case 0: return base * 1.45;  // Deep Space: sparse
    case 1: return base * 0.72;  // Lava: dense bursts
    case 2: return base * 0.88;  // Electric Grid: slightly dense
    case 3: return base * 1.05;  // Ice Drift: normal, lasers dominate
    case 4: return base * 0.62;  // Neon City: chaos
    default: return base;
  }
}

export function getBiomeLaserInterval(): number {
  switch (S.currentBiomeIndex) {
    case 0: return 9 + rng() * 4;     // Deep Space: very rare
    case 1: return 5 + rng() * 2.5;   // Lava: occasional
    case 2: return 3 + rng() * 2;     // Electric Grid: normal
    case 3: return 1.5 + rng() * 0.8; // Ice Drift: frequent
    case 4: return 1.1 + rng() * 0.7; // Neon City: very frequent
    default: return 3 + rng() * 2;
  }
}

export function getBiomeWellInterval(): number {
  switch (S.currentBiomeIndex) {
    case 0: return 2 + rng() * 1.5;  // Deep Space: frequent (signature)
    case 1: return 9 + rng() * 4;    // Lava: very rare
    case 2: return 7 + rng() * 3;    // Electric Grid: rare
    case 3: return 10 + rng() * 4;   // Ice Drift: very rare
    case 4: return 3 + rng() * 2;    // Neon City: occasional
    default: return 4 + rng() * 3;
  }
}

export function mixBiomeConfigs(left: any, right: any, t: number): any {
  const mix = clamp01(t);
  return {
    name: `${left.name} to ${right.name}`,
    bgGradient: left.bgGradient.map((stop: any, i: number) => ({
      stop: stop.stop,
      color: lerpColor(stop.color, right.bgGradient[i].color, mix),
    })),
    obstacleColor: lerpColor(left.obstacleColor, right.obstacleColor, mix),
    accent: lerpColor(left.accent, right.accent, mix),
    parallaxTint: lerpColor(left.parallaxTint, right.parallaxTint, mix),
    ambientFreq: left.ambientFreq + (right.ambientFreq - left.ambientFreq) * mix,
  };
}

export function updateBiomeTheme(): any {
  const biomeCount = BIOMES.length;
  const band = Math.max(0, Math.floor(S.distance / BIOME_INTERVAL));
  const bandOffset = S.distance - band * BIOME_INTERVAL;

  if (band !== S.biomeBand) {
    S.biomeBand = band;
  }

  if (band === 0) {
    S.currentBiomeIndex = 0;
    S.nextBiomeIndex = 1 % biomeCount;
    S.biomeBlend = 1;
    return BIOMES[S.currentBiomeIndex];
  }

  const incoming = band % biomeCount;
  const outgoing = (incoming - 1 + biomeCount) % biomeCount;
  if (bandOffset < BIOME_BLEND_DISTANCE) {
    S.currentBiomeIndex = outgoing;
    S.nextBiomeIndex = incoming;
    S.biomeBlend = bandOffset / BIOME_BLEND_DISTANCE;
  } else {
    S.currentBiomeIndex = incoming;
    S.nextBiomeIndex = (incoming + 1) % biomeCount;
    S.biomeBlend = 1;
  }

  if (S.biomeBlend >= 1) {
    return BIOMES[S.currentBiomeIndex];
  }
  return mixBiomeConfigs(BIOMES[S.currentBiomeIndex], BIOMES[S.nextBiomeIndex], S.biomeBlend);
}

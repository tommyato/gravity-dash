// Procedural Web Audio engine — fully synthesized SFX, no asset loads.
//
// Holds two ambient oscillators that crossfade frequency on biome change.
// All node lifecycles are bounded by stop() calls, so this is GC-safe.

import { S } from "./state";
import { BIOMES } from "./biomes";

const AudioCtx: any = (window as any).AudioContext || (window as any).webkitAudioContext;

export function initAudio(): void {
  if (S.audioCtx) return;
  S.audioCtx = new AudioCtx();
  S.masterGain = S.audioCtx.createGain();
  S.masterGain.gain.value = 0.5;
  S.masterGain.connect(S.audioCtx.destination);
}

export function startAmbient(): void {
  const ambientTheme = BIOMES[S.currentBiomeIndex] || BIOMES[0];
  if (!S.audioCtx) return;
  if (S.ambientOsc1 && S.ambientOsc2 && S.ambientGain) {
    updateAmbientForBiome(ambientTheme);
    S.ambientGain.gain.setTargetAtTime(0.08, S.audioCtx.currentTime, 1.5);
    return;
  }
  S.ambientGain = S.audioCtx.createGain();
  S.ambientGain.gain.value = 0;
  S.ambientGain.connect(S.masterGain);

  S.ambientOsc1 = S.audioCtx.createOscillator();
  S.ambientOsc1.type = 'sine';
  S.ambientOsc1.frequency.value = ambientTheme.ambientFreq;
  const f1 = S.audioCtx.createBiquadFilter();
  f1.type = 'lowpass';
  f1.frequency.value = 120;
  S.ambientOsc1.connect(f1);
  f1.connect(S.ambientGain);
  S.ambientOsc1.start();

  S.ambientOsc2 = S.audioCtx.createOscillator();
  S.ambientOsc2.type = 'sine';
  S.ambientOsc2.frequency.value = ambientTheme.ambientFreq * 1.4975;
  const f2 = S.audioCtx.createBiquadFilter();
  f2.type = 'lowpass';
  f2.frequency.value = 150;
  S.ambientOsc2.connect(f2);
  f2.connect(S.ambientGain);
  S.ambientOsc2.start();

  S.lastAmbientFreq = ambientTheme.ambientFreq;
  S.ambientGain.gain.setTargetAtTime(0.08, S.audioCtx.currentTime, 1.5);
}

export function updateAmbientForBiome(theme: any): void {
  if (!S.audioCtx || !S.ambientOsc1 || !S.ambientOsc2) return;
  if (S.lastAmbientFreq !== null && Math.abs(S.lastAmbientFreq - theme.ambientFreq) < 0.25) return;
  S.ambientOsc1.frequency.setTargetAtTime(theme.ambientFreq, S.audioCtx.currentTime, 0.4);
  S.ambientOsc2.frequency.setTargetAtTime(theme.ambientFreq * 1.4975, S.audioCtx.currentTime, 0.4);
  S.lastAmbientFreq = theme.ambientFreq;
}

export function stopAmbient(): void {
  if (S.ambientGain) {
    S.ambientGain.gain.setTargetAtTime(0, S.audioCtx.currentTime, 0.3);
  }
}

export function playFlipSound(): void {
  if (!S.audioCtx) return;
  const osc = S.audioCtx.createOscillator();
  const g = S.audioCtx.createGain();
  osc.type = 'sine';
  const base = S.gravityDir > 0 ? 600 : 800;
  osc.frequency.setValueAtTime(base, S.audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(base * 1.5, S.audioCtx.currentTime + 0.08);
  osc.frequency.exponentialRampToValueAtTime(base * 0.8, S.audioCtx.currentTime + 0.15);
  g.gain.setValueAtTime(0.15, S.audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, S.audioCtx.currentTime + 0.15);
  osc.connect(g);
  g.connect(S.masterGain);
  osc.start();
  osc.stop(S.audioCtx.currentTime + 0.16);
}

export function playScoreSound(): void {
  if (!S.audioCtx) return;
  const osc = S.audioCtx.createOscillator();
  const g = S.audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(880, S.audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(1100, S.audioCtx.currentTime + 0.1);
  g.gain.setValueAtTime(0.12, S.audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, S.audioCtx.currentTime + 0.2);
  osc.connect(g);
  g.connect(S.masterGain);
  osc.start();
  osc.stop(S.audioCtx.currentTime + 0.21);
}

export function playDeathSound(): void {
  if (!S.audioCtx) return;
  const osc = S.audioCtx.createOscillator();
  const g = S.audioCtx.createGain();
  osc.type = 'sawtooth';
  const filt = S.audioCtx.createBiquadFilter();
  filt.type = 'lowpass';
  filt.frequency.setValueAtTime(2000, S.audioCtx.currentTime);
  filt.frequency.exponentialRampToValueAtTime(80, S.audioCtx.currentTime + 0.6);
  osc.frequency.setValueAtTime(200, S.audioCtx.currentTime);
  osc.frequency.exponentialRampToValueAtTime(50, S.audioCtx.currentTime + 0.5);
  g.gain.setValueAtTime(0.2, S.audioCtx.currentTime);
  g.gain.exponentialRampToValueAtTime(0.001, S.audioCtx.currentTime + 0.6);
  osc.connect(filt);
  filt.connect(g);
  g.connect(S.masterGain);
  osc.start();
  osc.stop(S.audioCtx.currentTime + 0.65);

  // Low thud
  const osc2 = S.audioCtx.createOscillator();
  const g2 = S.audioCtx.createGain();
  osc2.type = 'sine';
  osc2.frequency.setValueAtTime(80, S.audioCtx.currentTime);
  osc2.frequency.exponentialRampToValueAtTime(30, S.audioCtx.currentTime + 0.3);
  g2.gain.setValueAtTime(0.25, S.audioCtx.currentTime);
  g2.gain.exponentialRampToValueAtTime(0.001, S.audioCtx.currentTime + 0.35);
  osc2.connect(g2);
  g2.connect(S.masterGain);
  osc2.start();
  osc2.stop(S.audioCtx.currentTime + 0.36);
}

export function playShieldPickupSound(): void {
  if (!S.audioCtx) return;
  const now = S.audioCtx.currentTime;
  const osc = S.audioCtx.createOscillator();
  const g = S.audioCtx.createGain();
  osc.type = 'triangle';
  osc.frequency.setValueAtTime(540, now);
  osc.frequency.exponentialRampToValueAtTime(880, now + 0.12);
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(0.18, now + 0.02);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.24);
  osc.connect(g);
  g.connect(S.masterGain);
  osc.start(now);
  osc.stop(now + 0.25);
}

export function playShieldBreakSound(): void {
  if (!S.audioCtx) return;
  const now = S.audioCtx.currentTime;
  const noise = S.audioCtx.createBufferSource();
  const buffer = S.audioCtx.createBuffer(1, S.audioCtx.sampleRate * 0.18, S.audioCtx.sampleRate);
  const channel = buffer.getChannelData(0);
  for (let i = 0; i < channel.length; i++) {
    channel[i] = (Math.random() * 2 - 1) * (1 - i / channel.length);
  }
  const filter = S.audioCtx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(1200, now);
  const g = S.audioCtx.createGain();
  g.gain.setValueAtTime(0.2, now);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
  noise.buffer = buffer;
  noise.connect(filter);
  filter.connect(g);
  g.connect(S.masterGain);
  noise.start(now);
  noise.stop(now + 0.19);
}

export function playSlowMoSound(): void {
  if (!S.audioCtx) return;
  const now = S.audioCtx.currentTime;
  const osc = S.audioCtx.createOscillator();
  const lfo = S.audioCtx.createOscillator();
  const lfoGain = S.audioCtx.createGain();
  const g = S.audioCtx.createGain();
  osc.type = 'sawtooth';
  osc.frequency.setValueAtTime(660, now);
  osc.frequency.exponentialRampToValueAtTime(220, now + 0.35);
  lfo.type = 'sine';
  lfo.frequency.setValueAtTime(10, now);
  lfoGain.gain.value = 35;
  lfo.connect(lfoGain);
  lfoGain.connect(osc.frequency);
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(0.14, now + 0.03);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.4);
  osc.connect(g);
  g.connect(S.masterGain);
  osc.start(now);
  lfo.start(now);
  osc.stop(now + 0.42);
  lfo.stop(now + 0.42);
}

export function playMagnetSound(): void {
  if (!S.audioCtx) return;
  const now = S.audioCtx.currentTime;
  const freqs = [1000, 1300, 1600, 1900];
  for (let i = 0; i < freqs.length; i++) {
    const osc = S.audioCtx.createOscillator();
    const g = S.audioCtx.createGain();
    const start = now + i * 0.05;
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(freqs[i], start);
    g.gain.setValueAtTime(0.001, start);
    g.gain.linearRampToValueAtTime(0.11, start + 0.02);
    g.gain.exponentialRampToValueAtTime(0.001, start + 0.14);
    osc.connect(g);
    g.connect(S.masterGain);
    osc.start(start);
    osc.stop(start + 0.15);
  }
}

export function playPhaseBurstSound(): void {
  if (!S.audioCtx) return;
  const now = S.audioCtx.currentTime;
  const osc = S.audioCtx.createOscillator();
  const osc2 = S.audioCtx.createOscillator();
  const g = S.audioCtx.createGain();
  osc.type = 'sine';
  osc2.type = 'triangle';
  osc.frequency.setValueAtTime(380, now);
  osc.frequency.exponentialRampToValueAtTime(1400, now + 0.32);
  osc2.frequency.setValueAtTime(760, now);
  osc2.frequency.exponentialRampToValueAtTime(2800, now + 0.32);
  g.gain.setValueAtTime(0.001, now);
  g.gain.linearRampToValueAtTime(0.13, now + 0.04);
  g.gain.exponentialRampToValueAtTime(0.001, now + 0.42);
  osc.connect(g);
  osc2.connect(g);
  g.connect(S.masterGain);
  osc.start(now); osc2.start(now);
  osc.stop(now + 0.44); osc2.stop(now + 0.44);
}

export function playAchievementChime(): void {
  if (!S.audioCtx) return;
  const now = S.audioCtx.currentTime;
  const notes = [880, 1320];
  for (let i = 0; i < notes.length; i++) {
    const start = now + i * 0.07;
    const osc = S.audioCtx.createOscillator();
    const gain = S.audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.setValueAtTime(notes[i], start);
    gain.gain.setValueAtTime(0.001, start);
    gain.gain.linearRampToValueAtTime(0.05, start + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.001, start + 0.06);
    osc.connect(gain);
    gain.connect(S.masterGain);
    osc.start(start);
    osc.stop(start + 0.08);
  }
}

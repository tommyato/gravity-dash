// DOM element references resolved once at module load.
//
// Centralizing here so non-main modules can share `ctx` / `canvas` without
// relying on a global. Order: dom.ts is imported eagerly; element ids are
// declared in src/index.html.

export const canvas = document.getElementById('c') as HTMLCanvasElement;
export const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
export const pauseBtn = document.getElementById('pauseBtn') as HTMLDivElement;
export const adOfferBtn = document.getElementById('adOfferBtn') as HTMLButtonElement;
export const usernameInput = document.getElementById('usernameInput') as HTMLInputElement;

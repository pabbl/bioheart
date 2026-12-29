// mulberry32. O estado vive em state.rng para a partida ser repetível por seed + comandos.

/** @param {{rng:number}} state @returns {number} [0,1) */
export function rand(state) {
  state.rng = (state.rng + 0x6d2b79f5) >>> 0;
  let t = state.rng;
  t = Math.imul(t ^ (t >>> 15), t | 1);
  t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

export const between = (state, min, max) => min + rand(state) * (max - min);

// Câmera decorativa do menu: alterna a gravação original e as amostras da loja.
import { specialPortrait } from '../render/specimens.js';

const FEEDS = [null, 'brutamontes', 'cuspidor', 'chamador'];
const HOLD_MS = 5400;

export function createCameraFeed(original, specimen, number) {
  let time = 0;
  let shown = -1;

  function show(index) {
    if (index === shown) return;
    shown = index;
    // Reusa os retratos rasterizados do jogo; nenhum recurso externo nem rótulo de personagem.
    if (index !== 0) specimen.src = specialPortrait(FEEDS[index]);
    original.toggleAttribute('hidden', index !== 0);
    specimen.hidden = index === 0;
    number.textContent = `CAM ${String(index + 1).padStart(2, '0')}`;
  }

  function reset() {
    time = 0;
    show(0);
  }
  reset();
  return {
    reset,
    update(dt, still) {
      if (still) {
        reset();
        return;
      }
      time = (time + Math.max(0, dt)) % (HOLD_MS * FEEDS.length);
      show(Math.floor(time / HOLD_MS));
    },
  };
}

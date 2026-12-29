// Título BIOHEART pintado como letreiro: face em três tons, linha de luz no topo do traço,
// filete no meio, 2 px de lateral para baixo e para a direita (luz do alto à esquerda) e contorno escuro.
import { PAL, mix, makeCanvas } from '../render/palette.js';

const W = 12; // condensada: oito letras precisam caber em 360 px de largura
const H = 24;
const WORD = 'BIOHEART';

// Contornos na grade 12x24, haste de 4; os furos saem pela regra par-ímpar.
const LETTERS = {
  B: [
    [[0, 0], [9, 0], [12, 3], [12, 9], [10, 11.5], [12, 14], [12, 21], [9, 24], [0, 24]],
    [[4, 5], [7, 5], [8, 6], [8, 8], [7, 9], [4, 9]],
    [[4, 14], [7, 14], [8, 15], [8, 18], [7, 19], [4, 19]],
  ],
  I: [
    [[2, 0], [10, 0], [10, 4], [8, 4], [8, 20], [10, 20], [10, 24], [2, 24], [2, 20], [4, 20], [4, 4], [2, 4]],
  ],
  O: [
    [[3, 0], [9, 0], [12, 3], [12, 21], [9, 24], [3, 24], [0, 21], [0, 3]],
    [[5, 5], [7, 5], [8, 6], [8, 18], [7, 19], [5, 19], [4, 18], [4, 6]],
  ],
  H: [
    [[0, 0], [4, 0], [4, 9], [8, 9], [8, 0], [12, 0], [12, 24], [8, 24], [8, 14], [4, 14], [4, 24], [0, 24]],
  ],
  E: [
    [[0, 0], [12, 0], [12, 5], [4, 5], [4, 9], [10, 9], [10, 14], [4, 14], [4, 19], [12, 19], [12, 24], [0, 24]],
  ],
  A: [
    [[3, 0], [9, 0], [12, 3], [12, 24], [8, 24], [8, 17], [4, 17], [4, 24], [0, 24], [0, 3]],
    [[5, 5], [7, 5], [8, 6], [8, 12], [4, 12], [4, 6]],
  ],
  R: [
    [[0, 0], [9, 0], [12, 3], [12, 10], [10, 12], [12, 15], [12, 24], [8, 24], [8, 16], [7, 14], [4, 14], [4, 24], [0, 24]],
    [[4, 5], [7, 5], [8, 6], [8, 8], [7, 9], [4, 9]],
  ],
  T: [
    [[0, 0], [12, 0], [12, 5], [8, 5], [8, 24], [4, 24], [4, 5], [0, 5]],
  ],
};

function inside(polygons, x, y) {
  let odd = false;
  for (const points of polygons) {
    for (let i = 0, j = points.length - 1; i < points.length; j = i++) {
      const [xi, yi] = points[i];
      const [xj, yj] = points[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
    }
  }
  return odd;
}

export function drawLetter(char, on) {
  const mask = (x, y) => x >= 0 && y >= 0 && x < W && y < H && inside(LETTERS[char], x + 0.5, y + 0.5);
  const side = (x, y) => mask(x - 1, y - 1) || mask(x - 2, y - 2);
  const solid = (x, y) => mask(x, y) || side(x, y);
  const canvas = makeCanvas(W + 4, H + 4);
  const ctx = canvas.getContext('2d');
  const tones = on
    ? { top: '#ff413b', mid: '#de242b', low: '#b31627', edge: '#ff8273', line: '#f83537', side: '#771220', far: '#390b14' }
    : { top: '#ca3032', mid: '#ab1c26', low: '#87131f', edge: '#df5350', line: '#bd242b', side: '#590e19', far: '#2d0a14' };
  for (let y = -1; y <= H + 2; y++) {
    for (let x = -1; x <= W + 2; x++) {
      let color = null;
      if (mask(x, y)) {
        color = y < 7 ? tones.top : y < 15 ? tones.mid : tones.low;
        // Duas falhas na tinta do letreiro, fixas por letra para não cintilar.
        const wear = (x * 13 + y * 19 + char.charCodeAt(0)) % 61;
        if (y === 12) color = tones.line;
        if (y > 4 && wear < 2) color = tones.side;
        if (!mask(x, y - 1)) color = tones.edge;
        else if (!mask(x + 1, y) && y >= 15) color = mix(tones.low, PAL.breu, 0.18);
      } else if (side(x, y)) {
        color = mask(x - 1, y - 1) ? tones.side : tones.far;
      } else if (solid(x - 1, y) || solid(x + 1, y) || solid(x, y - 1) || solid(x, y + 1)) {
        color = PAL.breu;
      }
      if (!color) continue;
      ctx.fillStyle = color;
      ctx.fillRect(x + 1, y + 1, 1, 1);
    }
  }
  return canvas;
}

/** Largura do letreiro em pixels da grade (cada canvas tem W + 4 e invade 2 px o seguinte). */
export const TITLE_W = WORD.length * (W + 4) - (WORD.length - 1) * 2;
export const TITLE_H = 28;

export function createTitle(container, failing = 2) {
  const letters = [...WORD].map((char) => {
    const view = makeCanvas(W + 4, H + 4);
    return { view, on: drawLetter(char, true), off: drawLetter(char, false) };
  });
  container.replaceChildren(...letters.map((l) => l.view));
  const paint = (l, on) => {
    const ctx = l.view.getContext('2d');
    ctx.clearRect(0, 0, l.view.width, l.view.height);
    ctx.drawImage(on ? l.on : l.off, 0, 0);
  };
  letters.forEach((l) => paint(l, true));

  // irregular, como lâmpada ruim: duas piscadas curtas e um tempo acesa
  const pattern = [2600, 70, 90, 140, 1900, 50, 3300, 420];
  let step = 0;
  let wait = pattern[0];
  let lit = true;

  return {
    /** k = pixels de tela por pixel da grade */
    resize(k) {
      for (const l of letters) {
        l.view.style.width = `${(W + 4) * k}px`;
        l.view.style.height = `${(H + 4) * k}px`;
        l.view.style.marginRight = `${-2 * k}px`;
      }
    },
    update(dt, still) {
      if (still) {
        if (!lit) paint(letters[failing], (lit = true));
        return;
      }
      wait -= dt;
      if (wait > 0) return;
      step = (step + 1) % pattern.length;
      wait = pattern[step];
      lit = step % 2 === 0;
      paint(letters[failing], lit);
    },
  };
}

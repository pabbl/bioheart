// Imagem de cada fase na tela Fases: um recorte do próprio mapa, ou chuvisco se ela está fechada.
import { buildCity, BLEED_X, BLEED_Y } from './city.js';
import { getLang } from '../ui/i18n.js';

export const FEED_W = 192;
export const FEED_H = 108;
// canto do recorte, em pixels do mundo: o trecho que identifica cada mapa
const CORNER = { feira: [156, 126], porto: [24, 36], rio: [150, 160], paris: [150, 60], berlim: [150, 70] };
const feeds = new Map(); // as placas mudam com o idioma

function cityFeed(level) {
  const key = `${level.id}:${getLang()}`;
  if (!feeds.has(key)) {
    const { base, front } = buildCity(level);
    const feed = document.createElement('canvas');
    feed.width = FEED_W;
    feed.height = FEED_H;
    const ctx = feed.getContext('2d');
    const [x, y] = CORNER[level.id] ?? [(level.w - FEED_W) / 2, (level.h - FEED_H) / 2];
    for (const layer of [base, front]) ctx.drawImage(layer, -BLEED_X - x, -BLEED_Y - y);
    feeds.set(key, feed);
  }
  return feeds.get(key);
}

function noise(ctx, seed) {
  let n = seed;
  for (let y = 0; y < FEED_H; y += 2) {
    for (let x = 0; x < FEED_W; x += 3) {
      n = (n * 16807) % 2147483647;
      ctx.fillStyle = ['#160b13', '#1e1018', '#2a1621', '#3a1f2c'][n & 3];
      ctx.fillRect(x, y, 3, 2);
    }
  }
}

export function paintFeed(canvas, { level, state }) {
  const ctx = canvas.getContext('2d');
  if (state === 'fechada') noise(ctx, level.seed + 1);
  else ctx.drawImage(cityFeed(level), 0, 0);
}

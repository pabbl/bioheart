// Apresentação das chegadas emitidas pela partida. Nenhum veículo ou marcador interfere na simulação.
import { makeCanvas } from './palette.js';
import { drawText, measure } from './font.js';
import { t } from '../ui/i18n.js';

const ARRIVAL_MS = 2100;
const BANNER_MS = 2300;
const clamp = (n) => Math.max(0, Math.min(1, n));
const vehicles = { van: 24, bus: 31, truck: 29 };

function paintVehicle(ctx, x, y, kind, direction, lit = true) {
  const width = vehicles[kind] ?? vehicles.van;
  const left = Math.round(x - width / 2), top = Math.round(y - 13);
  const rect = (color, dx, dy, w, h) => {
    ctx.fillStyle = color;
    ctx.fillRect(left + dx, top + dy, w, h);
  };
  rect('rgba(9,7,10,.45)', 1, 12, width - 2, 3);
  rect('#101016', 3, 1, width - 6, 13);
  for (const wheel of [4, width - 8]) rect('#0d0b12', wheel, 11, 4, 3);
  rect('#a9a2a2', 2, 3, width - 4, 9);
  rect('#d9d0c5', 3, 2, width - 7, 3);
  rect('#743c49', 3, 8, width - 6, 2);
  const nose = direction > 0 ? width - 8 : 3;
  rect('#272730', nose, 4, 5, 4);
  if (kind === 'bus') {
    for (let i = 6; i < width - 7; i += 5) rect('#38343c', i, 4, 3, 3);
  } else if (kind === 'truck') {
    rect('#716c75', direction > 0 ? 3 : 9, 4, width - 12, 5);
  } else {
    rect('#38343c', direction > 0 ? 4 : width - 9, 4, 4, 3);
  }
  rect('#e6d8bd', direction > 0 ? width - 2 : 1, 6, 1, 3);
  // Farol de alerta fictício: uma luz vermelha lenta, nunca piscadas intensas.
  const center = Math.floor(width / 2) - 2;
  rect('#311924', center - 1, 0, 6, 3);
  rect(lit ? '#f17778' : '#a34551', center, 1, 4, 1);
}

function wrapWords(label, maxWidth) {
  const lines = [];
  let line = '';
  for (const word of label.split(/\s+/)) {
    if (!word) continue;
    const next = line ? line + ' ' + word : word;
    if (measure(next) <= maxWidth) { line = next; continue; }
    if (line) { lines.push(line); line = ''; }
    for (const ch of word) {
      if (line && measure(line + ch) > maxWidth) { lines.push(line); line = ''; }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines;
}

export function createArrivals(level) {
  let vehiclesIn = [], banners = [];
  let lastBannerEnd = 0;
  const seen = new Set();
  const cards = new Map();

  function prune(clock) {
    vehiclesIn = vehiclesIn.filter(e => clock - e.start < ARRIVAL_MS);
    banners = banners.filter(e => clock < e.end);
  }

  function cardFor(label, maxWidth, trait = '') {
    const key = label + trait + ':' + maxWidth;
    if (cards.has(key)) return cards.get(key);
    const lines = wrapWords(label, Math.max(24, maxWidth - 33));
    const titleLines = lines.length;
    if (trait) lines.push(...wrapWords(trait, maxWidth - 33));
    const width = Math.min(maxWidth, Math.max(...lines.map(measure)) + 33);
    const height = Math.max(28, lines.length * 13 + 8);
    const image = makeCanvas(width, height);
    const ctx = image.getContext('2d');
    ctx.fillStyle = '#140e15';
    ctx.fillRect(0, 0, width, height);
    ctx.fillStyle = '#b34a59';
    ctx.fillRect(0, 0, 3, height);
    ctx.fillStyle = '#432331';
    ctx.fillRect(3, height - 1, width - 3, 1);
    ctx.fillRect(6, 4, 22, 20);
    for (let i = 0; i < lines.length; i++) drawText(ctx, lines[i], 31, 5 + i * 13, i < titleLines ? '#f3dec9' : '#ffba69');
    if (cards.size >= 12) cards.clear();
    cards.set(key, image);
    return image;
  }

  return {
    reset() {
      vehiclesIn = []; banners = []; lastBannerEnd = 0; seen.clear(); cards.clear();
    },
    emit(event, clock) {
      if (event.type === 'boss-converted') {
        banners = banners.filter(b => b.actorId !== event.actorId);
        return;
      }
      if (event.type !== 'boss-arrival' && event.type !== 'containment-arrival') return;
      if (event.levelId !== level.id || !Number.isFinite(event.x) || !Number.isFinite(event.y)) return;
      const key = event.type + ':' + event.actorId;
      if (seen.has(key)) return;
      seen.add(key);
      const start = Math.max(clock, lastBannerEnd);
      lastBannerEnd = start + BANNER_MS;
      banners.push({ ...event, start, end: lastBannerEnd });
      if (event.type === 'containment-arrival') vehiclesIn.push({ ...event, start: clock });
    },
    drawables(ctx, camX, camY, clock, reduced) {
      prune(clock);
      return vehiclesIn.map(event => {
        const age = Math.max(0, clock - event.start);
        const dir = event.x < level.w / 2 ? 1 : -1;
        const p = reduced ? 1 : 1 - (1 - clamp(age / 850)) ** 2;
        const x = event.x - dir * 34 * (1 - p);
        return {
          y: event.y,
          draw() {
            ctx.save();
            if (!reduced) ctx.globalAlpha *= clamp((ARRIVAL_MS - age) / 350);
            // O Porto anuncia chegada pela água, mas os reforços nascem em terra.
            const vehicle = event.vehicle === 'boat' ? 'van' : event.vehicle;
            paintVehicle(ctx, x - camX, event.y - camY, vehicle, dir, reduced || Math.floor(age / 650) % 2 === 0);
            ctx.restore();
          },
        };
      });
    },
    markBosses(ctx, camX, camY, actors, clock = 0, reduced = false) {
      for (const a of actors) {
        if (!a.actor.bossId || a.actor.role !== 'civil') continue;
        const x = Math.round(a.x) - camX, y = Math.round(a.y) - camY;
        // Marcador de alvo persistente, sem nome ou barra inventada sobre o civil.
        const lift = reduced ? 0 : Math.round(Math.sin(clock / 250));
        ctx.fillStyle = '#190e16';
        ctx.fillRect(x - 5, y + 3 + lift, 11, 4);
        ctx.fillStyle = '#ffbc57';
        ctx.fillRect(x - 4, y + 4 + lift, 9, 1);
        ctx.fillRect(x - 2, y + 5 + lift, 5, 1);
        ctx.fillStyle = '#ffe7ae';
        ctx.fillRect(x - 8, y - 2, 3, 1);
        ctx.fillRect(x - 8, y - 2, 1, 4);
        ctx.fillRect(x + 5, y - 2, 3, 1);
        ctx.fillRect(x + 7, y - 2, 1, 4);

      }
    },
    banner(ctx, clock, reduced, actors) {
      prune(clock);
      const event = banners.find(e => clock >= e.start && clock < e.end);
      if (!event || ctx.canvas.width < 72) return;
      const boss = event.type === 'boss-arrival';
      const label = boss ? t('arrival.boss', t(`boss.${event.bossId}`)) : t('arrival.containment');
      const image = cardFor(label, Math.min(196, ctx.canvas.width - 8), boss ? t('trait.' + event.bossId) : '');
      const slide = reduced ? 0 : Math.round(12 * (1 - clamp((clock - event.start) / 210)) ** 2);
      const x = ctx.canvas.width - image.width - 4 + slide;
      const y = Math.max(4, ctx.canvas.height - image.height - 28);
      ctx.save();
      if (!reduced) ctx.globalAlpha *= Math.min(1, (clock - event.start) / 160, (event.end - clock) / 220);
      ctx.drawImage(image, x, y);
      const actor = boss ? actors.find(a => a.actor.id === event.actorId) : null;
      if (actor) ctx.drawImage(actor.img, x + 17 - (actor.img.width >> 1), y + 24 - actor.img.height);
      else if (!boss) {
        // Selo pequeno e inteiro: o veículo detalhado está na cena, não cortado na ficha.
        ctx.fillStyle = '#b9aca4';
        ctx.fillRect(x + 8, y + 11, 18, 9);
        ctx.fillStyle = '#322a32';
        ctx.fillRect(x + 17, y + 12, 7, 3);
        ctx.fillRect(x + 10, y + 19, 3, 2);
        ctx.fillRect(x + 21, y + 19, 3, 2);
        ctx.fillStyle = '#d55160';
        ctx.fillRect(x + 14, y + 9, 6, 2);
      }
      else {
        ctx.fillStyle = '#eaa49f';
        ctx.fillRect(x + 14, y + 9, 6, 10);
        ctx.fillRect(x + 12, y + 11, 10, 6);
      }
      ctx.restore();
    },
  };
}

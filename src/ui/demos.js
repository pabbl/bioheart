// Ilustrações feitas com os mesmos sprites, poste e luz do jogo: "como jogar" e o resultado.
import { PAL, makeCanvas } from '../render/palette.js';
import { spriteFor, drawEye, infectionMark } from '../render/sprites.js';
import { lampPost } from '../render/city.js';
import { DARK, LIT, WARM, quantize } from '../render/light.js';

const STEPS = [1, 0, 2, 0];

function ground(ctx, w, h) {
  ctx.fillStyle = '#85809a';
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = '#777289';
  for (let y = 4; y < h; y += 8) ctx.fillRect(0, y, w, 1);
  for (let y = 4, row = 0; y < h; y += 8, row++) for (let x = (row % 2) * 6; x < w; x += 12) ctx.fillRect(x, y, 1, 8);
}

function actor(ctx, type, variant, facing, x, y, frame) {
  const img = spriteFor(type, variant, facing, frame);
  ctx.fillStyle = 'rgba(13,15,34,.45)';
  ctx.fillRect(x - 3, y, 8, 2);
  ctx.drawImage(img, x - (img.width >> 1), y - img.height + 2);
  return { img, left: x - (img.width >> 1), top: y - img.height + 2 };
}

function infected(ctx, body, x, y, life) {
  const mark = infectionMark();
  ctx.drawImage(mark, x - (mark.width >> 1), body.top - mark.height);
  ctx.fillStyle = PAL.breu;
  ctx.fillRect(x - 5, y + 3, 11, 3);
  ctx.fillStyle = life < 0.25 ? PAL.sirene : PAL.hematoma;
  ctx.fillRect(x - 4, y + 4, Math.ceil(life * 9), 1);
}

const lightmaps = new Map();
function lightmap(w, h, dark) {
  const key = `${w}x${h}${dark}`;
  let map = lightmaps.get(key);
  if (map) return map;
  map = makeCanvas(w, h);
  const ctx = map.getContext('2d');
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const d = Math.hypot(x - 22, (y - h + 12) * 1.5) / 44;
      const q = dark ? 0 : quantize(Math.max(0, 1 - d) ** 0.8, x, y);
      const color = dark ? DARK : LIT.map((c, i) => Math.round(c + (WARM[i] - c) * q));
      ctx.fillStyle = `rgb(${color.join(',')})`;
      ctx.fillRect(x, y, 1, 1);
    }
  }
  lightmaps.set(key, map);
  return map;
}

let post;

/** Metade acesa (dark=false) ou apagada da regra central. */
export function drawRule(canvas, dark, t) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const loop = (t % 3600) / 3600;
  const step = STEPS[(t / 130 | 0) % 4];
  const feet = h - 10;
  post ??= lampPost();
  ground(ctx, w, h);
  ctx.drawImage(post, 14, feet - post.height);
  // O zumbi tem a mesma velocidade e resistência; só a percepção do civil muda.
  const zx = Math.round(30 + loop * 22);
  const cx = dark ? w - 16 : Math.round(51 + loop * (w - 64));
  const zombie = actor(ctx, 'arrastado', 3, 's', zx, feet, step);
  const civil = actor(ctx, 'morador', 0, dark ? 'd' : 's', cx, feet, dark ? 0 : step);
  ctx.globalCompositeOperation = 'multiply';
  ctx.drawImage(lightmap(w, h, dark), 0, 0);
  ctx.globalCompositeOperation = 'source-over';
  const head = { x: 19, y: feet - post.height + 2 }; // lâmpada dentro do sprite do poste
  if (dark) {
    ctx.globalAlpha = 0.3;
    ctx.drawImage(civil.img, civil.left, civil.top);
    ctx.globalAlpha = 0.56;
    ctx.drawImage(zombie.img, zombie.left, zombie.top);
    ctx.globalAlpha = 1;
    for (const [x, y] of zombie.img.eyes) drawEye(ctx, zombie.left + x, zombie.top + y);
  } else {
    ctx.fillStyle = '#ffcf7a';
    ctx.fillRect(head.x, head.y, 4, 2);
    ctx.fillStyle = '#fff2cc';
    ctx.fillRect(head.x, head.y + 1, 4, 1);
    ctx.fillStyle = PAL.sodio;
    ctx.fillRect(cx, civil.top - 7, 1, 3);
    ctx.fillRect(cx, civil.top - 3, 1, 1);
  }
  infected(ctx, zombie, zx, feet, 1 - loop * 0.4);
}

/** Um tipo parado, para as duplas "quem vira o quê". */
export function drawCitizen(canvas, type, variant, t) {
  const ctx = canvas.getContext('2d');
  ctx.clearRect(0, 0, canvas.width, canvas.height);
  actor(ctx, type, variant, 'd', canvas.width >> 1, canvas.height - 3, STEPS[(t / 180 | 0) % 4]);
}

function lampCone(ctx, x, top, bottom) {
  for (let y = top; y < bottom; y++) {
    const half = 3 + Math.floor((y - top) * 0.55);
    ctx.fillStyle = 'rgba(255,174,69,.13)';
    ctx.fillRect(x - half, y, half * 2 + 1, 1);
    ctx.fillStyle = 'rgba(255,190,100,.13)';
    ctx.fillRect(x - (half >> 1), y, (half >> 1) * 2 + 1, 1);
  }
  for (const [rx, ry, color] of [[19, 4, 'rgba(255,174,69,.22)'], [12, 3, 'rgba(255,190,100,.3)']]) {
    ctx.fillStyle = color;
    for (let dy = -ry; dy <= ry; dy++) {
      const half = Math.round(rx * Math.sqrt(1 - (dy * dy) / ((ry + 0.5) ** 2)));
      ctx.fillRect(x - half, bottom + dy, half * 2 + 1, 1);
    }
  }
}

// telhados ao fundo: [x, largura, altura]; uma rua só, para os três postes
const ROOFS = [[0, 13, 13], [13, 19, 19], [32, 11, 10], [43, 17, 16], [60, 12, 22], [72, 20, 12], [92, 13, 18], [105, 16, 11], [121, 11, 17]];

function street(ctx, w, feet, h, lit) {
  const column = w / lit.length;
  const at = (x) => lit[Math.min(lit.length - 1, Math.floor(x / column))];
  ctx.fillStyle = '#1b1e46';
  ctx.fillRect(0, 0, w, h);
  for (const [x, wide, tall] of ROOFS) {
    const top = feet - 4 - tall;
    ctx.fillStyle = '#12142f';
    ctx.fillRect(x, top, wide, tall);
    ctx.fillStyle = '#2a2d58';
    ctx.fillRect(x, top, wide, 1);
    for (let wy = top + 4; wy < feet - 8; wy += 6) {
      for (let wx = x + 3; wx < x + wide - 3; wx += 5) {
        ctx.fillStyle = at(wx) && (wx * 7 + wy * 3) % 5 < 2 ? '#c98d4a' : '#22254d';
        ctx.fillRect(wx, wy, 2, 2);
      }
    }
  }
  ctx.fillStyle = '#2a2d4a';
  ctx.fillRect(0, feet - 4, w, h - feet + 4);
  ctx.fillStyle = '#44486f';
  ctx.fillRect(0, feet - 4, w, 1);
  ctx.fillStyle = '#23264a';
  for (let x = 6; x < w; x += 11) ctx.fillRect(x, feet - 3, 1, h - feet + 3);
}

/** Três postes na mesma rua. Cada estrela ganha é um poste que pisca e morre. Devolve quantos já apagaram. */
export function drawPosts(canvas, stars, t) {
  const ctx = canvas.getContext('2d');
  const { width: w, height: h } = canvas;
  const column = w / 3;
  const feet = h - 5;
  post ??= lampPost();
  const posts = [0, 1, 2].map((i) => {
    const dt = t - (500 + i * 520);
    const earned = i < stars;
    const dead = earned && dt >= 260;
    const blink = earned && dt >= 0 && dt < 260 && (dt / 65 | 0) % 2 === 0;
    return { x: Math.round(i * column + column / 2) - 5, dead, lit: !dead && !blink };
  });
  street(ctx, w, feet, h, posts.map((p) => p.lit));
  const top = feet - post.height;
  posts.forEach(({ x, dead, lit }, i) => {
    if (lit) lampCone(ctx, x + 6, top + 4, feet);
    ctx.fillStyle = 'rgba(13,15,34,.6)';
    ctx.fillRect(x - 1, feet - 1, 9, 2);
    ctx.drawImage(post, x, top);
    ctx.fillStyle = lit ? '#ffcf7a' : '#3a3f66';
    ctx.fillRect(x + 5, top + 2, 4, 2);
    ctx.fillStyle = lit ? '#fff2cc' : '#4d527c';
    ctx.fillRect(x + 5, top + 3, 4, 1);
    if (!dead) return;
    // no escuro, os infectados chegam: corpo quase apagado e olhos acesos
    const blinking = (t + i * 700) % 2600 < 110;
    for (const [type, dx, facing] of [['arrastado', -10, 's'], ['disparado', 15, 'l']]) {
      ctx.globalAlpha = 0.45;
      const body = actor(ctx, type, i, facing, x + dx, feet, 0);
      ctx.globalAlpha = 1;
      if (!blinking) for (const [ex, ey] of body.img.eyes) drawEye(ctx, body.left + ex, body.top + ey);
    }
  });
  return posts.filter((p) => p.dead).length;
}

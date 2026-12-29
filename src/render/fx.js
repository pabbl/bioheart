// Partículas, anéis, traçantes e números que sobem. Estado só de apresentação, em milissegundos.
import { PAL, mix, decorRandom } from './palette.js';
import { drawText, measure } from './font.js';
import { ZOMBIE, RULES, TICK_RATE } from '../sim/config.js';
import { t } from '../ui/i18n.js';

const MAX_PARTICLES = 700;
const MAX_DECALS = 90;
const MAX_TRACKS = 92;
const TRACK_INTERVAL = 12; // 5 Hz na simulação, nunca a cada frame
const MAX_LABELS = 24;
const MAX_RINGS = 72;
const SURGE_WINDOW = TICK_RATE * 4;
const SPORE = '#b4ce6c';
const SPORE_CORE = '#eef6af';
const COIN = '#ffe0a1';
// Sangue de arcade: poucos pixels carmim e vinho, sem anatomia ou gore realista.
const BLOOD = { dark:'#622638', red:'#983543', edge:'#bd5652' };
const SPLATS = [
  ['..dd....','.dddd.r.','ddrrrdd.','.drerddd','..ddddd.','...d....'],
  ['...d....','.ddd...r','.drrddd.','ddrreddd','.dddddd.','...d....'],
  ['.d......','..dddd..','ddrrrdd.','.dreerrd','..ddddd.','......r.'],
];
const SPLAT_COLOR = { d:BLOOD.dark, r:BLOOD.red, e:BLOOD.edge };

export function createFx() {
  const rng = decorRandom(99);
  const particles = [];
  const rings = [];
  const tracers = [];
  const texts = [];
  const decals = [];
  const tracks = [];
  const lastTrack = new Map();
  const globs = []; // cusparada em voo
  let flash = null; // clarão de tela: alerta
  let shake = 0;
  let count = 0, lastConversion = -Infinity, simTick = 0;
  let lastBurst = -Infinity;

  const spray = (x, y, n, color, { speed = 30, up = 0, gravity = 40, life = 500, size = 1, glow = false, omitReduced = false } = {}) => {
    for (let i = 0; i < n && particles.length < MAX_PARTICLES; i++) {
      const a = rng() * Math.PI * 2;
      const v = speed * (0.35 + rng() * 0.65);
      particles.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v * 0.6 - up, gravity, life: life * (0.6 + rng() * 0.4), age: 0, color, size, glow, omitReduced });
    }
  };
  const ring = (x, y, to, color, life = 420) => {
    if (rings.length >= MAX_RINGS) rings.shift();
    rings.push({ x, y, to, color, life, age: 0 });
  };
  // avisos que nascem no mesmo lugar sobem uma linha em vez de se sobrepor
  const text = (x, y, value, color, life = 1100) => {
    let at = y;
    while (texts.some((o) => o.age < 500 && Math.abs(o.x - x) < 30 && Math.abs(o.y - at) < 9)) at -= 9;
    if (texts.length >= MAX_LABELS) texts.shift();
    texts.push({ x, y: at, value, color, life, age: 0 });
  };
  // Manchas orgânicas na camada do chão: miolo e gotas separadas. A arte
  // nasce uma vez, desbota no final e some, evitando chão permanentemente lotado.
  const splat = (x, y, scale = 1, life = 8700) => {
    const pattern = SPLATS[(rng() * SPLATS.length) | 0];
    const flip = rng() < 0.5 ? -1 : 1;
    const dots = [];
    for (let y = 0; y < pattern.length; y++) {
      const row = pattern[y];
      for (let x = 0; x < row.length; x++) {
        if (row[x] === '.') continue;
        dots.push([(x - (row.length >> 1)) * scale * flip, (y - 3) * scale, SPLAT_COLOR[row[x]], scale]);
      }
    }
    for (let i = 0; i < 6; i++) {
      const a = rng() * Math.PI * 2, r = (5 + rng() * 5) * scale;
      dots.push([Math.round(Math.cos(a)*r), Math.round(Math.sin(a)*r*0.6), i % 3 ? BLOOD.red : BLOOD.dark, 1]);
    }
    decals.push({ x: Math.round(x), y: Math.round(y), dots, age:0, life, margin:11*scale });
    if (decals.length > MAX_DECALS) decals.shift();
  };

  // Pegadas desencontradas, no chão e atrás dos atores. Amostramos só os
  // mortos-vivos em movimento e limitamos a horda a 7 marcas por amostra.
  // Um giro na lista dá oportunidade a todos, mesmo em surtos grandes.
  const trackHorde = actors => {
    if (simTick % TRACK_INTERVAL) return;
    const moving = actors.filter(a => a.role === 'zombie' && a.moving && !a.dead);
    const phase = Math.floor(simTick / TRACK_INTERVAL);
    const n = Math.min(7, moving.length);
    for (let i = 0; i < n; i++) {
      const a = moving[(phase*7+i) % moving.length];
      const previous = lastTrack.get(a.id);
      if (previous && Math.abs(previous.x-a.x)+Math.abs(previous.y-a.y)<2) continue;
      lastTrack.set(a.id,{ x:a.x,y:a.y });
      const horizontal = Math.abs(a.dirX)>Math.abs(a.dirY);
      const side = (a.id+phase)%2 ? -1 : 1;
      const x = Math.round(a.x-a.dirX*1.2+(horizontal?0:side));
      const y = Math.round(a.y-a.dirY*1.2+(horizontal?side:0));
      const heavy = a.type==='blindado' || a.type==='brutamontes' || a.type==='estufado';
      tracks.push({x,y,horizontal,heavy,quiet:(i+phase)%2===0,age:0,life:6300+Math.min(2400,moving.length*80)});
      if (tracks.length>MAX_TRACKS) tracks.shift();
    }
  };

  const HANDLERS = {
    'boss-arrival'(e) {
      ring(e.x, e.y, 24, '#ffc367', 650);
      spray(e.x, e.y, 10, '#ffd99a', { up: 24, life: 480, glow: true, omitReduced: true });
    },
    'boss-converted'(e) {
      shake = Math.max(shake, 3);
      ring(e.x, e.y, 28, BLOOD.edge, 460);
      spray(e.x, e.y - 9, 12, '#ffb644', { speed: 49, gravity: 105, life: 510, omitReduced: true });
    },
    'guard-bitten'(e) {
      spray(e.x, e.y - 7, 9, BLOOD.red, { speed: 34, up: 12, gravity: 80, life: 340, omitReduced: true });
      ring(e.x, e.y - 5, 9, BLOOD.edge, 220);
      shake = Math.max(shake, 0.8);
    },
    'guard-converted'(e) {
      ring(e.x, e.y - 3, 26, '#ffc367', 520);
      ring(e.x, e.y - 3, 15, SPORE_CORE, 320);
      spray(e.x, e.y - 7, 20, '#cdd8ec', { speed: 56, up: 26, gravity: 130, life: 520 });
      spray(e.x, e.y - 7, 12, SPORE, { speed: 40, up: 20, life: 520, size: 2, glow: true });
      splat(e.x, e.y + 1, 2, 10200);
      text(e.x, e.y - 24, t('fx.guardDown'), '#ffd98a', 1100);
      shake = Math.max(shake, 2.6);
    },
    armor(e) {
      spray(e.x, e.y - 7, 10, '#e8f0ff', { speed: 52, up: 14, gravity: 110, life: 260, glow: true });
      ring(e.x, e.y - 6, 8, '#cdd8ec', 200);
    },
    dosed(e) {
      spray(e.x, e.y - 7, 18, PAL.hematoma, { speed: 34, up: 16, life: 520, glow: true });
      ring(e.x, e.y - 3, 14, PAL.hematoma);
    },
    converted(e, state) {
      if (e.specialId) ring(e.x, e.y, 23, '#ffcf70', 540);
      // Apenas conversões que realmente aconteceram. O contador não pontua nem
      // altera contágio: é a sequência de conversões separadas por até 4 segundos.
      count = simTick - lastConversion < SURGE_WINDOW ? count + 1 : 1;
      lastConversion = simTick;
      const surge = count === 3 || count === 5 || count % 10 === 0;
      if (state?.drops?.length >= 4 && !surge) {
        spray(e.x, e.y - 6, 5, SPORE, { speed: 32, up: 14, life: 360, glow: true });
        splat(e.x, e.y + 1);
        return;
      }
      spray(e.x, e.y - 6, 14, SPORE, { speed: 42, up: 18, life: 560, size: 2, glow: true });
      spray(e.x, e.y - 8, 5, SPORE_CORE, { speed: 25, up: 32, life: 360, glow: true });
      spray(e.x, e.y - 5, 8, BLOOD.red, { speed: 33, up: 9, gravity: 70, life: 420, size:2, omitReduced:true });
      spray(e.x, e.y - 4, 4, BLOOD.edge, { speed: 25, up: 13, gravity:75, life:320, omitReduced:true });
      ring(e.x, e.y - 2, surge ? 19 : 12, SPORE, surge ? 410 : 280);
      ring(e.x, e.y - 5, 7, SPORE_CORE, 180);
      splat(e.x, e.y + 1, surge ? 2 : 1, surge ? 10200 : 8700);
      text(e.x, e.y - 18, '+1', SPORE_CORE, 680);
      // O primeiro marco da cadeia e os múltiplos maiores dão um único golpe
      // de câmera, sem tremor contínuo quando vários civis viram juntos.
      if (surge && simTick - lastBurst >= TICK_RATE * 0.35) {
        lastBurst = simTick;
        shake = Math.max(shake, 1.3);
        spray(e.x, e.y - 4, 12, '#dfe99e', { speed: 55, up: 8, gravity: 25, life: 260, glow: true });
      }
    },
    died(e) {
      spray(e.x, e.y - 5, 7, '#6f6a80', { speed: 16, up: 20, gravity: 10, life: 700 });
      spray(e.x, e.y - 5, 10, BLOOD.red, { speed: 28, up: 8, gravity:70, life: 500, size:2, omitReduced:true });
      splat(e.x, e.y + 1, 1, 9200);
    },
    drop(e, state) {
      if (state?.drops?.length >= 4) return;
      spray(e.x, e.y - 3, 7, '#9fe3b8', { speed: 22, up: 26, gravity: 110, life: 420, glow: true });
    },
    collected(e) {
      const recent = texts.find(o => o.cash && o.age < 240);
      if (recent) {
        recent.cash += e.value;
        recent.value = '+R$ ' + recent.cash;
        return;
      }
      spray(e.x, e.y - 3, 18, COIN, { speed: 43, up: 30, gravity: 110, life: 440, glow: true });
      spray(e.x, e.y - 4, 7, PAL.vagalume, { speed: 18, up: 40, gravity: 45, life: 540, glow: true });
      ring(e.x, e.y - 4, 13, COIN, 250);
      text(e.x, e.y - 13, `+R$ ${e.value}`, COIN, 880);
      texts.at(-1).cash = e.value;
    },
    evolved(_e, state) {
      for (const a of state.actors) {
        if (a.role !== 'zombie') continue;
        spray(a.x, a.y - 7, 8, PAL.hematoma, { speed: 14, up: 30, gravity: -10, life: 600, glow: true });
        ring(a.x, a.y - 3, 9, PAL.cal, 360);
      }
    },
    ability(e, state) {
      if (e.id === 'isca') {
        ring(e.x, e.y - 3, 26, PAL.sodio, 520);
        spray(e.x, e.y - 6, 16, '#ffe9a8', { speed: 40, up: 20, gravity: 90, life: 480, glow: true });
      } else if (e.id === 'estouro') {
        ring(e.x, e.y - 3, RULES.abilityBurst * 1.3, PAL.cal, 420);
        shake = Math.max(shake, 3.4);
      } else if (e.id === 'rastro') {
        spray(e.x, e.y, 14, '#a9c07d', { speed: 18, up: 8, life: 380, glow: true });
        ring(e.x, e.y, e.radius ?? RULES.trailRadius, '#c3db87', 360);
      } else {
        for (const a of state.actors) {
          if (a.role !== 'zombie' || a.dead) continue;
          spray(a.x, a.y - 5, 14, '#df7457', { speed: 35, up: 24, life: 460, size: 2 });
          ring(a.x, a.y - 2, 12, '#f1af62', 440);
        }
      }
    },
    trailHit(e) {
      ring(e.x, e.y, 13, '#c3db87', 420);
      spray(e.x, e.y - 4, 16, '#c3db87', { speed: 30, up: 24, life: 400, glow: true });
      text(e.x, e.y - 22, t('fx.trailHit'), '#e0eeb7', 750);
    },
    cured(e) {
      for (let i = 0; i < 4; i++) spray(e.x + (i - 1.5) * 3, e.y - 6 - (i % 2) * 4, 2, '#d6fff0', { speed: 8, up: 18, gravity: -8, life: 760, size: 2, glow: true });
      ring(e.x, e.y - 3, 12, '#d6fff0', 420);
      text(e.x, e.y - 22, t('fx.cured'), '#d6fff0', 1100);
    },
    alert(e) {
      flash = { color: PAL.sirene, age: 0, life: e.level >= 75 ? 1800 : 1100, full: false };
    },
    burst(e, state) {
      spray(e.x, e.y - 5, 28, BLOOD.red, { speed: 72, up: 18, gravity: 90, life: 550, size:2, omitReduced:true });
      spray(e.x, e.y - 5, 18, BLOOD.edge, { speed: 58, up: 10, gravity: 95, life: 390, omitReduced:true });
      spray(e.x, e.y - 5, 24, '#8fb5a0', { speed: 53, up: 10, gravity: 90, life: 560 });
      const reach = ZOMBIE.estufado.burst * (state?.evolved?.explosao ? 1.35 : 1);
      ring(e.x, e.y - 3, reach, PAL.hematoma, 380);
      ring(e.x, e.y - 3, reach * 0.7, PAL.cal, 260);
      splat(e.x, e.y + 2, 2, 11500);
      shake = Math.max(shake, 3.2);
    },
    scream(e) {
      const reach = e.reach ?? ZOMBIE.berrante.scream;
      ring(e.x, e.y - 8, reach, PAL.cal, 460);
      ring(e.x, e.y - 8, reach * 0.65, PAL.hematoma, 340);
      text(e.x, e.y - 22, '!!', PAL.cal, 600);
      shake = Math.max(shake, 1.2);
    },
    whistle(e) {
      ring(e.x, e.y - 8, RULES.whistleRadius, mix(PAL.cal, PAL.asfalto, 0.35), 520);
      text(e.x, e.y - 22, '!', PAL.sodio, 700);
    },
    shot(e) {
      if (tracers.length >= 48) tracers.shift();
      tracers.push({ x0: e.x, y0: e.y - 7, x1: e.tx, y1: e.ty - 6, age: 0, life: 150 });
      spray(e.x + Math.sign(e.tx - e.x) * 4, e.y - 7, 9, '#fff0c0', { speed: 46, gravity: 0, life: 120, glow: true });
      spray(e.tx, e.ty - 6, 8, PAL.sirene, { speed: 30, up: 10, life: 320, glow: true });
      shake = Math.max(shake, e.guardType === 'atirador' || e.guardType === 'choque' ? 1.8 : 0.9);
    },
    cut(e) {
      spray(e.x, e.y - 8, 34, '#ffe9a8', { speed: 66, up: 34, gravity: 170, life: 520, glow: true });
      spray(e.x, e.y - 8, 14, PAL.sodio, { speed: 40, up: 50, gravity: 150, life: 700, glow: true });
      ring(e.x, e.y - 7, 12, PAL.cal, 220);
    },
    restored(e) {
      spray(e.x, e.y - 8, 14, '#ffe9a8', { speed: 36, up: 18, gravity: 120, life: 360, glow: true });
    },
    refund(e) {
      text(e.x, e.y - 24, t('fx.refund'), PAL.sodio, 1400);
    },
    star(e) {
      text(e.x, e.y - 36, e.stars === 1 ? t('fx.goal') : t('fx.stars', e.stars), PAL.cal, 1600);
    },
  };

  return {
    tick(value) {
      simTick = value;
      if (simTick - lastConversion >= SURGE_WINDOW) count = 0;
    },
    get combo() {
      const remaining = Math.max(0, SURGE_WINDOW - (simTick - lastConversion));
      return { count, fraction: remaining / SURGE_WINDOW };
    },
    emit(event, state) {
      HANDLERS[event.type]?.(event, state);
    },
    spray,
    trackHorde,
    /** Cusparada do cuspidor, em arco, de quem cospe até quem foi atingido. */
    glob(x0, y0, x1, y1) {
      if (globs.length >= 40) globs.shift();
      globs.push({ x0, y0, x1, y1, age: 0, life: 260 });
    },
    get flash() { return flash && { color: flash.color, full: flash.full, t: flash.age / flash.life, age: flash.age }; },
    update(dt) {
      const s = dt / 1000;
      const age = (list) => {
        for (let i = list.length - 1; i >= 0; i--) {
          list[i].age += dt;
          if (list[i].age >= list[i].life) list.splice(i, 1);
        }
      };
      for (const p of particles) {
        p.x += p.vx * s;
        p.y += p.vy * s;
        p.vy += p.gravity * s;
      }
      age(particles);
      age(rings);
      age(tracers);
      age(texts);
      age(decals);
      age(tracks);
      for (const g of globs) if (g.age + dt >= g.life) spray(g.x1, g.y1, 8, '#b7d98a', { speed: 22, up: 10, life: 320 });
      age(globs);
      if (flash && (flash.age += dt) >= flash.life) flash = null;
      shake = Math.max(0, shake - dt * 0.012);
    },
    get shake() { return shake; },
    reset() {
      particles.length = rings.length = tracers.length = texts.length = decals.length = globs.length = tracks.length = 0;
      lastTrack.clear();
      flash = null;
      shake = 0;
      count = 0; lastConversion = lastBurst = -Infinity; simTick = 0;
    },
    drawDecals(ctx, camX, camY, reduced = false) {
      if (!decals.length && !tracks.length) return;
      const alpha = ctx.globalAlpha, { width, height } = ctx.canvas;
      // Dois retângulos no máximo por pegada, sem sombras, filtros ou loops de partículas.
      for (const t of tracks) {
        if (reduced && !t.quiet) continue; // menos ruído visual sem retirar a pista
        const x=t.x-camX, y=t.y-camY;
        if (x+3<0 || y+3<0 || x-3>width || y-3>height) continue;
        ctx.globalAlpha = alpha*Math.min(1,(t.life-t.age)/(t.life*0.24));
        ctx.fillStyle=BLOOD.red;
        ctx.fillRect(x,y,t.horizontal?(t.heavy?3:2):1,t.horizontal?1:(t.heavy?3:2));
        ctx.fillStyle=t.heavy?BLOOD.edge:BLOOD.dark;
        ctx.fillRect(x+(t.horizontal?-1:1),y+(t.horizontal?1:-1),1,1);
      }
      for (const d of decals) {
        const x = d.x - camX, y = d.y - camY, r = d.margin;
        if (x+r < 0 || y+r < 0 || x-r > width || y-r > height) continue;
        ctx.globalAlpha = alpha * Math.min(1, (d.life-d.age)/(d.life*0.22));
        for (const [dx, dy, color, size] of d.dots) {
          ctx.fillStyle = color;
          ctx.fillRect(x + dx, y + dy, size, size);
        }
      }
      ctx.globalAlpha = alpha;
    },
    /** glow=true é desenhado depois da escuridão (emite luz). */
    drawParticles(ctx, camX, camY, glow, reduced = false) {
      for (const p of particles) {
        if (p.glow !== glow || (reduced && p.omitReduced)) continue;
        if (!reduced && p.age > p.life * 0.75 && (p.age / 40 | 0) % 2) continue;
        ctx.fillStyle = p.color;
        ctx.fillRect(Math.round(p.x) - camX, Math.round(p.y) - camY, p.size, p.size);
      }
    },
    drawOver(ctx, camX, camY, reduced = false) {
      for (const r of rings) {
        const t = r.age / r.life;
        const radius = r.to * (1 - (1 - t) * (1 - t));
        if (r.x + radius < camX || r.y + radius < camY || r.x - radius > camX + ctx.canvas.width || r.y - radius > camY + ctx.canvas.height) continue;
        const n = Math.min(118, Math.max(12, Math.round(radius * 2.5)));
        ctx.fillStyle = r.color;
        for (let i = 0; i < n; i++) {
          if (t > 0.55 && i % 2) continue;
          const a = (i / n) * Math.PI * 2;
          ctx.fillRect(Math.round(r.x + Math.cos(a) * radius) - camX, Math.round(r.y + Math.sin(a) * radius * 0.7) - camY, 1, 1);
        }
      }
      for (const g of globs) {
        const p = g.age / g.life;
        for (let i = 0; i < 4; i++) {
          const q = Math.max(0, p - i * 0.07);
          ctx.fillStyle = i ? '#7fa86a' : '#d4f0a0';
          ctx.fillRect(Math.round(g.x0 + (g.x1 - g.x0) * q) - camX, Math.round(g.y0 + (g.y1 - g.y0) * q - Math.sin(q * Math.PI) * 7) - camY, i ? 1 : 2, i ? 1 : 2);
        }
      }
      for (const shot of tracers) {
        const steps = Math.max(1, Math.round(Math.hypot(shot.x1 - shot.x0, shot.y1 - shot.y0)));
        const head = Math.min(1, shot.age / 50);
        for (let i = Math.floor(steps * Math.max(0, head - 0.8)); i <= steps * head; i++) {
          ctx.fillStyle = i > steps * head - 6 ? '#ffffff' : PAL.sodio;
          ctx.fillRect(Math.round(shot.x0 + ((shot.x1 - shot.x0) * i) / steps) - camX, Math.round(shot.y0 + ((shot.y1 - shot.y0) * i) / steps) - camY, 1, 1);
        }
      }
      for (const label of texts) {
        const rise = reduced ? 0 : Math.min(1, label.age / 400) * 9;
        if (!reduced && label.age > label.life * 0.8 && (label.age / 60 | 0) % 2) continue;
        // o texto não sai pela borda da vista
        const half = (measure(label.value) >> 1) + 2;
        const cy = Math.round(label.y - rise) - camY;
        const cx = Math.round(label.x) - camX;
        // Fora do campo visível, não acumular marcadores artificiais na borda.
        if (cx < -half || cx > ctx.canvas.width + half || cy < -12 || cy > ctx.canvas.height) continue;
        const x = Math.max(half, Math.min(ctx.canvas.width - half, cx));
        drawText(ctx, label.value, x, Math.max(0, cy), label.color, { align: 'center', shadow: PAL.breu });
      }
    },
  };
}

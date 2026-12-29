// Compõe um quadro a partir do estado. Só lê o estado; o que ele guarda é animação.
import { bitesToFall, burstRadius, inBurst, kindOf } from '../sim/infection.js';
import { trailRadius } from '../sim/partida.js';
import { PAL, mix, makeCanvas } from './palette.js';
import { drawText, measure } from './font.js';
import { buildCity, drawMiniNumber, BLEED_X, BLEED_Y } from './city.js';
import { buildLight } from './light.js';
import { createFx } from './fx.js';
import { createArrivals } from './arrival.js';
import { spriteFor, regaliaOf, facingOf, drawEye, infectionMark, propSprite } from './sprites.js';
import { sectorAt, TICK_RATE } from '../sim/index.js';
import { CIVIL, DEFENDER, RULES } from '../sim/config.js';
import { t, td, getLang } from '../ui/i18n.js';

const STEPS = [1, 0, 2, 0];
const SHADOW = 'rgba(13,15,34,.5)';

// pisca do apagão e da volta da luz, em ms
const OFF_PATTERN = [[60, 0], [150, 1], [210, 0], [290, 1]];
const ON_PATTERN = [[60, 1], [130, 0], [180, 1], [250, 0]];

// A geometria dos pontinhos é fixa para todos os postes. Dois caminhos
// disjuntos de pixels inteiros preservam as cores e o alpha de cada ponto,
// sem a quantização extra de compor um sprite semitransparente intermediário.
function lampHaloPaths() {
  const inner = new Path2D(), outer = new Path2D();
  for (let dy = -6; dy <= 6; dy++) {
    for (let dx = -9; dx <= 9; dx++) {
      const d = (dx * dx) / 81 + (dy * dy) / 36;
      if (d < 1 && (dx + dy) % 2 === 0) (d < 0.35 ? inner : outer).rect(dx, dy, 1, 1);
    }
  }
  return { inner, outer };
}

export function createScene(level) {
  let city = buildCity(level);
  let light = buildLight(city);
  const landed = new Map(); // id da nota -> relógio em que caiu, para o quique
  let sick = new Set(); // quem já estava incubando no tick anterior
  const fx = createFx();
  const arrivals = createArrivals(level);
  const lm = makeCanvas(1, 1);
  const lampHalo = lampHaloPaths();
  const sectors = level.sectors.map(() => ({ dark: false, since: -1e9 }));
  let clock = 0;
  const combatLabels = new Map();

  const litNow = (i, dark, reduced) => {
    const s = sectors[i];
    if (s.dark !== dark) {
      s.dark = dark;
      s.since = clock;
    }
    const settled = dark ? 0 : 1;
    if (reduced) return settled;
    const dt = clock - s.since;
    const hit = (dark ? OFF_PATTERN : ON_PATTERN).find(([until]) => dt < until);
    return hit ? hit[1] : settled;
  };

  const darkAt = (dark, x, y) => dark[sectorAt(level, x, y)] === true;

  return {
    get city() { return city; },
    /** Troca de idioma: as placas pintadas fazem parte da cidade. */
    rebuild() {
      city = buildCity(level);
      light = buildLight(city);
    },
    fx,
    get clock() { return clock; },
    reset() {
      fx.reset();
      arrivals.reset();
      for (const s of sectors) Object.assign(s, { dark: false, since: -1e9 });
      landed.clear();
      sick = new Set();
    },
    /** Chamado uma vez por tick da simulação, com os eventos daquele tick. */
    tick(state, events) {
      fx.tick(state.tick);
      for (const event of events) {
        fx.emit(event, state);
        arrivals.emit(event, clock);
      }
      fx.trackHorde(state.actors);
      const incubating = new Set(state.actors.filter((a) => a.mode === 'incubating').map((a) => a.id));
      for (const a of state.actors) {
        if (a.mode === 'incubating' && !sick.has(a.id)) spitAt(state, a);
        const beat = state.tick + a.id * 7;
        if (a.mode === 'incubating' && beat % 6 === 0) {
          fx.spray(a.x, a.y - 7, 2, PAL.hematoma, { speed: 12, up: 10, life: 380, glow: true });
        } else if (a.mode === 'repair' && beat % 10 === 0) {
          const { breaker } = level.sectors[a.target] ?? {};
          if (breaker) fx.spray(breaker.x, breaker.y - 7, 4, '#ffe9a8', { speed: 30, up: 16, gravity: 120, life: 300, glow: true });
        }
      }
      sick = incubating;
    },
    update(dt) {
      clock += dt;
      fx.update(dt);
    },
    /**
     * @param {CanvasRenderingContext2D} ctx
     * @param {object} o { view, origin, state, prev, alpha, dark, hover, cursor, reduced, scrim }
     */
    draw(ctx, o) {
      const { view, origin, state, dark, reduced } = o;
      if (lm.width !== view.viewW) lm.width = view.viewW;
      if (lm.height !== view.viewH) lm.height = view.viewH;
      const shake = reduced ? 0 : fx.shake;
      const camX = origin.x + (shake ? Math.round(Math.sin(clock / 17) * shake) : 0);
      const camY = origin.y + (shake ? Math.round(Math.cos(clock / 13) * shake) : 0);

      ctx.imageSmoothingEnabled = false;
      ctx.fillStyle = PAL.breu;
      ctx.fillRect(0, 0, view.viewW, view.viewH);
      ctx.drawImage(city.base, -camX - BLEED_X, -camY - BLEED_Y);
      fx.drawDecals(ctx, camX, camY, reduced);

      const lit = level.sectors.map((_, i) => litNow(i, dark[i], reduced));

      const actors = state.actors.map((actor) => {
        const before = o.prev?.get(actor.id);
        const x = before ? before.x + (actor.x - before.x) * o.alpha : actor.x;
        const y = before ? before.y + (actor.y - before.y) * o.alpha : actor.y;
        const running = actor.role === 'zombie' && state.frenzyTicks > 0;
        const pace = running ? 62 : actor.mode === 'flee' || actor.type === 'disparado' ? 75 : 130;
        const frame = actor.moving ? STEPS[(Math.floor(clock / pace) + actor.id) % 4] : 0;
        const img = spriteFor(actor.type, actor.id, facingOf(actor.dirX, actor.dirY), frame, level.theme, regaliaOf(actor));
        const bob = frame && !reduced ? 1 : 0;
        return {
          actor, x, y, img, dark: darkAt(dark, x, y),
          left: Math.round(x) - (img.width >> 1) - camX,
          top: Math.round(y) - img.height + 2 - bob - camY,
        };
      });

      // sombra de contato de todo mundo antes dos corpos
      ctx.fillStyle = SHADOW;
      for (const a of actors) {
        const x = Math.round(a.x) - camX;
        const y = Math.round(a.y) - camY;
        ctx.fillRect(x - 3, y, 8, 2);
        ctx.fillRect(x - 1, y + 2, 5, 1);
      }

      const lure = state.lure;
      const drawables = [
        ...(lure ? [{ y: lure.y, draw: () => drawProp(ctx, 'isca', lure.x - camX, lure.y - camY) }] : []),
        ...city.props.map((p) => ({ y: p.y, draw: () => ctx.drawImage(p.img, p.x + p.ox - camX, p.y + p.oy - camY) })),
        ...(level.noBlackout ? [] : city.breakers.map((b) => ({ y: b.y - 1, draw: () => ctx.drawImage(b.img, b.x + b.ox - camX, b.y + b.oy - camY) }))),
        ...(o.markOffscreen ? arrivals.drawables(ctx, camX, camY, clock, reduced) : []),
        ...actors.map((a) => ({
          y: a.y,
          draw: () => {
            const incubating = !reduced && a.actor.mode === 'incubating' && (clock / 90 | 0) % 2;
            ctx.drawImage(a.img, a.left + (incubating ? 1 : 0), a.top);
          },
        })),
      ].sort((p, q) => p.y - q.y);
      for (const d of drawables) d.draw();

      ctx.drawImage(city.front, -camX - BLEED_X, -camY - BLEED_Y);
      fx.drawParticles(ctx, camX, camY, false, reduced);

      light.compose(lm.getContext('2d'), camX, camY, lit, actors.filter((a) => a.actor.role === 'guard'));
      ctx.globalCompositeOperation = 'multiply';
      ctx.drawImage(lm, 0, 0);
      ctx.globalCompositeOperation = 'source-over';
      light.tint(ctx, camX, camY, lit);

      drawEmissive(ctx, camX, camY, state, lit);
      drawAuras(ctx, camX, camY, actors);
      drawActorMarks(ctx, camX, camY, state, actors, reduced);
      if (o.markOffscreen) arrivals.markBosses(ctx, camX, camY, actors, clock, reduced);
      if (state.trail) drawTrail(ctx, camX, camY, state.trail);
      if (lure) drawLure(ctx, camX, camY, lure);
      drawDrops(ctx, camX, camY, state, reduced);
      fx.drawParticles(ctx, camX, camY, true, reduced);
      fx.drawOver(ctx, camX, camY, reduced);
      if (o.hover) drawTarget(ctx, camX, camY, state, o.hover, actors);
      if (o.cursor) drawCursor(ctx, camX, camY, o.cursor);
      if (view.pans && o.markOffscreen) drawOffscreen(ctx, actors, state, camX, camY);
      if (o.tag) drawTag(ctx, o.tag, actors);
      drawFlash(ctx, reduced);
      if (o.markOffscreen) {
        drawSurge(ctx, state);
        arrivals.banner(ctx, clock, reduced, actors);
      }
      if (o.scrim) drawScrim(ctx, o.scrim);
    },
  };

  function spitAt(state, victim) {
    const near = (a) => Math.hypot(a.x - victim.x, a.y - victim.y);
    // mordida tem alcance curto; além dele, quem infectou foi a cusparada
    if (state.actors.some((a) => a.role === 'zombie' && near(a) <= RULES.contact + 3)) return;
    const from = state.actors.find((a) => a.type === 'cuspidor' && near(a) <= kindOf(a).spit + 3);
    if (from) fx.glob(from.x, from.y - 8, victim.x, victim.y - 6);
  }

  function drawProp(ctx, name, x, y) {
    const img = propSprite(name);
    ctx.fillStyle = SHADOW;
    ctx.fillRect(Math.round(x) - 5, Math.round(y), 11, 2);
    ctx.drawImage(img, Math.round(x) - (img.width >> 1), Math.round(y) - img.height + 2);
  }

  function dotted(ctx, x, y, rx, ry, color, gap = 3) {
    ctx.fillStyle = color;
    const n = Math.max(12, Math.round((rx * 6) / gap));
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      ctx.fillRect(Math.round(x + Math.cos(a) * rx), Math.round(y + Math.sin(a) * ry), 1, 1);
    }
  }

  // pregador junta gente, chamador atrai: um anel que se abre de tempos em tempos
  function drawAuras(ctx, camX, camY, actors) {
    for (const a of actors) {
      const { type, role, id } = a.actor;
      const calling = type === 'chamador';
      if (!calling && !(type === 'pregador' && role === 'civil')) continue;
      const reach = calling ? kindOf(a.actor).draw : CIVIL.pregador.draw + (a.actor.bossId === 'maestro' ? 8 : 0);
      const p = ((clock + id * 370) % 2200) / 900;
      if (p >= 1) continue;
      dotted(ctx, Math.round(a.x) - camX, Math.round(a.y) - camY - 2, reach * p, reach * p * 0.6,
        calling ? 'rgba(232,120,190,.85)' : 'rgba(236,230,207,.5)');
    }
  }

  function drawLure(ctx, camX, camY, lure) {
    const x = Math.round(lure.x) - camX;
    const y = Math.round(lure.y) - camY;
    for (let i = 0; i < 3; i++) {
      const p = (clock / 900 + i / 3) % 1;
      dotted(ctx, x, y - 4, 6 + p * 24, (6 + p * 24) * 0.6, p < 0.5 ? PAL.sodio : 'rgba(255,174,69,.55)', p < 0.5 ? 2 : 4);
    }
    // quanto falta para o rádio calar
    ctx.fillStyle = PAL.breu;
    ctx.fillRect(x - 6, y + 3, 13, 3);
    ctx.fillStyle = PAL.sodio;
    ctx.fillRect(x - 5, y + 4, Math.ceil((lure.t / (TICK_RATE * 5)) * 11), 1);
  }

  // Na cadeia densa a nota fica nos pés para não esconder quem acabou de virar.
  function drawDrops(ctx, camX, camY, state, reduced) {
    const img = propSprite('note');
    for (const d of state.drops ?? []) {
      if (!landed.has(d.id)) landed.set(d.id, clock);
      const age = clock - landed.get(d.id);
      const ending = d.t < TICK_RATE * 2;
      const x = Math.round(d.x) - camX;
      const y = Math.round(d.y) - camY;
      if (state.drops.length >= 4) {
        ctx.fillStyle = '#16352b';
        ctx.fillRect(x - 4, y - 2, 9, 5);
        ctx.fillStyle = '#75c798';
        ctx.fillRect(x - 3, y - 1, 7, 3);
        ctx.fillStyle = '#fff1b5';
        ctx.fillRect(x - 1, y, 3, 1);
        continue;
      }
      const jump = reduced ? 0 : age < 320 ? Math.round(Math.sin((age / 320) * Math.PI) * 10) : (clock / 340 + d.id | 0) % 2;
      ctx.fillStyle = SHADOW;
      ctx.fillRect(x - 4, y + 1, 9, 2);
      if (ending && !reduced && (clock / 110 | 0) % 2) continue;
      dotted(ctx, x, y - 3, 9, 6, ending ? PAL.sirene : 'rgba(255,224,161,.8)', 3);
      if (!ending && (reduced || (clock / 210 + d.id | 0) % 4 === 0)) {
        ctx.fillStyle = '#fff2b6';
        ctx.fillRect(x + 5, y - 9 - jump, 3, 1);
        ctx.fillRect(x + 6, y - 10 - jump, 1, 3);
      }
      ctx.drawImage(img, x - (img.width >> 1), y - img.height + 1 - jump);
    }
    if (landed.size > 120) landed.clear();
  }

  // nome de quem está sob o cursor ou foi tocado, sempre dentro da vista
  function drawTag(ctx, tag, actors) {
    const a = actors.find((v) => v.actor.id === tag.actorId);
    if (!a) return;
    const w = Math.max(measure(tag.title), measure(tag.sub)) + 7;
    const h = 28;
    const cx = a.left + (a.img.width >> 1);
    const x = Math.max(1, Math.min(ctx.canvas.width - w - 1, cx - (w >> 1)));
    let y = a.top - h - 10;
    if (y < 1) y = a.top + a.img.height + 7;
    const sick = a.actor.role === 'zombie' || a.actor.mode === 'incubating';
    ctx.fillStyle = 'rgba(13,15,34,.92)';
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = sick ? PAL.hematoma : PAL.cal;
    ctx.fillRect(x, y + h, w, 1);
    drawText(ctx, tag.title, x + (w >> 1), y + 5, PAL.cal, { align: 'center' });
    drawText(ctx, tag.sub, x + (w >> 1), y + 17, sick ? '#e58bc0' : PAL.sodio, { align: 'center' });
  }

  function drawFlash(ctx, reduced) {
    const flash = fx.flash;
    if (!flash) return;
    const { width: W, height: H } = ctx.canvas;
    ctx.fillStyle = flash.color;
    if (flash.full) {
      if (reduced) return;
      ctx.globalAlpha = Math.max(0, 0.55 * (1 - flash.t * 2.2));
      ctx.fillRect(0, 0, W, H);
    } else {
      if (!reduced && (flash.age / 220 | 0) % 2) return;
      ctx.globalAlpha = 0.85 * (1 - flash.t * 0.6);
      ctx.fillRect(0, 0, W, 2);
      ctx.fillRect(0, H - 2, W, 2);
      ctx.fillRect(0, 2, 2, H - 4);
      ctx.fillRect(W - 2, 2, 2, H - 4);
    }
    ctx.globalAlpha = 1;
  }

  function drawEmissive(ctx, camX, camY, state, lit) {
    const fill = (color, x, y, w, h) => {
      ctx.fillStyle = color;
      ctx.fillRect(x - camX, y - camY, w, h);
    };
    for (const w of city.windows) {
      if (!lit[w.sector]) continue;
      fill('#f2a747', w.x, w.y, w.w, w.h);
      fill('#ffd488', w.x, w.y, 3, Math.ceil(w.h / 2));
      fill('#8a5a3c', w.x + 3, w.y, 1, w.h);
    }
    for (const p of city.puddles) {
      if (!lit[p.sector]) continue;
      p.rows.forEach((r, i) => {
        if (i % 2 === 0) return;
        const drift = Math.round(Math.sin(clock / 420 + r.y) * 2);
        fill('rgba(255,174,69,.62)', r.x + (r.w >> 2) + drift, r.y, Math.max(2, r.w >> 2), 1);
        fill('rgba(255,216,150,.5)', r.x + (r.w >> 1) + drift, r.y, 2, 1);
      });
    }
    for (const p of city.props) {
      if (!p.lamp || !lit[p.sector]) continue;
      const x = p.x + 4 - camX, y = p.y - 15 - camY;
      if (x + 9 < 0 || y + 6 < 0 || x - 9 >= ctx.canvas.width || y - 6 >= ctx.canvas.height) continue;
      ctx.save();
      ctx.translate(x, y);
      ctx.fillStyle = 'rgba(255,190,90,.34)';
      ctx.fill(lampHalo.inner);
      ctx.fillStyle = 'rgba(255,174,69,.14)';
      ctx.fill(lampHalo.outer);
      ctx.restore();
      fill('#ffcf7a', p.x + 3, p.y - 17, 4, 2);
      fill('#fff2cc', p.x + 3, p.y - 16, 4, 1);
    }
    if (!level.noBlackout) city.breakers.forEach((b, i) => {
      const left = state.dark[i];
      const off = !lit[i];
      const warning = left > 0 && left < TICK_RATE * 2;
      const led = off ? ((clock / (warning ? 110 : 330) | 0) % 2 ? PAL.sirene : '#5a2a3a') : PAL.sodio;
      fill(led, b.x - 2, b.y - 10, 3, 2);
      drawMiniNumber(ctx, i + 1, b.x - 2 - camX, b.y - 7 - camY, PAL.cal);
      if (left > 0 && state.cutTicks) {
        const width = Math.ceil((left / state.cutTicks) * 17);
        fill(PAL.breu, b.x - 10, b.y - 17, 19, 4);
        fill(warning ? PAL.sirene : PAL.cal, b.x - 9, b.y - 16, width, 2);
      }
    });
  }

  function drawActorMarks(ctx, camX, camY, state, actors, reduced) {
    const px = (color, x, y, w = 1, h = 1) => {
      ctx.fillStyle = color;
      ctx.fillRect(x, y, w, h);
    };
    let horde = 0;
    for (const a of actors) if (a.actor.role === 'zombie') horde++;
    const crowded = horde >= 12;
    const byId = new Map(actors.map((a) => [a.actor.id, a]));
    for (const a of actors) {
      const { actor, img, left, top, dark } = a;
      const cx = left + (img.width >> 1);
      if (dark) {
        // contorno de luar para ninguém sumir de vez
        ctx.globalAlpha = actor.role === 'zombie' ? 0.56 : actor.role === 'civil' ? 0.3 : 0.2;
        ctx.drawImage(img, left, top);
        ctx.globalAlpha = 1;
      }
      if (actor.role === 'zombie') {
        for (const [x, y] of img.marks) px(PAL.hematoma, left + x, top + y);
        if (dark || crowded) for (const [x, y] of img.eyes) drawEye(ctx, left + x, top + y);
        // marca de contágio sobre a cabeça e o quanto ainda dura
        if (actor.specialId) {
          // Duplo chevron de âmbar para localizar o único recruta da partida.
          for (const dy of [0, 3]) {
            px(PAL.breu, cx - 4, top - 8 + dy, 9, 3);
            px('#ffcf70', cx - 3, top - 7 + dy, 7, 1);
            px('#ffedbc', cx - 1, top - 6 + dy, 3, 1);
          }
        } else if (!crowded || actor.life < 0.25) {
          const mark = infectionMark();
          const lift = reduced ? 0 : (clock / 300 + actor.id | 0) % 2;
          ctx.drawImage(mark, cx - (mark.width >> 1), top - mark.height - lift);
        }
        const by = Math.round(a.y) - camY + 3;
        px(PAL.breu, cx - 5, by, 11, 3);
        px(actor.life < 0.25 ? PAL.sirene : '#bad57b', cx - 4, by + 1, Math.ceil(actor.life * 9), 1);
        if (state.frenzyTicks > 0) {
          // Marcação visível durante todos os 4 segundos reais, não só na ativação.
          const fy = by - 3, tint = '#f9bf68';
          px(PAL.breu, cx - 9, fy - 2, 3, 4);
          px(PAL.breu, cx + 7, fy - 2, 3, 4);
          px(tint, cx - 8, fy - 1, 2, 1);
          px(tint, cx + 7, fy - 1, 2, 1);
          px(tint, cx - 7, fy - 2, 1, 3);
          px(tint, cx + 7, fy - 2, 1, 3);
        }
      } else if (actor.mode === 'alert') {
        px(PAL.breu, cx - 1, top - 7, 3, 7);
        px(PAL.sodio, cx, top - 6, 1, 3);
        px(PAL.sodio, cx, top - 2, 1, 1);
      } else if (actor.mode === 'stunned') {
        for (let i = 0; i < 3; i++) {
          const t = (reduced ? 0 : clock / 130) + (i * Math.PI * 2) / 3;
          px(PAL.cal, cx + Math.round(Math.cos(t) * 5), top - 2 + Math.round(Math.sin(t) * 2));
        }
      } else if (actor.mode === 'incubating') {
        if (reduced || (clock / 90 | 0) % 2) {
          for (let i = 0; i < 5; i++) px(PAL.hematoma, cx - 2 + i, top - 3 - (i % 2), 1, 1);
        }
      } else if (actor.type === 'seguranca' && actor.firstBite !== undefined) {
        // já levou a primeira mordida: a próxima pega
        px(PAL.breu, cx - 2, top - 5, 5, 4);
        px(PAL.hematoma, cx - 1, top - 4, 1, 2);
        px(PAL.hematoma, cx + 1, top - 4, 1, 2);
      } else if (actor.role === 'guard') {
        px('#fff0c0', cx + (actor.dirX < -0.3 ? -4 : 4), top + 8, 1, 1);
        if (actor.bites) {
          // mordidas que ainda faltam, uma pinta por mordida
          const left = bitesToFall(state, actor) - actor.bites;
          for (let i = 0; i < left; i++) {
            px(PAL.breu, cx - left * 2 + i * 4, top - 9, 4, 4);
            px(PAL.sodio, cx - left * 2 + i * 4 + 1, top - 8, 2, 2);
          }
        }
        if (actor.mode === 'aim') {
          const remaining = Math.max(0, actor.t / actor.aimFor);
          px(PAL.breu, cx - 5, top - 4, 11, 3);
          px(remaining < 0.25 ? '#ffefe2' : PAL.sirene, cx - 4, top - 3, Math.ceil(9 * remaining));
          const target = byId.get(actor.target);
          if (target) {
            const tx = target.left + (target.img.width >> 1);
            // a mira do atirador é uma linha cheia e longa: dá para ver de onde vem antes do tiro
            if (actor.type === 'atirador') dashed(ctx, remaining < 0.25 ? '#ffefe2' : '#ff5a5a', cx, top + 8, tx, target.top + 8, 0, 1);
            else dashed(ctx, PAL.sirene, cx, top + 8, tx, target.top + 8, clock / 40);
            if (actor.type === 'choque') ring(ctx, tx, target.top + 14, DEFENDER.choque.spread, DEFENDER.choque.spread * 0.7, PAL.sirene);
          }
        }
      }
    }
  }

  function dashed(ctx, color, x0, y0, x1, y1, phase, on = 3) {
    const steps = Math.max(1, Math.round(Math.hypot(x1 - x0, y1 - y0)));
    ctx.fillStyle = color;
    const every = on === 1 ? 1 : 6;
    for (let i = 4; i <= steps; i++) {
      if ((i - (phase | 0)) % every < on) ctx.fillRect(Math.round(x0 + ((x1 - x0) * i) / steps), Math.round(y0 + ((y1 - y0) * i) / steps), 1, 1);
    }
  }

  function ring(ctx, x, y, rx, ry, color) {
    const turn = clock / 500;
    const n = Math.round(rx * 5);
    ctx.fillStyle = color;
    for (let i = 0; i < n; i++) {
      if (i % Math.round(n / 4) < 2) continue;
      const a = (i / n) * Math.PI * 2 + turn;
      ctx.fillRect(Math.round(x + Math.cos(a) * rx), Math.round(y + Math.sin(a) * ry), 1, 1);
    }
  }

  function drawTrail(ctx, camX, camY, trail, preview = false, radius = trail.radius ?? RULES.trailRadius) {
    const x = Math.round(trail.x) - camX;
    const y = Math.round(trail.y) - camY;
    const color = preview && !trail.ok ? PAL.sirene : '#c3db87';
    ctx.fillStyle = '#284238';
    ctx.fillRect(x - 5, y - 1, 10, 3);
    ctx.fillRect(x - 2, y - 4, 5, 8);
    ctx.fillStyle = '#a9c07d';
    ctx.fillRect(x - 3, y, 2, 1);
    ctx.fillRect(x + 2, y - 2, 2, 1);
    ring(ctx, x, y, radius, radius, color);
    if (!preview) {
      ctx.fillStyle = '#152318';
      ctx.fillRect(x - 4, y - 10, 9, 2);
      ctx.fillStyle = color;
      ctx.fillRect(x - 4, y - 10, Math.ceil(9 * trail.t / (RULES.trailSeconds * TICK_RATE)), 2);
    }
  }

  function drawTarget(ctx, camX, camY, state, target, actors) {
    if (target.kind === 'drop') {
      const x = Math.round(target.x) - camX;
      const y = Math.round(target.y) - camY;
      ring(ctx, x, y, 11, 8, PAL.breu);
      ring(ctx, x, y - 1, 11, 8, PAL.cal);
      return;
    }
    if (target.kind === 'trail') {
      drawTrail(ctx, camX, camY, target, true, trailRadius(state));
      return;
    }
    if (target.kind === 'lure') {
      const x = Math.round(target.x) - camX;
      const y = Math.round(target.y) - camY;
      ctx.globalAlpha = target.ok ? 0.75 : 0.35;
      drawProp(ctx, 'isca', x, y);
      ctx.globalAlpha = 1;
      ring(ctx, x, y - 3, 28, 17, target.ok ? PAL.sodio : PAL.sirene);
      return;
    }
    if (target.kind === 'burst') {
      const a = actors.find((v) => v.actor.id === target.actorId);
      if (!a) return;
      const reach = burstRadius(state);
      const x = Math.round(a.x) - camX;
      const y = Math.round(a.y) - camY;
      ring(ctx, x, y, reach, reach, PAL.hematoma);
      for (const other of actors) {
        if (!inBurst(state, a.actor, other.actor, reach)) continue;
        const foot = Math.round(other.y) - camY;
        const left = Math.round(other.x) - camX - 4;
        ctx.fillStyle = PAL.breu;
        ctx.fillRect(left, foot, 9, 4);
        ctx.fillStyle = '#dafa85';
        ctx.fillRect(left + 1, foot + 1, 7, 2);
      }
      ring(ctx, x, y - 2, 9, 5, PAL.cal);
      return;
    }
    if (target.kind === 'civil') {
      const a = actors.find((v) => v.actor.id === target.actorId);
      if (!a) return;
      const x = Math.round(a.x) - camX;
      const y = Math.round(a.y) - camY;
      ring(ctx, x, y - 1, 9, 5, PAL.breu);
      ring(ctx, x, y - 2, 9, 5, PAL.cal);
      const hop = (clock / 260 | 0) % 2;
      ctx.fillStyle = PAL.breu;
      ctx.fillRect(x - 3, a.top - 8 - hop, 7, 3);
      ctx.fillRect(x - 1, a.top - 5 - hop, 3, 2);
      ctx.fillStyle = PAL.hematoma;
      ctx.fillRect(x - 2, a.top - 7 - hop, 5, 1);
      ctx.fillRect(x - 1, a.top - 6 - hop, 3, 1);
      ctx.fillRect(x, a.top - 5 - hop, 1, 1);
      return;
    }
    if (level.noBlackout) return;
    const s = level.sectors[target.sector];
    if (!s || state.dark[target.sector] > 0) return;
    const x = s.x - camX;
    const y = s.y - camY;
    const ready = state.cuts > 0;
    ctx.fillStyle = 'rgba(30,34,96,.3)';
    ctx.fillRect(x, y, s.w, s.h);
    ctx.fillStyle = ready ? PAL.sodio : PAL.sirene;
    const phase = clock / 70 | 0;
    for (let i = 0; i < s.w - 2; i++) {
      if ((i + phase) % 9 < 5) {
        ctx.fillRect(x + 1 + i, y + 1, 1, 2);
        ctx.fillRect(x + s.w - 2 - i, y + s.h - 3, 1, 2);
      }
    }
    for (let i = 0; i < s.h - 2; i++) {
      if ((i + phase) % 9 < 5) {
        ctx.fillRect(x + s.w - 3, y + 1 + i, 2, 1);
        ctx.fillRect(x + 1, y + s.h - 2 - i, 2, 1);
      }
    }
    // nome do quarteirão, sempre dentro da vista
    const label = ready ? td(level.id === 'feira' ? 'sectors' : 'sectors_' + level.id, s.id, 'name', s.name) : t('fx.noCuts');
    const half = (measure(label) >> 1) + 3;
    const lx = Math.max(half, Math.min(ctx.canvas.width - half, x + (s.w >> 1)));
    const ly = Math.max(6, Math.min(ctx.canvas.height - 14, y + 7));
    drawText(ctx, label, lx, ly, ready ? PAL.cal : PAL.sirene, { align: 'center', shadow: PAL.breu });
    const b = city.breakers[target.sector];
    ring(ctx, b.x - camX, b.y - 7 - camY, 10, 10, PAL.sodio);
  }


  function drawSurge(ctx, state) {
    const { count, fraction } = fx.combo;
    const frenzy = state.frenzyTicks > 0;
    if (count < 3 && !frenzy) return;
    const pt = getLang() === 'pt';
    // Um selo compacto fora do cursor: o número acompanha conversões reais,
    // sem sugerir multiplicador de dinheiro, dano, ou pontos inexistentes.
    let x = 5;
    let y = 5;
    const badge = (label, meter, tint) => {
      const key = label + tint;
      let image = combatLabels.get(key);
      if (!image) {
        image = makeCanvas(measure(label) + 10, 16);
        const c = image.getContext('2d');
        c.fillStyle = '#141a20';
        c.fillRect(0, 0, image.width, 16);
        c.fillStyle = tint;
        c.fillRect(0, 0, 2, 16);
        drawText(c, label, 5, 3, tint);
        if (combatLabels.size >= 24) combatLabels.clear();
        combatLabels.set(key, image);
      }
      if (x > 5 && x + image.width + 4 > ctx.canvas.width) {
        x = 5; y += image.height + 3;
      }
      if (image.width + x > ctx.canvas.width) return;
      ctx.drawImage(image, x, y);
      const width = Math.round(Math.max(0, Math.min(1, meter)) * (image.width - 4));
      ctx.fillStyle = tint;
      ctx.fillRect(x + 2, y + image.height - 2, width, 1);
      x += image.width + 4;
    };
    if (count >= 3) badge((pt ? 'SURTO ' : 'OUTBREAK ') + count, fraction, '#e1efa0');
    if (frenzy) badge((pt ? 'FRENESI ' : 'FRENZY ') + Math.ceil(state.frenzyTicks / TICK_RATE) + 'S', state.frenzyTicks / (4 * TICK_RATE), '#ffc477');
  }

  function drawCursor(ctx, camX, camY, cursor) {
    const x = Math.round(cursor.x) - camX;
    const y = Math.round(cursor.y) - camY;
    for (const [color, o] of [[PAL.breu, 1], [PAL.cal, 0]]) {
      ctx.fillStyle = color;
      ctx.fillRect(x - 6 + o, y + o, 4, 1);
      ctx.fillRect(x + 3 + o, y + o, 4, 1);
      ctx.fillRect(x + o, y - 6 + o, 1, 4);
      ctx.fillRect(x + o, y + 3 + o, 1, 4);
    }
  }

  // Na vista aproximada, marca na borda para onde há infectado fora da tela.
  function drawOffscreen(ctx, actors, state, camX, camY) {
    const W = ctx.canvas.width;
    const H = ctx.canvas.height;
    const marks = [
      ...actors.filter((a) => a.actor.role === 'zombie').map((a) => [a.left + (a.img.width >> 1), a.top + 6, PAL.hematoma]),
      ...actors.filter(a => a.actor.bossId && a.actor.role === 'civil').map(a => [a.left + (a.img.width >> 1), a.top + 6, PAL.sodio]),
    ];
    for (const [x, y, color] of marks) {
      if (x >= 0 && x < W && y >= 0 && y < H) continue;
      const px = Math.max(4, Math.min(W - 5, x));
      const py = Math.max(4, Math.min(H - 5, y));
      for (let r = 4; r >= 0; r--) {
        ctx.fillStyle = r === 4 ? PAL.breu : r > 1 ? color : mix(color, PAL.cal, 0.5);
        for (let dy = -r; dy <= r; dy++) ctx.fillRect(px - (r - Math.abs(dy)), py + dy, (r - Math.abs(dy)) * 2 + 1, 1);
      }
    }
  }
}

// Sombra em degraus pontilhados que abre espaço para o texto do menu sobre a cidade.
let scrimCache = null;
const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5];

function drawScrim(ctx, mode) {
  const { width: W, height: H } = ctx.canvas;
  if (!scrimCache || scrimCache.key !== `${mode}${W}x${H}`) {
    const canvas = makeCanvas(W, H);
    const c = canvas.getContext('2d');
    const image = c.createImageData(W, H);
    const smooth = (a, b, v) => Math.max(0, Math.min(1, (v - a) / (b - a)));
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        let v;
        if (mode === 'side') v = 1 - smooth(0.28, 0.62, x / W);
        else v = Math.max(1 - smooth(0.2, 0.36, y / H), smooth(0.42, 0.56, y / H));
        const levels = 9;
        const step = Math.min(levels, Math.floor(v * levels + (BAYER[(x & 3) + (y & 3) * 4] + 0.5) / 16));
        const i = (y * W + x) * 4;
        image.data[i] = 13;
        image.data[i + 1] = 15;
        image.data[i + 2] = 34;
        image.data[i + 3] = Math.round((step / levels) * 222);
      }
    }
    c.putImageData(image, 0, 0);
    scrimCache = { key: `${mode}${W}x${H}`, canvas };
  }
  ctx.drawImage(scrimCache.canvas, 0, 0);
}

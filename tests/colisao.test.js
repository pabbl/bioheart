import test from 'node:test';
import assert from 'node:assert/strict';
import { createGame, sectorAt, step, TICK_RATE } from '../src/sim/index.js';
import { LEVELS } from '../src/levels/index.js';
import { playMatch } from './bots.js';
import { correr, em, infectar, partida, tipos } from './fase.js';

const RAIO = 2.5;
const dentro = (level, { x, y }) =>
  x < RAIO || y < RAIO || x > level.w - RAIO || y > level.h - RAIO ||
  level.obstacles.some((o) => x + RAIO > o.x && x - RAIO < o.x + o.w && y + RAIO > o.y && y - RAIO < o.y + o.h);

test('ninguém entra em obstáculo, sai do mundo ou salta', () => {
  for (const level of LEVELS) {
    for (const [bot, seed] of [['criterio', 11], ['criterio', 12], ['aleatorio', 13], ['semCorte', 14]]) {
      const antes = new Map();
      const falhas = [];
      playMatch(level, bot, seed, {
        onTick(state) {
          for (const a of state.actors) {
            const p = antes.get(a.id);
            if (dentro(level, a)) falhas.push(`dentro: ${a.role} ${a.id} ${a.x},${a.y} tick ${state.tick}`);
            if (p && Math.hypot(a.x - p.x, a.y - p.y) > 1.5) falhas.push(`salto: ${a.role} ${a.id} tick ${state.tick}`);
            antes.set(a.id, { x: a.x, y: a.y });
          }
        },
      });
      assert.deepEqual(falhas.slice(0, 5), [], `${level.id} ${bot} ${seed}`);
    }
  }
});

test('civis e vigias não ficam presos: em paz, todos continuam andando', () => {
  const state = createGame(LEVELS[0]);
  const ultimo = new Map(state.actors.map((a) => [a.id, { x: a.x, y: a.y, tick: 0 }]));
  let pior = 0;
  for (let i = 0; i < 120 * TICK_RATE; i++) {
    step(state);
    for (const a of state.actors) {
      if (!ultimo.has(a.id)) ultimo.set(a.id, { x: a.x, y: a.y, tick: state.tick });
      const u = ultimo.get(a.id);
      if (Math.hypot(a.x - u.x, a.y - u.y) > 3) ultimo.set(a.id, { x: a.x, y: a.y, tick: state.tick });
      else pior = Math.max(pior, state.tick - u.tick);
    }
  }
  assert.ok(pior < 10 * TICK_RATE, `alguém parou por ${(pior / TICK_RATE).toFixed(1)} s`);
});

test('as rondas passam por todos os pontos', () => {
  for (const level of LEVELS) {
    const state = createGame(level);

    const faltam = level.guards.map(({ path }) => new Set(path.map((_, i) => i)));
    for (let i = 0; i < 150 * TICK_RATE; i++) {
      step(state);
      state.actors.filter((a) => a.role === 'guard').forEach((v) => {
        const g = v.route;
        for (const p of faltam[g]) if (Math.hypot(v.x - level.guards[g].path[p].x, v.y - level.guards[g].path[p].y) < 2) faltam[g].delete(p);
      });
    }
    assert.deepEqual(faltam.map((f) => f.size), level.guards.map(() => 0));
  }
});

test('o técnico chega a todos os quadros', () => {
  for (const level of LEVELS) {
    for (const sector of level.sectors.keys()) {
      const state = createGame({ ...level, noBlackout: false, cuts: 1, cutSeconds: 200 });
      step(state, [{ type: 'cut', sector }]);
      const events = correr(state, 60, (now) => tipos(now).includes('restored'));
      assert.ok(events.some((e) => e.type === 'restored' && e.actorId), `${level.id} quarteirão ${sector}`);
    }
  }
});

test('o infectado contorna o muro para alcançar o civil', () => {
  const state = partida({
    civilians: [em('morador', 60, 60), em('morador', 180, 60)],
    obstacles: [{ kind: 'muro', x: 120, y: 0, w: 6, h: 96 }],
  });
  const zombie = infectar(state);
  const civil = state.actors[1];
  const { x, y } = civil;
  // presa parada e infectado sem podridão: aqui só interessa o caminho
  correr(state, 40, () => {
    zombie.life = 1;
    if (civil.role === 'civil' && civil.mode !== 'incubating') Object.assign(civil, { x, y, mode: 'wander', t: 1e9, path: [] });
    return state.converted === 2;
  });
  assert.equal(state.converted, 2, `infectado parou em ${zombie.x.toFixed(0)},${zombie.y.toFixed(0)}`);
});

// Dados das fases: a navegação supõe estas propriedades.
test('fases: obstáculos na grade, espaço livre ligado e pontos alcançáveis', () => {
  for (const level of LEVELS) {
    for (const o of level.obstacles) assert.deepEqual([o.x % 6, o.y % 6, o.w % 6, o.h % 6], [0, 0, 0, 0], JSON.stringify(o));

    const cols = level.w / 6;
    const rows = level.h / 6;
    const livre = (cx, cy) => cx >= 0 && cy >= 0 && cx < cols && cy < rows && !dentro(level, { x: cx * 6 + 3, y: cy * 6 + 3 });
    const todas = [];
    for (let cy = 0; cy < rows; cy++) for (let cx = 0; cx < cols; cx++) if (livre(cx, cy)) todas.push(`${cx},${cy}`);
    const vistas = new Set([todas[0]]);
    for (const chave of vistas) {
      const [cx, cy] = chave.split(',').map(Number);
      for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) if (livre(cx + dx, cy + dy)) vistas.add(`${cx + dx},${cy + dy}`);
    }
    assert.equal(vistas.size, todas.length, 'há um bolsão fechado');

    const pontos = [...level.sectors.map((s) => s.breaker), ...level.guards.flatMap((g) => g.path), level.technicianSpawn];
    for (const p of pontos) assert.equal(dentro(level, p), false, JSON.stringify(p));
    level.sectors.forEach((s, i) => {
      assert.equal(s.id, i);
      assert.equal(sectorAt(level, s.breaker.x, s.breaker.y), i, `quadro de ${s.name} fora do quarteirão`);
    });
    for (const l of level.lamps) assert.equal(sectorAt(level, l.x, l.y), l.sector, JSON.stringify(l));
  }
});

test('a fase 1 tem o tamanho pedido', () => {
  const [feira] = LEVELS;
  assert.equal(feira.id, 'feira');
  assert.equal(feira.name, 'Feira da Baixada');
  assert.deepEqual([feira.w, feira.h], [480, 270]);
  assert.ok(feira.sectors.length >= 4);
  assert.equal(feira.guards.length, 3);
  assert.equal(createGame(feira).totalCivilians, 55);
  assert.ok(feira.stars[0] < feira.stars[1] && feira.stars[1] < feira.stars[2] && feira.stars[2] <= 55);
});

test('Feira começa com apenas um vigia e mobiliza as outras rondas uma vez por alerta', () => {
  const s = createGame(LEVELS[0]);
  const guards = () => s.actors.filter(a => a.role === 'guard').map(a => a.route);
  assert.deepEqual(guards(), [0]);
  s.alertUnits = 150 * TICK_RATE * 20 * 0.25 - 20;
  step(s); step(s);
  assert.deepEqual(guards(), [0, 1]);
  s.alertUnits = 150 * TICK_RATE * 20 * 0.50 - 20;
  step(s); step(s);
  assert.deepEqual(guards(), [0, 1, 2]);
});

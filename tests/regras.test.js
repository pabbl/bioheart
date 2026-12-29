import test from 'node:test';
import assert from 'node:assert/strict';
import { canSee, createGame, step, TICK_RATE } from '../src/sim/index.js';
import { correr, em, fase, infectar, partida, tipos } from './fase.js';

const parado = (actor) => Object.assign(actor, { t: 1e9, path: [] });

test('a dose gasta uma unidade e o civil vira infectado depois de incubar', () => {
  const state = partida();
  const civil = state.actors[0];
  const events = step(state, [{ type: 'dose', actorId: civil.id }]);
  assert.deepEqual(tipos(events), ['dosed']);
  assert.equal(state.doses, 0);
  assert.equal(civil.mode, 'incubating');
  assert.equal(civil.role, 'civil');
  const later = correr(state, 2, () => civil.role === 'zombie');
  assert.ok(tipos(later).includes('converted'));
  assert.equal(state.converted, 1);
});

test('cada tipo de civil vira o seu tipo de infectado', () => {
  const pares = { morador: 'arrastado', entregador: 'disparado', feirante: 'estufado', guarda: 'berrante', enfermeiro: 'cuspidor', seguranca: 'brutamontes', pregador: 'chamador' };
  for (const [civil, zumbi] of Object.entries(pares)) {
    const state = partida({ civilians: [em(civil, 60, 60)] });
    assert.equal(infectar(state).type, zumbi, civil);
  }
});

test('comando inválido é negado sem gastar recurso', () => {
  const state = partida({ civilians: [em('morador', 30, 30), em('morador', 200, 90)], doses: 1, cuts: 2 });
  const [a, b] = state.actors;

  assert.deepEqual(step(state, [{ type: 'dose', actorId: 999 }]), [{ type: 'denied', reason: 'target', actorId: 999 }]);
  assert.deepEqual(tipos(step(state, [{ type: 'cut', sector: 7 }])), ['denied']);
  assert.deepEqual([state.doses, state.cuts], [1, 2]);

  step(state, [{ type: 'dose', actorId: a.id }]);
  assert.deepEqual(tipos(step(state, [{ type: 'dose', actorId: b.id }])), ['denied'], 'sem doses');

  step(state, [{ type: 'cut', sector: 0 }]);
  assert.deepEqual(tipos(step(state, [{ type: 'cut', sector: 0 }])), ['denied'], 'já apagado');
  assert.equal(state.cuts, 1);
});

test('o corte dura o tempo da fase e a luz volta', () => {
  // técnico longe demais para chegar antes
  const state = partida({ cutSeconds: 3, technicianSpawn: { x: 9, y: 9 } });
  step(state, [{ type: 'cut', sector: 0 }]);
  assert.ok(state.dark[0] > 0);
  let ticks = 1;
  correr(state, 20, (events) => (ticks++, tipos(events).includes('restored')));
  assert.equal(state.dark[0], 0);
  assert.equal(ticks, 3 * TICK_RATE + 1);
});

test('o técnico religa o quadro antes da hora', () => {
  const state = partida({ cutSeconds: 60 });
  step(state, [{ type: 'cut', sector: 0 }]);
  const events = correr(state, 30, (now) => tipos(now).includes('restored'));
  const restored = events.find((e) => e.type === 'restored');
  assert.ok(restored, 'religou em menos de 30 s');
  assert.ok(restored.actorId, 'foi o técnico');
  assert.equal(state.dark[0], 0);
  correr(state, 10);
  assert.equal(state.actors.filter((a) => a.role === 'technician').length, 0, 'volta para a base e some');
});

test('a iluminação não altera o tempo de vida de um infectado', () => {
  const perda = (cortar) => {
    const state = partida({ civilians: [em('morador', 60, 60), em('morador', 230, 10)], cutSeconds: 100 });
    const zombie = infectar(state);
    if (cortar) step(state, [{ type: 'cut', sector: 0 }]);
    const antes = zombie.life;
    correr(state, 1);
    return antes - zombie.life;
  };
  assert.ok(perda(false) > 0);
  assert.equal(perda(false), perda(true));
});

test('a cada N conversões um corte volta', () => {
  const civilians = [em('morador', 60, 60), em('morador', 63, 60)];
  const state = partida({ civilians, refundEvery: 2, cuts: 0 });
  const events = [...step(state, [{ type: 'dose', actorId: 1 }]), ...correr(state, 20, () => state.converted === 2)];
  assert.equal(state.converted, 2);
  assert.equal(state.cuts, 1);
  assert.equal(events.filter((e) => e.type === 'refund').length, 1);
});

test('as estrelas sobem com as cotas e a partida é vencida', () => {
  const civilians = [em('morador', 60, 60), em('morador', 63, 60), em('morador', 66, 60)];
  const state = partida({ civilians, stars: [1, 2, 3] });
  const events = [...step(state, [{ type: 'dose', actorId: 1 }]), ...correr(state, 40, () => state.status !== 'playing')];
  assert.deepEqual(events.filter((e) => e.type === 'star').map((e) => e.stars), [1, 2, 3]);
  assert.equal(state.status, 'won');
  assert.equal(state.stars, 3);
  assert.equal(tipos(events).at(-1), 'won');
});

test('cadeia morta e sem doses abaixo da meta é derrota', () => {
  const state = partida({ civilians: [em('morador', 30, 30), em('morador', 230, 110)], stars: [2, 3, 4], obstacles: [{ kind: 'muro', x: 120, y: 0, w: 6, h: 120 }] });
  const events = [...step(state, [{ type: 'dose', actorId: 1 }]), ...correr(state, 60, () => state.status !== 'playing')];
  assert.equal(state.status, 'lost');
  assert.equal(tipos(events).at(-1), 'lost');
  assert.ok(tipos(events).includes('died'));
});

test('com dose sobrando e cadeia morta a partida espera o jogador', () => {
  const state = partida({ doses: 2, civilians: [em('morador', 30, 30), em('morador', 230, 110)], obstacles: [{ kind: 'muro', x: 120, y: 0, w: 6, h: 120 }] });
  step(state, [{ type: 'dose', actorId: 1 }]);
  correr(state, 60);
  assert.equal(state.actors.filter((a) => a.role === 'zombie').length, 0);
  assert.equal(state.status, 'playing');
});

test('partida encerrada não anda mais', () => {
  const state = partida({ stars: [1, 2, 3] });
  step(state, [{ type: 'dose', actorId: 1 }]);
  correr(state, 10, () => state.status !== 'playing');
  assert.equal(state.status, 'won');
  const copia = JSON.stringify(state);
  assert.deepEqual(step(state, [{ type: 'cut', sector: 0 }]), []);
  assert.equal(JSON.stringify(state), copia);
});

test('o estufado estoura ao morrer e infecta em volta', () => {
  const state = partida({ civilians: [em('feirante', 60, 60), em('morador', 230, 110)] });
  const zombie = infectar(state);
  const perto = state.actors[1];
  Object.assign(perto, { x: zombie.x + 20, y: zombie.y });
  zombie.life = 1e-6;
  const events = step(state);
  assert.deepEqual(tipos(events), ['died', 'burst']);
  assert.equal(perto.mode, 'incubating');
});

test('o berrante paralisa civis em volta', () => {
  const state = partida({ civilians: [em('guarda', 60, 60), em('morador', 230, 110)] });
  const zombie = infectar(state);
  const perto = state.actors[1];
  Object.assign(perto, { x: zombie.x + 28, y: zombie.y });
  zombie.cd = 0;
  const events = step(state);
  assert.ok(tipos(events).includes('scream'));
  assert.equal(perto.mode, 'stunned');
  const { x, y } = perto;
  correr(state, 1);
  assert.deepEqual([perto.x, perto.y], [x, y]);
});

test('o apito do guarda-noturno alerta quem não viu nada', () => {
  const muro = { kind: 'muro', x: 66, y: 72, w: 60, h: 6 };
  const state = partida({
    civilians: [em('morador', 30, 30), em('guarda', 90, 60), em('morador', 90, 93)],
    obstacles: [muro],
  });
  const [, guarda, escondido] = state.actors.map(parado);
  const zombie = infectar(state);
  Object.assign(zombie, { x: 50, y: 60 });
  assert.equal(canSee(state.level, escondido.x, escondido.y, zombie.x, zombie.y), false);
  const events = correr(state, 0.2);
  assert.ok(tipos(events).includes('whistle'));
  assert.equal(guarda.mode, 'alert');
  assert.equal(escondido.mode, 'alert');
});

test('as melhorias mudam os recursos da partida', () => {
  const base = createGame(fase({ doses: 2, cuts: 2 }));
  const cheio = createGame(fase({ doses: 2, cuts: 2 }), { fuse: 2, strain: 2, longdark: 2, dose: 1 });
  assert.deepEqual([base.doses, base.cuts], [2, 2]);
  assert.deepEqual([cheio.doses, cheio.cuts], [3, 4]);

  const duracaoDoCorte = (upgrades) => {
    const state = partida({ technicianSpawn: { x: 9, y: 9 }, cutSeconds: 3 }, upgrades);
    step(state, [{ type: 'cut', sector: 0 }]);
    correr(state, 30, (events) => tipos(events).includes('restored'));
    return state.tick;
  };
  assert.ok(duracaoDoCorte({ longdark: 2 }) > duracaoDoCorte() * 1.4);

  const vida = (upgrades) => {
    const state = partida({ civilians: [em('morador', 30, 30), em('morador', 230, 110)], doses: 2, obstacles: [{ kind: 'muro', x: 120, y: 0, w: 6, h: 120 }] }, upgrades);
    step(state, [{ type: 'dose', actorId: 1 }]);
    correr(state, 60, (events) => tipos(events).includes('died'));
    return state.tick;
  };
  assert.ok(vida({ strain: 2 }) > vida() * 1.15);
});

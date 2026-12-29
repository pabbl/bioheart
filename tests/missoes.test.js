import test from 'node:test';
import assert from 'node:assert/strict';
import { step } from '../src/sim/index.js';
import { SPECIALS } from '../src/sim/catalogo.js';
import { MISSION_IDS, MISSION_REWARD, missionStatus, missionsDone } from '../src/sim/missoes.js';
import { kindOf } from '../src/sim/infection.js';
import { ZOMBIE } from '../src/sim/config.js';
import { applyResult, buySpecial, defaultSave, equipSpecial, loadSave, writeSave } from '../src/persist/save.js';
import { LEVELS } from '../src/levels/index.js';
import { nightmareOf, recordId } from '../src/levels/pesadelo.js';
import { campaignStages, nightmareOpen } from '../src/ui/stages.js';
import { DICTS } from '../src/ui/i18n.js';
import { em, partida, infectar } from './fase.js';

const memory = () => { const m = new Map(); return { getItem: (k) => m.get(k) ?? null, setItem: (k, v) => m.set(k, v) }; };
const won = (extra) => ({ status: 'won', stars: 1, converted: 30, money: 10, ...extra });

test('cada fase tem três missões diferentes, com texto nos dois idiomas', () => {
  for (const { id, missions } of LEVELS) {
    assert.equal(new Set(missions.map((m) => m.id)).size, 3, id);
    for (const m of missions) assert.ok(MISSION_IDS.includes(m.id));
  }
  for (const dict of Object.values(DICTS)) for (const id of MISSION_IDS) assert.ok(dict[`mission.${id}`], id);
});

test('missões acompanham a partida e só valem na vitória', () => {
  const missions = [{ id: 'semPoderes' }, { id: 'economia', n: 1 }, { id: 'lotacao', n: 50 }];
  const state = partida({ missions, doses: 2, civilians: [em('morador', 60, 60), em('morador', 200, 100)], stars: [1, 2, 3] });
  assert.deepEqual(missionStatus(state).map((m) => m.done), [true, true, false]);
  infectar(state);
  assert.deepEqual(missionStatus(state).map((m) => m.done), [true, true, true]);
  assert.deepEqual(missionsDone(state), []);
  state.money = 50;
  step(state, [{ type: 'ability', id: 'pane' }]);
  assert.equal(missionStatus(state)[0].done, false);
  state.status = 'won';
  assert.deepEqual(missionsDone(state), ['economia', 'lotacao']);
});

test('missão paga uma vez e sobrevive ao save; registro sem missão continua no formato antigo', () => {
  const plain = applyResult(defaultSave(), 'feira', won());
  assert.deepEqual(plain.data.best.feira, { stars: 1, converted: 30 });
  const first = applyResult(defaultSave(), 'feira', won({ missions: ['chefe'] }));
  assert.equal(first.gained, plain.gained + MISSION_REWARD);
  const again = applyResult(first.data, 'feira', won({ missions: ['chefe', 'relogio'] }));
  assert.equal(again.gained, plain.gained - 6 + MISSION_REWARD);
  const storage = memory();
  writeSave(storage, { ...again.data, best: { feira: { ...again.data.best.feira, missions: ['relogio', 'chefe', 'chefe', 'inventada', 7] } } });
  assert.deepEqual(loadSave(storage).best.feira.missions, ['chefe', 'relogio']);
});

test('chefe convertido numa vitória vira recruta, uma vez, e não se compra', () => {
  const lost = applyResult(defaultSave(), 'feira', won({ status: 'lost', stars: 0, recruit: 'fiscal-fantasma' }));
  assert.equal(lost.recruit, undefined);
  assert.deepEqual(lost.data.specials.unlocked, []);
  const first = applyResult(defaultSave(), 'feira', won({ recruit: 'fiscal-fantasma' }));
  assert.equal(first.recruit, 'fiscal-fantasma');
  assert.equal(equipSpecial(first.data, 'fiscal-fantasma').specials.equipped, 'fiscal-fantasma');
  const again = applyResult(first.data, 'feira', won({ recruit: 'fiscal-fantasma' }));
  assert.equal(again.recruit, undefined);
  assert.deepEqual(again.data.specials.unlocked, ['fiscal-fantasma']);
  assert.equal(applyResult(defaultSave(), 'feira', won({ recruit: 'touro' })).recruit, undefined, 'recruta da Loja não sai de graça');
  assert.equal(buySpecial({ ...defaultSave(), money: 9999 }, 'maestro'), null);
});

test('todo chefe da campanha tem recruta próprio, com traço além do tipo', () => {
  for (const { id, boss } of LEVELS) {
    const special = SPECIALS.find((s) => s.boss === id);
    assert.equal(special.id, boss.id);
    assert.notDeepEqual(kindOf({ type: special.type, specialId: special.id }), ZOMBIE[special.type]);
  }
});

test('Pesadelo abre com a campanha vencida, guarda recorde próprio e paga 50% a mais', () => {
  const best = Object.fromEntries(LEVELS.map(({ id }) => [id, { stars: 1, converted: 40 }]));
  assert.equal(nightmareOpen(LEVELS, {}), false);
  assert.equal(nightmareOpen(LEVELS, best), true);
  const hard = LEVELS.map(nightmareOf);
  assert.equal(recordId(LEVELS[0]), 'feira');
  assert.deepEqual(campaignStages(hard, best).map((s) => s.state), ['atual', 'fechada', 'fechada', 'fechada', 'fechada']);
  const base = applyResult({ ...defaultSave(), best }, recordId(LEVELS[0]), won());
  const night = applyResult({ ...defaultSave(), best }, recordId(hard[0]), won({ nightmare: true }));
  assert.equal(night.gained, Math.round((base.gained + 6) * 1.5));
  assert.deepEqual(night.data.best.feira, best.feira);
  assert.equal(campaignStages(hard, night.data.best)[1].state, 'atual');
});

test('Saque soma um real por nível em cada civil', () => {
  for (const saque of [0, 1, 2]) {
    const state = partida({ civilians: [em('morador', 60, 60), em('morador', 200, 100)] }, { saque });
    infectar(state);
    assert.equal(state.money + state.drops.reduce((sum, d) => sum + d.value, 0), 2 + saque);
  }
});

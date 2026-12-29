import test from 'node:test';
import assert from 'node:assert/strict';
import { applyResult, buyUpgrade, defaultSave, loadSave, SAVE_KEY, UPGRADES, writeSave } from '../src/persist/save.js';

function memoria(inicial) {
  const map = new Map(inicial === undefined ? [] : [[SAVE_KEY, inicial]]);
  return { getItem: (k) => (map.has(k) ? map.get(k) : null), setItem: (k, v) => void map.set(k, String(v)) };
}

const recusa = () => {
  throw new Error('SecurityError');
};

test('o que foi gravado volta igual', () => {
  const storage = memoria();
  const data = {
    ...defaultSave(),
    money: 41,
    upgrades: { fuse: 2, strain: 0, longdark: 1, dose: 0, rastroDenso: 1, olfato: 2, presa: 0, saque: 0 },
    best: { feira: { stars: 2, converted: 33 } },
    settings: { sound: false, motion: false, musicVolume: 35, effectsVolume: 0 },
  };
  assert.equal(writeSave(storage, data), true);
  assert.deepEqual(loadSave(storage), data);
});

test('ausente, corrompido, de outra versão ou recusado vira save novo', () => {
  for (const raw of [undefined, '', '{quebrado', 'null', '42', '[]', '"texto"', '{"version":4,"money":900}']) {
    assert.deepEqual(loadSave(memoria(raw)), defaultSave(), String(raw));
  }
  assert.deepEqual(loadSave({ getItem: recusa }), defaultSave());
  assert.deepEqual(loadSave(undefined), defaultSave());
});

test('campo estragado volta ao padrão sem perder o resto', () => {
  const raw = JSON.stringify({
    version: 2,
    money: -5,
    upgrades: { fuse: 99, strain: '2', longdark: 1.5, dose: 1 },
    best: { feira: { stars: 9, converted: 12 }, outra: 'x' },
    settings: { sound: 'não', motion: false },
  });
  assert.deepEqual(loadSave(memoria(raw)), {
    version: 3,
    campaignGeneration: 0,
    money: 0,
    upgrades: { fuse: 2, strain: 0, longdark: 0, dose: 1, rastroDenso: 0, olfato: 0, presa: 0, saque: 0 },
    best: { feira: { stars: 3, converted: 12 } },
    settings: { sound: true, motion: false, musicVolume: 70, effectsVolume: 80 },
    specials: { unlocked: [], equipped: null },
  });
});

test('storage que recusa a escrita devolve false', () => {
  assert.equal(writeSave({ setItem: recusa }, defaultSave()), false);
  assert.equal(writeSave(undefined, defaultSave()), false);
});

test('o resultado rende dinheiro e guarda o recorde sem mudar a entrada', () => {
  const data = defaultSave();
  const primeiro = applyResult(data, 'feira', { status: 'won', stars: 2, converted: 33 });
  assert.equal(primeiro.gained, 11 + 8 + 12);
  assert.equal(primeiro.data.money, 31);
  assert.deepEqual(primeiro.data.best.feira, { stars: 2, converted: 33 });
  assert.deepEqual(data, defaultSave());

  const pior = applyResult(primeiro.data, 'feira', { status: 'lost', stars: 0, converted: 9 });
  assert.equal(pior.gained, 3);
  assert.deepEqual(pior.data.best.feira, { stars: 2, converted: 33 });

  const igual = applyResult(primeiro.data, 'feira', { status: 'won', stars: 2, converted: 33 });
  assert.equal(igual.gained, 19, 'sem bônus de estrela repetida');
});

test('partida em andamento não rende nada', () => {
  const data = defaultSave();
  assert.deepEqual(applyResult(data, 'feira', { status: 'playing', stars: 1, converted: 30 }), { data, gained: 0 });
});

test('comprar melhoria cobra o preço do nível e para no 2', () => {
  for (const { id, cost } of UPGRADES) {
    assert.ok(cost[1] > cost[0], 'preço crescente');
    const data = { ...defaultSave(), money: cost[0] + cost[1] + 1 };
    const um = buyUpgrade(data, id);
    const dois = buyUpgrade(um, id);
    assert.equal(um.upgrades[id], 1);
    assert.equal(um.money, cost[1] + 1);
    assert.equal(dois.upgrades[id], 2);
    assert.equal(dois.money, 1);
    assert.equal(buyUpgrade({ ...dois, money: 9999 }, id), null, 'no máximo');
    assert.equal(data.upgrades[id], 0, 'não muda a entrada');
  }
});

test('sem dinheiro suficiente ou melhoria desconhecida não compra', () => {
  const data = { ...defaultSave(), money: UPGRADES[0].cost[0] - 1 };
  assert.equal(buyUpgrade(data, UPGRADES[0].id), null);
  assert.equal(buyUpgrade({ ...data, money: 9999 }, 'nada'), null);
});

test('migra amostras na mesma chave e deposita o saldo restante com o prêmio', () => {
  const v1 = {
    version: 1, samples: 41, upgrades: { fuse: 1, strain: 2, longdark: 0, dose: 1 },
    best: { feira: { stars: 1, converted: 26 } }, settings: { motion: false, sound: false },
  };
  const storage = memoria(JSON.stringify(v1));
  const { samples, ...rest } = v1;
  const migrated = loadSave(storage);
  assert.deepEqual(migrated, { ...rest, version: 3, campaignGeneration: 0, money: samples, upgrades: { ...rest.upgrades, rastroDenso: 0, olfato: 0, presa: 0, saque: 0 }, settings: { ...rest.settings, musicVolume: 70, effectsVolume: 80 }, specials: { unlocked: [], equipped: null } });
  const { data, gained } = applyResult(migrated, 'feira', { status: 'lost', stars: 0, converted: 3, money: 7 });
  assert.equal(gained, 8);
  assert.equal(data.money, 49);
  assert.ok(writeSave(storage, data));
  assert.deepEqual(loadSave(storage), data);
});

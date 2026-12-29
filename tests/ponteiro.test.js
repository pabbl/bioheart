import test from 'node:test';
import assert from 'node:assert/strict';
import { bindPointer } from '../src/input/pointer.js';

function ligar() {
  const on = {};
  const calls = [];
  bindPointer(
    { addEventListener: (type, fn) => { on[type] = fn; }, setPointerCapture() {} },
    { hover() {}, leave() {}, tap: (x) => calls.push(['tap', x]), pan: (dx) => calls.push(['pan', dx]) },
  );
  const send = (type, x, extra = {}) => on[type]?.({ clientX: x, clientY: 0, pointerId: 1, pointerType: 'touch', isPrimary: true, button: 0, preventDefault() {}, ...extra });
  return { send, calls };
}

test('dedo que sai longe de onde tocou não aciona, mesmo sem pointermove', () => {
  const { send, calls } = ligar();
  send('pointerdown', 0);
  send('pointerup', 30);
  assert.deepEqual(calls, []);
});

test('com segundo dedo na tela, a câmera não anda e nada é acionado', () => {
  const { send, calls } = ligar();
  send('pointerdown', 0);
  send('pointerdown', 100, { pointerId: 2, isPrimary: false });
  send('pointermove', 40);
  send('pointerup', 40);
  assert.deepEqual(calls, []);
});

test('perder a captura cancela o gesto mesmo se o botão for solto sobre outro alvo', () => {
  const { send, calls } = ligar();
  send('pointerdown', 10);
  send('lostpointercapture', 10);
  send('pointerup', 10);
  assert.deepEqual(calls, []);
});

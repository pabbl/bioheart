import test from 'node:test';
import assert from 'node:assert/strict';
import { createSynth } from '../src/audio/synth.js';

// Executor de eventos WebAudio: registra fontes, envelopes e conexões sem
// reproduzir áudio, usar relógio real ou depender de uma placa de som.
class Param {
  value = 0;
  events = [];
  setValueAtTime(value, time) {
    this.value = value;
    this.events.push([time, value]);
  }
  exponentialRampToValueAtTime(value, time) {
    this.setValueAtTime(value, time);
  }
  setTargetAtTime(value, time) {
    this.setValueAtTime(value, time);
  }
}

class AudioNode {
  gain = new Param();
  frequency = new Param();
  Q = new Param();
  outputs = [];
  constructor(kind) { this.kind = kind; }
  connect(target) {
    this.outputs.push(target);
    return target;
  }
  disconnect() { this.outputs.length = 0; }
  start(time) { this.started = true; this.startAt = time; }
  stop(time) { this.stopAt = time; }
}

function routedTo(node, channel, visited = new Set()) {
  if (node === channel) return true;
  if (visited.has(node)) return false;
  visited.add(node);
  return (node.outputs ?? []).some(output => routedTo(output, channel, visited));
}

function withAudio(run) {
  const originals = Object.fromEntries(
    ['window', 'setInterval', 'clearInterval', 'setTimeout'].map(key => [key, globalThis[key]]),
  );
  const timers = new Map();
  let context;
  let timerId = 0;
  class MockAudioContext {
    state = 'running';
    currentTime = 0;
    sampleRate = 400;
    destination = new AudioNode('destination');
    nodes = [];
    constructor() { context = this; }
    node(kind) {
      const node = new AudioNode(kind);
      this.nodes.push(node);
      return node;
    }
    createGain() { return this.node('gain'); }
    createOscillator() { return this.node('oscillator'); }
    createBufferSource() { return this.node('noise'); }
    createBiquadFilter() { return this.node('filter'); }
    createDynamicsCompressor() { return this.node('compressor'); }
    createBuffer() { return { getChannelData: () => new Float32Array(this.sampleRate) }; }
    addEventListener() {}
    resume() { return Promise.resolve(); }
  }
  globalThis.window = { AudioContext: MockAudioContext };
  globalThis.setInterval = fn => { timers.set(++timerId, fn); return timerId; };
  globalThis.clearInterval = id => timers.delete(id);
  globalThis.setTimeout = () => 0;
  try {
    const synth = createSynth();
    synth.musicScene = 'street';
    synth.unlock();
    const master = context.nodes[0];
    const gains = context.nodes.filter(node => node.kind === 'gain' && node.outputs.includes(master));
    const music = gains.find(node => node.gain.value === 0.7);
    const effects = gains.find(node => node.gain.value === 0.8);
    assert.ok(music && effects);
    const field = context.nodes.find(node => node.kind === 'gain' && node.outputs.includes(effects) && node.gain.value === 1);
    assert.ok(field);
    const surge = (count, time) => {
      context.currentTime = time;
      const before = context.nodes.length;
      synth.surge(count);
      const voices = context.nodes.slice(before).filter(node => node.started);
      assert.ok(voices.every(node => routedTo(node, field) && !routedTo(node, music)));
      return voices.length;
    };
    return run({ synth, context, surge, timers, music, field });
  } finally {
    for (const [key, value] of Object.entries(originals)) {
      if (value === undefined) delete globalThis[key];
      else globalThis[key] = value;
    }
  }
}

test('cue de cadeia só toca ao cruzar 3, 5 e 10; reset e salto respeitam o debounce', () => {
  withAudio(({ surge }) => {
    assert.equal(surge(0, 0.2), 0);
    assert.equal(surge(1, 0.4), 0);
    assert.equal(surge(2, 0.6), 0);
    assert.equal(surge(3, 1), 2);
    assert.equal(surge(3, 1.2), 0);
    assert.equal(surge(5, 1.5), 0, 'o marco não empilha outra sequência');
    assert.equal(surge(10, 2.6), 4);
    assert.equal(surge(10, 2.8), 0);
    assert.equal(surge(15, 3.2), 0);
    assert.equal(surge(0, 4.2), 0);
    assert.equal(surge(7, 4.3), 3, 'salto de 0 para 7 toca apenas o maior marco');
    assert.equal(surge(0, 5.9), 0);
    assert.equal(surge(10, 6), 4);
    assert.equal(surge(-1, 8), 0);
    assert.equal(surge(NaN, 8), 0);
    assert.equal(surge(10, 8), 0, 'entrada inválida não reinicia a cadeia');
  });
});

test('pausa, mute e zero efeitos não deixam marcos sonoros pendentes', () => {
  withAudio(({ synth, surge }) => {
    synth.musicVolume = 0;
    assert.equal(surge(3, 1), 2, 'música a zero não impede cue de efeito');
    synth.effectsVolume = 0;
    assert.equal(surge(5, 3), 0);
    synth.effectsVolume = 80;
    assert.equal(surge(5, 3.1), 0, 'repor volume não repete marco perdido');
    synth.enabled = false;
    assert.equal(surge(10, 4), 0);
    synth.enabled = true;
    assert.equal(surge(10, 4.1), 0);
    surge(0, 5);
    synth.musicScene = 'off';
    assert.equal(surge(3, 6), 0, 'pausa');
    synth.musicScene = 'street';
    assert.equal(surge(3, 6.1), 0);
    synth.visible = false;
    assert.equal(surge(5, 7), 0);
    synth.visible = true;
    assert.equal(surge(5, 7.1), 0);
    surge(0, 8);
    assert.equal(surge(3, 9), 2, 'cadeia nova volta a funcionar');
  });
});

test('sinal de cadeia não altera as notas nem o relógio da música', () => {
  function replay(withCues) {
    return withAudio(({ surge, context, timers, music, field }) => {
      let next = 0;
      const marks = [[1, 3], [3, 5], [5, 10]];
      for (let time = 0.09; time < 8; time += 0.09) {
        context.currentTime = time;
        timers.forEach(callback => callback());
        if (withCues && next < marks.length && time >= marks[next][0]) {
          surge(marks[next++][1], time);
        }
      }
      assert.equal(timers.size, 1, 'a música continua no scheduler original');
      const sources = context.nodes.filter(node => node.started);
      const fieldVoices = sources.filter(node => routedTo(node, field)).length;
      const notes = sources.filter(node => routedTo(node, music)).map(node => ({
        type: node.type ?? node.kind,
        from: node.startAt,
        until: node.stopAt,
        pitch: node.frequency.events,
        envelope: node.outputs[0].outputs[0].gain.events,
      }));
      assert.ok(notes.length > 100, 'a comparação contém uma sequência real de notas');
      assert.equal(fieldVoices, withCues ? 9 : 0);
      return notes;
    });
  }
  assert.deepEqual(replay(true), replay(false));
});

// Todos os sons sintetizados na hora com WebAudio. Nenhum arquivo, nenhuma rede.

// "Marcha dos desmiolados": tema original em Ré menor, 16 compassos, 108 BPM.
// A: motivo curto, síncopes e resposta cromática. B: subida brincalhona até
// a cadência do motivo. Baixo de contrabaixo chip, órgão e teclas de madeira.
// Cada entrada melódica contém [colcheia, nota MIDI, duração em colcheias].
const SCORE_BEAT = 60 / 108;
const HARMONY = [
  [38, 53, 57], [38, 53, 60], [43, 58, 62], [45, 55, 61],
  [38, 53, 57], [46, 53, 58], [43, 58, 62], [45, 55, 61],
  [41, 57, 60], [46, 58, 62], [40, 55, 58], [45, 55, 61],
  [38, 53, 57], [46, 53, 62], [43, 58, 62], [45, 55, 61],
];
const PHRASES = [
  [[0, 74, 1.65], [2, 77, 0.70], [3, 76, 0.72], [5, 74, 1.5], [7, 69, 0.60]],
  [[0, 73, 0.65], [1, 74, 1.4], [3, 69, 1.1], [5, 72, 0.7], [6, 70, 1.3]],
  [[0, 70, 0.72], [1, 74, 1.35], [3, 79, 0.68], [4, 77, 1.35], [6, 74, 1.5]],
  [[0, 76, 1.4], [2, 73, 0.65], [3, 70, 0.85], [5, 69, 1.25], [7, 73, 0.62]],
  [[0, 74, 1.65], [2, 77, 0.70], [3, 76, 0.72], [5, 74, 1.5], [7, 77, 0.6]],
  [[0, 77, 0.85], [1, 74, 1.45], [3, 72, 1.0], [5, 70, 0.75], [6, 74, 1.1]],
  [[0, 79, 1.3], [2, 77, 0.7], [3, 74, 0.7], [5, 70, 1.1], [7, 74, 0.6]],
  [[0, 73, 0.65], [1, 74, 0.65], [2, 75, 0.65], [3, 74, 1.15], [5, 69, 1.7]],
  [[0, 72, 0.75], [1, 69, 0.75], [2, 72, 0.75], [3, 77, 1.4], [5, 76, 1.1]],
  [[0, 74, 1.3], [2, 77, 0.7], [3, 74, 0.7], [5, 70, 1.1], [7, 74, 0.6]],
  [[0, 76, 0.75], [1, 74, 0.75], [2, 70, 0.75], [3, 74, 1.3], [6, 67, 0.85]],
  [[0, 69, 1.25], [2, 70, 0.7], [3, 73, 0.7], [5, 76, 1.1], [7, 73, 0.6]],
  [[0, 74, 1.65], [2, 77, 0.70], [3, 76, 0.72], [5, 74, 1.5], [7, 69, 0.60]],
  [[0, 70, 0.7], [1, 74, 1.4], [3, 77, 0.7], [5, 81, 1.0], [7, 77, 0.65]],
  [[0, 79, 1.2], [2, 77, 0.8], [3, 74, 0.7], [5, 70, 1.4], [7, 73, 0.6]],
  [[0, 74, 0.75], [1, 73, 0.95], [3, 70, 0.75], [4, 69, 1.3], [6, 73, 0.65], [7, 71, 0.60]],
];
// A resposta toca nos espaços do tema, uma oitava abaixo, sem competir com ele.
const ANSWERS = [
  [[4, 65]], [[4, 60]], [[2, 62]], [[4, 61]],
  [[4, 65]], [[4, 62]], [[4, 62]], [[7, 61]],
  [[6, 65], [7, 69]], [[4, 62]], [[5, 58]], [[4, 61]],
  [[4, 65]], [[4, 62]], [[4, 62]], [[5, 57]],
];
const hz = (pitch) => 440 * 2 ** ((pitch - 69) / 12);

function createScore(ctx, master, noiseBuffer) {
  let scene = 'off', tension = false, bus = null, timer = null, nextTime = 0, step = 0;
  const half = SCORE_BEAT / 2;

  // Cada voz tem envelope próprio e libera os nós quando a nota termina.
  function voice(at, length, peak, attack, wave, from, to = from, cutoff = 1000, sustain = 0) {
    const node = wave === 'noise' ? ctx.createBufferSource() : ctx.createOscillator();
    const filter = ctx.createBiquadFilter(), amp = ctx.createGain();
    const noisy = wave === 'noise';
    if (noisy) {
      node.buffer = noiseBuffer;
      filter.type = 'bandpass';
      filter.Q.value = 0.78;
      filter.frequency.setValueAtTime(from, at);
      filter.frequency.exponentialRampToValueAtTime(to, at + length);
    } else {
      node.type = wave;
      node.frequency.setValueAtTime(from, at);
      node.frequency.exponentialRampToValueAtTime(to, at + length);
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      filter.Q.value = 0.55;
    }
    amp.gain.setValueAtTime(0.0001, at);
    amp.gain.exponentialRampToValueAtTime(peak, at + attack);
    if (sustain > 0) amp.gain.exponentialRampToValueAtTime(peak * sustain, at + length * 0.65);
    amp.gain.exponentialRampToValueAtTime(0.0001, at + length);
    node.connect(filter).connect(amp).connect(bus);
    node.onended = () => { node.disconnect(); filter.disconnect(); amp.disconnect(); };
    if (noisy) node.start(at, (step * 0.071) % 0.55);
    else node.start(at);
    node.stop(at + length + 0.01);
  }

  function scoreStep(t) {
    const bar = step >> 3, slot = step % 8;
    const [root, inner, upper] = HARMONY[bar];
    const street = scene === 'street';
    // Um balanço de poucos milissegundos nas síncopes: marcha torta, não pista.
    t += slot % 2 ? half * 0.09 : 0;

    // Contrabaixo de jogo de 16 bits: fundamental redonda e palheta discreta.
    if (slot === 0 || slot === 3 || slot === 4 || (slot === 7 && bar % 2)) {
      const pitch = root + (slot === 3 ? 7 : slot === 7 ? 12 : 0);
      const length = slot === 0 || slot === 4 ? half * 1.65 : half * 0.78;
      voice(t, length, 0.16, 0.008, 'triangle', hz(pitch), hz(pitch), 590, 0.50);
      voice(t, Math.min(0.17, length), 0.045, 0.009, 'sawtooth', hz(pitch + 12), hz(pitch + 12), 460);
    }
    // Órgão seco nas respostas do baixo. A terça e a sétima resolvem no Ré.
    if (slot === 2 || slot === 6) {
      for (const pitch of [inner, upper]) {
        voice(t + 0.012, half * 1.25, 0.052, 0.018, 'triangle', hz(pitch), hz(pitch), 1050, 0.52);
        voice(t + 0.018, half * 0.74, 0.017, 0.01, 'square', hz(pitch), hz(pitch), 980);
      }
    }

    // A melodia é uma voz, não uma textura aleatória: cada frase tem começo,
    // acento, resposta e respiro. A onda quadrada arredondada dá a cor arcade.
    for (const [place, pitch, length] of PHRASES[bar]) {
      if (slot !== place) continue;
      const accented = place === 0 || place === 5;
      const duration = half * length;
      voice(t, duration, accented ? 0.19 : 0.152, 0.008, 'triangle', hz(pitch), hz(pitch), 2350, 0.63);
      voice(t, duration * 0.9, accented ? 0.071 : 0.054, 0.009, 'square', hz(pitch), hz(pitch), 1350, 0.53);
      voice(t + 0.013, Math.min(0.17, duration * 0.68), 0.022, 0.005, 'sine', hz(pitch) * 2, hz(pitch) * 2, 2800);
    }
    for (const [place, pitch] of ANSWERS[bar]) {
      if (slot !== place) continue;
      voice(t, half * 0.87, 0.078, 0.008, 'triangle', hz(pitch), hz(pitch), 1450, 0.38);
      voice(t, 0.08, 0.024, 0.004, 'sine', hz(pitch) * 3, hz(pitch) * 3, 2500);
    }

    // A tensão usa a harmonia e o relógio da mesma marcha. Só acrescenta
    // o registro grave e uma dissonância da cadência; não reinicia a melodia.
    if (street && tension) {
      if (slot === 0) {
        voice(t, half * 6.4, 0.067, 0.09, 'sawtooth', hz(root + 12), hz(root + 12) * 0.998, 610, 0.72);
        voice(t + 0.07, half * 5.8, 0.045, 0.13, 'triangle', hz(upper - 12), hz(upper - 12) * 1.003, 890, 0.65);
      }
      if (slot === 4) voice(t, half * 2.3, 0.049, 0.035, 'triangle', hz(root + 19), hz(root + 19), 960, 0.48);
      if (bar % 4 === 3 && slot === 6) {
        // Nona menor do dominante: aproxima a resolução sem trocar o motivo.
        voice(t + 0.04, half * 1.6, 0.043, 0.025, 'triangle', hz(root + 13), hz(root + 13), 1260, 0.62);
      }
    }

    if (street) {
      // Kit acústico de lata e madeira, volume subordinado ao tema.
      if (slot === 0 || (slot === 5 && bar % 2 === 0)) voice(t, 0.17, 0.15, 0.009, 'sine', 102, 52);
      if (slot === 2 || slot === 6) {
        voice(t + 0.015, 0.095, 0.048, 0.006, 'noise', 1850, 850);
        voice(t + 0.016, 0.08, 0.045, 0.004, 'sine', 245, 175);
      }
      if (slot === 3 || slot === 7) voice(t + 0.025, 0.052, 0.028, 0.004, 'noise', 4200, 3500);
    }
  }
  function tick() {
    if (!bus || ctx.state !== 'running') return;
    const now = ctx.currentTime;
    if (nextTime < now) nextTime = now + 0.02; // sem rajada após atraso da aba
    while (nextTime < now + 0.23) {
      scoreStep(nextTime);
      nextTime += half;
      step = (step + 1) % 128;
    }
  }
  return function setScene(next, underThreat = false) {
    scene = next;
    tension = next === 'street' && underThreat;
    if (next === 'off' || ctx.state !== 'running') {
      if (!bus) return;
      clearInterval(timer); timer = null;
      const fading = bus; bus = null;
      fading.gain.setTargetAtTime(0, ctx.currentTime, 0.018);
      setTimeout(() => fading.disconnect(), 150);
    } else if (!bus) {
      bus = ctx.createGain(); bus.gain.value = 0.8; bus.connect(master);
      nextTime = ctx.currentTime + 0.025;
      tick();
      timer = setInterval(tick, 90);
    }
  };
}

export function createSynth() {
  let ctx = null;
  let master = null;
  let musicChannel = null, effectsChannel = null, fieldChannel = null;
  let noiseBuffer = null;
  let enabled = true;
  let musicVolume = 70, effectsVolume = 80;
  const volume = (value, current) => {
    const n = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;
    return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : current;
  };
  const last = new Map();
  let score = null, musicEnabled = true, visible = true, musicScene = 'off', threatened = false;
  let groanBus = null, hordePresent = false, groansAudible = false;
  let groanAt = Infinity, lastGroan = -Infinity, groanVariant = 0;
  let cryAt = -Infinity, cryVariant = 0, sirenAt = -Infinity;
  let biteAt = -Infinity, biteVariant = 0, deathAt = -Infinity;
  let chainSeen = 0, chainCueAt = -Infinity;
  let bossCueAt = -Infinity, convoyCueAt = -Infinity, bossResolvedAt = -Infinity;

  function syncGroans() {
    if (!groanBus) return;
    const active = enabled && visible && effectsVolume > 0 && musicScene === 'street' && hordePresent && ctx.state === 'running';
    if (active === groansAudible) return;
    groansAudible = active;
    groanBus.gain.setTargetAtTime(active ? 0.85 : 0, ctx.currentTime, 0.025);
    groanAt = active ? Math.max(ctx.currentTime + 0.32, lastGroan + 1.75) : Infinity;
  }
  function syncAudio() {
    if (!ctx) return;
    master.gain.setTargetAtTime(enabled && visible ? 0.5 : 0, ctx.currentTime, 0.012);
    // Os dois canais não interferem um no outro; a chave geral ainda silencia ambos.
    musicChannel.gain.setTargetAtTime(musicVolume / 100, ctx.currentTime, 0.018);
    effectsChannel.gain.setTargetAtTime(effectsVolume / 100, ctx.currentTime, 0.018);
    fieldChannel.gain.setTargetAtTime(enabled && visible && effectsVolume > 0 && musicScene === 'street' ? 1 : 0, ctx.currentTime, 0.018);
    score?.(enabled && visible && musicEnabled && musicVolume > 0 ? musicScene : 'off', threatened);
    syncGroans();
  }

  // O navegador só libera áudio depois de um gesto da pessoa.
  function unlock() {
    if (!ctx) {
      const Audio = window.AudioContext ?? window.webkitAudioContext;
      if (!Audio) return;
      ctx = new Audio();
      master = ctx.createGain();
      master.gain.value = 0.5;
      const limiter = ctx.createDynamicsCompressor();
      master.connect(limiter).connect(ctx.destination);
      musicChannel = ctx.createGain();
      musicChannel.gain.value = musicVolume / 100;
      musicChannel.connect(master);
      effectsChannel = ctx.createGain();
      effectsChannel.gain.value = effectsVolume / 100;
      effectsChannel.connect(master);
      // Sons do campo que não devem continuar por cima do menu/pausa.
      fieldChannel = ctx.createGain();
      fieldChannel.gain.value = musicScene === 'street' ? 1 : 0;
      fieldChannel.connect(effectsChannel);
      groanBus = ctx.createGain();
      groanBus.gain.value = 0;
      groanBus.connect(effectsChannel);
      noiseBuffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
      const data = noiseBuffer.getChannelData(0);
      let seed = 1;
      for (let i = 0; i < data.length; i++) {
        seed = (seed * 16807) % 2147483647;
        data[i] = (seed / 2147483647) * 2 - 1;
      }
      score = createScore(ctx, musicChannel, noiseBuffer);
      ctx.addEventListener('statechange', syncAudio);
    }
    // o Safari do iPhone usa 'interrupted' depois de uma ligação
    if (['suspended', 'interrupted'].includes(ctx.state) && visible && enabled) ctx.resume().catch(() => {});
    syncAudio();
  }

  function envelope(at, gain, attack, duration) {
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(gain, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + duration);
    g.connect(effectsChannel);
    return g;
  }

  function tone({ type = 'square', from, to = from, at = 0, duration = 0.1, gain = 0.15, attack = 0.005, filter = 0, vibrato = 0 }) {
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(from, t);
    osc.frequency.exponentialRampToValueAtTime(to, t + duration);
    let node = osc;
    if (vibrato) {
      const lfo = ctx.createOscillator();
      const depth = ctx.createGain();
      lfo.frequency.value = vibrato;
      depth.gain.value = from * 0.06;
      lfo.connect(depth).connect(osc.frequency);
      lfo.start(t);
      lfo.stop(t + duration);
    }
    if (filter) {
      const f = ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.value = filter;
      node = node.connect(f);
    }
    node.connect(envelope(t, gain, attack, duration));
    osc.start(t);
    osc.stop(t + duration + 0.02);
  }

  function noise({ at = 0, duration = 0.1, gain = 0.2, type = 'bandpass', from = 1000, to = from, q = 1 }) {
    const t = ctx.currentTime + at;
    const source = ctx.createBufferSource();
    source.buffer = noiseBuffer;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.Q.value = q;
    f.frequency.setValueAtTime(from, t);
    f.frequency.exponentialRampToValueAtTime(to, t + duration);
    source.connect(f).connect(envelope(t, gain, 0.004, duration));
    source.start(t, (t * 0.37) % 0.4);
    source.stop(t + duration + 0.02);
  }

  // Voz monstruosa procedural. A fonte irregular e a respiração passam por
  // três ressonâncias largas: peito, garganta e boca. A modulação rápida
  // produz rouquidão (não um apito), e cada variante muda a articulação.
  function growl(variant, short = false, terminal = false) {
    const now = ctx.currentTime;
    const [pitch, fullLength, mouth, throat, roughHz] = [
      [91, 0.74, 425, 1060, 23],
      [118, 0.54, 560, 1380, 32],
      [78, 0.86, 335, 890, 19],
      [102, 0.68, 475, 1190, 27],
      [84, 0.63, 390, 970, 25],
    ][variant % 5];
    const length = terminal ? 0.31 + (variant % 3) * 0.04 : short ? Math.min(0.34, fullLength * 0.48) : fullLength;
    const end = now + length;
    const voice = ctx.createOscillator(), grit = ctx.createOscillator();
    const breath = ctx.createBufferSource(), breathMix = ctx.createGain();
    const rough = ctx.createOscillator(), flutter = ctx.createGain(), pitchJitter = ctx.createGain();
    const tract = ctx.createGain(), amp = ctx.createGain();

    voice.type = 'sawtooth';
    grit.type = 'triangle';
    const contour = terminal
      ? [[0, 1.10], [0.13, 1.02], [0.30, 0.83], [0.53, 0.67], [1, 0.48]]
      : [[0, 0.89], [0.13, 1.19], [0.30, 0.96], [0.53, 1.04], [1, 0.70]];
    for (const [u, scale] of contour) {
      const at = now + length * u;
      if (!u) {
        voice.frequency.setValueAtTime(pitch * scale, at);
        grit.frequency.setValueAtTime(pitch * scale * 0.51, at);
      } else {
        voice.frequency.exponentialRampToValueAtTime(pitch * scale, at);
        grit.frequency.exponentialRampToValueAtTime(pitch * scale * 0.51, at);
      }
    }
    breath.buffer = noiseBuffer;
    breathMix.gain.value = 0.52;
    rough.type = 'triangle';
    rough.frequency.setValueAtTime(roughHz, now);
    rough.frequency.exponentialRampToValueAtTime(roughHz * 0.72, end);
    flutter.gain.value = 0.22;
    pitchJitter.gain.value = pitch * 0.032;
    tract.gain.value = 0.52;
    rough.connect(flutter).connect(tract.gain);
    rough.connect(pitchJitter).connect(voice.frequency);
    voice.connect(tract); grit.connect(tract);
    breath.connect(breathMix).connect(tract);

    const peak = terminal ? 0.14 : short ? 0.17 : 0.23;
    amp.gain.setValueAtTime(0.0001, now);
    const articulation = terminal
      ? [[0.08, 1], [0.23, 0.73], [0.43, 0.52], [0.60, 0.22]]
      : [[0.08, 1], [0.23, 0.66], [0.37, 0.94], [0.57, 0.48], [0.68, 0.69]];
    for (const [u, gain] of articulation) {
      amp.gain.exponentialRampToValueAtTime(peak * gain, now + length * u);
    }
    amp.gain.exponentialRampToValueAtTime(0.0001, end);
    amp.connect(short ? fieldChannel : groanBus);

    const formants = [
      ['lowpass', 395, 0.62, 0.32],
      ['bandpass', mouth, 1.75, 0.73],
      ['bandpass', throat, 2.3, 0.43],
    ].map(([type, hz, q, gain]) => {
      const filter = ctx.createBiquadFilter(), mix = ctx.createGain();
      filter.type = type; filter.Q.value = q;
      filter.frequency.setValueAtTime(hz, now);
      filter.frequency.exponentialRampToValueAtTime(hz * (terminal ? 0.94 : 1.22), now + length * 0.24);
      filter.frequency.exponentialRampToValueAtTime(hz * (terminal ? 0.55 : 0.70), end);
      mix.gain.value = gain;
      tract.connect(filter).connect(mix).connect(amp);
      return [filter, mix];
    });
    const sources = [voice, grit, breath, rough];
    voice.onended = () => {
      for (const node of [...sources, breathMix, tract, amp, flutter, pitchJitter, ...formants.flat()]) node.disconnect();
    };
    voice.start(now); grit.start(now); breath.start(now, (variant % 5) * 0.026); rough.start(now);
    for (const source of sources) source.stop(end + 0.02);
  }

  // Transformações em cadeia têm um impacto curto, com três texturas
  // alternadas. O grunhido vocal compartilha o relógio da horda: dezenas
  // de conversões não criam dezenas de vozes sobrepostas.
  function conversionImpact() {
    const now = ctx.currentTime;
    if (musicScene !== 'street') return;
    if (now >= biteAt) {
      const [crack, depth, snap] = [[1950, 112, 0.075], [1580, 145, 0.061], [2260, 92, 0.09]][biteVariant++ % 3];
      biteAt = now + 0.19;
      noise({ duration: snap, type: 'bandpass', from: crack, to: 620, q: 1.4, gain: 0.19 });
      noise({ at: 0.016, duration: 0.096, type: 'bandpass', from: 710, to: 230, q: 1.2, gain: 0.12 });
      tone({ type: 'sine', from: depth, to: 47, duration: 0.10, gain: 0.18, attack: 0.004 });
    }
    if (now - lastGroan >= 1.75) {
      growl(groanVariant++, true);
      lastGroan = now;
      groanAt = now + 2.45;
    }
    civilianCry();
  }

  function deathImpact() {
    const now = ctx.currentTime;
    if (musicScene !== 'street') return;
    if (now >= deathAt) {
      deathAt = now + 0.24;
      // Queda curta e seca, seguida de um suspiro grave. Sem grito humano.
      noise({ duration: 0.13, type: 'lowpass', from: 780, to: 130, gain: 0.13 });
      tone({ type: 'triangle', from: 98, to: 41, duration: 0.14, gain: 0.14, attack: 0.009, filter: 450 });
    }
    if (now - lastGroan >= 1.75) {
      // A morte da última criatura também pode soar: este grunhido curto
      // entra no canal de campo, não no canal que exige horda viva.
      growl(groanVariant++, true, true);
      lastGroan = now;
      groanAt = now + 2.25;
    }
  }

  // Uma única voz a cada intervalo, independente da velocidade da simulação.
  // Não cria uma voz por infectado; mesmo a horda máxima permanece controlada.
  function hordeAmbience(count) {
    const present = count > 0;
    if (present !== hordePresent) {
      hordePresent = present;
      syncGroans();
    }
    if (!groansAudible || ctx.currentTime < groanAt) return;
    growl(groanVariant++);
    lastGroan = ctx.currentTime;
    groanAt = lastGroan + Math.max(1.9, 4.15 - Math.min(count, 15) * 0.15) + (groanVariant % 3) * 0.17;
  }

  function lureSiren() {
    const now = ctx.currentTime;
    if (musicScene !== 'street' || now < sirenAt) return;
    sirenAt = now + 1.6;
    // Duas ondulações contínuas de uma sirene mecânica, em vez de bipes.
    const length = 1.44;
    const amp = ctx.createGain(), filter = ctx.createBiquadFilter();
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(0.25, now + 0.045);
    amp.gain.exponentialRampToValueAtTime(0.19, now + 1.15);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + length);
    filter.type = 'lowpass'; filter.frequency.value = 1650; filter.Q.value = 0.65;
    filter.connect(amp).connect(fieldChannel);
    const nodes = [];
    for (const [type, scale, gain] of [['triangle', 1, 0.8], ['sawtooth', 1.007, 0.25]]) {
      const osc = ctx.createOscillator(), mix = ctx.createGain();
      osc.type = type;
      for (const [time, pitch] of [[0, 440], [0.32, 815], [0.68, 440], [0.99, 765], [length, 390]]) {
        if (time === 0) osc.frequency.setValueAtTime(pitch * scale, now);
        else osc.frequency.exponentialRampToValueAtTime(pitch * scale, now + time);
      }
      mix.gain.value = gain;
      osc.connect(mix).connect(filter);
      nodes.push(osc, mix);
      osc.start(now); osc.stop(now + length + 0.02);
      if (nodes.length === 2) osc.onended = () => { for (const node of [...nodes, filter, amp]) node.disconnect(); };
    }
  }

  function civilianCry() {
    const now = ctx.currentTime;
    if (musicScene !== 'street' || now < cryAt) return;
    const variant = cryVariant++ % 3;
    const [low, high, fall, length, formant, gap] = [
      [345, 555, 330, 0.36, 1450, 3.3],
      [420, 698, 390, 0.27, 1860, 4.05],
      [282, 510, 250, 0.43, 1210, 3.65],
    ][variant];
    cryAt = now + gap; // relógio de áudio, não o relógio acelerável da partida
    // Vocalização caricatural: pitch móvel e uma ressonância de boca com ar.
    // Nenhuma amostra humana, nenhum grito por cada infectado.
    const osc = ctx.createOscillator(), breath = ctx.createBufferSource();
    const breathMix = ctx.createGain(), mouth = ctx.createBiquadFilter(), amp = ctx.createGain();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(low, now);
    osc.frequency.exponentialRampToValueAtTime(high, now + length * 0.24);
    osc.frequency.exponentialRampToValueAtTime(fall, now + length);
    mouth.type = 'bandpass'; mouth.Q.value = 2.1;
    mouth.frequency.setValueAtTime(formant, now);
    mouth.frequency.exponentialRampToValueAtTime(formant * 0.68, now + length);
    breath.buffer = noiseBuffer; breathMix.gain.value = 0.14;
    osc.connect(mouth); breath.connect(breathMix).connect(mouth);
    amp.gain.setValueAtTime(0.0001, now);
    amp.gain.exponentialRampToValueAtTime(0.10, now + 0.026);
    amp.gain.exponentialRampToValueAtTime(0.065, now + length * 0.57);
    amp.gain.exponentialRampToValueAtTime(0.0001, now + length);
    mouth.connect(amp).connect(fieldChannel);
    osc.onended = () => { for (const node of [osc, breath, breathMix, mouth, amp]) node.disconnect(); };
    osc.start(now); breath.start(now, variant * 0.07);
    osc.stop(now + length + 0.02); breath.stop(now + length + 0.02);
  }

  // Cues curtos no mesmo canal de campo da sirene. Cada voz termina
  // sozinha e o mute/slide de efeitos continua sendo a única fonte de volume.
  function cueTone(type, points, at, length, peak, cutoff) {
    const t = ctx.currentTime + at;
    const osc = ctx.createOscillator(), filter = ctx.createBiquadFilter(), amp = ctx.createGain();
    osc.type = type;
    for (const [u, frequency] of points) {
      if (u === 0) osc.frequency.setValueAtTime(frequency, t);
      else osc.frequency.exponentialRampToValueAtTime(frequency, t + length * u);
    }
    filter.type = 'lowpass'; filter.Q.value = 0.65; filter.frequency.value = cutoff;
    amp.gain.setValueAtTime(0.0001, t);
    amp.gain.exponentialRampToValueAtTime(peak, t + Math.min(0.024, length * 0.12));
    amp.gain.exponentialRampToValueAtTime(peak * 0.48, t + length * 0.62);
    amp.gain.exponentialRampToValueAtTime(0.0001, t + length);
    osc.connect(filter).connect(amp).connect(fieldChannel);
    osc.onended = () => { osc.disconnect(); filter.disconnect(); amp.disconnect(); };
    osc.start(t); osc.stop(t + length + 0.02);
  }

  function bossArrival() {
    const now = ctx.currentTime;
    if (musicScene !== 'street' || now < bossCueAt) return;
    bossCueAt = now + 3;
    // Carrilhão de três golpes: dissonância de trítono, pausa curta e queda.
    cueTone('sine', [[0, 108], [1, 41]], 0, 0.36, 0.13, 420);
    for (const [at, pitch, length] of [[0, 53, 0.38], [0.24, 59, 0.33], [0.53, 50, 0.65]]) {
      const f = hz(pitch);
      cueTone('triangle', [[0, f], [1, f * 0.993]], at, length, 0.16, 1850);
      cueTone('sine', [[0, f * 2.18], [1, f * 2.16]], at + 0.008, length * 0.62, 0.049, 2500);
    }
  }

  function containmentArrival() {
    const now = ctx.currentTime;
    if (musicScene !== 'street' || now < convoyCueAt) return;
    convoyCueAt = now + 1.65;
    // Sirene de comboio: ondulação mais grave do que o chamariz do jogador,
    // acompanhada de um motor sintético que cresce e se afasta.
    cueTone('triangle', [[0, 71], [0.32, 116], [1, 76]], 0, 0.94, 0.10, 390);
    cueTone('sawtooth', [[0, 325], [0.29, 540], [0.48, 355], [0.72, 505], [1, 290]], 0.12, 1.26, 0.17, 1250);
    cueTone('triangle', [[0, 329], [0.29, 534], [0.48, 350], [0.72, 510], [1, 294]], 0.12, 1.26, 0.085, 1430);
  }

  function bossResolved() {
    const now = ctx.currentTime;
    if (musicScene !== 'street' || now < bossResolvedAt) return;
    bossResolvedAt = now + 1.3;
    // Resolução abreviada do sinal de chegada; a conversão comum mantém seu impacto.
    cueTone('triangle', [[0, hz(53)], [1, hz(53)]], 0, 0.19, 0.09, 1500);
    cueTone('triangle', [[0, hz(50)], [1, hz(50)]], 0.16, 0.38, 0.11, 1500);
  }

  // O contador vem do FX alimentado por conversões reais da simulação.
  // Não estima mortes pelo tempo de áudio, não modifica pontos/dinheiro e
  // não repete um marco ao retomar, desmutar ou redesenhar o mesmo quadro.
  function surge(count) {
    if (!Number.isInteger(count) || count < 0 || count === chainSeen) return;
    const prev = chainSeen;
    chainSeen = count;
    if (count < prev) return;
    const mark = [3, 5, 10].findLast(n => prev < n && count >= n);
    if (!mark || !ctx || ctx.state !== 'running' || !enabled || !visible || effectsVolume === 0 || musicScene !== 'street') return;
    if (ctx.currentTime < chainCueAt) return;
    chainCueAt = ctx.currentTime + 1.5;
    // Duas/ três/ quatro teclas de madeira originais. Breve e mais grave
    // que a moeda; a trilha continua na mesma frase.
    const pitches = mark === 3 ? [50, 57] : mark === 5 ? [53, 57, 62] : [50, 57, 62, 65];
    pitches.forEach((pitch, i) => {
      const f = hz(pitch);
      cueTone('triangle', [[0, f], [1, f * 0.97]], i * 0.065, i === pitches.length - 1 ? 0.17 : 0.11, mark === 10 ? 0.118 : 0.102, 1450);
    });
  }

  const SOUNDS = {
    'boss-arrival': bossArrival,
    'boss-converted': bossResolved,
    'containment-arrival': containmentArrival,
    ui: () => tone({ from: 520, to: 390, duration: 0.06, gain: 0.08, filter: 2400 }),
    dosed: () => {
      noise({ duration: 0.16, from: 2200, to: 400, q: 3, gain: 0.3 });
      tone({ type: 'sine', from: 240, to: 80, duration: 0.24, gain: 0.3 });
    },
    converted: conversionImpact,
    recruit() {
      conversionImpact();
      if (musicScene !== 'street') return;
      cueTone('triangle', [[0, hz(45)], [1, hz(52)]], 0.04, 0.17, 0.10, 960);
      cueTone('sine', [[0, hz(57)], [1, hz(56)]], 0.19, 0.28, 0.09, 1250);
    },
    shot: () => {
      noise({ duration: 0.09, type: 'highpass', from: 900, gain: 0.45 });
      tone({ type: 'sine', from: 170, to: 50, duration: 0.14, gain: 0.35 });
    },
    died: deathImpact,
    armor: () => {
      tone({ type: 'triangle', from: 1480, to: 1120, duration: 0.07, gain: 0.12 });
      tone({ type: 'sine', from: 2210, to: 1980, at: 0.01, duration: 0.12, gain: 0.06 });
    },
    'guard-bitten': () => noise({ duration: 0.12, from: 900, to: 260, q: 1.4, gain: 0.26 }),
    'guard-converted': () => {
      noise({ duration: 0.2, type: 'lowpass', from: 1500, to: 160, gain: 0.42 });
      tone({ type: 'triangle', from: 196, to: 98, duration: 0.24, gain: 0.24 });
      tone({ type: 'triangle', from: 294, to: 392, at: 0.14, duration: 0.22, gain: 0.14 });
    },
    burst: () => {
      noise({ duration: 0.45, type: 'lowpass', from: 1800, to: 90, gain: 0.55 });
      tone({ type: 'sine', from: 90, to: 34, duration: 0.45, gain: 0.45 });
    },
    scream: () => {
      tone({ type: 'sawtooth', from: 420, to: 880, duration: 0.22, gain: 0.13, filter: 2600, vibrato: 23 });
      tone({ type: 'sawtooth', from: 880, to: 260, at: 0.2, duration: 0.3, gain: 0.12, filter: 2200, vibrato: 31 });
    },
    whistle: () => tone({ from: 2150, to: 2300, duration: 0.24, gain: 0.07, vibrato: 36 }),
    cut: () => {
      noise({ duration: 0.05, type: 'highpass', from: 1500, gain: 0.5 });
      tone({ type: 'sine', from: 130, to: 40, duration: 0.2, gain: 0.5 });
      tone({ type: 'sawtooth', from: 120, to: 26, at: 0.05, duration: 0.7, gain: 0.2, filter: 700 });
    },
    restored: () => {
      noise({ duration: 0.04, type: 'highpass', from: 2200, gain: 0.25 });
      tone({ type: 'sawtooth', from: 36, to: 120, at: 0.02, duration: 0.42, gain: 0.16, filter: 800 });
    },
    refund: () => {
      tone({ from: 440, duration: 0.09, gain: 0.09, filter: 2600 });
      tone({ from: 660, at: 0.09, duration: 0.14, gain: 0.09, filter: 2600 });
    },
    star: () => [523, 659, 784].forEach((f, i) => tone({ type: 'triangle', from: f, at: i * 0.09, duration: 0.3, gain: 0.2 })),
    denied: () => {
      tone({ from: 110, duration: 0.09, gain: 0.14, filter: 900 });
      tone({ from: 92, at: 0.1, duration: 0.13, gain: 0.14, filter: 900 });
    },
    won: () => [392, 494, 587, 784].forEach((f, i) => tone({ type: 'triangle', from: f, at: i * 0.13, duration: 0.5, gain: 0.2 })),
    lost: () => [330, 262, 208, 156].forEach((f, i) => tone({ type: 'sawtooth', from: f, to: f * 0.97, at: i * 0.18, duration: 0.45, gain: 0.11, filter: 1100 })),
    drop: () => tone({ type: 'triangle', from: 880, to: 1320, at: 0.08, duration: 0.09, gain: 0.07 }),
    collected: () => {
      tone({ from: 988, duration: 0.06, gain: 0.09, filter: 3400 });
      tone({ from: 1319, at: 0.06, duration: 0.16, gain: 0.09, filter: 3400 });
    },
    evolved: () => [262, 392, 523].forEach((f, i) => tone({ type: 'sawtooth', from: f, to: f * 1.5, at: i * 0.07, duration: 0.2, gain: 0.09, filter: 1800 })),
    cured: () => [784, 1047].forEach((f, i) => tone({ type: 'sine', from: f, at: i * 0.1, duration: 0.3, gain: 0.14 })),
    alert: () => [0, 0.32].forEach((at) => {
      tone({ type: 'sawtooth', from: 440, to: 620, at, duration: 0.16, gain: 0.1, filter: 1500 });
      tone({ type: 'sawtooth', from: 620, to: 440, at: at + 0.16, duration: 0.16, gain: 0.1, filter: 1500 });
    }),
    // habilidades
    isca: lureSiren,
    rastro: () => {
      noise({ duration: 0.16, from: 740, to: 260, gain: 0.12 });
      tone({ type: 'sine', from: 140, to: 68, duration: 0.18, gain: 0.13 });
    },
    trailHit: () => {
      tone({ type: 'triangle', from: 210, to: 330, duration: 0.09, gain: 0.11 });
      noise({ duration: 0.13, from: 380, to: 90, gain: 0.15 });
    },
    estouro: () => {
      noise({ duration: 0.3, type: 'bandpass', from: 2600, to: 300, q: 2, gain: 0.4 });
      tone({ type: 'sine', from: 320, to: 60, duration: 0.3, gain: 0.3 });
    },
    pane: () => {
      noise({ duration: 0.12, type: 'highpass', from: 1000, gain: 0.55 });
      tone({ type: 'sawtooth', from: 220, to: 24, duration: 1.1, gain: 0.28, filter: 900 });
      tone({ type: 'sine', from: 90, to: 30, duration: 0.6, gain: 0.45 });
    },
    post: () => {
      noise({ duration: 0.06, type: 'highpass', from: 1200, gain: 0.3 });
      tone({ type: 'sine', from: 150, to: 46, duration: 0.22, gain: 0.32 });
    },
  };

  return {
    unlock, hordeAmbience, surge,
    set enabled(value) { enabled = value; syncAudio(); },
    set musicEnabled(value) { musicEnabled = value; syncAudio(); },
    set musicVolume(value) { musicVolume = volume(value, musicVolume); syncAudio(); },
    get musicVolume() { return musicVolume; },
    set effectsVolume(value) { effectsVolume = volume(value, effectsVolume); syncAudio(); },
    get effectsVolume() { return effectsVolume; },
    set threat(value) {
      const next = Boolean(value);
      if (next === threatened) return;
      threatened = next;
      syncAudio();
    },
    set musicScene(value) {
      musicScene = value;
      if (value !== 'street') { hordePresent = false; threatened = false; }
      syncAudio();
    },
    set visible(value) { visible = value; syncAudio(); },
    get enabled() { return enabled; },
    play(name) {
      if (!enabled || !visible || effectsVolume === 0 || !ctx || ctx.state !== 'running' || !SOUNDS[name]) return;
      const now = ctx.currentTime;
      if (now - (last.get(name) ?? -1) < 0.08) return; // muitos eventos no mesmo instante viram um
      last.set(name, now);
      SOUNDS[name]();
    },
  };
}

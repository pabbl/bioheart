#!/usr/bin/env node
// Teste de fumaça: sobe o servidor local, abre um Chrome headless próprio (perfil temporário) e joga
// pela interface real, por CDP. Salva as telas em docs/shots/ e falha em erro de console,
// pedido de rede para fora ou passo que não acontece. Os roteiros fixam a seed com ?seed=N.
import { spawn } from 'node:child_process';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import { loadavg, cpus, tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { start } from './servir.mjs';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const SHOTS = path.join(ROOT, 'docs', 'shots');
const CHROME = process.env.CHROME ?? ['/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium'].find(existsSync);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// os roteiros de jogo rodam em português; o de idioma cobre o inglês
const QUERY = `?debug&lang=pt&seed=${process.env.SEED ?? 1907}`;
const NO_LANG = `?debug&seed=${process.env.SEED ?? 1907}`;
const SAVE_KEY = 'breu.save';

const failures = [];
const problems = []; // console, exceções e rede
let passed = 0;
let context = '';

function check(ok, what, detail = '') {
  if (ok) passed++;
  else {
    failures.push(`[${context}] ${what}${detail ? ` (${detail})` : ''}`);
    console.log(`  FALHOU ${what} ${detail}`);
  }
  return ok;
}

// --- CDP ---

async function launch() {
  const profile = await mkdtemp(path.join(tmpdir(), 'bio-smoke-'));
  const chrome = spawn(CHROME, [
    '--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--disable-extensions', '--disable-background-networking',
    '--disable-component-update', '--disable-sync', '--mute-audio', '--hide-scrollbars', 'about:blank',
  ], { stdio: ['ignore', 'ignore', 'pipe'] });
  let stderr = '';
  chrome.stderr.on('data', (data) => { stderr = (stderr + data).slice(-2000); });
  const portFile = path.join(profile, 'DevToolsActivePort');
  let lines;
  for (let i = 0; i < 200; i++) {
    try {
      lines = (await readFile(portFile, 'utf8')).trim().split('\n');
      if (lines.length >= 2) break;
    } catch { /* ainda subindo */ }
    await sleep(50);
  }
  if (!lines) {
    chrome.kill('SIGTERM');
    await rm(profile, { recursive: true, force: true });
    throw new Error(`o Chrome não abriu a porta de depuração (um TMPDIR longo demais causa isso):\n${stderr}`);
  }
  const socket = new WebSocket(`ws://127.0.0.1:${lines[0]}${lines[1]}`);
  await new Promise((resolve, reject) => {
    socket.onopen = resolve;
    socket.onerror = () => reject(new Error('não conectou ao Chrome'));
  });

  const pending = new Map();
  const listeners = [];
  let nextId = 1;
  socket.onmessage = ({ data }) => {
    const message = JSON.parse(data);
    if (message.id) {
      const waiting = pending.get(message.id);
      pending.delete(message.id);
      if (message.error) waiting.reject(new Error(`${waiting.method}: ${message.error.message}`));
      else waiting.resolve(message.result);
    } else listeners.forEach((l) => l(message));
  };
  const send = (method, params = {}, sessionId = undefined) => new Promise((resolve, reject) => {
    const id = nextId++;
    pending.set(id, { resolve, reject, method });
    socket.send(JSON.stringify({ id, method, params, sessionId }));
  });
  return {
    send,
    on: (fn) => listeners.push(fn),
    async close() {
      const gone = new Promise((r) => chrome.once('exit', r));
      chrome.kill('SIGTERM'); // só o processo que este script abriu
      await Promise.race([gone, sleep(4000)]);
      socket.close();
      for (let i = 0; i < 10; i++) {
        try {
          await rm(profile, { recursive: true, force: true });
          break;
        } catch {
          await sleep(200);
        }
      }
    },
  };
}

async function openPage(browser, origin) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (method, params) => browser.send(method, params, sessionId);
  browser.on(({ method, params, sessionId: from }) => {
    if (from !== sessionId) return;
    if (method === 'Runtime.exceptionThrown') {
      problems.push(`[${context}] exceção: ${params.exceptionDetails.exception?.description ?? params.exceptionDetails.text}`);
    } else if (method === 'Runtime.consoleAPICalled' && ['error', 'warning', 'assert'].includes(params.type)) {
      problems.push(`[${context}] console.${params.type}: ${params.args.map((a) => a.value ?? a.description).join(' ')}`);
    } else if (method === 'Log.entryAdded' && ['error', 'warning'].includes(params.entry.level)) {
      problems.push(`[${context}] log: ${params.entry.text} ${params.entry.url ?? ''}`);
    } else if (method === 'Network.requestWillBeSent') {
      const { url } = params.request;
      if (!url.startsWith(origin) && !url.startsWith('data:')) problems.push(`[${context}] pedido para fora: ${url}`);
    }
  });
  for (const domain of ['Page', 'Runtime', 'Log', 'Network']) await send(`${domain}.enable`);
  await send('Network.setCacheDisabled', { cacheDisabled: true });

  const page = {
    send,
    async eval(expression) {
      const { result, exceptionDetails } = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true });
      if (exceptionDetails) throw new Error(`avaliação falhou: ${exceptionDetails.exception?.description ?? exceptionDetails.text}`);
      return result.value;
    },
    async until(expression, what, timeout = 8000) {
      const end = Date.now() + timeout;
      for (;;) {
        if (await page.eval(expression)) return check(true, what);
        if (Date.now() > end) return check(false, what, 'tempo esgotado');
        await sleep(60);
      }
    },
    async viewport(width, height, { dpr = 1, touch = false } = {}) {
      await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: dpr, mobile: touch });
      await send('Emulation.setTouchEmulationEnabled', { enabled: touch, maxTouchPoints: touch ? 5 : 1 });
    },
    async load(url) {
      await send('Page.navigate', { url });
      await page.until("document.readyState === 'complete' && !!window.__bio && !document.getElementById('arranque')", 'a página carrega');
      await sleep(250);
    },
    async reload() {
      await send('Page.reload', { ignoreCache: true });
      await sleep(200);
      await page.until("document.readyState === 'complete' && !!window.__bio && !document.getElementById('arranque')", 'a página recarrega');
      await sleep(250);
    },
    /** Espera a cidade desenhar um estado novo. */
    async settle(ms = 120) {
      await sleep(ms);
    },
    async shot(name) {
      const { data } = await send('Page.captureScreenshot', { format: 'png' });
      await writeFile(path.join(SHOTS, `${name}.png`), Buffer.from(data, 'base64'));
    },
    async move(x, y) {
      await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x, y });
    },
    async click(x, y) {
      await page.move(x, y);
      await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
      await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
    },
    async tap(x, y) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x, y }] });
      await sleep(40);
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async drag(x0, y0, x1, y1) {
      await send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: x0, y: y0 }] });
      for (let i = 1; i <= 10; i++) {
        await send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: x0 + ((x1 - x0) * i) / 10, y: y0 + ((y1 - y0) * i) / 10 }] });
        await sleep(16);
      }
      await send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
    },
    async key(code, { key = code, vk, text, shift = false } = {}) {
      const base = { code, key, windowsVirtualKeyCode: vk, nativeVirtualKeyCode: vk, modifiers: shift ? 8 : 0 };
      await send('Input.dispatchKeyEvent', { ...base, type: text ? 'keyDown' : 'rawKeyDown', text, unmodifiedText: text });
      await send('Input.dispatchKeyEvent', { ...base, type: 'keyUp' });
    },
    /** Centro de um botão visível; falha se outra coisa está por cima dele. */
    async locate(selector) {
      const found = await page.eval(`(() => {
        const el = [...document.querySelectorAll(${JSON.stringify(selector)})].find((e) => e.getClientRects().length);
        if (!el) return null;
        el.scrollIntoView({ block: 'nearest' });
        const r = el.getBoundingClientRect();
        const x = r.left + r.width / 2, y = r.top + r.height / 2;
        const top = document.elementFromPoint(x, y);
        return { x, y, w: r.width, h: r.height, free: !!top && el.contains(top) };
      })()`);
      if (check(found && found.free, `${selector} está visível e clicável`)) return found;
      throw new Error(`não dá para acionar ${selector}`);
    },
    async press(selector, touch = false) {
      const { x, y } = await page.locate(selector);
      await (touch ? page.tap(x, y) : page.click(x, y));
    },
  };
  return page;
}

const KEYS = {
  enter: ['Enter', { key: 'Enter', vk: 13, text: '\r' }],
  tab: ['Tab', { key: 'Tab', vk: 9 }],
  esc: ['Escape', { key: 'Escape', vk: 27 }],
  p: ['KeyP', { key: 'p', vk: 80, text: 'p' }],
  r: ['KeyR', { key: 'r', vk: 82, text: 'r' }],
  f: ['KeyF', { key: 'f', vk: 70, text: 'f' }],
  e: ['KeyE', { key: 'e', vk: 69, text: 'e' }],
  left: ['ArrowLeft', { key: 'ArrowLeft', vk: 37 }],
  down: ['ArrowDown', { key: 'ArrowDown', vk: 40 }],
};
const press = (page, name) => page.key(...KEYS[name]);
const digit = (page, n) => page.key(`Digit${n}`, { key: String(n), vk: 48 + n, text: String(n) });

// --- leitura do jogo ---

const mode = (page) => page.eval('__bio.mode');
const waitMode = (page, name) => page.until(`__bio.mode === '${name}'`, `chega em "${name}"`);
const read = (page) => page.eval(`(() => { const g = __bio.game; return g && {
  tick: g.tick, doses: g.doses, cuts: g.cuts, converted: g.converted, status: g.status, dark: g.dark.slice(),
  money: g.money, alert: g.alert, drops: g.drops.length, lure: !!g.lure, cooldown: { ...g.cooldown },
  zombies: g.actors.filter((a) => a.role === 'zombie').length, active: g.actors.filter(a => a.role === 'zombie' || a.mode === 'incubating').length }; })()`);

/** Onde está na tela a nota mais nova (se está visível e livre de botões). */
const visibleDrop = (page) => page.eval(`(() => {
  const g = __bio.game;
  const canvas = document.getElementById('tela');
  for (const d of [...g.drops].reverse()) {
    const p = __bio.client(d.x, d.y - 3);
    if (document.elementFromPoint(p.x, p.y) === canvas) return { id: d.id, value: d.value, x: p.x, y: p.y };
  }
  return null;
})()`);

/** Quem está na tela, longe de notas, para passar o cursor ou tocar. */
const visibleActor = (page, filter) => page.eval(`(() => {
  const g = __bio.game;
  const canvas = document.getElementById('tela');
  for (const a of g.actors.filter(${filter})) {
    const p = __bio.client(a.x, a.y - 6);
    if (document.elementFromPoint(p.x, p.y) !== canvas) continue;
    if (g.drops.some((d) => Math.hypot(d.x - a.x, d.y - 3 - (a.y - 6)) < 16)) continue;
    if (g.actors.some((o) => o !== a && o.name && Math.hypot(o.x - a.x, o.y - a.y) < 4)) continue;
    return { id: a.id, name: a.name, x: p.x, y: p.y };
  }
  return null;
})()`);

/** Melhor civil para a dose, visível na tela: o com mais gente em volta. */
const bestCivil = (page) => page.eval(`(() => {
  const g = __bio.game;
  const civils = g.actors.filter((a) => a.role === 'civil' && a.mode !== 'incubating');
  const canvas = document.getElementById('tela').getBoundingClientRect();
  const boxes = g.level.sectors.map((s) => s.breaker);
  let best = null;
  for (const c of civils) {
    const p = __bio.client(c.x, c.y - 6);
    if (p.x < canvas.left + 12 || p.x > canvas.right - 12 || p.y < canvas.top + 12 || p.y > canvas.bottom - 60) continue;
    if (boxes.some((b) => Math.abs(b.x - c.x) < 12 && Math.abs(b.y - c.y) < 18)) continue;
    if (g.drops.some((d) => Math.hypot(d.x - c.x, d.y - c.y) < 18)) continue;
    // um enfermeiro por perto cura quem acabou de receber a dose
    if (g.actors.some((n) => n.type === 'enfermeiro' && Math.hypot(n.x - c.x, n.y - c.y) < 40)) continue;
    const near = civils.filter((o) => Math.hypot(o.x - c.x, o.y - c.y) < 36).length;
    if (!best || near > best.near) best = { id: c.id, near, x: p.x, y: p.y, sector: __bio.sectorAt(c.x, c.y) };
  }
  return best;
})()`);

/** Ponto de chão do quarteirão, longe de civis e do quadro, para cortar clicando na rua. */
const groundOf = (page, sector) => page.eval(`(() => {
  const g = __bio.game, s = g.level.sectors[${sector}];
  const canvas = document.getElementById('tela').getBoundingClientRect();
  for (let y = s.y + 14; y < s.y + s.h - 6; y += 5) {
    for (let x = s.x + 8; x < s.x + s.w - 6; x += 7) {
      const p = __bio.client(x, y);
      if (p.x < canvas.left + 8 || p.x > canvas.right - 8 || p.y < canvas.top + 8 || p.y > canvas.bottom - 56) continue;
      if (Math.abs(x - s.breaker.x) < 14 && Math.abs(y - s.breaker.y) < 20) continue;
      if (g.drops.some((d) => Math.hypot(d.x - x, d.y - 3 - y) < 24)) continue;
      if (g.level.obstacles.some((o) => x > o.x - 4 && x < o.x + o.w + 4 && y > o.y - 4 && y < o.y + o.h + 4)) continue;
      if (g.actors.every((a) => Math.hypot(a.x - x, a.y - 6 - y) > 30)) return p;
    }
  }
  return null;
})()`);

/** Quarteirão aceso com mais infectados e presas, como um jogador escolheria. */
const bestSector = (page) => page.eval(`(() => {
  const g = __bio.game;
  const score = g.level.sectors.map(() => [0, 0]);
  for (const a of g.actors) {
    const s = __bio.sectorAt(a.x, a.y);
    if (s < 0) continue;
    if (a.role === 'zombie' || a.mode === 'incubating') score[s][0]++;
    else if (a.role === 'civil') score[s][1]++;
  }
  let best = -1, top = 3;
  score.forEach(([sick, prey], i) => {
    const v = g.dark[i] ? 0 : Math.min(sick, 4) * Math.min(prey, 8);
    if (v > top) { top = v; best = i; }
  });
  return best;
})()`);

/** Joga até o resultado usando doses nas aglomerações quando a cadeia termina. */
async function playOut(page, { touch = false, onBusy } = {}) {
  const end = Date.now() + 150_000;
  let busyShot = false;
  while (Date.now() < end) {
    if (await mode(page) === 'resultado') return true;
    const g = await read(page);
    if (!g) return false;
    if (g.status === 'playing') {
      if (g.doses > 0 && g.active === 0) {
        const civil = await bestCivil(page);
        if (civil) await (touch ? page.tap(civil.x, civil.y) : page.click(civil.x, civil.y));
      }
      if (!busyShot && onBusy && g.converted >= 7 && g.zombies >= 3) {
        busyShot = true;
        await onBusy();
      }
    }
    await sleep(140);
  }
  return false;
}

/**
 * Meta batida sem ninguém infectado e com dose sobrando. O estado é montado pelo gancho ?debug
 * (jogando de verdade ele depende da sorte); o botão, o comando e o resultado são os reais.
 */
async function finishEarly(page, how, shot) {
  await page.until("__bio.mode === 'jogando' && !__bio.game.actors.some((a) => a.role === 'zombie' || a.mode === 'incubating')", `partida limpa para encerrar (${how})`);
  check(await page.eval("document.getElementById('encerrar').hidden"), 'sem a meta, "Encerrar partida" fica escondido');
  await page.eval('__bio.game.stars = 1; __bio.game.converted = __bio.game.level.stars[0]');
  await page.until("!document.getElementById('encerrar').hidden", 'com a meta batida aparece "Encerrar partida"');
  await page.until("!document.getElementById('dica').hidden && /dose/.test(document.getElementById('dica').textContent)", 'o aviso diz que ainda dá para usar a dose');
  await sleep(250);
  if (shot) await page.shot(shot);
  await layoutOk(page);
  const covered = await page.eval(`(() => {
    const a = document.getElementById('encerrar').getBoundingClientRect();
    return [...document.querySelectorAll('#painel button, #painel .grupo, #dica')]
      .filter((el) => el.getClientRects().length)
      .filter((el) => { const b = el.getBoundingClientRect(); return a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom; })
      .map((el) => el.id || el.className);
  })()`);
  check(covered.length === 0, '"Encerrar partida" não se sobrepõe ao painel nem ao aviso', covered.join(', '));
  if (how === 'tecla') await press(page, 'e');
  else await page.press('#encerrar', how === 'toque');
  await page.until("__bio.mode === 'resultado' && __bio.game.status === 'won'", `encerrar por ${how} leva ao resultado`);
  await page.until("!document.getElementById('queda').classList.contains('ativo')", 'a queda de energia da troca de tela termina');
}

const percentile = (list, p) => {
  const s = [...list].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.floor(p * s.length))];
};

/** Mede quadros com a partida rodando em velocidade normal. */
async function measureFrames(page, label, runs = 5) {
  const results = [];
  for (let i = 0; i < runs; i++) {
    await page.eval('__bio.stats.work.length = 0; __bio.stats.gap.length = 0; __bio.stats.ticks = 0');
    await sleep(2000);
    const s = await page.eval('({ work: __bio.stats.work.slice(), gap: __bio.stats.gap.slice(), ticks: __bio.stats.ticks, mode: __bio.mode, actors: __bio.game?.actors.length ?? 0 })');
    results.push({
      frames: s.gap.length, ticks: s.ticks, actors: s.actors, mode: s.mode,
      work50: percentile(s.work, 0.5), work95: percentile(s.work, 0.95), workMax: Math.max(...s.work),
      gap50: percentile(s.gap, 0.5), gap95: percentile(s.gap, 0.95), slow: s.gap.filter((g) => g > 20).length,
    });
  }
  const mid = (k) => percentile(results.map((r) => r[k]), 0.5);
  const span = (k) => `${Math.min(...results.map((r) => r[k])).toFixed(2)} a ${Math.max(...results.map((r) => r[k])).toFixed(2)}`;
  console.log(`\nQuadros, ${label} (${runs} janelas de 2 s, mediana das janelas):`);
  console.log(`  modo ${results[0].mode}, ${mid('actors')} atores, ${mid('frames')} quadros e ${mid('ticks')} ticks por janela`);
  console.log(`  trabalho na CPU por quadro: p50 ${mid('work50').toFixed(2)} ms (${span('work50')}), p95 ${mid('work95').toFixed(2)} ms, pior ${Math.max(...results.map((r) => r.workMax)).toFixed(2)} ms`);
  console.log(`  intervalo entre quadros: p50 ${mid('gap50').toFixed(2)} ms, p95 ${mid('gap95').toFixed(2)} ms (${span('gap95')}), quadros acima de 20 ms: ${results.reduce((n, r) => n + r.slow, 0)} de ${results.reduce((n, r) => n + r.frames, 0)}`);
  check(mid('ticks') >= 100 && mid('ticks') <= 140, `${label}: a simulação anda a 60 Hz`, `${mid('ticks')} ticks em 2 s`);
  check(mid('work95') < 16.6, `${label}: trabalho p95 cabe em um quadro de 60 Hz`, `${mid('work95').toFixed(2)} ms`);
}

const layoutOk = async (page) => {
  const report = await page.eval(`(() => {
    const out = [];
    if (document.documentElement.scrollWidth > innerWidth) out.push('rolagem horizontal');
    for (const el of document.querySelectorAll('.poder .nome, .poder .preco, .evo-nome, .evo-preco, #saldo, .cabeca .rotulo, #encerrar')) {
      if (el.getClientRects().length && getComputedStyle(el).visibility !== 'hidden' && el.scrollWidth > el.clientWidth + 1 && getComputedStyle(el).display !== 'inline') out.push('cortado: ' + el.textContent.trim().slice(0, 24));
    }
    const news = document.querySelector('#manchete p');
    if (news.getClientRects().length && getComputedStyle(news).visibility !== 'hidden' && news.scrollHeight > news.clientHeight + 2) out.push('manchete cortada: ' + news.textContent);
    for (const el of document.querySelectorAll('button, h1, h2, h3, p, #painel, figure, li, dd, canvas')) {
      if (!el.getClientRects().length || el.closest('[hidden]') || getComputedStyle(el).visibility==='hidden') continue;
      const r = el.getBoundingClientRect();
      if (r.width && (r.left < -0.5 || r.right > innerWidth + 0.5)) out.push((el.id || el.textContent.trim().slice(0, 24) || el.tagName) + ' sai pela lateral');
    }
    const hud = document.getElementById('painel');
    if (!hud.hidden && getComputedStyle(hud).visibility !== 'hidden') {
      const r = hud.getBoundingClientRect();
      if (r.bottom > innerHeight + 0.5 || r.top < -0.5) out.push('painel cortado');
      for (const el of hud.querySelectorAll('.grupo')) {
        const g = el.getBoundingClientRect();
        if (el.scrollWidth > el.clientWidth + 1 || g.right > r.right + 0.5 || g.bottom > r.bottom + 0.5) out.push(el.id || 'botões do painel apertados');
      }
    }
    return out;
  })()`);
  check(report.length === 0, 'nada cortado nem vazando', report.join('; '));
};

/** Direção de arte: o título ocupa de 35% a 60% da largura. */
const titleSize = async (page) => {
  // o letreiro é um canvas por letra: mede da primeira à última
  const share = await page.eval("(() => { const r = [...document.querySelectorAll('#letreiro canvas')].map((c) => c.getBoundingClientRect()); return (Math.max(...r.map((b) => b.right)) - Math.min(...r.map((b) => b.left))) / innerWidth; })()");
  check(share >= 0.35 && share <= 0.6, 'o título ocupa de 35% a 60% da largura', `${(share * 100).toFixed(1)}%`);
};

const touchTargets = async (page) => {
  const small = await page.eval(`[...document.querySelectorAll('button')].filter((b) => b.getClientRects().length && !b.closest('[inert]'))
    .map((b) => ({ t: b.id || b.textContent.trim(), h: b.getBoundingClientRect().height, w: b.getBoundingClientRect().width }))
    .filter((b) => b.h < 39.5 || b.w < 39.5).map((b) => b.t + ' ' + Math.round(b.w) + 'x' + Math.round(b.h))`);
  check(small.length === 0, 'alvos de toque com pelo menos 40 px', small.join('; '));
};

// --- roteiro ---

async function desktop(browser, url) {
  context = 'desktop 1366x768';
  console.log(`\n== ${context}`);
  const page = await openPage(browser, url);
  await page.viewport(1366, 768);
  await page.load(`${url}${QUERY}`);
  check(await page.eval("document.fonts.check('24px BioPixel') && [...document.fonts].some((f) => f.family.includes('BioPixel') && f.status === 'loaded')"), 'a fonte de pixel carrega');
  await waitMode(page, 'menu');
  await sleep(3200);
  await page.shot('01-menu-desktop');
  await layoutOk(page);
  await titleSize(page);

  await press(page, 'tab');
  check(await page.eval("document.activeElement.matches('button') && getComputedStyle(document.activeElement).outlineStyle !== 'none'"), 'foco visível no menu');
  await page.shot('02-menu-foco-teclado');

  await page.press('#menu [data-acao="como"]');
  await waitMode(page, 'como');
  await sleep(700);
  await page.shot('03-como-jogar');
  await layoutOk(page);
  await page.eval("document.getElementById('como').scrollTop = 1e6");
  await sleep(150);
  await page.shot('04-como-jogar-fim');
  await press(page, 'esc');
  await waitMode(page, 'menu');

  await page.press('#menu [data-acao="melhorias"]');
  await waitMode(page, 'melhorias');
  await sleep(700);
  await page.shot('05-melhorias-sem-dinheiro');
  await page.press('#melhorias [data-acao="voltar"]');
  await waitMode(page, 'menu');

  await page.press('#menu [data-acao="jogar"]');
  await waitMode(page, 'jogando');
  await sleep(900);
  await page.shot('06-fase-inicio');
  await layoutOk(page);

  // alvo sob o cursor e dose com o mouse
  const before = await read(page);
  const civil = await bestCivil(page);
  check(!!civil, 'há um civil visível para clicar');
  await page.move(civil.x, civil.y);
  await sleep(200);
  await page.shot('07-alvo-civil');
  await page.click(civil.x, civil.y);
  await page.until(`__bio.game.doses === ${before.doses - 1}`, 'o clique no civil gasta uma dose');
  await sleep(350);
  await page.shot('08-contagio');

  // Clicar chão livre já não pode desligar postes ou consumir dose.
  const { sector } = civil;
  const ground = await groundOf(page, sector);
  check(!!ground, 'há chão livre no quarteirão para clicar');
  const noCutBefore = await read(page);
  await page.click(ground.x, ground.y);
  await sleep(150);
  const noCutAfter = await read(page);
  check(noCutAfter.doses === noCutBefore.doses && noCutAfter.cuts === noCutBefore.cuts
    && noCutAfter.dark.every(v => v === 0), 'clicar no chão não corta luz nem gasta dose');
  check(await page.eval("document.getElementById('grupo-cortes')?.getClientRects().length === 0 || !document.getElementById('grupo-cortes')"), 'HUD não oferece cortes nos mapas jogáveis');
  check(await page.eval(`(async () => {
    const { createGame, step } = await import('/src/sim/index.js');
    const test = createGame(__bio.game.level, { fuse: 2, longdark: 2 }, 1907);
    if (!test.level.noBlackout || test.cuts !== 0) return false;
    test.cuts = 3; // contraprova isolada: o motor nega corte até se tentarem injetar saldo
    const e = step(test, [{ type: 'cut', sector: 0 }]);
    return test.cuts === 3 && test.dark.every(v => v === 0)
      && !e.some(ev => ev.type === 'cut') && e.some(ev => ev.type === 'denied');
  })()`), 'simulador nega corte mesmo com saldo antigo de cortes');

  // teclado: Tab escolhe alvo, setas movem, Enter aplica; números não cortam
  await page.eval("document.getElementById('tela').focus()");
  await press(page, 'tab');
  await sleep(200);
  check(await page.eval('__bio.mode') === 'jogando' && await page.eval("document.activeElement.id === 'tela'"), 'Tab troca de alvo sem sair do bairro');
  await press(page, 'left');
  await press(page, 'tab');
  await sleep(200);
  await page.shot('12-cursor-teclado');
  // as notas vêm antes na ordem do Tab: avança até uma pessoa
  for (let i = 0; i < 6 && await page.eval("__bio.target?.kind !== 'civil'"); i++) await press(page, 'tab');
  await page.key('Tab', { key: 'Tab', vk: 9, shift: true });
  check(await page.eval("document.activeElement.id === 'b-pausa'"), 'Shift+Tab sai do bairro para o painel');
  await page.eval("document.getElementById('tela').focus()");
  const dosesNow = (await read(page)).doses;
  await press(page, 'enter');
  await page.until(`__bio.game.doses === ${dosesNow - 1}`, 'Enter aplica a dose no alvo do teclado');
  const state = await read(page);
  await digit(page, (sector + 1) % state.dark.length + 1);
  await sleep(150);
  const afterDigit = await read(page);
  check(afterDigit.cuts === state.cuts && afterDigit.doses === state.doses
    && afterDigit.dark.every(v => v === 0), 'a tecla do número não desliga postes nem gasta dose');

  // pausa por tecla e por perda de foco
  await press(page, 'p');
  await waitMode(page, 'pausa');
  const frozen = (await read(page)).tick;
  await sleep(500);
  check((await read(page)).tick === frozen, 'pausado, o tempo não anda');
  await page.shot('13-pausa');
  await press(page, 'esc');
  await waitMode(page, 'jogando');
  await page.until(`__bio.game.tick > ${frozen + 10}`, 'Esc continua a partida');
  await page.eval("window.dispatchEvent(new Event('blur'))");
  await waitMode(page, 'pausa');
  await page.press('#pausa [data-acao="continuar"]');
  await waitMode(page, 'jogando');

  await press(page, 'f');
  check(await page.eval('__bio.speed === 2'), 'F dobra a velocidade');
  await press(page, 'f');
  check(await page.eval('__bio.speed === 1'), 'F volta à velocidade normal');

  // R reinicia
  await press(page, 'r');
  await page.until(`__bio.mode === 'jogando' && __bio.game.converted === 0 && __bio.game.doses === ${before.doses} && __bio.game.tick < 120`, 'R reinicia a fase e devolve as doses iniciais');
  await sleep(700);

  await finishEarly(page, 'mouse', '18-encerrar');
  await page.press('#b-denovo');
  const beforeR = await page.eval('__bio.save.money');
  await finishEarly(page, 'tecla');
  check(await page.eval(`__bio.save.money > ${beforeR}`), 'vitória encerrada paga dinheiro para o caixa');
  await page.press('#b-denovo');
  await page.until("__bio.mode === 'jogando' && __bio.game.converted === 0", 'fase nova depois de encerrar');
  await sleep(700);

  // partida até o resultado
  const moneyBefore = await page.eval('__bio.save.money');
  const first = await bestCivil(page);
  await page.click(first.x, first.y);
  await page.eval('__bio.warp(3)');
  const finished = await playOut(page, {
    onBusy: async () => {
      await page.eval('__bio.warp(1)');
      await sleep(150);
      await page.shot('14-cadeia-em-andamento');
      await measureFrames(page, '1366x768, cadeia em andamento');
      await page.eval('__bio.warp(3)');
    },
  });
  check(finished, 'a partida chega ao resultado');
  await sleep(2600);
  await page.shot('15-resultado');
  await layoutOk(page);
  const result = await page.eval('({ stars: __bio.game.stars, converted: __bio.game.converted, status: __bio.game.status, save: __bio.save, gained: __bio.gained, stored: Object.values({ ...localStorage }).join() })');
  console.log(`  resultado: ${result.status}, ${result.converted} convertidos, ${result.stars} estrela(s), caixa R$ ${result.save.money}`);
  check(result.stored.includes('"money"'), 'o progresso foi para o localStorage');
  check(result.save.money === moneyBefore + result.gained, 'a recompensa entra uma vez só', `${moneyBefore} + ${result.gained} != ${result.save.money}`);

  // jogar de novo pelo botão
  await page.press('#b-denovo');
  await page.until("__bio.mode === 'jogando' && __bio.game.converted === 0 && __bio.game.tick < 120", 'o botão do resultado reinicia a fase');

  // recarga mantém o progresso
  await page.reload();
  await waitMode(page, 'menu');
  const after = await page.eval('({ save: __bio.save, text: document.getElementById("recorde").textContent })');
  check(after.save.money === result.save.money, 'o caixa continua depois de recarregar', `${after.save.money} != ${result.save.money}`);
  check(await page.eval(`(async()=>{
    const {LEVELS}=await import('/src/levels/index.js');
    const expected=LEVELS.find(l=>!(__bio.save.best[l.id]?.stars>0))??LEVELS[0];
    return __bio.level.id===expected.id && document.querySelectorAll('#mapas button').length===0;
  })()`),'recarregar retoma a campanha pelo primeiro mapa pendente');
  check(!/estrelas|convertidos?/.test(after.text), 'o menu não expõe recordes brutos', after.text);
  await sleep(1500);
  await page.shot('16-menu-com-recorde');

  // melhorias: com dinheiro de sobra para conferir a compra e a persistência
  await page.eval(`(() => { const d = JSON.parse(localStorage.getItem('${SAVE_KEY}')); d.money = 500; localStorage.setItem('${SAVE_KEY}', JSON.stringify(d)); })()`);
  await page.reload();
  await page.press('#menu [data-acao="melhorias"]');
  await waitMode(page, 'melhorias');
  await sleep(700);
  const choice = await page.eval(`(async () => {
    const { UPGRADES } = await import('/src/persist/save.js');
    const button=document.querySelector('#lista-melhorias [data-acao="comprar"]:not(:disabled)');
    const id=button.dataset.id, at=__bio.save.upgrades[id];
    return { id, at, price: UPGRADES.find(u=>u.id===id).cost[at] };
  })()`);
  await page.press('#lista-melhorias [data-acao="comprar"]:not(:disabled)');
  await page.until(`__bio.save.upgrades[${JSON.stringify(choice.id)}] === ${choice.at+1} && __bio.save.money === ${500-choice.price}`, 'comprar melhoria incrementa nível e cobra preço exato');
  await page.shot('17-melhorias-compra');
  const bought = await page.eval('JSON.stringify(__bio.save.upgrades)');
  await page.reload();
  check(await page.eval('JSON.stringify(__bio.save.upgrades)') === bought, 'a melhoria continua depois de recarregar');

  // som e movimento guardados na nova tela de configuração
  await page.press('#menu [data-acao="configuracoes"]');await waitMode(page,'configuracoes');
  await page.press('#configuracoes [data-acao="som"]');
  await page.press('#configuracoes [data-acao="movimento"]');
  await page.until("!__bio.save.settings.sound&&!__bio.save.settings.motion&&!JSON.parse(localStorage.getItem('breu.save')).settings.sound&&!JSON.parse(localStorage.getItem('breu.save')).settings.motion",'configuração aguarda escrita confirmada');
  await page.reload();
  check(await page.eval('__bio.save.settings.sound === false && __bio.save.settings.motion === false'), 'som e movimento continuam depois de recarregar');
  await page.press('#menu [data-acao="configuracoes"]');await waitMode(page,'configuracoes');
  await page.press('#configuracoes [data-acao="som"]');
  await page.press('#configuracoes [data-acao="movimento"]');
  await page.until("__bio.save.settings.sound&&__bio.save.settings.motion&&JSON.parse(localStorage.getItem('breu.save')).settings.sound&&JSON.parse(localStorage.getItem('breu.save')).settings.motion",'configuração restaurada e persistida');
  await press(page,'esc');await waitMode(page,'menu');
}

async function phone(browser, url, { width, height, name, play }) {
  context = `${name} ${width}x${height}`;
  console.log(`\n== ${context}`);
  const page = await openPage(browser, url);
  await page.viewport(width, height, { dpr: 3, touch: true });
  await page.load(`${url}${QUERY}`);
  await page.eval('localStorage.clear()');
  await page.reload();
  await sleep(2600);
  await page.shot(`${name}-01-menu`);
  await layoutOk(page);
  await titleSize(page);
  await touchTargets(page);

  await page.press('#menu [data-acao="como"]', true);
  await waitMode(page, 'como');
  await sleep(600);
  await page.shot(`${name}-02-como-jogar`);
  await layoutOk(page);
  await page.press('#como [data-acao="voltar"]', true);
  await waitMode(page, 'menu');

  await page.press('#menu [data-acao="jogar"]', true);
  await waitMode(page, 'jogando');
  await sleep(900);
  await page.shot(`${name}-03-fase`);
  await layoutOk(page);
  await touchTargets(page);

  const pans = await page.eval('__bio.view.pans');
  if (pans) {
    const box = await page.eval("(() => { const r = document.getElementById('tela').getBoundingClientRect(); return { x: r.left + r.width / 2, y: r.top + r.height / 2 }; })()");
    const start = await page.eval('({ ...__bio.center })');
    const before = await read(page);
    await page.drag(box.x + 70, box.y + 20, box.x - 70, box.y - 10);
    await sleep(250);
    const end = await page.eval('({ ...__bio.center })');
    const after = await read(page);
    check(end.x > start.x + 10, 'arrastar move a câmera', `${start.x.toFixed(0)} -> ${end.x.toFixed(0)}`);
    check(after.doses === before.doses && after.cuts === before.cuts, 'arrastar não vira toque');
    await page.shot(`${name}-04-arrastado`);
    await page.drag(box.x - 70, box.y - 10, box.x + 70, box.y + 20);
    await sleep(200);
  }

  const civil = await bestCivil(page);
  check(!!civil, 'há um civil visível para tocar');
  const doses = (await read(page)).doses;
  await page.tap(civil.x, civil.y);
  await page.until(`__bio.game.doses === ${doses - 1}`, 'o toque no civil gasta uma dose');
  await sleep(1400);
  const { sector } = civil;
  const ground = await groundOf(page, sector);
  if (check(!!ground, 'há chão livre para tocar')) {
    const beforeGround = await read(page);
    await page.tap(ground.x, ground.y);
    await sleep(180);
    const afterGround = await read(page);
    check(afterGround.doses === beforeGround.doses && afterGround.cuts === beforeGround.cuts
      && afterGround.dark.every(v => v === 0), 'tocar chão livre não corta luz nem gasta recursos');
    await page.shot(`${name}-05-chao-livre`);
  }

  await page.press('#b-pausa', true);
  await waitMode(page, 'pausa');
  await page.shot(`${name}-06-pausa`);
  await layoutOk(page);
  await page.press('#pausa [data-acao="continuar"]', true);
  await waitMode(page, 'jogando');

  if (play) {
    await page.eval('__bio.warp(4)');
    check(await playOut(page, { touch: true }), 'a partida chega ao resultado');
    await sleep(2600);
    await page.shot(`${name}-07-resultado`);
    await layoutOk(page);
    await touchTargets(page);
    await page.press('#b-denovo', true);
    await page.eval('__bio.warp(1)');
  } else {
    await page.press('#b-pausa', true);
    await waitMode(page, 'pausa');
    await page.press('#pausa [data-acao="reiniciar"]', true);
  }
  await sleep(900);
  await finishEarly(page, 'toque', `${name}-08-encerrar`);
}

async function wide(browser, url) {
  context = 'desktop 1920x1080';
  console.log(`\n== ${context}`);
  const page = await openPage(browser, url);
  await page.viewport(1920, 1080);
  await page.load(`${url}${QUERY}`);
  await sleep(3000);
  await page.shot('20-menu-1920');
  await layoutOk(page);
  await titleSize(page);
  await page.press('#menu [data-acao="jogar"]');
  await waitMode(page, 'jogando');
  await sleep(700);
  const civil = await bestCivil(page);
  await page.click(civil.x, civil.y);
  await sleep(3500);
  await digit(page, 1);
  await sleep(150);
  check(await page.eval('__bio.game.dark.every(v => v === 0)'), 'mesmo em tela larga, tecla de antigo corte não apaga setor');
  await sleep(1200);
  await page.shot('21-fase-1920');
  await layoutOk(page);
  await measureFrames(page, '1920x1080, fase rodando');
}

async function reducedMotion(browser, url) {
  context = 'movimento reduzido';
  console.log(`\n== ${context}`);
  const page = await openPage(browser, url);
  await page.viewport(1366, 768);
  await page.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  await page.load(`${url}${QUERY}`);
  await page.press('#menu [data-acao="configuracoes"]');await waitMode(page,'configuracoes');
  check(await page.eval(`document.querySelector('#configuracoes [data-acao="movimento"]').disabled`), 'configuração respeita a redução de movimento do sistema');
  await press(page,'esc');await waitMode(page,'menu');
  await page.press('#menu [data-acao="jogar"]');
  check(await mode(page) === 'jogando', 'a troca de tela é um corte seco');
  check(await page.eval("!document.getElementById('queda').classList.contains('ativo')"), 'sem piscar na transição');
}

/** A partida em andamento é a mesma que a simulação refaz a partir da seed? Só vale antes do primeiro comando. */
const replays = (page) => page.eval(`(async () => {
  const sim = await import('/src/sim/index.js');
  const game = __bio.game;
  const fresh = sim.createGame(game.level, __bio.save.upgrades, __bio.seed);
  for (let i = 0; i < game.tick; i++) sim.step(fresh, []);
  const where = (s) => s.actors.map((a) => a.type + ' ' + a.x + ',' + a.y).join(';');
  return where(fresh) === where(game);
})()`);

/** Sem ?seed cada partida e cada reinício sorteiam outra; com ?seed=N a partida se repete. */
async function seeds(browser, url) {
  context = 'seed';
  console.log(`\n== ${context}`);
  const page = await openPage(browser, url);
  await page.viewport(1366, 768);
  const fresh = () => page.until("__bio.mode === 'jogando' && __bio.game.tick < 90 && !document.getElementById('queda').classList.contains('ativo')", 'partida nova');
  const current = async () => {
    check(await replays(page), 'a partida se refaz a partir da seed que ela informa');
    return page.eval('__bio.seed');
  };
  const run = async (query) => {
    await page.load(`${url}${query}`);
    const list = [];
    await page.press('#menu [data-acao="jogar"]');
    await fresh();
    list.push(await current());
    await sleep(1700);
    await press(page, 'r');
    await fresh();
    list.push(await current());
    await sleep(1700);
    await press(page, 'p');
    await waitMode(page, 'pausa');
    await page.press('#pausa [data-acao="reiniciar"]');
    await fresh();
    list.push(await current());
    return list;
  };
  const free = await run('?debug&lang=pt');
  check(new Set(free).size === 3, 'sem ?seed, jogar e reiniciar sorteiam seeds diferentes', free.join(', '));
  const fixed = await run('?debug&lang=pt&seed=42');
  check(fixed.every((seed) => seed === 42), 'com ?seed=42, jogar e reiniciar repetem a mesma partida', fixed.join(', '));
}

// --- dinheiro, habilidades, evoluções, nomes e alerta ---

/** Aperta uma tecla simples (Z, X, C, V). */
const letter = (page, ch) => page.key(`Key${ch}`, { key: ch.toLowerCase(), vk: ch.charCodeAt(0), text: ch.toLowerCase() });
const hintText = (page) => page.eval("document.getElementById('dica').textContent");
const headline = (page) => page.eval("document.querySelector('#manchete p').textContent");
/** O smoke dá dinheiro pela porta de depuração; comprar e usar passam pela interface real. */
const fund = (page, value) => page.eval(`__bio.game.money = ${value}`);

// Com auto-coleta, transferir uma nota do chão para o caixa não é uma compra.
// O saldo normalizado desconta a receita de conversões, permitindo medir débitos exatos.
async function economy(page) {
  page.rules = await page.eval(`(async () => {
    const { RULES, TICK_RATE } = await import('/src/sim/config.js');
    const { ABILITIES, EVOLUTIONS } = await import('/src/sim/catalogo.js');
    return { value: RULES.dropValue, autoFloor: Math.round((RULES.dropSeconds - 1) * TICK_RATE),
      price: Object.fromEntries([...ABILITIES, ...EVOLUTIONS].map(({id,cost}) => [id,cost])) };
  })()`);
  return page.rules;
}
const ledgerExpression = (page) => `(__bio.game.money + __bio.game.drops.reduce((sum,d) => sum+d.value,0) - __bio.game.converted * ${page.rules.value})`;
const ledger = (page) => page.eval(ledgerExpression(page));
const spent = (page, before, id) => `${ledgerExpression(page)} === ${before - page.rules.price[id]}`;

/** Solta dose real e espera a nova nota, ainda dentro da janela de um segundo. */
async function makeDrop(page, touch = false) {
  const old = await page.eval('__bio.game.drops.map(d=>d.id)');
  const civil = await bestCivil(page);
  if (!check(!!civil, 'há um civil para a dose')) return null;
  await (touch ? page.tap(civil.x, civil.y) : page.click(civil.x, civil.y));
  if (!await page.until(`__bio.game.drops.some(d => !${JSON.stringify(old)}.includes(d.id))`, 'quem vira deixa uma nota no chão')) return null;
  return page.eval(`(() => {
    const g=__bio.game, d=[...g.drops].reverse().find(d=>!${JSON.stringify(old)}.includes(d.id));
    if(!d) return null;
    const point=__bio.client(d.x,d.y-3);
    return { id:d.id, value:d.value, x:point.x, y:point.y, deadline:g.tick+d.t-${page.rules.autoFloor},
      visible:document.elementFromPoint(point.x,point.y)===document.getElementById('tela') };
  })()`);
}
async function manualDrop(page, {touch=false, keyboard=false}={}) {
  // Janela de 1 segundo SIMULADO: relógio mais lento só evita a latência CDP
  // confundir clique/tecla real com uma coleta automática.
  await page.eval('__bio.warp(0.25)');
  try {
    const drop = await makeDrop(page,touch);
    if (!check(!!drop && (keyboard || drop.visible), 'nota disponível para coleta manual')) return;
    const before = (await read(page)).money;
    if(keyboard){
      await page.eval("document.getElementById('tela').focus()");
      await press(page,'tab'); await press(page,'enter');
    } else await (touch ? page.tap(drop.x,drop.y) : page.click(drop.x,drop.y));
    await page.until(`!__bio.game.drops.some(d=>d.id===${drop.id}) && __bio.game.money>=${before+drop.value}`, 'a nota entra no saldo pela entrada real');
    check(await page.eval(`__bio.game.tick < ${drop.deadline}`), 'a coleta foi manual, antes do prazo automático');
  } finally { await page.eval('__bio.warp(1)'); }
}
async function autoDrop(page,touch=false) {
  const before=(await read(page)).money;
  const drop=await makeDrop(page,touch);
  if (!check(!!drop,'a nota aparece antes da coleta automática')) return;
  await page.until(`!__bio.game.drops.some(d=>d.id===${drop.id}) && __bio.game.money>=${before+drop.value}`, 'a nota entra automaticamente no saldo sem clique');
  check(await page.eval(`__bio.game.tick >= ${drop.deadline}`),'coleta automática respeita o prazo da nota');
}

async function startFresh(page, url, { touch = false, query = QUERY } = {}) {
  await page.load(`${url}${query}`);
  await page.eval('localStorage.clear()');
  await page.reload();
  await page.press('#menu [data-acao="jogar"]', touch);
  await waitMode(page, 'jogando');
  await sleep(900);
}

/** Painel, faixa e gaveta não passam por cima do bairro. */
async function panelClear(page) {
  const overlap = await page.eval(`(() => {
    const c = document.getElementById('tela').getBoundingClientRect();
    return [...document.querySelectorAll('#poderes button, #painel .grupo:not(.botoes), #manchete')]
      .filter((el) => { const b = el.getBoundingClientRect(); return b.width && b.left < c.right - 1 && c.left < b.right - 1 && b.top < c.bottom - 1 && c.top < b.bottom - 1; })
      .map((el) => el.id || el.dataset.id || el.className);
  })()`);
  check(overlap.length === 0, 'habilidades, medidores e manchete não tapam o bairro', overlap.join(', '));
}

const instrument=()=>{
 const taps=[];window.__qaCues={boss:0,vehicle:0};
 const connect=AudioNode.prototype.connect;
 AudioNode.prototype.connect=function(dest,...args){
  const result=connect.call(this,dest,...args);
  if(dest instanceof AudioDestinationNode){const a=this.context.createAnalyser();a.fftSize=2048;connect.call(this,a);taps.push(a)}
  return result;
 };
 const oscillator=AudioContext.prototype.createOscillator;
 AudioContext.prototype.createOscillator=function(...args){
  const o=oscillator.apply(this,args),f=o.frequency,set=f.setValueAtTime.bind(f);
  f.setValueAtTime=function(n,t){
   if(o.type==='sine'&&n===108)window.__qaCues.boss++;
   if(o.type==='sawtooth'&&n===325)window.__qaCues.vehicle++;
   return set(n,t);
  };
  return o;
 };
 window.__qaMeasure=async(seconds)=>{
  let peak=0,rmsMax=0;const until=performance.now()+seconds*1000;
  while(performance.now()<until){
   for(const a of taps){const d=new Float32Array(a.fftSize);a.getFloatTimeDomainData(d);let sum=0;
    for(const n of d){peak=Math.max(peak,Math.abs(n));sum+=n*n}rmsMax=Math.max(rmsMax,Math.sqrt(sum/d.length))}
   await new Promise(r=>setTimeout(r,20));
  }
  return {peak,rmsMax,taps:taps.length};
 };
};
const {server,url}=await start(0);let browser;
try {
 await mkdir(SHOTS,{recursive:true});
 browser=await launch();const page=await openPage(browser,url);
 await page.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument.toString()+')()'});
 await page.viewport(1366,768);await page.load(`${url}${QUERY}`);
 const expected={feira:55,porto:62,rio:71,paris:68,berlim:76};
 const unit=await page.eval(`(async()=>{
  const {LEVELS}=await import('/src/levels/index.js');const {createGame,step}=await import('/src/sim/index.js');
  const {RULES,TICK_RATE}=await import('/src/sim/config.js');
  const {en,pt}=(await import('/src/ui/i18n.js')).DICTS;
  const max=150*TICK_RATE*20,out=[];
  for(const l of LEVELS){
   const s=createGame(l,{},1907),id=s.waitingBoss?.id;
   const before={p:s.totalCivilians,active:s.actors.filter(a=>a.role==='civil').length,doses:s.doses};
   s.alertUnits=Math.round(Math.max(l.boss.alert,l.guardAlerts[1])*max)-1;
   const first=step(s),boss=first.filter(e=>e.type==='boss-arrival'),vehicle=first.filter(e=>e.type==='containment-arrival');
   const noInflation=s.totalCivilians===before.p&&s.actors.filter(a=>a.role==='civil').length===before.p&&s.money===0&&s.drops.length===0&&s.converted===0&&s.doses===before.doses&&s.waitingBoss===null;
   const later=[];for(let i=0;i<60;i++)later.push(...step(s));
   const repeat=later.filter(e=>e.type==='boss-arrival'||e.type==='containment-arrival').length;
   const q=createGame(l,{},1907);q.converted=Math.ceil(l.stars[0]/2);const half=step(q);
   const target=s.actors.find(a=>a.id===id),far=s.actors.find(a=>a.role==='civil'&&a.id!==id&&a.type!=='enfermeiro'&&Math.hypot(a.x-target.x,a.y-target.y)>75);
   let outcome=false;
   if(target&&far){
    // Isola apenas a prova da conversão do chefe para não confundir com cura/mordida de outros.
    s.actors=[target,far];const d=s.doses;
    const ev=[...step(s,[{type:'dose',actorId:id}])];
    for(let i=0;i<Math.ceil(RULES.doseIncubation*TICK_RATE)+3;i++)ev.push(...step(s));
    outcome=ev.filter(e=>e.type==='boss-converted'&&e.actorId===id).length===1&&s.converted===1&&s.doses===d-1&&s.totalCivilians===before.p&&s.drops.length===1&&s.drops[0].value===RULES.dropValue;
   }
   const table=l.id==='feira'?'sectors':'sectors_'+l.id;
   out.push({id:l.id,p:before.p,reserved:before.active===before.p-1&&!!id,
    arrivals:boss.length===1&&boss[0].actorId===id&&vehicle.length===1&&vehicle[0].vehicle===l.vehicle,
    noInflation,repeat,half:half.filter(e=>e.type==='boss-arrival').length===1&&q.alert<l.boss.alert,
    conversion:outcome,restart:!!createGame(l,{},1907).waitingBoss,
    sectors:l.sectors.every(sector=>typeof en.data[table]?.[sector.id]?.name==='string')});
  }
  return out;
 })()`);
 console.log('contratos '+JSON.stringify(unit));
 check(unit.map(x=>x.id).join()==='feira,porto,rio,paris,berlim','campanha contém os cinco mapas em ordem');
 for(const x of unit){
  context='sim '+x.id;
  check(x.p===expected[x.id]&&x.reserved,'chefe reserva exatamente um civil da população existente');
  check(x.arrivals&&x.noInflation&&x.repeat===0,'chefe/veículo chegam uma vez sem dinheiro, doses ou população extra');
  check(x.half&&x.restart,'metade da meta também traz chefe; nova partida restaura reserva');
  check(x.conversion,'conversão do chefe gera apenas uma conversão e uma nota comum');
  check(x.sectors,'setores têm tradução inglesa própria');
 }
 context='save e menu';
 const legacy={version:3,campaignGeneration:0,money:314,upgrades:{fuse:1,strain:1,longdark:0,dose:1,rastroDenso:0,olfato:0,presa:0,saque:0},best:{feira:{stars:1,converted:24},porto:{stars:1,converted:30},rio:{stars:1,converted:31}},settings:{sound:true,motion:true,musicVolume:0,effectsVolume:100},specials:{unlocked:['touro'],equipped:'touro'}};
 await page.eval(`localStorage.clear();localStorage.setItem('breu.save',${JSON.stringify(JSON.stringify(legacy))});localStorage.setItem('bioheart.music.v1','off')`);
 await page.reload();
 const idle=()=>page.until("!document.getElementById('queda').classList.contains('ativo')",'transição concluída');
 const modeIs=id=>waitMode(page,id);
 const bank=()=>page.eval('__bio.save.money');
 const specialBtn='#poderes [data-acao="especial"]';
 const stage=async(id,n,where='menu')=>{
  check(await page.eval(`__bio.level.id==='${id}'&&__bio.mode==='${where}'`),'etapa '+id+' correta');
  if(where==='menu')check(await page.eval(`document.querySelectorAll('#mapas button').length===0&&document.getElementById('mapas').textContent.includes('Fase ${n} de 5')`),'menu indica etapa de cinco, sem seletor livre');
 };
 const start=async(id,n)=>{await page.press('#menu [data-acao="jogar"]');await modeIs('jogando');await idle();await stage(id,n,'jogando');};
 const outcome=async(win,n,next=null)=>{
  const old=await bank();const stars=win?1:0;
  await page.eval(`__bio.game.converted=${win?'__bio.game.level.stars[0]':'0'};__bio.game.stars=${stars};__bio.game.alertUnits=179999;`);
  await modeIs('resultado');await idle();
  check(await page.eval(`__bio.game.status==='${win?'won':'lost'}'&&document.getElementById('resultado-texto').textContent.includes('Fase ${n} de 5')`),'resultado real mostra desfecho/etapa, sem score bruto');
  check(await page.eval(`document.getElementById('b-proxima').hidden===${!next}`),'avanço só liberado com vitória e fase seguinte');
  check(await bank()===old+await page.eval('__bio.gained'),'resultado grava prêmio uma única vez');
 };
 const pressMenu=async()=>{await page.press('#resultado [data-acao="menu"]');await modeIs('menu');await idle()};
 await stage('paris',4);
 check(await page.eval(`JSON.stringify(__bio.save)===${JSON.stringify(JSON.stringify(legacy))}`),'save legado 3 fases preserva saldo, upgrades, equipamento');
 check(await page.eval(`(async()=>{await document.fonts.ready;return ['Creepster','BioPixel'].every(name=>document.fonts.check('18px '+name)&&[...document.fonts].some(f=>f.family.includes(name)&&f.status==='loaded'))})()`),'fontes locais carregadas');
 await layoutOk(page);await titleSize(page);await page.shot('v030-menu-paris');
 await page.press('#menu [data-acao="idioma"]');
 check(await page.eval("__bio.lang==='en'&&document.getElementById('mapas').textContent.includes('4')&&document.getElementById('mapas').textContent.includes('5')"),'campanha em inglês preserva etapa');
 await page.press('#menu [data-acao="idioma"]');
 await start('paris',4);context='Paris Especial';
 await sleep(400);await layoutOk(page);await panelClear(page);await page.shot('v030-paris-inicial');
 check(await page.eval(`__bio.game.totalCivilians===68&&document.querySelector('${specialBtn}').dataset.atalho==='G'&&!document.querySelector('${specialBtn}').disabled`),'Paris carregada; especial explícito G disponível');
 // Dose comum real, com especial equipado, não gasta o recruta.
 const normal=await bestCivil(page);check(!!normal,'civil comum visível');
 const nBefore=(await read(page)).doses;
 await page.click(normal.x,normal.y);
 await page.until(`__bio.game.actors.some(a=>a.id===${normal.id}&&a.role==='zombie')&&__bio.game.doses===${nBefore-1}`,'dose comum converte e debita uma dose');
 check(await page.eval(`!__bio.game.specialUsed&&!__bio.game.actors.find(a=>a.id===${normal.id})?.specialId`),'dose comum não usa o Especial equipado');
 await page.shot('v030-paris-infeccao');
 // Botão arma e cancela; alvo vazio não consome.
 await page.press(specialBtn);check(await page.eval("__bio.aim==='special'"),'botão explícito arma Especial');
 const preInvalid=(await read(page)).doses;
 let ground;
 for(let i=0;i<4&&!ground;i++)ground=await groundOf(page,i);
 if(check(!!ground,'ponto vazio visível'))await page.click(ground.x,ground.y);
 await sleep(100);check(await page.eval(`__bio.game.doses===${preInvalid}&&!__bio.game.specialUsed`),'alvo vazio não gasta dose/especial');
 await press(page,'esc');
 check(await page.eval('__bio.aim===null&&__bio.mode==="jogando"'),'Esc cancela sem pausar');
 const special=await bestCivil(page);
 check(!!special,'civil visível para especial');
 const sBefore=(await read(page)).doses;
 await letter(page,'G');await page.until(`__bio.aim==='special'&&document.querySelector('${specialBtn}').getAttribute('aria-pressed')==='true'`,'G destaca botão e arma mira no próximo quadro');
 await page.click(special.x,special.y);
 await page.until(`__bio.game.doses===${sBefore-1}&&__bio.game.actors.some(a=>a.id===${special.id}&&(a.specialCandidate||a.specialId==='touro'))`,'Especial usa exatamente uma dose no alvo');
 await letter(page,'G');
 check(await page.eval(`__bio.game.doses===${sBefore-1}&&__bio.aim===null`),'segunda tentativa pendente/consumida não gasta');
 await page.until(`__bio.game.specialUsed&&__bio.game.actors.some(a=>a.id===${special.id}&&a.specialId==='touro')`,'conversão especial única');
 check(await page.eval(`document.querySelector('${specialBtn}').disabled&&__bio.game.actors.filter(a=>a.specialId).length<=1&&__bio.tag===null`),'Especial gasto desabilita botão e não expõe nomes');
 await page.shot('v030-especial');
 await page.viewport(360,640,{dpr:2,touch:true});await sleep(160);await layoutOk(page);await touchTargets(page);await panelClear(page);await page.shot('v030-paris-mobile');
 await page.viewport(844,390,{dpr:2,touch:true});await sleep(160);await layoutOk(page);await touchTargets(page);await panelClear(page);
 await page.viewport(1366,768);await sleep(160);

 context='Paris derrota e chegada';
 await outcome(false,4);await page.press('#b-denovo');await modeIs('jogando');await idle();await stage('paris',4,'jogando');
 await sleep(700);
 // Sem infecção ou música, Paris 20% traz viatura e 40% traz chefe (não coincidem com alertas de 25/50).
 const cues=()=>page.eval('__qaCues');
 const before=await cues();
 const startPopulation=await page.eval('__bio.game.totalCivilians');
 await page.eval("window.__qaCapture=__qaMeasure(1.3);__bio.game.alertUnits=35999;true");
 await page.until('__bio.game.containmentArrived','reforço chega no limiar real');
 await sleep(180);await page.shot('v030-paris-viatura-entrada');
 await sleep(480);await page.shot('v030-paris-viatura-chegada');
 const convoy=await page.eval('__qaCapture');
 check((await cues()).vehicle===before.vehicle+1&&convoy.rmsMax>0.0002,'sinal próprio da viatura audível uma vez',JSON.stringify(convoy));
 await sleep(1400);
 const preBoss=await cues();
 await page.eval("window.__qaCapture=__qaMeasure(1.5);__bio.game.alertUnits=71999;true");
 await page.until('__bio.game.bossArrived','chefe surge com alerta da Paris');
 await page.until("document.getElementById('voz').textContent.includes('O Maestro')||document.querySelector('#manchete p').textContent.includes('O Maestro')",'UI informa chegada do chefe ficcional');
 await sleep(400);await page.shot('v030-paris-chefe');
 const boss=await page.eval('__qaCapture');
 check((await cues()).boss===preBoss.boss+1&&boss.rmsMax>0.0002,'sinal próprio do chefe audível uma vez',JSON.stringify(boss));
 check(await page.eval(`__bio.game.totalCivilians===${startPopulation}&&__bio.game.actors.filter(a=>a.role==='civil').length===${startPopulation}&&__bio.game.money===0&&__bio.game.converted===0`),'chegadas reais não inflaram população/conversões/caixa');
 await outcome(true,4,'Berlim');
 await page.press('#b-proxima');await modeIs('jogando');await idle();await stage('berlim',5,'jogando');
 // Reload depois de vitória Paris deve continuar Berlim.
 await page.reload();await stage('berlim',5);await start('berlim',5);
 context='Berlim visual e mobile';
 await sleep(400);await layoutOk(page);await panelClear(page);await page.shot('v030-berlim-inicial');
 check(await page.eval('__bio.game.totalCivilians===76'),'Berlim tem população própria');
 await page.viewport(360,640,{dpr:2,touch:true});await sleep(160);
 await layoutOk(page);await touchTargets(page);await panelClear(page);await page.shot('v030-berlim-mobile');
 await page.press(specialBtn,true);
 check(await page.eval("__bio.aim==='special'"),'botão Especial funciona por toque');
 const victim=await bestCivil(page);check(!!victim,'civil visível no telefone');
 const bBefore=(await read(page)).doses;
 await page.tap(victim.x,victim.y);
 await page.until(`__bio.game.doses===${bBefore-1}&&__bio.game.specialUsed`,'toque converte especial cobrando uma dose');
 await page.viewport(1366,768);await sleep(160);await page.shot('v030-berlim-infeccao');
 // Reinício evita confundir ruído anterior com a chegada em modo reduzido/mudo.
 await press(page,'p');await modeIs('pausa');await page.press('#pausa [data-acao="reiniciar"]');await modeIs('jogando');await idle();
 await press(page,'p');await modeIs('pausa');await page.press('#pausa [data-acao="configuracoes"]');await modeIs('configuracoes');
 await page.press('#configuracoes [data-acao="som"]');await page.press('#configuracoes [data-acao="movimento"]');
 await page.until("!__bio.save.settings.sound&&!__bio.save.settings.motion&&!JSON.parse(localStorage.getItem('breu.save')).settings.sound&&!JSON.parse(localStorage.getItem('breu.save')).settings.motion",'mute/reduzido persistiram antes das chegadas');
 await page.press('#configuracoes [data-acao="voltar"]');await modeIs('pausa');
 await page.press('#pausa [data-acao="continuar"]');await modeIs('jogando');
 await sleep(600);
 const quietBefore=await cues();
 await page.eval("window.__qaCapture=__qaMeasure(1.1);__bio.game.alertUnits=80999;true");
 await page.until('__bio.game.containmentArrived&&__bio.game.bossArrived','chefe e viatura chegam também com movimento reduzido e mute');
 await sleep(350);await page.shot('v030-berlim-chegada-reduzida');
 const quiet=await page.eval('__qaCapture');
 check(quiet.peak<0.0002&&JSON.stringify(await cues())===JSON.stringify(quietBefore),'mute realmente silencia as duas chegadas',JSON.stringify(quiet));
 check(await page.eval("__bio.game.totalCivilians===76&&__bio.game.actors.filter(a=>a.role==='civil').length===76"),'população Berlim preservada após chegadas');
 await outcome(true,5);await page.shot('v030-campanha-concluida');
 const all=await page.eval('JSON.stringify(__bio.save.best)'),money=await bank();
 await pressMenu();await stage('feira',1);
 check(await page.eval("/Repetir campanha/.test(document.getElementById('mapas').textContent)&&Object.values(__bio.save.best).filter(x=>x.stars>0).length===5"),'cinco fases concluídas habilitam replay');
 check(await page.eval('JSON.stringify(__bio.save.best)')===all&&await bank()===money,'replay mantém histórico e prêmio');
 check(await page.eval("__bio.save.specials.equipped==='touro'&&__bio.save.upgrades.fuse===1"),'Especial e upgrades sobrevivem à expansão');
 await page.reload();await stage('feira',1);
 await page.eval('localStorage.clear()');
}catch(e){check(false,'probe v030 interrompido',e.message)}
finally{await browser?.close();server.closeAllConnections();server.close()}
console.log(passed+' verificações passaram, '+failures.length+' falharam, '+problems.length+' console/rede');
for(const f of failures)console.log('falha: '+f);
for(const p of [...new Set(problems)])console.log('console: '+p);
process.exitCode=failures.length||problems.length?1:0;

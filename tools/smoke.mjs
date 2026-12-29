#!/usr/bin/env node
// Teste de fumaça: sobe o servidor local, abre um Chrome headless próprio (perfil temporário) e joga
// pela interface real, por CDP. Salva as telas em docs/shots/ e falha em erro de console,
// pedido de rede para fora ou passo que não acontece. Os roteiros fixam a seed com ?seed=N.
import { spawn } from 'node:child_process';
import { createServer, get } from 'node:http';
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
  // Roteiro desktop começa de um save novo, sem depender de outros cenários na mesma suíte.
  await page.eval('localStorage.clear()');await page.reload();
  check(await page.eval('__bio.save.settings.sound&&__bio.save.settings.motion&&__bio.save.money===0'),'desktop começa do save padrão isolado');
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

async function powers(browser, url) {
  context = 'novidades 1366x768';
  console.log(`\n== ${context}`);
  const page = await openPage(browser, url);
  await page.viewport(1366, 768);
  await startFresh(page, url);
  await panelClear(page);
  check(/noite comum/.test(await headline(page)), 'a faixa abre com uma manchete', await headline(page));
  check(await page.eval('__bio.game.doses === __bio.game.level.doses && __bio.game.level.noBlackout && __bio.game.totalCivilians===55 && __bio.game.cuts===0'), 'Feira inicia com doses do mapa, 55 civis e sem cortes');
  const guardRoutes = () => page.eval("__bio.game.actors.filter(a => a.role === 'guard').map(a => a.route).sort().join()");
  const expectedRoutes = (alert) => page.eval(`__bio.game.level.guards.map((_,i)=>i).filter(i=>(__bio.game.level.guardAlerts?.[i]??0)<=${alert}).join()`);
  check(await guardRoutes() === await expectedRoutes(0), 'rondas iniciais seguem o mapa sem antecipar reforços');
  await economy(page);

  // Rastro: sem zumbi vivo, nenhum ponto pode disparar a habilidade.
  const trailButton = '#poderes [data-id="rastro"]';
  check(await page.eval(`(() => {
    const b = document.querySelector('${trailButton}');
    return !!b && b.dataset.atalho === 'B' && b.querySelector('.preco')?.textContent === 'R$ ${page.rules.price.rastro}'
       && b.getAttribute('aria-label')?.includes('B');
  })()`), 'o painel oferece Rastro com atalho B e preço do catálogo');
  await fund(page, 100);
  await page.eval("document.getElementById('tela').focus()");
  await letter(page, 'B');
  check(await page.eval("__bio.aim === 'rastro'"), 'B arma Rastro');
  const center = await page.eval(`(() => {
    const b = document.getElementById('tela').getBoundingClientRect();
    return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
  })()`);
  await page.click(center.x, center.y);
  await sleep(120);
  check(await page.eval("__bio.game.money === 100 && !__bio.game.trail && __bio.game.cooldown.rastro === 0 && __bio.aim === 'rastro'"), 'Rastro sem zumbi não consome saldo nem recarga');
  await press(page, 'esc');
  check(await page.eval("__bio.aim === null && __bio.mode === 'jogando'"), 'Esc cancela a mira de Rastro sem pausar');
  await fund(page, 0);

  // nomes internos continuam únicos; a interface só mostra categoria e estado
  check(await page.eval(`(() => { const names = __bio.game.actors.filter((a) => a.role === 'civil').map((a) => a.name); return names.every(Boolean) && new Set(names).size === names.length; })()`), 'cada civil tem um nome próprio, sem repetir');
  const person = await visibleActor(page, "(a) => a.role === 'civil'");
  await page.move(person.x, person.y);
  await sleep(250);
  check(await page.eval('__bio.tag === null'), 'o cursor não abre etiqueta sobre a pessoa no mapa jogável');
  await page.shot('30-nome-sob-o-cursor');

  // Coleta manual por mouse e saldo visível.
  await manualDrop(page);
  await page.shot('31-coleta-manual');
  await page.until(`document.getElementById('saldo').textContent === 'R$ ' + __bio.game.money`, 'o saldo aparece no painel');
  check(await page.eval(`(async () => {
    const { t, td } = await import('/src/ui/i18n.js');
    const { CIVIL } = await import('/src/sim/config.js');
    const g = __bio.game;
    const text = document.querySelector('#manchete p').textContent;
    const names = g.actors.map(a => a.name).filter(Boolean);
    const places = [td('levels', g.level.id, 'name', g.level.name), ...g.level.sectors.map(s => td('sectors', s.id, 'name', s.name))];
    return !names.some(n => text.includes(n))
      && places.some(place => text.includes(place))
      && Object.keys(CIVIL).some(type => text.includes(t('type.' + type)));
  })()`), 'a manchete cita categoria e local, sem nome pessoal', await headline(page));

  // Uma segunda conversão é recolhida automaticamente sem entrada.
  await autoDrop(page);
  // Rastro pelo botão e pelo alvo que Tab escolhe: o comando e cobrança são reais.
  await page.until("__bio.game.actors.some(a => a.role === 'zombie')", 'há um infectado vivo para Rastro');
  await fund(page, 100);
  const trailBefore = await ledger(page);
  await page.press(trailButton);
  check(await page.eval("__bio.aim === 'rastro'"), 'o botão arma Rastro');
  await press(page, 'tab');
  check(await page.eval("__bio.target?.kind === 'trail' && __bio.target.ok === true"), 'Tab oferece chão válido perto de um zumbi');
  await press(page, 'enter');
  await page.until(`__bio.aim === null && ${spent(page,trailBefore,'rastro')} && __bio.game.cooldown.rastro > 0`, 'Enter lança Rastro, cobra preço do catálogo e entra em recarga');
  await page.shot('31b-rastro');

  // sem saldo a habilidade recusa e explica
  await fund(page, 0);
  await page.press('#poderes [data-id="pane"]');
  await sleep(150);
  check(/Falta dinheiro/.test(await hintText(page)) && await page.eval('__bio.aim === null'), 'sem saldo, a habilidade explica que falta dinheiro', await hintText(page));
  check(await page.eval("document.querySelector('#poderes [data-id=\"pane\"]').classList.contains('sem-saldo')"), 'o custo fica marcado quando falta saldo');
  await fund(page, 200);

  // mira e cancelamento
  await letter(page, 'Z');
  check(await page.eval("__bio.aim === 'isca'"), 'Z arma a isca');
  await press(page, 'esc');
  check(await page.eval("__bio.aim === null && __bio.mode === 'jogando'"), 'Esc desarma sem pausar');

  // isca pelo botão e clique no chão
  await page.press('#poderes [data-id="isca"]');
  check(await page.eval("__bio.aim === 'isca'"), 'o botão arma a isca');
  const spot = await groundOf(page, 4) ?? await groundOf(page, 1);
  await page.move(spot.x, spot.y);
  await sleep(200);
  await page.shot('32-mira-isca');
  const lureBefore = await ledger(page);
  await page.click(spot.x, spot.y);
  await page.until(`__bio.game.lure !== null && ${spent(page,lureBefore,'isca')} && __bio.game.cooldown.isca > 0`, 'a isca toca no ponto, cobra preço do catálogo e entra em recarga');
  await sleep(500);
  await page.shot('33-isca-ativa');
  const rearmBefore = await ledger(page);
  await page.press('#poderes [data-id="isca"]');
  await sleep(150);
  check(await ledger(page) === rearmBefore && await page.eval('__bio.aim === null') && /recarregando/.test(await hintText(page)), 'em recarga, a isca não dispara de novo', await hintText(page));

  // estouro pelo teclado
  await page.until("__bio.game.actors.some((a) => a.role === 'zombie')", 'há um infectado para o estouro');
  await page.eval("document.getElementById('tela').focus()");
  await letter(page, 'X');
  check(await page.eval("__bio.aim === 'estouro'"), 'X arma o estouro');
  // Um zumbi pode morrer entre Tab e Enter; a recusa sem débito é desejada
  // (cursorSafety já valida alvo obsoleto). Desacelera o relógio simulado só para a prova
  // de cobrança com alvo vivo, preservando os eventos reais de teclado.
  await page.eval('__bio.warp(0.25)');
  try {
    const selection = () => page.eval(`(() => {
      const target=__bio.target, a=__bio.game.actors.find(a=>a.id===target?.actorId);
      return {id:target?.actorId,kind:target?.kind,alive:!!a&&a.role==='zombie'&&!a.dead,life:a?.life,aim:__bio.aim};
    })()`);
    let selected;
    for (let index=0;index<8;index++){
      await press(page,'tab');
      selected=await selection();
      if(selected.kind==='burst'&&selected.alive&&selected.life>0.05)break;
    }
    await page.shot('34-mira-estouro');
    selected=await selection();
    // Se o screenshot coincidiu com a morte natural, seleciona de novo antes da ação.
    for (let index=0;index<8&&(!selected.alive||selected.kind!=='burst'||selected.life<=0.05);index++){
      await press(page,'tab');selected=await selection();
    }
    check(selected.alive&&selected.kind==='burst'&&selected.life>0.05,'Tab selecionou infectado vivo para Ruptura',JSON.stringify(selected));
    const burstBefore=await ledger(page);
    await press(page,'enter');
    const fired=await page.until(`__bio.game.cooldown.estouro > 0 && ${spent(page,burstBefore,'estouro')}`,'o estouro pelo teclado cobra o preço do catálogo');
    if(!fired)console.log('ruptura antes/depois '+JSON.stringify({selected,now:await selection(),ledger:await ledger(page),before:burstBefore,cd:(await read(page)).cooldown.estouro}));
  }finally{await page.eval('__bio.warp(1)')}
  await sleep(120);
  await page.shot('35-estouro');

  // frenesi da horda
  const darkBeforeFrenzy = (await read(page)).dark;
  const frenzyBefore = await ledger(page);
  await letter(page, 'C');
  await page.until(`__bio.game.frenzyTicks > 0 && ${spent(page,frenzyBefore,'pane')} && __bio.game.cooldown.pane > 0`, 'C ativa Frenesi, cobra preço do catálogo e entra em recarga');
  check((await read(page)).dark.every((left, i) => left <= darkBeforeFrenzy[i]), 'Frenesi não desliga a luz nem prolonga cortes');
  await sleep(700);
  await page.shot('36-frenesi');

  // evoluções: a gaveta para o jogo
  await letter(page, 'V');
  await waitMode(page, 'evoluir');
  const frozen = (await read(page)).tick;
  await sleep(400);
  check((await read(page)).tick === frozen, 'com as evoluções abertas o tempo não anda');
  await page.shot('37-evolucoes');
  await layoutOk(page);
  await page.press('#ramos [data-id="mordida"]');
  check(await page.eval("!__bio.game.evolved.mordida && /anterior/.test(document.getElementById('evo-aviso').textContent)"), 'a evolução exige a anterior do ramo');
  const evolveBefore = await ledger(page);
  await page.press('#ramos [data-id="incubacao"]');
  await page.until(`__bio.game.evolved.incubacao === true && ${spent(page,evolveBefore,'incubacao')}`, 'comprar evolução gasta o preço do catálogo');
  await page.eval(`document.querySelector('#ramos [data-id="vida"]').focus()`);
  await press(page, 'enter');
  await page.until('__bio.game.evolved.vida === true', 'Enter compra a evolução em foco');
  await page.shot('38-evolucoes-compradas');
  await press(page, 'esc');
  await waitMode(page, 'jogando');

  // alerta: medidor, manchete do marco e cordão
  await page.eval('__bio.game.alertUnits = 44990');
  await page.until("__bio.game.alert >= 0.25", 'alerta alcança 25%');
  await page.until("__bio.game.bossArrived && __bio.game.containmentArrived && /reforços|chegou/i.test(document.querySelector('#manchete p').textContent)", 'chegadas prioritárias possuem manchete própria');
  check(await guardRoutes() === await expectedRoutes(await page.eval('__bio.game.alert')), 'reforços chegam conforme o limiar do mapa');
  check(await page.eval("document.getElementById('alerta-valor').textContent === Math.floor(__bio.game.alert * 100) + '%'"), 'o medidor mostra o alerta');
  await page.eval('__bio.game.alertUnits = 137000');
  await page.until("document.getElementById('grupo-alerta').classList.contains('alto')", 'alerta alto muda de cor');
  check(await guardRoutes() === await expectedRoutes(await page.eval('__bio.game.alert')), 'reforços não duplicam rondas');
  await sleep(200);
  await page.shot('39-alerta-alto');
  await page.eval('__bio.game.alertUnits = 179900');
  await page.until("__bio.mode === 'resultado'", 'alerta cheio encerra a partida');
  await sleep(1800);
  check(await page.eval("__bio.game.status==='lost' && document.getElementById('resultado-titulo').textContent==='Surto contido' && document.getElementById('b-proxima').hidden"), 'cordão contém o surto e não libera a próxima missão');
  check(await page.eval("!document.getElementById('postes') || !document.getElementById('postes').getClientRects().length"), 'resultado não mostra estrelas');
  await page.shot('40-resultado-cordao');
  await layoutOk(page);
  await cursorSafety(page,url);
}

/** Contraprova real de alvo de teclado que não pode sobreviver à troca de modo/ação. */
async function cursorSafety(page,url) {
  context = 'alvo de teclado após pausa/Frenesi';
  await startFresh(page,url);
  await economy(page);
  await manualDrop(page,{keyboard:true});
  await fund(page,200);
  await page.until("__bio.game.actors.some(a=>a.role==='zombie')",'há zumbi para selecionar alvo de Rastro');
  await letter(page,'B'); await press(page,'tab');
  check(await page.eval("__bio.aim==='rastro' && __bio.target?.kind==='trail'"),'B/Tab guarda alvo válido');
  await press(page,'p'); await waitMode(page,'pausa');
  await press(page,'p'); await waitMode(page,'jogando');
  await press(page,'enter'); await sleep(120);
  check(await page.eval("__bio.game.cooldown.rastro===0 && !__bio.game.trail"),'B-Tab-P-P-Enter não dispara Rastro antigo');
  await page.until("__bio.game.actors.some(a=>a.role==='zombie')",'há zumbi para repetir seleção');
  await letter(page,'B'); await press(page,'tab');
  check(await page.eval("__bio.aim==='rastro' && __bio.target?.kind==='trail'"),'B/Tab escolhe novo alvo');
  const before=await ledger(page);
  await letter(page,'C');
  await page.until(`__bio.game.cooldown.pane>0 && ${spent(page,before,'pane')}`,'Frenesi dispara e cobra apenas seu preço');
  await press(page,'enter'); await sleep(120);
  check(await page.eval("__bio.game.cooldown.rastro===0 && !__bio.game.trail"),'B-Tab-C-Enter não dispara Rastro antigo');
}


/** Tudo de novo com o dedo, no telefone em pé. */
async function touchPowers(browser, url, { width, height, name }) {
  context = `novidades ${name} ${width}x${height}`;
  console.log(`\n== ${context}`);
  const page = await openPage(browser, url);
  await page.viewport(width, height, { dpr: 3, touch: true });
  await startFresh(page, url, { touch: true });
  await panelClear(page);
  await touchTargets(page);
  await layoutOk(page);

  await economy(page);
  await manualDrop(page,{touch:true});
  await page.shot(`${name}-30-nota`);
  const sick = await visibleActor(page, "(a) => a.role === 'zombie'");
  if (sick) {
    const cuts = (await read(page)).cuts;
    await page.tap(sick.x, sick.y);
    await sleep(200);
    check(await page.eval('__bio.tag === null'), 'tocar em infectado não sobrepõe etiqueta no mapa');
    check((await read(page)).cuts === cuts, 'tocar na pessoa não gasta corte');
    await page.shot(`${name}-31-nome`);
  }

  await fund(page, 200);
  await page.press('#poderes [data-id="isca"]', true);
  check(await page.eval("__bio.aim === 'isca'"), 'tocar no botão arma a isca');
  await page.shot(`${name}-32-mira`);
  const spot = await groundOf(page, 4) ?? await groundOf(page, 1) ?? await groundOf(page, 3);
  if (check(!!spot, 'há chão livre para a isca')) {
    await page.tap(spot.x, spot.y);
    await page.until('__bio.game.cooldown.isca > 0', 'o toque no chão dispara a isca');
    await sleep(500);
    await page.shot(`${name}-33-isca`);
  }
  const beforeFrenzy = await read(page);
  const touchBefore = await ledger(page);
  await page.press('#poderes [data-id="pane"]', true);
  await page.until(`__bio.game.frenzyTicks > 0 && ${spent(page,touchBefore,'pane')} && __bio.game.cooldown.pane > 0`, 'tocar em Frenesi ativa, cobra o preço do catálogo e entra em recarga');
  check((await read(page)).dark.every((left, i) => left <= beforeFrenzy.dark[i]), 'Frenesi pelo toque também preserva a iluminação');

  await page.press('#poderes .evoluir', true);
  await waitMode(page, 'evoluir');
  await sleep(200);
  await page.shot(`${name}-34-evolucoes`);
  await layoutOk(page);
  await touchTargets(page);
  const covered = await page.eval("document.querySelector('.gaveta-caixa').getBoundingClientRect().height / innerHeight");
  check(height > width ? covered <= 0.66 : covered <= 1, 'a gaveta deixa o bairro à vista', `${(covered * 100).toFixed(0)}% da altura`);
  // em tela estreita os ramos são abas
  if (width <= 760) await page.press('#abas [data-id="rua"]', true);
  await page.press('#ramos [data-id="alerta"]', true);
  await page.until('__bio.game.evolved.alerta === true', 'tocar numa evolução compra');
  await page.shot(`${name}-35-evolucao-rua`);
  await page.press('#evoluir [data-acao="voltar"]', true);
  await waitMode(page, 'jogando');
  if (height > width) {
    await sleep(200);
    await page.press('#poderes .evoluir', true);
    await waitMode(page, 'evoluir');
    await page.tap(width / 2, 60);
    await waitMode(page, 'jogando');
  }
}

// --- idioma ---

/** Texto e rótulos visíveis que parecem português. Nomes de pessoas não contam. */
const portuguese = (page) => page.eval(`(() => {
  const names = (__bio.game?.actors ?? []).map((a) => a.name).filter(Boolean).sort((a, b) => b.length - a.length);
  const texts = [document.title, document.querySelector('meta[name="description"]').content];
  const visible = (el) => el.getClientRects().length && !el.closest('[hidden]');
  for (const el of document.querySelectorAll('body *')) {
    if (el.tagName === 'SCRIPT' || el.tagName === 'NOSCRIPT' || !visible(el)) continue;
    for (const node of el.childNodes) if (node.nodeType === 3) texts.push(node.textContent);
    for (const attr of ['aria-label', 'aria-valuetext', 'title', 'alt']) if (el.hasAttribute(attr)) texts.push(el.getAttribute(attr));
  }
  const words = /[ãõçáàâéêíóôú]|\\b(jogar|jogo|voltar|fase|pausa|som|cortes?|saldo|alerta|contágio|comprar|melhorias|nível|estrelas?|convertid\\w*|pessoas?|quarteirão|partida|meta|de|da|das|dos|para|com|uma?|não|você|ver|como|encerrar|dinheiro|caixa|faltam?|rua|mira|luz|escuro|idioma)\\b/i;
  return [...new Set(texts.map((text) => names.reduce((left, name) => left.split(name).join(''), text).trim()).filter((text) => words.test(text)))];
})()`);

const english = async (page, where) => {
  const found = await portuguese(page);
  check(found.length === 0, `nada em português em ${where}`, found.slice(0, 4).join(' | '));
};

async function language(browser, url) {
  context = 'idioma';
  console.log(`\n== ${context}`);
  const page = await openPage(browser, url);
  await page.viewport(1366, 768);
  const browserLang = (acceptLanguage) => page.send('Network.setUserAgentOverride', { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Chrome smoke', acceptLanguage });
  const lang = () => page.eval('[__bio.lang, document.documentElement.lang, document.title]');

  await browserLang('pt-BR');
  await page.load(`${url}${NO_LANG}`);
  await page.eval('localStorage.clear()');
  await page.reload();
  check((await lang()).join() === 'pt,pt-BR,BIOHEART', 'navegador em português abre em português', (await lang()).join());
  await browserLang('fr-FR');
  await page.reload();
  check((await lang()).join() === 'en,en,BIOHEART', 'navegador em outro idioma abre em inglês', (await lang()).join());
  await browserLang('pt-BR');
  await page.reload();

  await page.press('#menu [data-acao="idioma"]');
  check((await lang())[0] === 'en', 'o botão do menu troca para inglês');
  await page.reload();
  check((await lang())[0] === 'en', 'a escolha continua depois de recarregar');
  await page.load(`${url}${NO_LANG}&lang=pt`);
  check((await lang())[0] === 'pt', '?lang=pt vale sobre a escolha guardada');
  await page.load(`${url}${NO_LANG}&lang=en`);
  check((await lang())[0] === 'en', '?lang=en força inglês');

  // dicionários completos e dentro da fonte de pixel
  const audit = await page.eval(`(async () => {
    const { DICTS } = await import('/src/ui/i18n.js');
    const { GLYPHS } = await import('/src/render/font.js');
    const { EVOLUTIONS, ABILITIES, SPECIALS } = await import('/src/sim/catalogo.js');
    const { UPGRADES } = await import('/src/persist/save.js');
    const { LEVELS } = await import('/src/levels/index.js');
    const { pt, en } = DICTS;
    const out = [];
    for (const key of new Set([...Object.keys(pt), ...Object.keys(en)])) if (!(key in pt) || !(key in en)) out.push('chave só num idioma: ' + key);
    const need = [['evolutions', EVOLUTIONS], ['abilities', ABILITIES], ['specials', SPECIALS], ['upgrades', UPGRADES], ['levels', LEVELS],
      ...LEVELS.map(l => [l.id === 'feira' ? 'sectors' : 'sectors_' + l.id, l.sectors])];
    for (const [table, list] of need) for (const item of list) if (!en.data[table]?.[item.id]?.name) out.push('sem tradução: ' + table + ' ' + item.id);
    const strings = [];
    const walk = (value) => {
      if (typeof value === 'string') strings.push(value);
      else if (typeof value === 'function') strings.push(value(2, 3, 4, 5), value(1, 1, 1, 1));
      else if (value && typeof value === 'object') Object.values(value).forEach(walk);
    };
    walk(pt); walk(en);
    walk([...need.map(([, list]) => list.map((item) => [item.name, item.text ?? '']))]);
    // cada {} do inglês é um número tirado do texto do jogo: a conta tem de fechar
    for (const [table, list] of need) for (const item of list) {
      const text = en.data[table]?.[item.id]?.text ?? '';
      const slots = text.match(/\\{\\}/g)?.length ?? 0;
      if (slots && slots !== (item.text?.match(/\\d+/g)?.length ?? 0)) out.push('números não batem: ' + item.id);
    }
    const plain = strings.join(' ').replace(/<[^>]*>/g, '').replace(/\\{\\}/g, '');
    const missing = [...new Set(plain)].filter((ch) => ch.trim() && !GLYPHS.has(ch) && !GLYPHS.has(ch.toUpperCase()));
    if (missing.length) out.push('fonte sem: ' + missing.join(' '));
    return out;
  })()`);
  check(audit.length === 0, 'os dois idiomas estão completos e cabem na fonte', audit.join('; '));

  await page.eval('localStorage.clear()');
  await page.load(`${url}${NO_LANG}&lang=en`);
  await sleep(800);
  await english(page, 'menu');
  await page.shot('50-en-menu');
  await layoutOk(page);
  await titleSize(page);
  await page.press('#menu [data-acao="como"]');
  await waitMode(page, 'como');
  await sleep(700);
  await english(page, 'como jogar');
  await page.shot('51-en-como-jogar');
  await layoutOk(page);
  await press(page, 'esc');
  await waitMode(page, 'menu');
  await page.press('#menu [data-acao="melhorias"]');
  await waitMode(page, 'melhorias');
  await sleep(700);
  await english(page, 'melhorias');
  await page.shot('52-en-melhorias');
  await page.press('#melhorias [data-acao="voltar"]');
  await waitMode(page, 'menu');
  await page.press('#menu [data-acao="jogar"]');
  await waitMode(page, 'jogando');
  await sleep(900);
  await economy(page);
  await autoDrop(page);
  await sleep(400);
  await english(page, 'partida');
  await page.shot('53-en-partida');
  await layoutOk(page);
  await fund(page, 0);
  await page.press('#poderes [data-id="isca"]');
  await sleep(150);
  await english(page, 'recusa por falta de dinheiro');
  await fund(page, 200);
  await page.press('#poderes [data-id="isca"]');
  await sleep(150);
  await english(page, 'mira da isca');
  await press(page, 'esc');
  await letter(page, 'V');
  await waitMode(page, 'evoluir');
  await english(page, 'evoluções');
  await page.shot('54-en-evolucoes');
  await layoutOk(page);
  await press(page, 'esc');
  await waitMode(page, 'jogando');
  await press(page, 'p');
  await waitMode(page, 'pausa');
  await english(page, 'pausa');
  await page.shot('55-en-pausa');
  // trocar na pausa não perde a partida
  const tick = (await read(page)).tick;
  await page.press('#pausa [data-acao="idioma"]');
  check((await lang())[0] === 'pt' && await page.eval("__bio.mode === 'pausa'") && (await read(page)).tick === tick, 'trocar de idioma na pausa mantém a partida');
  await page.press('#pausa [data-acao="idioma"]');
  await page.press('#pausa [data-acao="continuar"]');
  await waitMode(page, 'jogando');
  await page.eval('__bio.game.alertUnits = 179900');
  await page.until("__bio.mode === 'resultado'", 'chega ao resultado em inglês');
  await sleep(1800);
  await english(page, 'resultado');
  await page.shot('56-en-resultado');
  await layoutOk(page);
  await page.eval('localStorage.clear()');
}

/** Folha com a silhueta de cada tipo, para revisão visual. */
async function sheet(browser, url) {
  context = 'folha de sprites';
  const page = await openPage(browser, url);
  await page.viewport(1100, 500);
  await page.load(`${url}${QUERY}`);
  const data = await page.eval("import('/src/render/sprites.js').then((m) => m.contactSheet(6).toDataURL())");
  await writeFile(path.join(SHOTS, '00-folha-sprites.png'), Buffer.from(data.split(',')[1], 'base64'));
  const twins = await page.eval(`import('/src/render/sprites.js').then((m) => {
    const types = ['morador', 'entregador', 'feirante', 'enfermeiro', 'seguranca', 'pregador', 'guarda', 'arrastado', 'disparado', 'estufado', 'cuspidor', 'brutamontes', 'chamador', 'berrante', 'vigia', 'tecnico'];
    const shape = (type) => { const c = m.spriteFor(type, 0, 'd', 0); const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data; let out = c.width + 'x' + c.height + ':'; for (let i = 3; i < d.length; i += 4) out += d[i] ? 1 : 0; return out; };
    const seen = new Map(); const same = [];
    for (const type of types) { const key = shape(type); if (seen.has(key)) same.push(seen.get(key) + ' = ' + type); else seen.set(key, type); }
    return same;
  })`);
  check(twins.length === 0, 'cada tipo tem silhueta própria', twins.join(', '));
}

/** Campanha no navegador real: fixtures de encerramento apenas para evitar 6 partidas longas. */
/** Tela Fases: liberação em ordem, repetir fase vencida e voltar à campanha. */
async function stages(browser, url) {
  context = 'fases';
  const page = await openPage(browser, url);
  await page.viewport(1366, 768);
  await page.load(`${url}${QUERY}`);
  await page.eval('localStorage.clear()');
  await page.reload();
  const open = async (touch = false) => {
    await page.press('#menu [data-acao="fases"]', touch);
    await waitMode(page, 'fases');
  };
  const list = () => page.eval("[...document.querySelectorAll('#lista-fases .fase')].map((b) => b.classList[1] + (b.disabled ? '' : '+')).join(' ')");
  await open();
  check(await list() === 'atual+ fechada fechada fechada fechada', 'save novo abre só a Feira', await list());
  await page.eval("document.querySelectorAll('.fase')[1].click()");
  await sleep(150);
  check(await mode(page) === 'fases', 'fase fechada não começa');
  await press(page, 'esc');
  await waitMode(page, 'menu');

  const save = { version: 3, campaignGeneration: 0, money: 50, upgrades: {}, best: { feira: { stars: 1, converted: 38 }, porto: { stars: 1, converted: 29 } }, settings: {}, specials: {} };
  await page.eval(`localStorage.setItem('breu.save', ${JSON.stringify(JSON.stringify(save))})`);
  await page.reload();
  await open();
  check(await list() === 'vencida+ vencida+ atual+ fechada fechada', 'vitórias abrem até a próxima', await list());
  check(await page.eval("document.activeElement.dataset.id === 'rio'"), 'o foco começa na próxima fase');
  await page.until("(() => { const c = document.querySelector('.fase canvas'); return c.getContext('2d').getImageData(90, 50, 1, 1).data[3] === 255; })()", 'a imagem do mapa é pintada');
  await press(page, 'left');
  check(await page.eval("document.activeElement.dataset.id === 'porto'"), 'setas percorrem as fases');

  // repetir uma vencida e desistir volta para a fase da campanha
  await page.press('.fase[data-id="feira"]');
  await waitMode(page, 'jogando');
  check(await page.eval("__bio.level.id === 'feira'"), 'a fase escolhida começa');
  await page.until("!document.getElementById('queda').classList.contains('ativo')", 'transição concluída');
  await press(page, 'esc');
  await waitMode(page, 'pausa');
  await page.press('#pausa [data-acao="menu"]');
  await waitMode(page, 'menu');
  check(await page.eval("__bio.level.id === 'rio'"), 'desistir da repetição volta à fase da campanha');

  // vencer uma repetida oferece a fase da campanha, e o recorde não cai
  await page.until("!document.getElementById('queda').classList.contains('ativo')", 'transição concluída');
  await open();
  await page.press('.fase[data-id="feira"]');
  await waitMode(page, 'jogando');
  await page.eval('__bio.game.stars = 1; __bio.game.converted = 24; __bio.game.alertUnits = 179999');
  await waitMode(page, 'resultado');
  await page.until("!document.getElementById('queda').classList.contains('ativo')", 'transição concluída');
  check(await page.eval("document.getElementById('b-proxima').textContent.includes('Orla do Rio')"), 'a próxima é a fase ainda não vencida');
  check(await page.eval('__bio.save.best.feira.converted === 38'), 'o recorde maior fica');
  await page.press('#resultado [data-acao="menu"]');
  await waitMode(page, 'menu');

  for (const [width, height] of [[360, 640], [844, 390], [768, 1024]]) {
    context = `fases ${width}x${height}`;
    await page.viewport(width, height, { touch: true });
    for (const lang of ['pt', 'en']) {
      await page.load(`${url}${QUERY.replace('lang=pt', `lang=${lang}`)}`);
      await open(true);
      await sleep(300);
      await layoutOk(page);
      await touchTargets(page);
      await page.shot(`fases-${width}-${lang}`);
    }
  }
  await page.eval('localStorage.clear()');
}

/** Defensores derrubados, missões, recruta de chefe e o modo Pesadelo. */
async function nights(browser, url) {
  context = 'missões e pesadelo';
  const page = await openPage(browser, url);
  await page.viewport(1366, 768);
  await page.load(`${url}${QUERY}`);
  const settled = () => page.until("!document.getElementById('queda').classList.contains('ativo')", 'transição concluída');
  const win = { stars: 1, converted: 40 };
  const save = { version: 3, campaignGeneration: 0, money: 0, upgrades: {}, best: { feira: win, porto: win, rio: win, paris: win }, settings: {}, specials: {} };
  await page.eval(`localStorage.setItem('breu.save', ${JSON.stringify(JSON.stringify(save))})`);
  await page.reload();
  await page.press('#menu [data-acao="fases"]');
  await waitMode(page, 'fases');
  check(await page.eval("document.getElementById('modos-fases').hidden"), 'Pesadelo escondido antes do fim da campanha');
  check(await page.eval("document.querySelectorAll('.fase[data-id=berlim] .fase-missao').length === 3"), 'a fase mostra as três missões');
  await page.press('.fase[data-id="berlim"]');
  await waitMode(page, 'jogando');
  await settled();

  // um zumbi de verdade encosta num vigia de verdade; a simulação faz o resto
  await page.eval(`(() => {
    const g = __bio.game, guard = g.actors.find((a) => a.role === 'guard');
    const civil = g.actors.find((a) => a.role === 'civil' && a.type === 'morador');
    window.__guard = guard.id;
    Object.assign(guard, { mode: 'reload', t: 90 });
    Object.assign(civil, { role: 'zombie', type: 'arrastado', mode: 'hunt', x: guard.x, y: guard.y, life: 1, target: guard.id, path: [] });
  })()`);
  await page.until("__bio.game.stats.guards === 1", 'duas mordidas derrubam o vigia', 9000);
  check(await page.eval("__bio.game.actors.find((a) => a.id === __guard)?.type === 'blindado'"), 'o vigia levanta blindado');
  check(await page.eval("document.querySelector('#manchete p').textContent.includes('derrubado')"), 'a manchete avisa');
  await page.shot('noites-vigia');
  await press(page, 'esc');
  await waitMode(page, 'pausa');
  check(await page.eval("document.querySelectorAll('#pausa-missoes li').length === 3"), 'a pausa acompanha as missões');
  await page.press('#pausa [data-acao="idioma"]');
  check(await page.eval("document.querySelector('#pausa-missoes li').textContent === 'Turn the boss, open'"), 'trocar o idioma na pausa traduz as missões');
  await page.press('#pausa [data-acao="idioma"]');
  await press(page, 'esc');
  await waitMode(page, 'jogando');
  await page.eval("Object.assign(__bio.game, { stars: 1, converted: 40, alertUnits: 179999 }); __bio.game.stats.boss = true; __bio.game.stats.guards = 3");
  await waitMode(page, 'resultado');
  await settled();
  check(await page.eval("[...document.querySelectorAll('#resultado-missoes li')].map((li) => li.className).join() === 'cumprida,cumprida,'"), 'o resultado marca as missões cumpridas');
  check(await page.eval("document.getElementById('resultado-premio').textContent === 'A Sentinela entrou para os seus especiais. O modo Pesadelo abriu na tela Fases.'"), 'o resultado anuncia recruta e Pesadelo');
  check(await page.eval("__bio.save.best.berlim.missions.join() === 'chefe,vigias' && __bio.save.specials.unlocked.join() === 'sentinela'"), 'missões e recruta ficam no save');
  await layoutOk(page);
  await page.shot('noites-resultado');
  await page.press('#resultado [data-acao="melhorias"]');
  await waitMode(page, 'melhorias');
  await settled();
  await page.press('[data-special="sentinela"] [data-acao="equipar-especial"]');
  await page.until("__bio.save.specials.equipped === 'sentinela'", 'recruta de chefe pode ser equipado');
  check(await page.eval("document.querySelector('[data-special=maestro] button').disabled"), 'chefe não recrutado não está à venda');
  await page.press('#melhorias [data-acao="voltar"]');
  await waitMode(page, 'resultado');
  await page.press('#resultado [data-acao="menu"]');
  await waitMode(page, 'menu');
  await settled();

  await page.press('#menu [data-acao="fases"]');
  await waitMode(page, 'fases');
  await page.press('#modos-fases [data-id="pesadelo"]');
  check(await page.eval("[...document.querySelectorAll('.fase')].map((b) => b.disabled).join() === 'false,true,true,true,true'"), 'Pesadelo começa pela Feira');
  await page.press('.fase[data-id="feira"]');
  await waitMode(page, 'jogando');
  await settled();
  check(await page.eval("__bio.game.level.nightmare === true && __bio.game.level.guards.length === 4"), 'a partida usa a fase do Pesadelo');
  await page.eval('Object.assign(__bio.game, { stars: 1, converted: 33, alertUnits: 179999 })');
  await waitMode(page, 'resultado');
  await settled();
  check(await page.eval("__bio.save.best['feira:pesadelo'].converted === 33 && __bio.save.best.feira.converted === 40"), 'recorde separado da campanha');
  check(await page.eval("document.getElementById('b-proxima').textContent.includes('Porto da Brisa')"), 'a próxima do Pesadelo é o Porto');
  await page.press('#b-proxima');
  await waitMode(page, 'jogando');
  check(await page.eval("__bio.game.level.id === 'porto' && __bio.game.level.nightmare === true"), 'avançar continua no Pesadelo');
  await settled();
  await press(page, 'esc');
  await waitMode(page, 'pausa');
  await page.press('#pausa [data-acao="menu"]');
  await waitMode(page, 'menu');
  check(await page.eval("document.getElementById('mapas').textContent.includes('Pesadelo')"), 'o menu diz em que modo está');
  await settled();

  // última fase do Pesadelo
  await page.eval(`(() => { const s = structuredClone(__bio.save); for (const id of ['feira', 'porto', 'rio', 'paris']) s.best[id + ':pesadelo'] = { stars: 1, converted: 50 }; localStorage.setItem('breu.save', JSON.stringify(s)); })()`);
  await page.reload();
  await page.press('#menu [data-acao="fases"]');
  await waitMode(page, 'fases');
  await page.press('#modos-fases [data-id="pesadelo"]');
  await page.press('.fase[data-id="berlim"]');
  await waitMode(page, 'jogando');
  await settled();
  await page.eval('Object.assign(__bio.game, { stars: 1, converted: 50, alertUnits: 179999 })');
  await waitMode(page, 'resultado');
  await settled();
  check(await page.eval("document.getElementById('resultado-titulo').textContent === 'Pesadelo vencido' && document.getElementById('b-proxima').hidden"), 'o fim do Pesadelo tem título próprio');
  await page.press('#resultado [data-acao="menu"]');
  await waitMode(page, 'menu');
  check(await page.eval("__bio.level.id === 'feira' && !__bio.level.nightmare"), 'depois do Pesadelo o menu volta à campanha');
  await settled();

  for (const [width, height] of [[360, 640], [844, 390]]) {
    context = `missões e pesadelo ${width}x${height}`;
    await page.viewport(width, height, { touch: true });
    for (const lang of ['pt', 'en']) {
      await page.load(`${url}${QUERY.replace('lang=pt', `lang=${lang}`)}`);
      await page.press('#menu [data-acao="fases"]', true);
      await waitMode(page, 'fases');
      await page.press('#modos-fases [data-id="pesadelo"]', true);
      await sleep(200);
      await layoutOk(page);
      await touchTargets(page);
      await page.shot(`noites-${width}-${lang}`);
    }
  }
  await page.eval('localStorage.clear()');
}

/** Dados do site bloqueados: o jogo roda, avisa que não salva e guarda tudo na memória da sessão. */
async function blockedStorage(browser, url) {
  context = 'armazenamento bloqueado';
  const page = await openPage(browser, url);
  await page.viewport(1366, 768);
  await page.send('Page.addScriptToEvaluateOnNewDocument', { source: "Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('bloqueado', 'SecurityError'); } });" });
  await page.load(`${url}${QUERY}`);
  await page.press('#menu [data-acao="configuracoes"]');
  const sounds = [];
  for (let i = 0; i < 3; i++) {
    await page.press('#configuracoes [data-acao="som"]');
    await sleep(80);
    sounds.push(await page.eval('__bio.save.settings.sound'));
  }
  check(sounds.join() === 'false,true,false', 'o som desliga e liga de novo', sounds.join());
  await press(page, 'esc');
  await page.press('#menu [data-acao="jogar"]');
  await waitMode(page, 'jogando');
  await page.eval('__bio.game.stars = 1; __bio.game.converted = 24; __bio.game.alertUnits = 179999');
  await waitMode(page, 'resultado');
  await page.until("!document.getElementById('queda').classList.contains('ativo')", 'transição concluída');
  check(await page.eval("document.getElementById('resultado-aviso').textContent !== ''"), 'o resultado avisa que não salvou');
  const gained = await page.eval('__bio.gained');
  await page.press('#resultado [data-acao="menu"]');
  await waitMode(page, 'menu');
  check(gained > 0 && await page.eval('__bio.save.money') === gained, 'o dinheiro da sessão continua no caixa');
  check(await page.eval("__bio.level.id === 'porto'"), 'a vitória abre a fase seguinte nesta sessão');
}

async function campaign(browser,url) {
  context='campanha inicial';
  const page=await openPage(browser,url);
  await page.viewport(1366,768);
  await page.load(`${url}${QUERY}`);
  await page.eval("localStorage.clear();localStorage.setItem('bioheart.level.v1','rio')");
  await page.reload();
  const checkStage=async(id,n,where='menu')=>{
    check(await page.eval(`__bio.level.id==='${id}' && __bio.mode==='${where}'`),'fase correta: '+id);
    if(where==='menu'){
      check(await page.eval(`document.querySelectorAll('#mapas button').length===0 && document.getElementById('mapas').textContent.includes('Fase ${n} de 5')`),'menu tem progresso e não um seletor livre');
      check(await page.eval("!/estrelas|convertidos?/.test(document.getElementById('recorde').textContent)"),'menu não exibe desempenho bruto');
    }
  };
  const transitionDone=()=>page.until("!document.getElementById('queda').classList.contains('ativo')",'transição concluída');
  const startGame=async(id,n)=>{
    await page.press('#menu [data-acao="jogar"]');
    await waitMode(page,'jogando');await transitionDone();await checkStage(id,n,'jogando');
  };
  const resultScreen=async(id,n,won,next,complete=false)=>{
    await waitMode(page,'resultado');await transitionDone();
    check(await page.eval(`__bio.game.level.id==='${id}' && __bio.game.status==='${won?'won':'lost'}'`),'resultado corresponde à fase e ao desfecho');
    check(await page.eval(`document.getElementById('resultado-titulo').textContent==='${won?(complete?'Campanha concluída':'Bairro tomado'):'Surto contido'}' && document.getElementById('resultado-texto').textContent==='Fase ${n} de 5'`),'resultado mostra desfecho e etapa, não pontuação');
    check(await page.eval("!document.getElementById('postes') || !document.getElementById('postes').getClientRects().length"),'estrelas não são visíveis');
    check(await page.eval("['painel','manchete'].every(id=>{const el=document.getElementById(id);return !el.getClientRects().length || getComputedStyle(el).visibility==='hidden'})"),'resultado esconde também a HUD antiga e as contagens ao fundo');
    check(await page.eval("!/estrelas?|convertidos?|[0-9]+\\s*de\\s*[0-9]+\\s+infectados/i.test(document.getElementById('resultado').innerText)"),'resultado não exibe contagens brutas');
    const button=await page.eval("({hidden:document.getElementById('b-proxima').hidden, text:document.getElementById('b-proxima').textContent})");
    check(next ? !button.hidden && button.text.includes(next) : button.hidden,'próxima fase só aparece quando disponível',button.text);
    await page.shot('camp-'+id+'-'+(won?'vitoria':'derrota')+(complete?'-final':''));
  };
  const bank=()=>page.eval('__bio.save.money');
  const forceOutcome=async(won)=>{
    await page.eval(`__bio.game.stars=${won?1:0};__bio.game.converted=${won?'__bio.game.level.stars[0]':'0'};__bio.game.alertUnits=179999;`);
    await waitMode(page,'resultado');await transitionDone();
  };
  const goMenu=async()=>{
    await page.press('#resultado [data-acao="menu"]');await waitMode(page,'menu');await transitionDone();
  };
  const checkRecord=async(id,stars)=>check(await page.eval(`(__bio.save.best['${id}']?.stars??0)===${stars}`),'progresso interno persistido de '+id);

  await checkStage('feira',1);
  await page.press('#menu [data-acao="idioma"]');
  check(await page.eval("document.getElementById('mapas').textContent.includes('1')&&document.getElementById('mapas').textContent.includes('5')&&__bio.lang==='en'&&document.querySelectorAll('#mapas button').length===0"),'progresso também disponível em inglês');
  await page.press('#menu [data-acao="idioma"]');
  await startGame('feira',1);
  await forceOutcome(false);await resultScreen('feira',1,false,null);await checkRecord('feira',0);
  await page.press('#b-denovo');await waitMode(page,'jogando');await transitionDone();await checkStage('feira',1,'jogando');
  const cashBefore=await bank();
  await finishEarly(page,'mouse');await resultScreen('feira',1,true,'Porto da Brisa');
  await checkRecord('feira',1);
  check(await bank()===cashBefore+await page.eval('__bio.gained'),'recompensa de vitória paga uma vez');

  // Layout nos dois telefones enquanto há opções de avançar/repetir/menu.
  for(const [w,h] of [[360,640],[844,390]]){
    await page.viewport(w,h,{dpr:2,touch:true});await sleep(150);
    await layoutOk(page);await touchTargets(page);
    await page.locate('#b-proxima');await page.locate('#b-denovo');
    await page.shot('camp-mobile-'+w+'x'+h);
  }
  await page.viewport(1366,768);await sleep(100);
  await page.press('#b-proxima');await waitMode(page,'jogando');await transitionDone();await checkStage('porto',2,'jogando');
  check(await page.eval('__bio.game.totalCivilians===62'),'Porto carrega atores próprios');
  await page.shot('camp-porto-personagens');
  const portoCash=await bank();
  await forceOutcome(false);await resultScreen('porto',2,false,null);await checkRecord('porto',0);
  check(await bank()===portoCash+await page.eval('__bio.gained'),'derrota não duplica recompensa');
  await goMenu();await checkStage('porto',2);
  await page.reload();await checkStage('porto',2);
  await startGame('porto',2);
  await forceOutcome(true);await resultScreen('porto',2,true,'Orla do Rio');await checkRecord('porto',1);
  await goMenu();await checkStage('rio',3);
  await page.reload();await checkStage('rio',3);
  await startGame('rio',3);
  check(await page.eval('__bio.game.totalCivilians===71'),'Rio carrega atores próprios');
  await page.shot('camp-rio-personagens');
  await forceOutcome(true);await resultScreen('rio',3,true,'Paris');await checkRecord('rio',1);
  await goMenu();await checkStage('paris',4);await page.reload();await checkStage('paris',4);
  await startGame('paris',4);await forceOutcome(true);await resultScreen('paris',4,true,'Berlim');await checkRecord('paris',1);
  await page.press('#b-proxima');await waitMode(page,'jogando');await transitionDone();await checkStage('berlim',5,'jogando');
  await forceOutcome(true);await resultScreen('berlim',5,true,null,true);await checkRecord('berlim',1);
  const allWon=await page.eval('JSON.stringify(__bio.save.best)');
  const bankWon=await bank();
  await page.press('#b-denovo');await waitMode(page,'jogando');await transitionDone();
  await press(page,'esc');await waitMode(page,'pausa');
  await page.press('#pausa [data-acao="menu"]');await waitMode(page,'menu');await transitionDone();
  await checkStage('feira',1);
  check(await page.eval("/Repetir campanha/.test(document.getElementById('mapas').textContent)"),'campanha concluída permite replay');
  check(await page.eval('JSON.stringify(__bio.save.best)')===allWon&&await bank()===bankWon,'replay preserva vitórias e dinheiro');
  await startGame('feira',1);await page.shot('camp-feira-personagens');
  await forceOutcome(true);await resultScreen('feira',1,true,'Porto da Brisa');
  await page.press('#b-proxima');await waitMode(page,'jogando');await transitionDone();await checkStage('porto',2,'jogando');

  // Save antigo v1 com vitórias fora de ordem: não apagar histórico por causa do seletor antigo.
  context='migração';
  const legacy={version:1,samples:123,upgrades:{fuse:1,strain:2,longdark:1,dose:1},best:{feira:{stars:1,converted:24},rio:{stars:2,converted:51}},settings:{sound:true,motion:true}};
  await page.eval(`localStorage.setItem('breu.save',${JSON.stringify(JSON.stringify(legacy))});localStorage.setItem('bioheart.level.v1','rio')`);
  await page.reload();await checkStage('porto',2);
  check(await page.eval(`__bio.save.version===3 && __bio.save.money===123 && JSON.stringify(__bio.save.upgrades)===${JSON.stringify(JSON.stringify({...legacy.upgrades,rastroDenso:0,olfato:0,presa:0,saque:0}))}`),'save v1 migra dinheiro e melhorias sem perda');
  await startGame('porto',2);
  await forceOutcome(true);await resultScreen('porto',2,true,'Paris');
  check(await page.eval('__bio.save.best.feira.stars===1 && __bio.save.best.rio.stars===2 && __bio.save.best.porto.stars===1 && JSON.parse(localStorage.getItem("breu.save")).version===3'),'vitória antiga fora de ordem preservada e save v3 gravado');

  // folhas são geradas pelo mesmo código de sprites do jogo
  for(const theme of ['porto','rio','paris','berlim']){
    const sprite=await page.eval(`import('/src/render/sprites.js').then(m=>m.contactSheet(5,'${theme}').toDataURL())`);
    await writeFile(path.join(SHOTS,'camp-sprites-'+theme+'.png'),Buffer.from(sprite.split(',')[1],'base64'));
  }
  // Não deixar o save de migração contaminar os roteiros seguintes da suíte.
  await page.eval('localStorage.clear()');
}

/** Loja de especiais no navegador real: migração, erro de storage, duplicata, equipamento e dose. */
async function specialShop(browser,url) {
  context='especiais';
  const page=await openPage(browser,url);
  await page.viewport(1366,768);
  await page.load(`${url}${QUERY}`);
  check(await page.eval(`(async()=>{
    await document.fonts.ready;
    return document.fonts.check('18px Creepster') && [...document.fonts].some(f=>f.family.includes('Creepster') && f.status==='loaded');
  })()`),'fonte Creepster local foi carregada (não apenas fallback)');
  const legacy={version:2,money:150,upgrades:{fuse:1,strain:1,longdark:0,dose:1},
    best:{feira:{stars:1,converted:24}},settings:{sound:true,motion:true}};
  const v1={...legacy,version:1,samples:150};delete v1.money;
  await page.eval(`localStorage.clear();localStorage.setItem('breu.save',${JSON.stringify(JSON.stringify(v1))})`);
  await page.reload();
  check(await page.eval("__bio.save.version===3 && __bio.save.money===150 && __bio.save.upgrades.dose===1 && __bio.save.best.feira.stars===1 && __bio.save.specials.equipped===null"),'v1 migra saldo, melhorias e campanha sem desbloquear especiais');
  await page.eval(`localStorage.clear();localStorage.setItem('breu.save',${JSON.stringify(JSON.stringify(legacy))})`);
  await page.reload();
  check(await page.eval("__bio.save.version===3 && __bio.save.money===150 && !__bio.save.specials.unlocked.length && __bio.save.specials.equipped===null && __bio.level.id==='porto'"),'save v2 migra para v3 sem inventar especiais nem perder campanha');
  const original=await page.eval('JSON.stringify({best:__bio.save.best,upgrades:__bio.save.upgrades,settings:__bio.save.settings})');
  const snapshot=()=>page.eval("JSON.stringify(__bio.save)");
  const disk=()=>page.eval("localStorage.getItem('breu.save')");
  const openShop=async()=>{
    await page.press('#menu [data-acao="melhorias"]');await waitMode(page,'melhorias');
    await page.until("!document.getElementById('queda').classList.contains('ativo')",'transição para loja concluída');
  };
  await openShop();
  const buy='#lista-especiais [data-special="touro"] [data-acao="comprar-especial"]';
  const equip='#lista-especiais [data-special="touro"] [data-acao="equipar-especial"]';
  check(await page.eval(`document.querySelectorAll('#lista-especiais [data-special]').length===8 && !document.querySelector('${buy}').disabled`),'catálogo contém três especiais à venda e cinco de chefe, Touro disponível por saldo exato');
  check(await page.eval("[...document.querySelectorAll('#lista-especiais [data-special] img')].length===8 && [...document.querySelectorAll('#lista-especiais [data-special] img')].every(img=>img.complete&&img.naturalWidth>0&&img.src.startsWith('data:image/'))"),'retratos de cápsula locais carregam');
  await page.shot('special-01-loja');
  await page.viewport(360,640,{dpr:2,touch:true});await sleep(150);
  await layoutOk(page);await touchTargets(page);await page.locate(buy);
  await page.shot('special-01-loja-mobile');
  await page.viewport(1366,768);await sleep(120);
  // Falha controlada apenas no perfil de QA: a escrita não pode cobrar/desbloquear.
  const before=await snapshot(), beforeDisk=await disk();
  await page.eval("window.__qaSaveSet=Storage.prototype.setItem;Storage.prototype.setItem=function(key,value){if(key==='breu.save')throw new Error('QA quota');return window.__qaSaveSet.call(this,key,value)}");
  await page.press(buy);
  await page.until("document.getElementById('aviso-melhorias').textContent.length>0",'erro de armazenamento informado pela loja');
  check(await snapshot()===before && await disk()===beforeDisk,'escrita recusada não altera saldo nem desbloqueios');
  await page.eval("Storage.prototype.setItem=window.__qaSaveSet;delete window.__qaSaveSet");

  // Dispara duas ações de compra do mesmo botão antes de atualizar o DOM.
  await page.eval(`(()=>{const b=document.querySelector('${buy}');b.click();b.click()})()`);
  await page.until("__bio.save.money===0 && __bio.save.specials.unlocked.length===1 && __bio.save.specials.unlocked[0]==='touro' && __bio.save.specials.equipped===null",'dois eventos de compra debitam R$150 uma vez e não equipam');
  await sleep(200);
  check(await page.eval("JSON.parse(localStorage.getItem('breu.save')).version===3 && JSON.parse(localStorage.getItem('breu.save')).money===0"),'compra persistida atomicamente em v3');
  check(await page.eval("[...document.querySelectorAll('#lista-especiais [data-acao=comprar-especial]')].length===7 && [...document.querySelectorAll('#lista-especiais [data-acao=comprar-especial]')].every(b=>b.disabled)"),'demais compras insuficientes continuam desabilitadas');
  await page.press(equip);
  await page.until("__bio.save.specials.equipped==='touro' && __bio.save.money===0",'equipar não custa dinheiro');
  await page.shot('special-02-equipado');
  await page.reload();
  check(await page.eval("__bio.save.specials.equipped==='touro' && __bio.save.specials.unlocked.join()==='touro' && __bio.save.money===0 && __bio.level.id==='porto'"),'equipamento e campanha persistem no reload');
  check(await page.eval('JSON.stringify({best:__bio.save.best,upgrades:__bio.save.upgrades,settings:__bio.save.settings})')===original,'loja não altera histórico nem melhorias/configurações');
  await openShop();
  await page.press(equip);
  await page.until("__bio.save.specials.equipped===null && __bio.save.money===0",'desequipar retorna dose normal sem custo');
  await page.press(equip);
  await page.until("__bio.save.specials.equipped==='touro' && __bio.save.money===0",'reequipar não recobra especial');
  await page.press('#melhorias [data-acao="voltar"]');await waitMode(page,'menu');
  await page.press('#menu [data-acao="jogar"]');await waitMode(page,'jogando');
  await page.until("!document.getElementById('queda').classList.contains('ativo')",'transição para partida concluída');
  check(await page.eval("__bio.game.specialId==='touro' && !__bio.game.specialUsed && __bio.game.money===0 && __bio.game.level.id==='porto'"),'especial preparado em missão seguinte, sem bônus oculto de saldo');
  const beforeDose=(await read(page)).doses;
  const first=await bestCivil(page);
  check(!!first,'civil visível para primeira dose');
  const civilType=await page.eval(`__bio.game.actors.find(a=>a.id===${first.id}).type`);
  await letter(page,'G');
  check(await page.eval("__bio.aim==='special'"),'G arma explicitamente a dose especial');
  await page.click(first.x,first.y);
  await page.until(`__bio.game.specialUsed&&__bio.game.actors.some(a=>a.id===${first.id}&&a.specialId==='touro'&&a.type==='brutamontes')&&__bio.game.doses===${beforeDose-1}`,'primeira dose válida produz um Touro e custa só uma dose');
  check(await page.eval(`__bio.tag===null && !__bio.game.actors.some(a=>a.name&&document.querySelector('#manchete p').textContent.includes(a.name))`),'sem etiqueta ou nome pessoal em campo');
  check(await page.eval(`(async()=>{const{t}=await import('/src/ui/i18n.js');return document.querySelector('#manchete p').textContent.includes(t('type.'+${JSON.stringify(civilType)}))})()`),'manchete preserva categoria civil original');
  await page.shot('special-03-primeira-dose');
  const second=await bestCivil(page);
  if(check(!!second,'civil disponível para segunda dose')){
    const count=(await read(page)).doses;
    await page.click(second.x,second.y);
    await page.until(`__bio.game.doses===${count-1} && __bio.game.actors.some(a=>a.id===${second.id}&&a.role==='zombie')`,'segunda dose converte normalmente');
    check(await page.eval(`__bio.game.specialUsed && !__bio.game.actors.find(a=>a.id===${second.id})?.specialId && __bio.game.actors.filter(a=>a.specialId).length<=1`),'nenhum segundo recrutamento especial na mesma fase');
  }
  // Medidor/HUD ativos também precisam caber em telefone, antes de ocultá-los no Lab.
  await page.viewport(360,640,{dpr:2,touch:true});await sleep(160);
  await layoutOk(page);await touchTargets(page);
  await page.shot('special-03-hud-mobile');
  await page.viewport(1366,768);await sleep(160);
  // Loja de mutações durante gameplay, em desktop e telefone.
  await letter(page,'V');await waitMode(page,'evoluir');
  check(await page.eval("!!document.querySelector('.evo-amostra')?.getClientRects().length"),'Lab apresenta amostra e opções de mutação');
  check(await page.eval("['painel','manchete'].every(id=>{const el=document.getElementById(id);return !el.getClientRects().length || getComputedStyle(el).visibility==='hidden'})"),'Lab não deixa HUD duplicada visível atrás');

  await layoutOk(page);await page.shot('special-04-lab');
  await page.viewport(360,640,{dpr:2,touch:true});await sleep(160);
  await layoutOk(page);await touchTargets(page);
  await page.locate('#evoluir [data-acao="voltar"]');
  await page.shot('special-04-lab-mobile');
  await page.eval('localStorage.clear()');
}

/** Configurações reais, sliders nativos e sinal de áudio (Chrome mudo para não tocar na máquina). */
async function settingsProbe(browser,url) {
  context='configurações';
  const page=await openPage(browser,url);
  const instrument=()=>{
    const taps=[];
    const connect=AudioNode.prototype.connect;
    AudioNode.prototype.connect=function(dest,...args){
      const result=connect.call(this,dest,...args);
      if(dest instanceof AudioDestinationNode){
        const analyser=this.context.createAnalyser();analyser.fftSize=2048;
        connect.call(this,analyser);taps.push(analyser);
      }
      return result;
    };
    window.__qaMeasure=async(seconds)=>{
      let peak=0,rmsMax=0,active=0,samples=0;
      const until=performance.now()+seconds*1000;
      while(performance.now()<until){
        let rms=0;
        for(const a of taps){
          const buf=new Float32Array(a.fftSize);a.getFloatTimeDomainData(buf);
          let sum=0;for(const n of buf){sum+=n*n;peak=Math.max(peak,Math.abs(n))}
          rms=Math.max(rms,Math.sqrt(sum/buf.length));
        }
        rmsMax=Math.max(rmsMax,rms);active+=Number(rms>0.0002);samples++;
        await new Promise(r=>setTimeout(r,20));
      }
      return {peak,rmsMax,active,samples,taps:taps.length};
    };
  };
  await page.send('Page.addScriptToEvaluateOnNewDocument',{source:'('+instrument.toString()+')()'});
  await page.viewport(1366,768);await page.load(`${url}${QUERY}`);
  const fixture={version:2,money:123,upgrades:{fuse:1,strain:0,longdark:0,dose:1},
    best:{feira:{stars:1,converted:24}},settings:{sound:true,motion:true}};
  await page.eval(`localStorage.clear();localStorage.setItem('breu.save',${JSON.stringify(JSON.stringify(fixture))})`);
  await page.reload();
  const save=()=>page.eval('__bio.save');
  const measure=seconds=>page.eval(`__qaMeasure(${seconds})`);
  const open=async(where)=>{
    await page.press(`#${where} [data-acao="configuracoes"]`);await waitMode(page,'configuracoes');
  };
  const soundButton='#configuracoes [data-acao="som"]',musicButton='#configuracoes [data-acao="musica"]',motionButton='#configuracoes [data-acao="movimento"]';
  const slider=async(id,code,vk,key=code)=>{
    await page.eval(`document.getElementById('${id}').focus()`);
    await page.key(code,{key,vk});
  };
  const verifyVolume=async(id,key,value)=>{
    const label=id==='volume-musica'?'valor-musica':'valor-efeitos';
    await page.until(`document.getElementById('${id}').valueAsNumber===${value} && document.getElementById('${label}').value==='${value}%' && __bio.save.settings.${key}===${value} && JSON.parse(localStorage.getItem('breu.save')).settings.${key}===${value} && JSON.parse(localStorage.getItem('breu.save')).version===3`,'slider, rótulo e save v3 concordam em '+value+'% ('+key+')');
  };
  const audible=(m,what)=>check(m.rmsMax>0.0002&&m.peak<1,what,JSON.stringify(m));
  const silent=(m,what)=>check(m.peak<0.0002,what,JSON.stringify(m));
  check(await page.eval("__bio.save.version===3&&__bio.save.settings.musicVolume===70&&__bio.save.settings.effectsVolume===80"),'save legado recebe defaults 70/80 sem perder valores antigos');
  check(await page.eval("!document.querySelector('#menu [data-acao=som], #menu [data-acao=musica], #menu [data-acao=movimento]')"),'menu não repete controles de configuração');
  await open('menu');
  check(await page.eval("document.activeElement.id==='volume-musica'"),'abertura foca o primeiro slider nativo');
  await page.shot('settings-01-desktop');
  await slider('volume-musica','Home',36);await verifyVolume('volume-musica','musicVolume',0);
  await slider('volume-musica','ArrowRight',39);await verifyVolume('volume-musica','musicVolume',1);
  await slider('volume-musica','Home',36);await verifyVolume('volume-musica','musicVolume',0);
  await slider('volume-efeitos','Home',36);await verifyVolume('volume-efeitos','effectsVolume',0);
  await sleep(500);silent(await measure(0.75),'dois sliders em zero produzem silêncio');
  await slider('volume-musica','End',35);await verifyVolume('volume-musica','musicVolume',100);
  await sleep(500);audible(await measure(2),'música audível a 100% com efeitos a zero');
  await page.press(musicButton);
  check(await page.eval("localStorage.getItem('bioheart.music.v1')==='off'&&document.querySelector('#configuracoes [data-acao=musica]').getAttribute('aria-pressed')==='false'"),'mute só de música salvo');
  await sleep(550);silent(await measure(0.65),'mute só música com efeitos zero silencia');
  await slider('volume-efeitos','End',35);await verifyVolume('volume-efeitos','effectsVolume',100);
  await page.eval('window.__qaCapture=__qaMeasure(1.3);true');
  await page.press(motionButton);
  audible(await page.eval('__qaCapture'),'efeito real de interface continua audível com música mutada');
  await page.press(motionButton); // restaura movimento antes da verificação de persistência
  await page.press(musicButton);
  await page.press(soundButton);
  await page.until("!__bio.save.settings.sound&&!JSON.parse(localStorage.getItem('breu.save')).settings.sound",'mute geral salva estado');
  await sleep(600);silent(await measure(0.8),'mute geral silencia mesmo com ambos volumes a 100%');
  await page.reload();await open('menu');
  const reloaded=await save();
  check(reloaded.settings.musicVolume===100&&reloaded.settings.effectsVolume===100&&!reloaded.settings.sound,'os dois volumes e mute sobrevivem ao reload');
  check(reloaded.money===123&&reloaded.upgrades.fuse===1&&reloaded.best.feira.stars===1,'configuração não altera saldo, upgrades nem campanha');
  await page.viewport(360,640,{dpr:2,touch:true});await sleep(160);
  await layoutOk(page);await touchTargets(page);await page.locate('#volume-musica');await page.locate('#volume-efeitos');
  await page.shot('settings-02-mobile');
  await page.viewport(844,390,{dpr:2,touch:true});await sleep(160);
  await layoutOk(page);await touchTargets(page);await page.locate('#volume-musica');await page.locate('#volume-efeitos');
  await page.shot('settings-03-landscape');
  await page.viewport(1366,768);await sleep(150);
  await press(page,'esc');await waitMode(page,'menu');
  await page.press('#menu [data-acao="jogar"]');await waitMode(page,'jogando');
  await page.until("!document.getElementById('queda').classList.contains('ativo')",'transição de entrada termina antes de abrir pausa');
  await press(page,'p');await waitMode(page,'pausa');
  const tick=await page.eval('__bio.game.tick');
  check(await page.eval("!document.querySelector('#pausa [data-acao=som], #pausa [data-acao=musica]')"),'pausa também centraliza configuração');
  await open('pausa');
  await slider('volume-efeitos','ArrowDown',40);await verifyVolume('volume-efeitos','effectsVolume',99);
  check(await page.eval(`__bio.mode==='configuracoes'&&__bio.game.tick===${tick}`),'seta nativa do slider não navega nem avança simulação');
  await page.press('#configuracoes [data-acao="voltar"]');await waitMode(page,'pausa');
  check(await page.eval(`__bio.game.tick===${tick}`),'Voltar retorna à mesma pausa sem avançar');
  await open('pausa');await press(page,'esc');await waitMode(page,'pausa');
  check(await page.eval(`__bio.game.tick===${tick}`),'Escape também retorna à pausa');
  await press(page,'esc');await waitMode(page,'jogando');
  await letter(page,'M');
  await page.until("__bio.save.settings.sound&&JSON.parse(localStorage.getItem('breu.save')).settings.sound",'M no jogo ainda alterna o mute geral');
  await page.eval('localStorage.clear()');
}
async function releaseProbe(browser,url) {
  let before=passed,bad=failures.length;
  try{await specialShop(browser,url)}catch(e){check(false,'roteiro especiais interrompido',e.message)}
  console.log('Especiais: '+(passed-before)+' aprovados, '+(failures.length-bad)+' falhas');
  before=passed;bad=failures.length;
  try{await settingsProbe(browser,url)}catch(e){check(false,'roteiro configurações interrompido',e.message)}
  console.log('Configurações: '+(passed-before)+' aprovados, '+(failures.length-bad)+' falhas');
}


/** Aceitação 0.4: todas as escritas de fixture ficam no perfil isolado de QA. */
async function v040(browser, url) {
  const page=await openPage(browser,url);
  const idle=()=>page.until("!document.getElementById('queda').classList.contains('ativo')",'transição concluída');
  const click=async(sel,where=null,touch=false)=>{await page.press(sel,touch);if(where){await waitMode(page,where);await idle()}};
  const stored=()=>page.eval("localStorage.getItem('breu.save')");
  const snap=()=>page.eval("JSON.stringify(__bio.save)");
  const exact=(value)=>JSON.stringify(JSON.stringify(value));
  const config='#configuracoes [data-acao="nova-campanha"]';
  const visible=(sel)=>page.eval('(()=>{const e=document.querySelector('+JSON.stringify(sel)+');return !!e&&e.getClientRects().length>0&&!e.closest("[hidden]")})()');
  const turnSettings=async(where)=>click('#'+where+' [data-acao="configuracoes"]','configuracoes');
  const back=async(where)=>click('#configuracoes [data-acao="voltar"]',where);
  const dialog=async(accept)=>{
    let active=true,timer;
    const response=new Promise((resolve,reject)=>{
      timer=setTimeout(()=>reject(new Error('não surgiu diálogo de confirmação')),4500);
      browser.on(({method,params})=>{
        if(!active||method!=='Page.javascriptDialogOpening')return;
        active=false;clearTimeout(timer);
        check(params.type==='confirm'&&params.message.trim().length>10,'reset usa confirmação explícita');
        page.send('Page.handleJavaScriptDialog',{accept}).then(()=>resolve(params.message),reject);
      });
    });
    try{
      const [,message]=await Promise.all([page.press(config),response]);
      console.log('diálogo: '+message);
      return message;
    }finally{active=false;clearTimeout(timer)}
  };
  context='0.4 menu e migração';
  await page.viewport(1366,768);
  await page.load(url+NO_LANG);
  await page.eval('localStorage.clear()');
  const oldRanks={fuse:1,strain:2,longdark:1,dose:1};
  const oldBest={feira:{stars:1,converted:24},porto:{stars:1,converted:30},rio:{stars:2,converted:44}};
  const oldSettings={sound:false,motion:true,musicVolume:37,effectsVolume:89};
  const legacy={version:3,money:700,upgrades:oldRanks,best:oldBest,settings:oldSettings,specials:{unlocked:['touro'],equipped:'touro'}};
  const migration=await page.eval('(async()=>{const {loadSave,UPGRADES}=await import("/src/persist/save.js");const s='+JSON.stringify(legacy)+';return [1,2,3].map(version=>{let old={...s,version,samples:s.money};const x=loadSave({getItem:()=>JSON.stringify(old)});return {x,ids:UPGRADES.map(u=>u.id)}})})()');
  for(let i=0;i<migration.length;i++){
    const {x,ids}=migration[i];
    check(x.version===3&&x.money===legacy.money&&JSON.stringify(x.best)===JSON.stringify(oldBest)&&Object.entries(oldRanks).every(([key,v])=>x.upgrades[key]===v)&&ids.includes('rastroDenso')&&ids.includes('olfato')&&x.upgrades.rastroDenso===0&&x.upgrades.olfato===0,'save v'+(i+1)+' preserva antigos e migra os novos para zero');
    check(JSON.stringify(x.settings)===JSON.stringify(oldSettings)&&x.specials.equipped===(i===2?'touro':null),'save v'+(i+1)+' preserva preferências e apenas o equipamento válido');
  }
  await page.eval("localStorage.setItem('breu.save',"+exact(legacy)+");localStorage.setItem('bioheart.lang','pt');localStorage.setItem('bioheart.music.v1','off')");
  await page.reload();
  check(await page.eval("__bio.level.id==='paris'&&__bio.save.upgrades.olfato===0&&__bio.save.upgrades.rastroDenso===0"),'save legado real retoma Paris, novos ranks zero');
  await layoutOk(page);await titleSize(page);
  check(await page.eval("(async()=>{await document.fonts.ready;return ['Creepster','BioPixel'].every(name=>document.fonts.check('18px '+name)&&[...document.fonts].some(f=>f.family.includes(name)&&f.status==='loaded'))})()"),'fontes locais realmente carregadas');
  const camera="(()=>{const img=document.querySelector('#camera-specimen'),num=document.querySelector('#camera-number'),svg=document.querySelector('#camera-original');return img&&num&&svg?{src:img.hidden?'':img.src,num:num.textContent,svg:!svg.hasAttribute('hidden'),ok:img.hidden?!svg.hasAttribute('hidden'):img.complete&&img.naturalWidth>0}:null})()";
  const home=await page.eval(camera);
  check(home?.ok&&home.svg&&home.num.trim()==='CAM 01','câmera inicial contém gravação SVG local');
  await page.shot('v040-menu-inicial');
  if(home){
    await page.until('('+camera+')?.num!=='+JSON.stringify(home.num),'câmera troca de imagem sob o relógio real',8000);
    await page.until('('+camera+')?.ok===true','retrato alternado foi decodificado');
    const next=await page.eval(camera);
    check(next?.ok&&!next.svg&&next.src.startsWith('data:image/')&&next.num!==home.num,'câmera troca personagem e número, retrato local carregado');
    await page.shot('v040-menu-personagem2');
  }
  // Preferência de movimento reduzido deve congelar a câmera na primeira imagem.
  await turnSettings('menu');
  await page.press('#configuracoes [data-acao="movimento"]');
  await page.until("!__bio.save.settings.motion&&!JSON.parse(localStorage.getItem('breu.save')).settings.motion",'movimento reduzido pela configuração');
  await back('menu');
  await sleep(600);
  const still=await page.eval(camera);
  await sleep(5600);
  check(still?.svg&&still.num.trim()==='CAM 01'&&JSON.stringify(await page.eval(camera))===JSON.stringify(still),'câmera volta à gravação 01 e não gira em movimento reduzido');
  await turnSettings('menu');await page.press('#configuracoes [data-acao="movimento"]');await page.until("__bio.save.settings.motion&&JSON.parse(localStorage.getItem('breu.save')).settings.motion",'movimento normal restaurado e persistido');await back('menu');
  await page.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'reduce'}]});
  await sleep(500);const systemStill=await page.eval(camera);
  await sleep(5600);
  check(systemStill?.svg&&systemStill.num.trim()==='CAM 01'&&JSON.stringify(await page.eval(camera))===JSON.stringify(systemStill),'câmera respeita também preferência reduzida do sistema');
  await page.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-motion',value:'no-preference'}]});
  context='0.4 tutorial';
  const tutorial=async(lang,width,height,touch=false)=>{
    await page.viewport(width,height,{dpr:touch?2:1,touch});
    await click('#menu [data-acao="como"]','como',touch);
    check(await page.eval("!!document.querySelector('#como .tutorial-acoes')&&!!document.querySelector('#como .tutorial-ameacas')&&!!document.querySelector('#como .tutorial-poderes')"),'tutorial reestruturado ações, ameaças, poderes');
    check(await page.eval("(()=>{const t=document.getElementById('como').innerText;return "+(lang==='pt'?"/Rastro/.test(t)&&/Frenesi/.test(t)&&/Especial/i.test(t)":"/Trail/i.test(t)&&/Frenzy/i.test(t)&&/Special/i.test(t)")+"&&!/how\\.[A-Za-z]/.test(t)})()"),'tutorial '+lang+' ensina poderes atuais, sem chave de tradução exposta');
    await layoutOk(page);if(touch)await touchTargets(page);
    await page.locate('#como [data-acao="jogar"]'); await page.locate('#como [data-acao="voltar"]');
    await page.shot('v040-tutorial-'+lang+'-'+width+'x'+height);
    await click('#como [data-acao="voltar"]','menu',touch);
  };
  await tutorial('pt',1366,768);
  await page.press('#menu [data-acao="idioma"]');check(await page.eval("__bio.lang==='en'"),'idioma alterna para inglês');
  await tutorial('en',360,640,true);
  await page.viewport(844,390,{dpr:2,touch:true});await sleep(180);await layoutOk(page);await touchTargets(page);await page.shot('v040-menu-mobile-paisagem');
  await page.press('#menu [data-acao="idioma"]',true);
  await page.viewport(1366,768);await sleep(140);

  context='0.4 melhorias';
  await click('#menu [data-acao="melhorias"]','melhorias');
  const buys=['rastroDenso','olfato'];
  const costs=await page.eval('import("/src/persist/save.js").then(m=>Object.fromEntries(m.UPGRADES.map(u=>[u.id,u.cost])))');
  const shopBtn=id=>'#lista-melhorias [data-acao="comprar"][data-id="'+id+'"]';
  check(buys.every(id=>Array.isArray(costs[id])&&costs[id].length===2),'loja contém dois upgrades novos com dois ranks');
  if(buys.every(id=>Array.isArray(costs[id]))){
    const orig=await snap(),disk=await stored();
    // O armazenamento deve ser transacional, sem saldo/rank fantasma em caso de quota.
    await page.eval("window.__neroSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='breu.save')throw Error('QA quota');return __neroSet.call(this,k,v)}");
    try{
      await page.press(shopBtn(buys[0]));await page.until("document.getElementById('aviso-melhorias').textContent.length>0",'loja notifica falha de armazenamento');
      check(await snap()===orig&&await stored()===disk,'compra permanente recusada não altera saldo/rank');
    }finally{await page.eval("Storage.prototype.setItem=__neroSet;delete window.__neroSet")}
    // Se houver bug de storage, reinicia o fixture, nunca adapta o débito esperado ao bug.
    if(await snap()!==orig){await page.reload();await click('#menu [data-acao="melhorias"]','melhorias')}
    for(const id of buys){
      for(let rank=0;rank<costs[id].length;rank++){
        const cash=await page.eval('__bio.save.money'),cost=costs[id][rank];
        await page.press(shopBtn(id));
        await page.until('__bio.save.upgrades.'+id+'==='+String(rank+1)+'&&__bio.save.money==='+String(cash-cost),'compra '+id+' rank '+String(rank+1)+' cobra exatamente R$'+cost);
      }
      check(await page.eval('document.querySelector('+JSON.stringify(shopBtn(id))+').disabled'),'upgrade '+id+' bloqueado no teto');
    }
  }
  await page.shot('v040-upgrades-desktop');
  await page.viewport(360,640,{dpr:2,touch:true});await sleep(180);await layoutOk(page);await touchTargets(page);await page.shot('v040-upgrades-mobile');
  await page.viewport(1366,768);await sleep(120);
  await click('#melhorias [data-acao="voltar"]','menu');await page.reload();
  check(await page.eval('__bio.save.upgrades.rastroDenso===2&&__bio.save.upgrades.olfato===2'),'ranks persistem no reload');
  context='0.4 Paris e Lab';
  await click('#menu [data-acao="jogar"]','jogando');await sleep(300);
  check(await page.eval("__bio.game.level.id==='paris'&&__bio.game.totalCivilians===68&&__bio.game.trailBonus===2&&__bio.game.senseBonus===12"),'Paris mantém população e aplica teto permanente aos dois efeitos');
  await layoutOk(page);await panelClear(page);await page.shot('v040-paris-inicial');
  // Teto de loja já incorpora o equivalente do Lab. Não debitá-lo de novo.
  await fund(page,200);await letter(page,'V');await waitMode(page,'evoluir');
  const lab=await page.eval('(()=>{return ["rastroDenso","olfato"].map(id=>{const e=document.querySelector("#ramos [data-id="+id+"]");return !!e&&e.getAttribute("aria-disabled")==="true"&&e.classList.contains("ativa")})})()');
  check(lab.every(Boolean),'Lab reconhece mutações já no teto permanente');
  await layoutOk(page);await page.shot('v040-lab-desktop');await click('#evoluir [data-acao="voltar"]','jogando');
  await page.viewport(360,640,{dpr:2,touch:true});await sleep(160);await layoutOk(page);await panelClear(page);await touchTargets(page);await page.shot('v040-paris-mobile');
  await page.viewport(844,390,{dpr:2,touch:true});await sleep(160);await layoutOk(page);await panelClear(page);await touchTargets(page);
  await page.viewport(1366,768);await sleep(160);
  // Reset não deve existir/ser acionável no meio de uma partida.
  await letter(page,'P');await waitMode(page,'pausa');
  await click('#pausa [data-acao="como"]','como');check(!await visible('#como [data-acao="jogar"]'),'tutorial na pausa não começa nova partida');await click('#como [data-acao="voltar"]','pausa');
  await turnSettings('pausa');
  check(!await visible(config),'reset ausente nas configurações vindas da pausa');
  const guarded=await page.eval('(()=>{const save=JSON.stringify(__bio.save),old=window.confirm;let asked=0;window.confirm=()=>{asked++;return true};try{document.querySelector('+JSON.stringify(config)+')?.click()}finally{window.confirm=old}return asked===0&&JSON.stringify(__bio.save)===save})()');
  check(guarded,'ação oculta de reset também rejeitada pelo guard da pausa');
  await back('pausa');await click('#pausa [data-acao="menu"]','menu');
  context='0.4 reset e preferências';
  await page.press('#menu [data-acao="idioma"]');check(await page.eval("__bio.lang==='en'"),'inglês escolhido para testar persistência');
  await turnSettings('menu');check(await visible(config),'reset acessível somente no menu');
  const beforeReset=await snap(),beforeDisk=await stored();
  await dialog(false);
  check(await snap()===beforeReset&&await stored()===beforeDisk&&await page.eval('__bio.mode==="configuracoes"'),'cancelar confirmação preserva exatamente save, disco e tela');
  // Simula storage bloqueado somente no perfil temporário.
  await page.eval("window.__neroSet=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k==='breu.save')throw Error('QA quota');return __neroSet.call(this,k,v)}");
  try{
    await dialog(true);await page.until("document.getElementById('aviso-configuracoes').textContent.length>0",'configurações notificam falha de reset');
    check(await snap()===beforeReset&&await stored()===beforeDisk,'reset com escrita recusada preserva progresso');
  }finally{await page.eval("Storage.prototype.setItem=__neroSet;delete window.__neroSet")}
  await page.shot('v040-reset-confirmacao-cancelada');
  await dialog(true);await waitMode(page,'menu');await idle();
  const reset=await page.eval('({save:__bio.save,level:__bio.level.id,lang:__bio.lang,music:localStorage.getItem("bioheart.music.v1")})');
  const beforeObject=JSON.parse(beforeReset);
  check(reset.level==='feira'&&reset.save.campaignGeneration===(beforeObject.campaignGeneration+1)&&reset.save.money===0&&Object.keys(reset.save.best).length===0&&Object.values(reset.save.upgrades).every(x=>x===0)&&reset.save.specials.equipped===null&&reset.save.specials.unlocked.length===0,'reset confirmado limpa campanha, saldo, melhorias e especiais e volta à Feira');
  check(JSON.stringify(reset.save.settings)===JSON.stringify(beforeObject.settings)&&reset.lang==='en'&&reset.music==='off','reset preserva idioma, música, som, movimento e volumes');
  await page.reload();
  check(await page.eval('__bio.level.id==="feira"&&__bio.save.money===0&&Object.keys(__bio.save.best).length===0&&Object.values(__bio.save.upgrades).every(x=>x===0)&&__bio.lang==="en"&&localStorage.getItem("bioheart.music.v1")==="off"'),'reset persistido e preferências intactas após reload');
  await page.shot('v040-reset-confirmado');
  // Testa o laboratório sem upgrades permanentes, com cliques reais e saldo sintético só da partida.
  context='0.4 Lab temporário e HUD sem especial';
  await page.press('#menu [data-acao="idioma"]');
  await click('#menu [data-acao="jogar"]','jogando');await sleep(200);
  for(const [w,h] of [[360,640],[844,390]]){
    await page.viewport(w,h,{dpr:2,touch:true});await sleep(150);await layoutOk(page);await panelClear(page);await touchTargets(page);await page.shot('v040-feira-sem-especial-'+w+'x'+h);
  }
  await page.viewport(1366,768);await sleep(150);
  const permanent=await snap();
  await page.viewport(360,640,{dpr:2,touch:true});await sleep(150);
  await fund(page,100);await page.press('#poderes [data-acao="evoluir"]',true);await waitMode(page,'evoluir');
  const height=await page.eval("document.querySelector('.gaveta-caixa').getBoundingClientRect().height / innerHeight");
  check(height<=0.66,'Lab retrato deixa bairro visível',(height*100).toFixed(0)+'%');
  const evo=await page.eval('import("/src/sim/catalogo.js").then(m=>Object.fromEntries(m.EVOLUTIONS.map(e=>[e.id,e.cost])))');
  for(const id of buys){const cash=await page.eval('__bio.game.money');
    await page.press('#abas [data-id="'+(id==='rastroDenso'?'contagio':'corpo')+'"]',true);
    await page.press('#ramos [data-id="'+id+'"]',true);
    await page.until('__bio.game.evolved.'+id+'===true&&__bio.game.money==='+String(cash-evo[id]),'Lab compra temporária '+id+' cobra somente caixa da fase');
    check(await page.eval('document.querySelector("#ramos [data-id='+id+']").getAttribute("aria-disabled")==="true"'),'mutação temporária marca adquirida');
  }
  check(await snap()===permanent,'compras de Lab não alteram saldo nem ranks permanentes');
  await page.shot('v040-lab-evoluido');
  await click('#evoluir [data-acao="voltar"]','jogando',true);
  await page.viewport(1366,768);await sleep(150);
  check(await page.eval('__bio.game.evolved.olfato&&__bio.game.evolved.rastroDenso&&__bio.game.trailBonus===0&&__bio.game.senseBonus===0'),'estado da partida tem mutações temporárias sem rank permanente');
  // Meta atingida por fixture, apenas para validar feedback novo do HUD, não vitória humana.
  await page.eval('__bio.game.converted=__bio.game.level.stars[0];__bio.game.stars=1');
  await page.until('document.getElementById("grupo-contagio").dataset.meta==="batida"','HUD sinaliza meta atingida');
  check(await page.eval('!!document.getElementById("barra").dataset.metaLabel'),'HUD apresenta rótulo de meta localizado');
  await layoutOk(page);await page.shot('v040-meta-batida');
  await page.eval('localStorage.clear()');
}


/** Duas abas reais do mesmo perfil: reset nunca permite que a partida antiga regrave progresso. */
async function multiTab(browser,url){
  context='0.4 duas abas';
  const a=await openPage(browser,url), b=await openPage(browser,url);
  const top=page=>page.send('Page.bringToFront');
  const idle=page=>page.until("!document.getElementById('queda').classList.contains('ativo')",'transição concluída');
  const click=async(page,sel,where)=>{await page.press(sel);await waitMode(page,where);await idle(page)};
  const fixture={version:3,money:250,upgrades:{fuse:1,strain:1,dose:1},best:{feira:{stars:1,converted:24}},specials:{unlocked:['touro'],equipped:'touro'},settings:{sound:false,motion:false,musicVolume:37,effectsVolume:89}};
  const disk=page=>page.eval("JSON.parse(localStorage.getItem('breu.save'))");
  const clean=x=>x.campaignGeneration===1&&x.money===0&&Object.keys(x.best).length===0&&Object.values(x.upgrades).every(n=>n===0)&&x.specials.equipped===null&&x.specials.unlocked.length===0;
  await top(a);await a.viewport(1366,768);await a.load(url+NO_LANG);
  await a.eval("localStorage.clear();localStorage.setItem('breu.save',"+JSON.stringify(JSON.stringify(fixture))+");localStorage.setItem('bioheart.lang','pt');localStorage.setItem('bioheart.music.v1','off')");
  await a.reload();
  check(await a.eval("__bio.level.id==='porto'&&__bio.save.campaignGeneration===0"),'aba A migra save e inicia geração antiga');
  await click(a,'#menu [data-acao="jogar"]','jogando');
  await letter(a,'P');await waitMode(a,'pausa');
  await click(a,'#pausa [data-acao="configuracoes"]','configuracoes');
  const frozen=await a.eval('__bio.game.tick');
  await top(b);await b.viewport(1366,768);await b.load(url+NO_LANG);
  check(await b.eval("__bio.level.id==='porto'&&__bio.save.money===250"),'aba B enxerga mesmo progresso');
  await click(b,'#menu [data-acao="configuracoes"]','configuracoes');
  let active=true,timer;
  const dialog=new Promise((resolve,reject)=>{
    timer=setTimeout(()=>reject(Error('sem diálogo na segunda aba')),4500);
    browser.on(({method,params})=>{
      if(!active||method!=='Page.javascriptDialogOpening')return;
      active=false;clearTimeout(timer);
      check(params.type==='confirm','segunda aba confirma reset de verdade');
      b.send('Page.handleJavaScriptDialog',{accept:true}).then(resolve,reject);
    });
  });
  try{await Promise.all([b.press('#configuracoes [data-acao="nova-campanha"]'),dialog])}
  finally{active=false;clearTimeout(timer)}
  await waitMode(b,'menu');await idle(b);
  check(clean(await disk(b))&&await b.eval("__bio.level.id==='feira'"),'aba B grava geração 1 limpa e retorna à Feira');
  // A ainda em configurações com uma partida da geração 0, portanto seu slider é um cliente antigo.
  await top(a);await a.eval("document.getElementById('volume-musica').focus()");await a.key('End',{key:'End',vk:35});
  await a.until("JSON.parse(localStorage.getItem('breu.save')).settings.musicVolume===100&&__bio.save.settings.musicVolume===100",'slider na aba antiga aplica alteração ao save novo');
  check(clean(await disk(a))&&await a.eval('__bio.game.tick===0+'+frozen),'slider não ressuscita progresso, nem avança jogo pausado');
  await click(a,'#configuracoes [data-acao="voltar"]','pausa');await click(a,'#pausa [data-acao="continuar"]','jogando');
  await a.eval('__bio.game.converted=__bio.game.level.stars[0];__bio.game.stars=1;__bio.game.money=80;__bio.game.alertUnits=179999');
  await waitMode(a,'menu');await idle(a);
  check(await a.eval("__bio.level.id==='feira'&&__bio.game===null"),'fim da partida velha volta ao menu novo, sem prêmio nem resultado antigo');
  check(clean(await disk(a))&&clean(await disk(b)),'resultado velho descartado: duas abas veem zero progresso e saldo');
  await b.reload();check(await b.eval("__bio.level.id==='feira'&&__bio.save.settings.musicVolume===100"),'aba B recarrega campanha limpa e volume alterado na A');
  // Nova partida pertence à geração 1; seu resultado válido deve ser premiado só uma vez.
  await top(a);await click(a,'#menu [data-acao="jogar"]','jogando');
  await a.eval('__bio.game.converted=__bio.game.level.stars[0];__bio.game.stars=1;__bio.game.money=20;__bio.game.alertUnits=179999');
  await waitMode(a,'resultado');await idle(a);
  const awarded=await disk(a);
  check(awarded.campaignGeneration===1&&awarded.best.feira?.stars===1&&awarded.money===await a.eval('__bio.gained')&&awarded.money>20,'nova partida válida premia uma vez na geração 1');
  await a.reload();check(await a.eval("__bio.level.id==='porto'")&&JSON.stringify(await disk(a))===JSON.stringify(awarded),'reload não duplica prêmio, avança normalmente');
  await a.eval('localStorage.clear()');
}


/** Equivalente ao caminho de um repositório em Pages, sem qualquer publicação. */
async function pagesProbe(browser,url){
  context='subdiretório estático /bioheart/';
  const prefix='/bioheart/';
  const proxy=createServer((req,res)=>{
    if(!req.url.startsWith(prefix)){res.writeHead(404);res.end('prefix required');return}
    // Só o servidor local desta suíte; não resolve hosts nem URLs fornecidos pelo cliente.
    const target=url.replace(/\/$/,'')+'/'+req.url.slice(prefix.length);
    get(target,upstream=>{res.writeHead(upstream.statusCode,upstream.headers);upstream.pipe(res)})
      .on('error',()=>{res.writeHead(502);res.end()});
  });
  await new Promise((resolve,reject)=>{proxy.once('error',reject);proxy.listen(0,'127.0.0.1',resolve)});
  const origin='http://127.0.0.1:'+proxy.address().port+prefix;
  try{
    const page=await openPage(browser,origin);await page.send('Page.bringToFront');
    await page.viewport(1366,768);await page.load(origin+QUERY);
    check(await page.eval("location.pathname==='/bioheart/'&&__bio.mode==='menu'"),'menu carrega sob subdiretório de repositório');
    check(await page.eval("(async()=>{await document.fonts.ready;return ['Creepster','BioPixel'].every(name=>document.fonts.check('18px '+name)&&[...document.fonts].some(f=>f.family.includes(name)&&f.status==='loaded'))})()"),'fontes realmente carregadas sob subdiretório');
    await page.press('#menu [data-acao="jogar"]');await waitMode(page,'jogando');
    await page.until("!document.getElementById('queda').classList.contains('ativo')",'transição para partida sob subdiretório');
    check(await page.eval("__bio.game.level.id==='feira'&&__bio.game.totalCivilians===55"),'módulos do mapa e simulação funcionam no subdiretório');
    await page.until('__bio.game.tick>10','simulação avança no subdiretório');
    await layoutOk(page);await page.shot('v040-pages-subdiretorio');
  }finally{proxy.closeAllConnections();proxy.close()}
}


/** Regressão de reflow: o rótulo do primeiro botão não pode deslocar o próximo clique. */
async function settingsRapid(browser,url){
  const page=await openPage(browser,url);
  const sound='#configuracoes [data-acao="som"]',motion='#configuracoes [data-acao="movimento"]';
  for(const [width,height,touch] of [[1366,768,false],[360,640,true],[844,390,true]]){
    context='configuração rápida '+width+'x'+height;
    await page.viewport(width,height,{dpr:touch?2:1,touch});
    await page.load(url+QUERY);
    await page.eval("import('/src/persist/save.js').then(m=>localStorage.setItem('breu.save',JSON.stringify(m.defaultSave())))");
    await page.reload();
    await page.press('#menu [data-acao="configuracoes"]',touch);await waitMode(page,'configuracoes');
    await page.eval("window.__qaClicks=[];document.addEventListener('click',e=>window.__qaClicks.push(e.target.closest('[data-acao]')?.dataset.acao??null),true)");
    const persisted=on=>"__bio.save.settings.sound==="+on+"&&__bio.save.settings.motion==="+on+"&&JSON.parse(localStorage.getItem('breu.save')).settings.sound==="+on+"&&JSON.parse(localStorage.getItem('breu.save')).settings.motion==="+on;
    for(let i=0;i<4;i++){
      await page.press(sound,touch);await page.press(motion,touch);
      const on=i%2===1;
      await page.until(persisted(on),'cliques consecutivos alternam ambos e persistem');
    }
    // Retarda a escrita real para reproduzir o rótulo mudando entre localizar e clicar.
    await page.eval("(async()=>{window.__qaHeld=false;navigator.locks.request('bioheart.specials',()=>new Promise(r=>{window.__qaUnlock=r;window.__qaHeld=true}));while(!window.__qaHeld)await new Promise(r=>setTimeout(r,10));return true})()");
    try{
      await page.press(sound,touch);
      const old=await page.locate(motion);
      await page.eval("__qaUnlock();true");
      await page.until("!__bio.save.settings.sound&&!JSON.parse(localStorage.getItem('breu.save')).settings.sound",'primeiro clique persiste após o lock');
      const next=await page.locate(motion);
      check(Math.abs(old.x-next.x)<1&&Math.abs(old.y-next.y)<1,'mudança de rótulo conserva posição do próximo botão',JSON.stringify({old,next}));
      const hit=await page.eval('document.elementFromPoint('+old.x+','+old.y+')?.closest("[data-acao]")?.dataset.acao');
      check(hit==='movimento','centro anterior continua dentro do Movimento');
      await (touch?page.tap(old.x,old.y):page.click(old.x,old.y));
      await page.until(persisted(false),'segundo clique atrasado ainda alterna movimento e persiste');
      check(await page.eval("window.__qaClicks.every((id,i)=>id===(i%2===0?'som':'movimento'))&&window.__qaClicks.length===10"),'todos os dez cliques chegaram ao botão pretendido');
      await layoutOk(page);if(touch)await touchTargets(page);
      await page.shot('v040-config-rapida-'+width+'x'+height);
    }finally{await page.eval("window.__qaUnlock?.();true")}
  }
  await page.eval('localStorage.clear()');
}

async function candidate(browser, url) {
  context = 'Loja concorrente e sinais em campo';
  const a = await openPage(browser, url), b = await openPage(browser, url);
  const front = p => p.send('Page.bringToFront');
  const fuse = '#lista-melhorias [data-id="fuse"]';
  for (const p of [a,b]) {
    await front(p);
    await p.viewport(1366,768);
    await p.load(url+QUERY);
    if (p === a) {
      await p.eval("localStorage.setItem('breu.save',JSON.stringify({version:3,money:250,settings:{motion:false}}))");
      await p.reload();
    }
    await p.press('#menu [data-acao="melhorias"]');
    await waitMode(p,'melhorias');
    check(await p.eval(`document.querySelector('${fuse}').textContent.includes('36')`),'oferta inicial de R$ 36');
  }
  await b.press(fuse);
  await b.until('__bio.save.money===214','primeira compra efetiva');
  await front(a);
  await a.shot("rc-loja");
  await a.press(fuse);
  await a.until('__bio.save.upgrades.fuse>0','Loja atualizada');
  const disk = await a.eval("JSON.parse(localStorage.getItem('breu.save'))");
  check(disk.money===214 && disk.upgrades.fuse===1,'oferta antiga não compra nível 2',String(disk.money));
  await a.press('#melhorias [data-acao="voltar"]');
  await waitMode(a,'menu');
  for (const [width,height] of [[360,640],[844,390],[1366,768]]) {
    await a.viewport(width,height);
    await a.settle();
    check(await a.eval(`(() => {
      const link=document.querySelector('#menu .autor'), r=link.getBoundingClientRect();
      return link.href==='https://github.com/pabbl' && link.target==='_blank' &&
        link.querySelector('img').naturalWidth===96 && r.right<=innerWidth && r.bottom<=innerHeight &&
        r.left>innerWidth/2 && r.top>innerHeight/2 &&
        document.elementFromPoint(r.x+10,r.y+10).closest('a')===link &&
        ![...document.querySelectorAll('#menu button, #camera-feed')].some(el=>{
          const b=el.getBoundingClientRect();
          return b.right>r.left && b.bottom>r.top && b.top<r.bottom && b.left<r.right;
        });
    })()`),'crédito local e clicável sem sobreposição '+width);
    await a.shot('rc-menu-'+width);
  }
  await a.press('#menu [data-acao="jogar"]');
  await waitMode(a,'jogando');
  const changed = await a.eval(`(async()=>{
    __bio.warp(0);
    const actor = __bio.game.actors.find(a=>a.type==='seguranca');
    actor.mode='wander';
    const capture = async () => {
      await new Promise(requestAnimationFrame);
      return document.querySelector('#jogo canvas').toDataURL();
    };
    const before = await capture();
    actor.firstBite=91;
    return before!==await capture();
  })()`);
  check(changed,'a primeira mordida muda os pixels do segurança');
  await a.eval('localStorage.clear()');
}
async function main() {
  if (!CHROME) throw new Error('Chrome não encontrado; aponte a variável CHROME para o executável');
  await mkdir(SHOTS, { recursive: true });
  const { server, url } = await start(0);
  const only = process.argv[2];
  let browser;
  try {
    browser = await launch();
    const { gpu } = await browser.send('SystemInfo.getInfo');
    console.log(`Chrome headless, GPU: ${gpu.devices.map((d) => d.deviceString || d.vendorString).join(', ') || 'nenhuma'}; canvas 2D: ${gpu.featureStatus?.['2d_canvas']}`);
    console.log(`Máquina: ${cpus().length} núcleos, carga ${loadavg().map((n) => n.toFixed(2)).join(' ')}`);
    const scripts = {
      candidata: () => candidate(browser,url),
      v040: () => v040(browser,url),
      multiaba: () => multiTab(browser,url),
      fases: () => stages(browser, url),
      bloqueado: () => blockedStorage(browser, url),
      noites: () => nights(browser, url),
      campanha: () => campaign(browser, url),
      especiais: () => specialShop(browser, url),
      configuracoes: () => settingsProbe(browser,url),
      "config-rapida": () => settingsRapid(browser,url),
      folha: () => sheet(browser, url),
      desktop: () => desktop(browser, url),
      retrato: () => phone(browser, url, { width: 360, height: 640, name: 'retrato', play: true }),
      paisagem: () => phone(browser, url, { width: 844, height: 390, name: 'paisagem', play: false }),
      largo: () => wide(browser, url),
      reduzido: () => reducedMotion(browser, url),
      novidades: () => powers(browser, url),
      toque: () => touchPowers(browser, url, { width: 360, height: 640, name: 'retrato' }),
      deitado: () => touchPowers(browser, url, { width: 844, height: 390, name: 'paisagem' }),
      idioma: () => language(browser, url),
      seed: () => seeds(browser, url),
      pages: () => pagesProbe(browser,url),
    };
    if(only==='release') await releaseProbe(browser,url);
    for (const [name, run] of Object.entries(scripts)) {
      if (only && only !== name) continue;
      try {
        await run();
      } catch (error) {
        check(false, `roteiro "${name}" interrompido`, error.message);
      }
    }
  } finally {
    await browser?.close();
    server.closeAllConnections();
    server.close();
  }

  console.log(`\n${passed} verificações passaram, ${failures.length} falharam, ${problems.length} problema(s) de console/rede.`);
  for (const f of failures) console.log(`  falha: ${f}`);
  for (const p of [...new Set(problems)]) console.log(`  console: ${p}`);
  process.exitCode = failures.length || problems.length ? 1 : 0;
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});

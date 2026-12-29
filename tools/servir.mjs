#!/usr/bin/env node
// Servidor estático local. Escuta só em 127.0.0.1 e só entrega o que o jogo usa:
// index.html, css/ e src/. Todo o resto (.git, .claude, tests, docs) responde 404.
import { createServer } from 'node:http';
import { readFile, realpath } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.jpg': 'image/jpeg',
};
const PUBLIC = /^\/(?:index\.html|(?:css|src)\/.+)$/;

/** Caminho do arquivo pedido, ou null se não é público. */
export function resolvePath(url) {
  let pathname;
  try {
    pathname = decodeURIComponent(String(url).split(/[?#]/)[0]);
  } catch {
    return null;
  }
  if (pathname === '/') pathname = '/index.html';
  if (/[\0\\]/.test(pathname) || !PUBLIC.test(pathname)) return null;
  // nada de "..", "." ou arquivo oculto, mesmo que tenha vindo codificado
  if (pathname.slice(1).split('/').some((part) => part === '' || part.startsWith('.'))) return null;
  if (!TYPES[path.extname(pathname)]) return null;
  return path.join(ROOT, pathname);
}

async function handle(req, res) {
  const end = (status, body = '', headers = {}) => {
    res.writeHead(status, { 'X-Content-Type-Options': 'nosniff', 'Cache-Control': 'no-store', ...headers });
    res.end(req.method === 'HEAD' ? undefined : body);
  };
  if (req.method !== 'GET' && req.method !== 'HEAD') return end(405, 'método não permitido', { Allow: 'GET, HEAD' });
  const file = resolvePath(req.url);
  if (!file) return end(404, 'não encontrado');
  try {
    const real = await realpath(file); // atalho simbólico não pode levar para fora
    if (real !== file) return end(404, 'não encontrado');
    return end(200, await readFile(real), { 'Content-Type': TYPES[path.extname(real)] });
  } catch {
    return end(404, 'não encontrado');
  }
}

/** @returns {Promise<{server: import('node:http').Server, url: string}>} */
export function start(port = 0) {
  const server = createServer((req, res) => {
    handle(req, res).catch(() => res.destroy());
  });
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', () => resolve({ server, url: `http://127.0.0.1:${server.address().port}/` }));
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const port = Number(process.argv[2] ?? process.env.PORT ?? 8137);
  start(port).then(
    ({ url }) => console.log(`BIOHEART em ${url}  (Ctrl+C para parar)`),
    (error) => {
      console.error(error.code === 'EADDRINUSE' ? `A porta ${port} está em uso. Tente: node tools/servir.mjs ${port + 1}` : error.message);
      process.exitCode = 1;
    },
  );
}

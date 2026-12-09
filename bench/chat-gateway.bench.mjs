// Measures time added by the loopback model gateway for one /api/chat turn carrying a large
// image attachment. A fake Ollama on loopback answers immediately, so the figure is gateway
// overhead (read, validate, forward), not model time. Live-local; no model or VM needed.
//   node bench/chat-gateway.bench.mjs [MiB=12] [runs=15]
import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

const mib = Number(process.argv[2] || 12), runs = Number(process.argv[3] || 15);
const listen = s => new Promise(r => s.listen(0, '127.0.0.1', () => r(s.address().port)));
const ollama = createServer(async (req, res) => {
  for await (const _ of req);
  res.setHeader('Content-Type', 'application/x-ndjson');
  res.end(JSON.stringify({ message: { content: 'ok' }, done: true }) + '\n');
});
const ollamaPort = await listen(ollama);
const probe = createServer(); const port = await listen(probe); await new Promise(r => probe.close(r));
const dir = mkdtempSync(join(tmpdir(), 'ranger-bench-'));
writeFileSync(join(dir, 'local.json'), JSON.stringify({ ollama: { url: `http://127.0.0.1:${ollamaPort}` } }));
const base = `http://127.0.0.1:${port}`;
const child = fork(fileURLToPath(new URL('../server/server.mjs', import.meta.url)), [], {
  env: { ...process.env, RANGER_PORT: String(port), RANGER_CONFIG: join(dir, 'local.json') }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
try {
  for (let i = 0; i < 50; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await delay(100); }
  const body = JSON.stringify({ model: 'fixture:1b', stream: true, messages: [{ role: 'user', content: 'describe', images: ['A'.repeat(mib * 1048576)] }] });
  const send = () => fetch(base + '/api/chat', { method: 'POST', headers: { Origin: base, 'Content-Type': 'application/json' }, body }).then(r => r.text());
  const direct = () => fetch(`http://127.0.0.1:${ollamaPort}/api/chat`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body }).then(r => r.text());
  const time = async fn => { const t = []; for (let i = 0; i < 3; i++) await fn(); for (let i = 0; i < runs; i++) { const s = performance.now(); await fn(); t.push(performance.now() - s); } return t.sort((a, b) => a - b); };
  const viaGateway = await time(send), viaDirect = await time(direct);
  const p = (t, q) => t[Math.min(t.length - 1, Math.floor(q * t.length))].toFixed(1);
  console.log(JSON.stringify({ bodyMiB: +(Buffer.byteLength(body) / 1048576).toFixed(2), runs,
    gatewayMs: { p50: p(viaGateway, 0.5), p90: p(viaGateway, 0.9) }, directMs: { p50: p(viaDirect, 0.5), p90: p(viaDirect, 0.9) },
    overheadP50Ms: (viaGateway[viaGateway.length >> 1] - viaDirect[viaDirect.length >> 1]).toFixed(1), node: process.version }));
} finally { child.kill(); ollama.close(); }

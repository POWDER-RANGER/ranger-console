import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { createServer } from 'node:http';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// Live-local: the real server proxies to a fake Ollama on loopback. No model is needed.
const listen = server => new Promise(r => server.listen(0, '127.0.0.1', () => r(server.address().port)));

test('model gateway forwards chat bytes unchanged, narrows show, and streams the reply', async () => {
  const seen = [];
  const ollama = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    seen.push({ path: req.url, method: req.method, type: req.headers['content-type'], body: Buffer.concat(chunks) });
    if (req.url === '/api/tags') return res.end(JSON.stringify({ models: [{ name: 'fixture:1b', size: 1 }] }));
    if (req.url === '/api/show') return res.end(JSON.stringify({ capabilities: ['completion'] }));
    res.setHeader('Content-Type', 'application/x-ndjson');
    res.write(JSON.stringify({ message: { content: 'Hel' }, done: false }) + '\n');
    await delay(20);
    res.end(JSON.stringify({ message: { content: 'lo' }, done: true, eval_count: 2 }) + '\n');
  });
  const ollamaPort = await listen(ollama);
  const probe = createServer();
  const port = await listen(probe);
  await new Promise(r => probe.close(r));
  const dir = mkdtempSync(join(tmpdir(), 'ranger-proxy-'));
  const configPath = join(dir, 'local.json');
  writeFileSync(configPath, JSON.stringify({ ollama: { url: `http://127.0.0.1:${ollamaPort}` } }));
  const base = 'http://127.0.0.1:' + port;
  const child = fork(fileURLToPath(new URL('../server/server.mjs', import.meta.url)), [], {
    env: { ...process.env, RANGER_PORT: String(port), RANGER_CONFIG: configPath }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await delay(100); }
    const page = { Origin: base, 'Content-Type': 'application/json' };

    assert.deepEqual(await (await fetch(base + '/api/tags')).json(), { models: [{ name: 'fixture:1b', size: 1 }] });

    // Unusual but valid JSON: key order, spacing and \u escapes must reach Ollama untouched.
    const image = 'iVBORw0KGgo'.repeat(400000); // ~4.4 MB of base64-like text
    const chat = `{ "stream":true,"model" : "fixture:1b", "messages":[{"role":"user","content":"caf\\u00e9","images":["${image}"]}] }`;
    const response = await fetch(base + '/api/chat', { method: 'POST', headers: page, body: chat });
    assert.equal(response.status, 200);
    assert.match(response.headers.get('content-type'), /ndjson/);
    const lines = (await response.text()).trim().split('\n').map(l => JSON.parse(l));
    assert.equal(lines.map(l => l.message.content).join(''), 'Hello');
    const forwarded = seen.find(s => s.path === '/api/chat');
    assert.equal(forwarded.type, 'application/json');
    assert.ok(forwarded.body.equals(Buffer.from(chat)), 'chat body must be forwarded byte for byte');

    const show = await fetch(base + '/api/show', { method: 'POST', headers: page, body: '{"model":"fixture:1b","verbose":true,"extra":1}' });
    assert.equal(show.status, 200);
    assert.equal(seen.find(s => s.path === '/api/show').body.toString(), '{"model":"fixture:1b"}');

    const before = seen.length;
    const ps = await fetch(base + '/api/ps');
    assert.equal(ps.status, 403, 'model.running is not Operational yet');
    assert.equal((await ps.json()).code, 'not_operational');
    for (const bad of ['{"model":""}', '[{"model":"fixture:1b"}]', '"fixture:1b"', '{bad'])
      assert.equal((await fetch(base + '/api/chat', { method: 'POST', headers: page, body: bad })).status, 400, bad);
    assert.equal(seen.length, before, 'refused requests never reach Ollama');
  } finally {
    child.kill();
    await new Promise(r => ollama.close(r));
  }
});

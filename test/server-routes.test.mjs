import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';

// Exercises the real server's route table. Never sends a valid lease to an endpoint that
// would change VM state: control endpoints are probed only with denied credentials or a
// request body, both of which must be refused before any handler runs.
async function freePort() {
  const s = createServer().listen(0, '127.0.0.1');
  await new Promise(r => s.once('listening', r));
  const port = s.address().port;
  await new Promise(r => s.close(r));
  return port;
}

test('route table enforces authentication, scope, method and body rules', async () => {
  const port = await freePort(), base = 'http://127.0.0.1:' + port, token = randomBytes(32).toString('hex');
  const child = fork(fileURLToPath(new URL('../server/server.mjs', import.meta.url)), [], {
    env: { ...process.env, RANGER_PORT: String(port), QWEN_WORKBENCH_LEASE: token }, stdio: ['ignore', 'ignore', 'inherit', 'ipc'] });
  try {
    for (let i = 0; i < 40; i++) { try { if ((await fetch(base + '/health')).ok) break; } catch {} await delay(100); }
    const get = (p, h = {}) => fetch(base + p, { headers: h });
    const post = (p, h = {}, body) => fetch(base + p, { method: 'POST', headers: h, body });
    const lease = { Origin: base, 'X-Workbench-Lease': token };

    assert.equal((await get('/health')).status, 200);
    assert.equal((await get('/')).status, 200);
    assert.match(await (await get('/app.js')).text(), /uiConfigReady/);
    assert.match(await (await get('/model-routing.js')).text(), /export function chooseInstalledModel/);
    assert.equal((await get('/server.mjs')).status, 404);
    assert.equal((await get('/../config/default.json')).status, 404);
    assert.equal((await get('/health', { Origin: 'http://evil.example' })).status, 403);

    const caps = await (await get('/api/capabilities')).json();
    assert.equal(caps.capabilities.length, 14);
    assert.ok(caps.capabilities.filter(c => c.id !== 'model.running').every(c => c.state === 'Operational' && c.enabled));
    const running = caps.capabilities.find(c => c.id === 'model.running');
    assert.deepEqual({ state: running?.state, enabled: running?.enabled }, { state: 'Tested', enabled: false });
    const ps = await get('/api/ps');
    assert.equal(ps.status, 403);
    assert.equal((await ps.json()).code, 'not_operational');
    assert.equal((await post('/api/ps')).status, 405);
    const ui = await (await get('/api/ui-config')).json();
    assert.equal(typeof ui.models.default, 'string');
    assert.equal(ui.models.fallbackContext, 8192);
    assert.equal(Object.hasOwn(ui, 'vm'), false);

    for (const path of ['/api/kali-start', '/api/kali-clean-shutdown', '/api/kali-open-console', '/api/kali-display']) {
      assert.equal((await post(path)).status, 403, path + ' without lease');
      assert.equal((await post(path, { Origin: base, 'X-Workbench-Lease': 'f'.repeat(64) })).status, 403, path + ' wrong lease');
      assert.equal((await post(path, { 'X-Workbench-Lease': token })).status, 403, path + ' lease without origin');
      assert.equal((await post(path, { ...lease, 'Content-Type': 'application/json' }, '{"vm":"other"}')).status, 400, path + ' with body');
      assert.equal((await get(path, lease)).status, 405, path + ' GET');
    }
    assert.equal((await post('/api/kali-status')).status, 405);
    assert.equal((await post('/api/msi-health')).status, 405);
    assert.equal((await post('/__lifecycle/ping', { ...lease, 'X-Workbench-Window': 'bad' })).status, 403);

    assert.equal((await post('/api/show', { 'Content-Type': 'application/json' }, '{"model":"x"}')).status, 403, 'model call without origin');
    assert.equal((await post('/api/show', { Origin: base, 'Content-Type': 'text/plain' }, '{"model":"x"}')).status, 403);
    assert.equal((await post('/api/chat', { Origin: base, 'Content-Type': 'application/json' }, '{"model":"   "}')).status, 400);
    assert.equal((await post('/api/chat', { Origin: base, 'Content-Type': 'application/json' }, '{bad')).status, 400);

    const vm = await get('/api/kali-status');
    assert.equal(vm.status, 200);
    assert.equal(typeof (await vm.json()).state, 'string');
  } finally { child.kill(); }
});

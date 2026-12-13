import test from 'node:test';
import assert from 'node:assert/strict';
import { createHealthCache } from '../server/msi-dashboard.mjs';

// Deferred samples and a hand-driven clock, so every case is deterministic.
function harness({ freshMs = 4000, maxStaleMs = 30000 } = {}) {
  let t = 0;
  const calls = [];
  const sampleFn = () => new Promise((resolve, reject) => calls.push({ resolve, reject }));
  const read = createHealthCache({ sampleFn, freshMs, maxStaleMs, now: () => t });
  return { read, calls, advance: (ms) => { t += ms; }, tick: () => new Promise(setImmediate) };
}
const ok = (n) => ({ state: 'ok', cpuPercent: n });

test('first read waits for a sample; concurrent reads share it', async () => {
  const h = harness();
  const a = h.read(), b = h.read();
  await h.tick();
  assert.equal(h.calls.length, 1);
  h.calls[0].resolve(ok(1));
  assert.deepEqual(await a, ok(1));
  assert.deepEqual(await b, ok(1));
});

test('fresh reading is returned without sampling', async () => {
  const h = harness();
  const first = h.read(); await h.tick(); h.calls[0].resolve(ok(1)); await first;
  h.advance(3999);
  assert.deepEqual(await h.read(), ok(1));
  assert.equal(h.calls.length, 1);
});

test('stale reading is returned at once while exactly one background refresh runs', async () => {
  const h = harness();
  const first = h.read(); await h.tick(); h.calls[0].resolve(ok(1)); await first;
  h.advance(8000); // the VM panel's refresh interval
  let settled = false;
  const r = h.read().then((v) => { settled = true; return v; });
  await h.tick();
  assert.equal(settled, true, 'the stale read did not wait for the sample');
  assert.deepEqual(await r, ok(1));
  assert.deepEqual(await h.read(), ok(1));
  await h.tick();
  assert.equal(h.calls.length, 2, 'one refresh, shared by both stale reads');
  h.calls[1].resolve(ok(2)); await h.tick();
  assert.deepEqual(await h.read(), ok(2));
  assert.equal(h.calls.length, 2);
});

test('readings older than maxStaleMs, and unavailable readings, are never served stale', async () => {
  const h = harness();
  const first = h.read(); await h.tick(); h.calls[0].resolve(ok(1)); await first;
  h.advance(30000);
  const waited = h.read(); await h.tick();
  assert.equal(h.calls.length, 2);
  h.calls[1].resolve({ state: 'unavailable' });
  assert.deepEqual(await waited, { state: 'unavailable' });
  h.advance(5000);
  const again = h.read(); await h.tick();
  assert.equal(h.calls.length, 3);
  h.calls[2].resolve(ok(3));
  assert.deepEqual(await again, ok(3));
});

test('a failed background refresh keeps the last reading and the next read retries', async () => {
  const h = harness();
  const first = h.read(); await h.tick(); h.calls[0].resolve(ok(1)); await first;
  h.advance(8000);
  assert.deepEqual(await h.read(), ok(1));
  await h.tick();
  h.calls[1].reject(new Error('spawn failed')); await h.tick();
  assert.deepEqual(await h.read(), ok(1));
  await h.tick();
  assert.equal(h.calls.length, 3);
});

test('maxStaleMs 0 keeps the previous behaviour: wait whenever the reading is older than 4 s', async () => {
  const h = harness({ maxStaleMs: 0 });
  const first = h.read(); await h.tick(); h.calls[0].resolve(ok(1)); await first;
  h.advance(4000);
  let settled = false;
  const r = h.read().then((v) => { settled = true; return v; });
  await h.tick();
  assert.equal(settled, false);
  h.calls[1].resolve(ok(2));
  assert.deepEqual(await r, ok(2));
});

import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRegistry, loadContracts, transitionError, checkHistory, STATES } from '../server/registry.mjs';
import { compile } from '../server/schema.mjs';
import { getConfig } from '../server/config.mjs';
import { workbenchTools } from '../public/workbench-tools.js';
import { sourceTools } from '../public/engine.js';

const contracts = loadContracts();
const responseSchema = compile(JSON.parse(readFileSync(new URL('../contracts/response.schema.json', import.meta.url))));
const window = { kind: 'window', sameOrigin: true }, local = { kind: 'local', sameOrigin: false };
const allow = (p, scope) => scope === 'public.read' || p.kind === 'window';
const status = { name: 'Kali-zSecurity', platform: 'VirtualBox', state: 'poweroff', guestBoot: 'not_running', checkedAt: '2026-12-08T00:00:00.000Z',
  memoryMiB: 4096, availableMiB: 6000, starting: false, startFailure: null, recovery: 'idle', shutdownPending: false, startBlock: null };
const registry = (over = {}) => createRegistry({ contracts, enabled: contracts.map(c => c.id), authorize: allow,
  handlers: { 'vm.status': async () => status, 'vm.start': async () => ({ ok: true, pending: true }), 'host.health': async () => ({ state: 'unavailable' }) }, ...over });

test('all 14 contracts load, validate against the meta-schema and have legal lifecycle histories', () => {
  assert.equal(contracts.length, 14);
  for (const c of contracts) assert.equal(checkHistory(c), null);
  // The allowlist holds exactly the Operational capabilities; anything newer waits for approval.
  assert.deepEqual(contracts.filter(c => c.lifecycle.state === 'Operational').map(c => c.id).sort(), [...getConfig().capabilities.enabled].sort());
});
test('model.running is gated until operator evidence and approval, then passes the gate', () => {
  const c = contracts.find(x => x.id === 'model.running');
  assert.equal(c.lifecycle.state, 'Tested');
  assert.equal(getConfig().capabilities.enabled.includes('model.running'), false);
  assert.equal(registry().gate('model.running', local).code, 'not_operational');
  const promoted = structuredClone(c);
  promoted.lifecycle.history.push(
    { state: 'Verified', at: '2026-12-09', evidence: { method: 'operator-observed', summary: 'fixture only, not real evidence' } },
    { state: 'Operational', at: '2026-12-09', evidence: { method: 'operator-approval', summary: 'fixture only', approvedBy: 'fixture' } });
  promoted.lifecycle.state = 'Operational';
  const r = registry({ contracts: [promoted] });
  assert.equal(r.gate('model.running', local).allowed, true);
  assert.equal(registry({ contracts: [promoted], enabled: [] }).gate('model.running', local).code, 'not_enabled');
  assert.equal(r.checkInput('model.running', {}).valid, true);
  assert.equal(r.checkInput('model.running', { model: 'x' }).valid, false);
});
test('lifecycle rules: entry, forward steps, evidence classes, demotion and terminal deprecation', () => {
  const ev = method => ({ method, summary: 'fixture evidence' });
  assert.equal(transitionError(null, 'Proposed', ev('source-review')), null);
  assert.equal(transitionError(null, 'Discovered', ev('source-review')), null);
  assert.match(transitionError(null, 'Operational', ev('operator-approval')), /enter/);
  assert.match(transitionError(null, 'Implemented', ev('source-review'), { origin: 'discovered' }), /enter/);
  assert.equal(transitionError(null, 'Implemented', ev('source-review'), { origin: 'baseline-original' }), null);
  assert.match(transitionError('Specified', 'Tested', ev('automated-fake')), /not a permitted step/);
  assert.match(transitionError('Implemented', 'Tested', ev('operator-observed')), /automated/);
  assert.match(transitionError('Tested', 'Verified', ev('automated-fake')), /real target/);
  assert.match(transitionError('Verified', 'Operational', ev('operator-approval')), /approval/);
  assert.equal(transitionError('Verified', 'Operational', { ...ev('operator-approval'), approvedBy: 'Curtis' }), null);
  assert.equal(transitionError('Operational', 'Implemented', ev('failure')), null);
  assert.match(transitionError('Operational', 'Implemented', ev('automated-real')), /failure/);
  assert.equal(transitionError('Tested', 'Deprecated', ev('retirement')), null);
  assert.match(transitionError('Deprecated', 'Proposed', ev('source-review')), /terminal/);
  assert.match(transitionError('Tested', 'Verified', {}), /evidence/);
  assert.equal(STATES.length, 8);
});
test('registration alone never authorizes: disabled, non-operational or unauthorized capabilities are refused', async () => {
  const off = registry({ enabled: [] });
  assert.equal((await off.invoke('vm.status.read', {}, { principal: window })).error.code, 'not_enabled');
  const proposed = structuredClone(contracts.find(c => c.id === 'vm.status.read'));
  proposed.lifecycle = { state: 'Proposed', history: [{ state: 'Proposed', at: '2026-12-08', evidence: { method: 'source-review', summary: 'idea only' } }] };
  const r = registry({ contracts: [proposed] });
  assert.equal((await r.invoke('vm.status.read', {}, { principal: window })).error.code, 'not_operational');
  assert.equal((await registry().invoke('vm.start', {}, { principal: local })).error.code, 'not_authorized');
  assert.equal((await registry().invoke('nope', {}, { principal: window })).error.code, 'unknown_capability');
  assert.equal((await registry().invoke('source.read', {}, { principal: window })).error.code, 'not_server_side');
  assert.equal((await registry().invoke('vm.console.open', {}, { principal: window })).error.code, 'adapter_unbound');
});
test('typed invocation validates input and output and returns a schema-valid envelope', async () => {
  const ok = await registry().invoke('vm.status.read', {}, { principal: local });
  assert.equal(ok.ok, true);
  assert.equal(ok.output.state, 'poweroff');
  assert.equal(responseSchema(ok).valid, true);
  const bad = await registry().invoke('vm.status.read', { target: 'other' }, { principal: local });
  assert.equal(bad.error.code, 'invalid_input');
  assert.equal(responseSchema(bad).valid, true);
  const leaky = registry({ handlers: { 'vm.status': async () => ({ ...status, rawOutput: 'secret' }) } });
  assert.equal((await leaky.invoke('vm.status.read', {}, { principal: local })).error.code, 'invalid_output');
  const broken = registry({ handlers: { 'vm.status': async () => { throw new Error('C:/secret'); } } });
  const err = await broken.invoke('vm.status.read', {}, { principal: local });
  assert.equal(err.error.code, 'adapter_error');
  assert.doesNotMatch(err.error.message, /secret/);
});
test('timeouts and caller cancellation are enforced by the registry', async () => {
  const slowContract = { ...structuredClone(contracts.find(c => c.id === 'vm.status.read')), timeoutMs: 100 };
  const slow = registry({ contracts: [slowContract], handlers: { 'vm.status': () => new Promise(() => {}) } });
  assert.equal((await slow.invoke('vm.status.read', {}, { principal: local })).error.code, 'timeout');
  const hang = registry({ handlers: { 'vm.status': () => new Promise(() => {}) } });
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 50);
  assert.equal((await hang.invoke('vm.status.read', {}, { principal: local, signal: controller.signal })).error.code, 'cancelled');
});
test('PNG outputs must be real PNG bytes or empty', async () => {
  const png = Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), Buffer.alloc(16)]);
  for (const [value, expected] of [[png, true], [null, true], [Buffer.from('not png at all, definitely'), false], ['text', false]]) {
    const r = registry({ handlers: { 'vm.display': async () => value } });
    assert.equal((await r.invoke('vm.display.capture', {}, { principal: window })).ok, expected);
  }
});
test('duplicate ids and contracts with unsupported schema keywords are rejected at registration', () => {
  assert.throws(() => registry({ contracts: [contracts[0], contracts[0]] }), /Duplicate/);
  const loose = structuredClone(contracts[0]);
  loose.inputSchema = { anyOf: [{ type: 'object' }] };
  assert.throws(() => registry({ contracts: [loose] }), /unsupported keyword/);
});
test('model-facing tool definitions in the browser match their contracts (drift check)', () => {
  const browser = [...workbenchTools, ...sourceTools].map(t => t.function);
  const byTool = new Map(contracts.filter(c => c.modelTool).map(c => [c.modelTool.name, c]));
  assert.deepEqual([...byTool.keys()].sort(), browser.map(f => f.name).sort());
  for (const f of browser) {
    const c = byTool.get(f.name);
    assert.equal(f.description, c.modelTool.description, f.name);
    assert.deepEqual(Object.keys(f.parameters.properties || {}).sort(), Object.keys(c.inputSchema.properties || {}).sort(), f.name);
    assert.deepEqual([...(f.parameters.required || [])].sort(), [...(c.inputSchema.required || [])].sort(), f.name);
  }
});

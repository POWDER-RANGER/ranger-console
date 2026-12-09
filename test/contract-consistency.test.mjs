import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { loadContracts } from '../server/registry.mjs';
import { compile } from '../server/schema.mjs';
import { projectRoot } from '../server/config.mjs';

// Static cross-checks between the contracts, the server's route table and handler bindings,
// and the response envelope. Reads server.mjs as text so the server never starts.
const contracts = new Map(loadContracts().map(c => [c.id, c]));
const defaults = JSON.parse(readFileSync(new URL('../config/default.json', import.meta.url), 'utf8'));
const serverSource = readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8');
const registrySource = readFileSync(new URL('../server/registry.mjs', import.meta.url), 'utf8');

function boundHandlers() {
  const block = /handlers:\s*\{([\s\S]*?)\n\s*\},/.exec(serverSource)?.[1] || '';
  return [...block.matchAll(/'([a-z][\w.]*)':/g)].map(m => m[1]);
}
// One entry per route-table row: path, scope per method, capability id it reaches.
function routes() {
  const table = serverSource.slice(serverSource.indexOf('const routes = new Map(['), serverSource.indexOf(']);\n', serverSource.indexOf('const routes = new Map([')));
  const rows = table.split(/\n(?=  (?:\['|\.\.\.))/).filter(r => r.startsWith("  ['"));
  return rows.map(row => ({
    path: /^  \['([^']+)'/.exec(row)[1],
    scopes: [...row.matchAll(/scope: '([a-z.]+)'/g)].map(m => m[1]),
    capability: /(?:capability\(res, |registry\.invoke\(|proxy: )'([a-z][\w.]*)'/.exec(row)?.[1] || null,
  }));
}

test('the route and handler parsers see the whole table (guards the text-based checks)', () => {
  const r = routes();
  assert.ok(r.length >= 12, `parsed ${r.length} routes`);
  assert.ok(r.some(x => x.path === '/api/kali-display' && x.capability === 'vm.display.capture'));
  assert.ok(r.some(x => x.path === '/api/chat' && x.capability === 'model.chat'));
  assert.ok(boundHandlers().length >= 6);
});

test('every builtin contract is bound to a server handler, and no handler is orphaned', () => {
  const bound = new Set(boundHandlers());
  const wanted = [...contracts.values()].filter(c => c.adapter.type === 'builtin').map(c => c.adapter.handler);
  for (const h of wanted) assert.ok(bound.has(h), `contract handler ${h} is not bound in server.mjs`);
  for (const h of bound) assert.ok(wanted.includes(h), `server handler ${h} has no contract`);
});

test('every route capability exists, is enabled by default once Operational, and carries the same scope as its route', () => {
  const enabled = new Set(defaults.capabilities.enabled);
  const reached = new Set();
  for (const route of routes().filter(r => r.capability)) {
    const c = contracts.get(route.capability);
    assert.ok(c, `${route.path} names unknown capability ${route.capability}`);
    if (c.lifecycle.state === 'Operational') assert.ok(enabled.has(c.id), `${c.id} is Operational but not in config.capabilities.enabled`);
    assert.deepEqual(route.scopes, [c.scope], `${route.path} scope differs from ${c.id} contract scope`);
    if (c.adapter.type === 'ollama-proxy') assert.equal(route.path, c.adapter.upstreamPath, `${c.id} upstreamPath`);
    reached.add(c.id);
  }
  // Server-side capabilities must be reachable through a route; browser ones run in the window.
  for (const c of contracts.values()) {
    if (c.adapter.type === 'builtin' || c.adapter.type === 'ollama-proxy') assert.ok(reached.has(c.id), `${c.id} has no route`);
  }
});

test('browser adapters name a module that exists and is served', () => {
  const served = new Set([...serverSource.matchAll(/\['\/[\w.-]*', \['([\w.-]+)'/g)].map(m => m[1]));
  for (const file of served) assert.ok(existsSync(`${projectRoot}/public/${file}`), `served file public/${file} is missing`);
  for (const c of contracts.values()) {
    if (c.adapter.type !== 'browser') continue;
    const file = /^public\/([\w.-]+\.js)$/.exec(c.adapter.handler || '')?.[1];
    assert.ok(file, `${c.id} adapter.handler must name a public/*.js module`);
    assert.ok(served.has(file), `${c.id} runs in public/${file}, which the server does not serve`);
  }
});

test('every error code the registry can return is allowed by response.schema.json', () => {
  const schema = JSON.parse(readFileSync(new URL('../contracts/response.schema.json', import.meta.url), 'utf8'));
  const allowed = new Set(schema.properties.error.properties.code.enum);
  const produced = new Set([...registrySource.matchAll(/(?:fail\(|code: )'([a-z_]+)'/g)].map(m => m[1]));
  assert.ok(produced.size >= 8, `found ${produced.size} codes`);
  for (const code of produced) assert.ok(allowed.has(code), `registry emits ${code}, missing from response.schema.json`);
});

test('invocation and response envelopes compile under the supported schema subset', () => {
  for (const name of ['invocation.schema.json', 'response.schema.json']) {
    const schema = JSON.parse(readFileSync(new URL(`../contracts/${name}`, import.meta.url), 'utf8'));
    assert.doesNotThrow(() => compile(schema, name), name);
  }
  const check = compile(JSON.parse(readFileSync(new URL('../contracts/invocation.schema.json', import.meta.url), 'utf8')));
  assert.equal(check({ protocol: 'ranger.invoke/1', id: '0123456789abcdef', capability: 'vm.status.read', input: {} }).valid, true);
  assert.equal(check({ protocol: 'ranger.invoke/1', id: 'short', capability: 'vm.status.read', input: {} }).valid, false);
});

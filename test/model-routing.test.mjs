import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fallbackModelSettings, normalizeModelSettings, labelFor, orderModels, chooseInstalledModel, isChatModel, sameModel, resolveContext, defaultFallbackContext } from '../public/model-routing.js';

const settings = {
  default: 'qwen3:4b-instruct-2507-q4_K_M',
  preferred: ['big:9b', 'mid:7b'],
  labels: { 'qwen3:4b-instruct-2507-q4_K_M': 'Fast', 'mid:7b': 'Mid', 'big:9b': 'Big' },
};
const none = new Map();

test('fallback model settings match config/default.json (drift check)', () => {
  const defaults = JSON.parse(readFileSync(new URL('../config/default.json', import.meta.url), 'utf8')).models;
  assert.deepEqual(JSON.parse(JSON.stringify(fallbackModelSettings)), defaults);
});

test('a still-installed remembered model wins over every preference', () => {
  assert.equal(chooseInstalledModel(['big:9b', 'other:1b'], 'other:1b', none, settings), 'other:1b');
  assert.equal(chooseInstalledModel(['big:9b'], 'gone:1b', none, settings), 'big:9b');
  assert.equal(chooseInstalledModel(['big:9b'], '', none, settings), 'big:9b');
});

test('preferred models are tried in order, case-insensitively', () => {
  assert.equal(chooseInstalledModel(['mid:7b', 'BIG:9B'], '', none, settings), 'BIG:9B');
  assert.equal(chooseInstalledModel(['mid:7b', 'qwen3:4b-instruct-2507-q4_K_M'], '', none, settings), 'mid:7b');
});

test('the default model matches case-insensitively, like the preferred list', () => {
  // Before this change the default required an exact-case match and fell through to the
  // smallest model instead.
  const sizes = new Map([['tiny:0.5b', 1], ['qwen3:4b-instruct-2507-q4_k_m', 50]]);
  assert.equal(chooseInstalledModel(['tiny:0.5b', 'qwen3:4b-instruct-2507-q4_k_m'], '', sizes, settings), 'qwen3:4b-instruct-2507-q4_k_m');
});

test('without preferences the smallest chat model is picked, ties by name; non-chat models never', () => {
  const sizes = new Map([['nomic-embed-text:latest', 1], ['b:3b', 30], ['a:3b', 30], ['c:1b', 10]]);
  assert.equal(chooseInstalledModel(['nomic-embed-text:latest', 'b:3b', 'a:3b', 'c:1b'], '', sizes, settings), 'c:1b');
  assert.equal(chooseInstalledModel(['b:3b', 'a:3b'], '', none, settings), 'a:3b');
  assert.equal(chooseInstalledModel(['nomic-embed-text:latest', 'bge-m3:latest', 'qwen3-reranker:4b'], '', none, settings), '');
  assert.equal(chooseInstalledModel([], '', none, settings), '');
  for (const name of ['nomic-embed-text:latest', 'bge-m3:latest', 'mxbai-rerank:large', 'whisper:small', 'snowflake-arctic-embed:l'])
    assert.equal(isChatModel(name), false, name);
  for (const name of ['qwen3:4b', 'llama3.2:3b', 'hf.co/x/embedded-ok-model:q4']) assert.equal(isChatModel(name), true, name);
});

test('labels resolve case-insensitively and order the picker; unlabelled models follow alphabetically', () => {
  assert.equal(labelFor(settings, 'MID:7B'), 'Mid');
  assert.equal(labelFor(settings, 'unknown:1b'), undefined);
  assert.deepEqual(orderModels(['zeta:1b', 'BIG:9B', 'alpha:1b', 'qwen3:4b-instruct-2507-q4_K_M', 'mid:7b'], settings),
    ['qwen3:4b-instruct-2507-q4_K_M', 'mid:7b', 'BIG:9B', 'alpha:1b', 'zeta:1b']);
});

test('malformed ui-config model settings are rejected whole; non-string entries are dropped', () => {
  for (const bad of [null, undefined, {}, { default: 1, preferred: [], labels: {} }, { default: 'a', preferred: 'b', labels: {} },
    { default: 'a', preferred: [], labels: null }, { default: 'a', preferred: [], labels: [] }]) {
    assert.equal(normalizeModelSettings(bad), null, JSON.stringify(bad));
  }
  assert.deepEqual(normalizeModelSettings({ default: 'a', preferred: ['b', 3], labels: { a: 'A', b: 4 } }),
    { default: 'a', preferred: ['b'], labels: { a: 'A' }, fallbackContext: defaultFallbackContext });
  assert.equal(normalizeModelSettings({ default: 'a', preferred: [], labels: {}, fallbackContext: 4096 }).fallbackContext, 4096);
  for (const bad of [0, -1, 1.5, '8192', null]) {
    assert.equal(normalizeModelSettings({ default: 'a', preferred: [], labels: {}, fallbackContext: bad }).fallbackContext, defaultFallbackContext);
  }
  assert.equal(sameModel('A', 'a'), true);
  assert.equal(sameModel('a', undefined), false);
});

test('every module the browser imports is served by the server allowlist', () => {
  const served = new Set([...readFileSync(new URL('../server/server.mjs', import.meta.url), 'utf8')
    .matchAll(/\['\/([\w.-]+)', \['/g)].map(m => m[1]));
  const dir = new URL('../public/', import.meta.url);
  for (const file of readdirSync(dir).filter(f => f.endsWith('.js'))) {
    const source = readFileSync(new URL(file, dir), 'utf8');
    for (const [, target] of source.matchAll(/\bfrom\s*['"]\.\/([\w.-]+)['"]/g)) assert.ok(served.has(target), `${file} imports ${target}, which the server does not serve`);
  }
  const html = readFileSync(new URL('index.html', dir), 'utf8');
  for (const [, target] of html.matchAll(/src="\/?([\w.-]+\.js)"/g)) assert.ok(served.has(target), `index.html loads ${target}, which the server does not serve`);
});

// MSI run 2026-12-09: qwen3:4b-instruct-2507-q4_K_M has no num_ctx in its Modelfile. With Context on
// "Use model default" the Workbench sent no num_ctx, Ollama 0.40.16 sized the KV cache for 262,144
// tokens (32 GiB) and the model failed to load. With num_ctx 8192 it loaded in 2.7 s.
test('"Use model default" sends the fallback context only when the model sets no num_ctx', () => {
  const qwen4b = { defaultContext: null, maxContext: 262144 };
  assert.deepEqual(resolveContext({ choice: 'default', ...qwen4b, fallbackContext: 8192 }),
    { numCtx: 8192, budget: 8192, source: 'fallback' });
  // A Modelfile num_ctx is the model's own default: nothing is sent, the budget follows it.
  assert.deepEqual(resolveContext({ choice: 'default', defaultContext: 16384, maxContext: 131072, fallbackContext: 8192 }),
    { numCtx: undefined, budget: 16384, source: 'model' });
  // An explicit choice always wins, including one above the fallback.
  assert.deepEqual(resolveContext({ choice: '32768', ...qwen4b, fallbackContext: 8192 }),
    { numCtx: 32768, budget: 32768, source: 'operator' });
  assert.deepEqual(resolveContext({ choice: 4096, defaultContext: 16384, fallbackContext: 8192 }),
    { numCtx: 4096, budget: 4096, source: 'operator' });
  // Never above what the model was trained for.
  assert.equal(resolveContext({ choice: 'default', defaultContext: null, maxContext: 4096, fallbackContext: 8192 }).numCtx, 4096);
  // Model details not loaded yet (or /api/show failed): previous behavior, nothing sent.
  assert.deepEqual(resolveContext({ choice: 'default', defaultContext: undefined, fallbackContext: 8192 }),
    { numCtx: undefined, budget: undefined, source: 'unknown' });
  assert.equal(resolveContext({ choice: 'default', defaultContext: null }).numCtx, defaultFallbackContext);
  assert.equal(resolveContext({ choice: 'default', defaultContext: null, fallbackContext: 0 }).source, 'none');
});

test('the Workbench builds its run context from resolveContext (wiring check)', () => {
  const app = readFileSync(new URL('../public/app.js', import.meta.url), 'utf8');
  assert.match(app, /resolveContext\(\{ choice: \$\('context'\)\.value, defaultContext: details\?\.defaultContext,/);
  assert.match(app, /const \{ numCtx: contextOverride, budget: contextBudget \} = runContext\(\);/);
  assert.match(app, /context: contextBudget, contextOverride,/);
  const engine = readFileSync(new URL('../public/engine.js', import.meta.url), 'utf8');
  assert.match(engine, /if \(contextOverride\) options\.num_ctx = contextOverride;/);
});

test('a run on a model without num_ctx reaches Ollama with num_ctx = fallbackContext (engine, stubbed fetch)', async () => {
  const { runTask } = await import('../public/engine.js');
  const sent = [];
  const realFetch = globalThis.fetch;
  globalThis.fetch = async (path, init) => {
    sent.push({ path, body: JSON.parse(init.body) });
    return new Response(JSON.stringify({ message: { content: 'ok' } }) + '\n' + JSON.stringify({ done: true, done_reason: 'stop', eval_count: 1 }) + '\n');
  };
  try {
    const run = (ctx) => runTask({ model: 'qwen3:4b-instruct-2507-q4_K_M', prompt: 'hi', instructions: '', context: ctx.budget,
      contextOverride: ctx.numCtx, maxTokens: 64, temperature: 0.2, keepAlive: '5m', sources: [], useTools: false, autoTools: false }, () => {});
    await run(resolveContext({ choice: 'default', defaultContext: null, maxContext: 262144, fallbackContext: 8192 }));
    await run(resolveContext({ choice: 'default', defaultContext: 16384, fallbackContext: 8192 }));
    await run(resolveContext({ choice: 'default', defaultContext: undefined, fallbackContext: 8192 }));
  } finally { globalThis.fetch = realFetch; }
  assert.deepEqual(sent.map(s => s.path), ['/api/chat', '/api/chat', '/api/chat']);
  assert.equal(sent[0].body.options.num_ctx, 8192);
  assert.equal(Object.hasOwn(sent[1].body.options, 'num_ctx'), false);
  assert.equal(Object.hasOwn(sent[2].body.options, 'num_ctx'), false);
});

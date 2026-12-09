import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { fallbackModelSettings, normalizeModelSettings, labelFor, orderModels, chooseInstalledModel, isChatModel, sameModel } from '../public/model-routing.js';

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
    { default: 'a', preferred: ['b'], labels: { a: 'A' } });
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

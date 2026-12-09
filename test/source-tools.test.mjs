import test from 'node:test';
import assert from 'node:assert/strict';
import { runTool } from '../public/engine.js';

const files = [{ id: 'S1', name: 'notes.txt', content: 'alpha beta GAMMA delta '.repeat(400) }, { id: 'S2', name: 'b.md', content: 'only gamma once' }];
test('list_sources reports ids, names and sizes only', () => {
  assert.deepEqual(runTool('list_sources', {}, files), [{ id: 'S1', name: 'notes.txt', characters: 9200 }, { id: 'S2', name: 'b.md', characters: 15 }]);
});
test('read_source bounds offsets and count and gives a continuation', () => {
  const r = runTool('read_source', { source: 'S1', start: -5, count: 99999 }, files);
  assert.equal(r.start, 0);
  assert.equal(r.content.length, 4000);
  assert.equal(r.next_start, 4000);
  assert.equal(runTool('read_source', { source: 'S2', start: 999 }, files).next_start, null);
  assert.ok(runTool('read_source', { source: 'missing' }, files).error);
});
test('search_sources is literal, case-insensitive, capped and validates its query', () => {
  assert.equal(runTool('search_sources', { query: 'gamma' }, files).matches.length, 8);
  assert.equal(runTool('search_sources', { query: 'gamma', source: 'S2' }, files).matches.length, 1);
  assert.equal(runTool('search_sources', { query: '.*' }, files).matches.length, 0);
  assert.ok(runTool('search_sources', { query: '' }, files).error);
  assert.ok(runTool('search_sources', { query: 'x'.repeat(161) }, files).error);
  assert.ok(runTool('search_sources', { query: 'a', source: 'nope' }, files).error);
});
test('unknown tool names are refused', () => {
  assert.ok(runTool('run_command', { cmd: 'whoami' }, files).error);
});

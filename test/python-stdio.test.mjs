import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { invokePython, PROTOCOL } from '../server/python-stdio.mjs';

const python = process.env.RANGER_TEST_PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
const available = spawnSync(python, ['-c', 'import sys; print(sys.version_info[0])'], { encoding: 'utf8' }).stdout?.trim() === '3';
const moduleDir = fileURLToPath(new URL('./fixtures/python/', import.meta.url));
const fakeRunner = fileURLToPath(new URL('./fixtures/python/fake_runner.py', import.meta.url));
const call = (entry, extra = {}) => invokePython({ python, moduleDir, entry, timeoutMs: 8000, ...extra });
const opts = { skip: !available && `no Python 3 interpreter (${python})` };

test('round-trips structured input and output under protocol ' + PROTOCOL, opts, async () => {
  const r = await call('fixture_mod:echo', { input: { a: 1, nested: { b: [true, null] } } });
  assert.equal(r.ok, true);
  assert.deepEqual(r.output, { received: { a: 1, nested: { b: [true, null] } } });
});
test('library prints are diverted to stderr and cannot corrupt the response', opts, async () => {
  const r = await call('fixture_mod:noisy');
  assert.deepEqual(r.output, { ok: true });
  assert.match(r.stderr, /library chatter/);
});
test('exceptions become structured errors that reveal only the exception type', opts, async () => {
  const r = await call('fixture_mod:boom');
  assert.deepEqual(r.error, { code: 'adapter_exception', message: 'RuntimeError' });
  assert.doesNotMatch(JSON.stringify(r.error), /should-not-leak/);
});
test('timeouts kill the process and report timeout', opts, async () => {
  const started = Date.now();
  const r = await call('fixture_mod:slow', { timeoutMs: 700 });
  assert.equal(r.error.code, 'timeout');
  assert.ok(Date.now() - started < 5000);
});
test('cancellation through AbortSignal kills the process', opts, async () => {
  const controller = new AbortController();
  setTimeout(() => controller.abort(), 300);
  const r = await call('fixture_mod:slow', { signal: controller.signal });
  assert.equal(r.error.code, 'cancelled');
  assert.equal((await call('fixture_mod:echo', { signal: AbortSignal.abort() })).error.code, 'cancelled');
});
test('output beyond the byte limit is cut off and rejected', opts, async () => {
  const r = await call('fixture_mod:huge', { maxOutputBytes: 4096 });
  assert.equal(r.error.code, 'output_limit');
});
test('unserializable results, crashes and missing functions fail closed', opts, async () => {
  assert.equal((await call('fixture_mod:unserializable')).error.code, 'unserializable_output');
  assert.equal((await call('fixture_mod:crash')).error.code, 'adapter_crashed');
  assert.equal((await call('fixture_mod:missing')).error.code, 'adapter_exception');
  assert.equal((await call('no_such_module:fn')).error.code, 'adapter_exception');
});
test('protocol violations are rejected: extra lines, wrong id, wrong protocol, non-JSON', opts, async () => {
  for (const mode of ['two_lines', 'wrong_id', 'wrong_protocol', 'garbage']) {
    const r = await call('fixture:' + mode, { runner: fakeRunner });
    assert.equal(r.error.code, 'protocol_violation', mode);
  }
});
test('arguments are never interpreted by a shell and bad entries are refused before spawning', async () => {
  let spawned = 0;
  const spawnImpl = () => { spawned++; throw new Error('must not spawn'); };
  for (const entry of ['os:system; rm -rf /', 'a b:c', '$(x):y', 'mod']) {
    assert.equal((await invokePython({ python: 'python', entry, spawnImpl })).error.code, 'bad_entry');
  }
  assert.equal((await invokePython({ python: 'python', entry: 'm:f', input: [1], spawnImpl })).error.code, 'invalid_input');
  assert.equal(spawned, 0);
  let seen;
  await invokePython({ python: 'py', moduleDir: 'dir', entry: 'm:f', spawnImpl: (cmd, args, o) => { seen = { cmd, args, shell: o.shell }; throw Object.assign(new Error(), { code: 'ENOENT' }); } });
  assert.deepEqual(seen.args.slice(0, 2), ['-I', '-u']);
  assert.equal(seen.shell, false);
  assert.equal(seen.cmd, 'py');
});
test('a missing interpreter reports interpreter_unavailable', async () => {
  const r = await invokePython({ python: '/definitely/not/python', moduleDir: '.', entry: 'm:f', timeoutMs: 3000 });
  assert.equal(r.error.code, 'interpreter_unavailable');
});

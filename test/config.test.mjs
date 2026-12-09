import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, validateConfig, projectRoot, ConfigError } from '../server/config.mjs';

function fixtureRoot(local) {
  const root = mkdtempSync(join(tmpdir(), 'ranger-config-'));
  mkdirSync(join(root, 'config'));
  copyFileSync(join(projectRoot, 'config', 'default.json'), join(root, 'config', 'default.json'));
  if (local !== undefined) writeFileSync(join(root, 'config', 'local.json'), typeof local === 'string' ? local : JSON.stringify(local));
  return root;
}
const env = { LOCALAPPDATA: 'L:\\Local', ProgramFiles: 'P:\\Programs', 'ProgramFiles(x86)': 'Q:\\Programs86' };

test('defaults load, placeholders expand, and the result is frozen', () => {
  const c = loadConfig({ env, root: fixtureRoot() });
  assert.equal(c.server.host, '127.0.0.1');
  assert.equal(c.server.port, 43127);
  assert.equal(c.ollama.executable, 'L:\\Local\\Programs\\Ollama\\ollama.exe');
  assert.deepEqual(c.edge, ['Q:\\Programs86\\Microsoft\\Edge\\Application\\msedge.exe', 'P:\\Programs\\Microsoft\\Edge\\Application\\msedge.exe']);
  assert.throws(() => { c.server.port = 1; });
});
test('local.json overrides deeply and environment overrides the port', () => {
  const root = fixtureRoot({ vm: { reserveMiB: 2048 }, models: { default: 'other:1b' } });
  const c = loadConfig({ env: { ...env, QWEN_WORKBENCH_PORT: '45000' }, root });
  assert.equal(c.vm.reserveMiB, 2048);
  assert.equal(c.vm.name, 'Kali-zSecurity');
  assert.equal(c.models.default, 'other:1b');
  assert.equal(c.server.port, 45000);
  assert.equal(loadConfig({ env: { ...env, RANGER_PORT: '45001' }, root }).server.port, 45001);
});
test('unsafe or malformed configuration refuses to load', () => {
  for (const bad of [{ server: { host: '0.0.0.0' } }, { server: { port: 80 } }, { ollama: { url: 'http://10.0.0.5:11434' } },
    { vm: { id: 'not-a-uuid' } }, { lease: { heartbeatMs: 5000 } }, { capabilities: { enabled: 'all' } }]) {
    assert.throws(() => loadConfig({ env, root: fixtureRoot(bad) }), ConfigError, JSON.stringify(bad));
  }
  assert.throws(() => loadConfig({ env, root: fixtureRoot('{ not json') }), /not valid JSON/);
  assert.throws(() => loadConfig({ env: { ...env, RANGER_CONFIG: join(tmpdir(), 'missing-ranger.json') }, root: fixtureRoot() }), /missing/);
});
test('missing dependencies are warnings with the path, not silent', () => {
  const c = loadConfig({ env: { LOCALAPPDATA: 'L:\\x' }, root: fixtureRoot() });
  const { errors, warnings } = validateConfig(c, { exists: () => false });
  assert.deepEqual(errors, []);
  assert.ok(warnings.some(w => /Edge not found/.test(w)));
  assert.ok(warnings.some(w => /VBoxManage not found/.test(w)));
  assert.ok(warnings.some(w => /Unresolved placeholder.*ProgramFiles/.test(w)));
});

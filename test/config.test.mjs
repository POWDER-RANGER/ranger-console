import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig, validateConfig, projectRoot, ConfigError, PLACEHOLDER_VM_ID } from '../server/config.mjs';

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
    { vm: { id: 'not-a-uuid' } }, { lease: { heartbeatMs: 5000 } }, { capabilities: { enabled: 'all' } },
    { models: { fallbackContext: 100 } }, { models: { fallbackContext: '8192' } }]) {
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
test('a value with an unresolved placeholder becomes empty as a whole, never a half-expanded path', () => {
  const c = loadConfig({ env: { ProgramFiles: 'P:\\Programs' }, root: fixtureRoot() });
  // Before: "\\Programs\\Ollama\\ollama.exe", which resolves against the current drive.
  assert.equal(c.ollama.executable, '');
  assert.equal(c.nsiFabric.python, '');
  assert.deepEqual(c.edge, ['P:\\Programs\\Microsoft\\Edge\\Application\\msedge.exe']);
  assert.equal(c.virtualbox.vboxmanage, 'P:\\Programs\\Oracle\\VirtualBox\\VBoxManage.exe');
  const probed = [];
  const { warnings } = validateConfig(c, { exists: p => { probed.push(p); return false; } });
  assert.ok(probed.every(p => p === '' || p.startsWith('P:')), probed.join(', '));
  assert.ok(warnings.some(w => w === 'Ollama executable not found'));
  assert.ok(warnings.some(w => /Unresolved placeholder: config.ollama.executable uses \$\{LOCALAPPDATA\}/.test(w)));
});
test('the published placeholder VM id loads but is reported until the VM is enrolled', () => {
  const c = loadConfig({ env, root: fixtureRoot() });
  assert.equal(c.vm.id, PLACEHOLDER_VM_ID);
  assert.ok(validateConfig(c, { exists: () => true }).warnings.some(w => /vm\.id is the published placeholder/.test(w)));
  const enrolled = loadConfig({ env, root: fixtureRoot({ vm: { id: '12345678-1234-1234-1234-123456789abc' } }) });
  assert.deepEqual(validateConfig(enrolled, { exists: () => true }).warnings, []);
});

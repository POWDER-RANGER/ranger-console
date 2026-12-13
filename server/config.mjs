// Loads, expands and validates Ranger Console configuration.
// Precedence: config/default.json < config/local.json (or $RANGER_CONFIG) < environment.
// Malformed configuration throws at load time, so the server and launcher refuse to start
// instead of running with guessed values.
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

export const projectRoot = fileURLToPath(new URL('..', import.meta.url));
export class ConfigError extends Error {}

const isObject = x => x && typeof x === 'object' && !Array.isArray(x);
function merge(base, over) {
  if (!isObject(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) out[key] = isObject(value) && isObject(base?.[key]) ? merge(base[key], value) : value;
  return out;
}
function readJson(path, required) {
  if (!existsSync(path)) {
    if (required) throw new ConfigError(`Configuration file missing: ${path}`);
    return {};
  }
  try { return JSON.parse(readFileSync(path, 'utf8').replace(/^﻿/, '')); }
  catch (error) { throw new ConfigError(`Configuration file is not valid JSON: ${path} (${error.message})`); }
}
// A string with any unresolved placeholder becomes '' as a whole. Substituting '' for just the
// placeholder would leave a root-relative path such as "\Programs\Ollama\ollama.exe", which
// existsSync resolves against the current drive and could match an unintended file.
function expand(value, env, unresolved, path) {
  if (typeof value === 'string') {
    let missing = false;
    const out = value.replace(/\$\{([A-Za-z0-9_()]+)\}/g, (_, name) => {
      const v = env[name];
      if (typeof v !== 'string' || !v) { unresolved.push(`${path} uses \${${name}}`); missing = true; return ''; }
      return v;
    });
    return missing ? '' : out;
  }
  if (Array.isArray(value)) return value.map((x, i) => expand(x, env, unresolved, `${path}[${i}]`));
  if (isObject(value)) return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expand(v, env, unresolved, `${path}.${k}`)]));
  return value;
}
function freeze(value) {
  if (value && typeof value === 'object') { Object.values(value).forEach(freeze); Object.freeze(value); }
  return value;
}

export function loadConfig({ env = process.env, root = projectRoot } = {}) {
  const defaults = readJson(join(root, 'config', 'default.json'), true);
  const localPath = env.RANGER_CONFIG || join(root, 'config', 'local.json');
  let merged = merge(defaults, readJson(localPath, Boolean(env.RANGER_CONFIG)));
  const port = env.RANGER_PORT || env.QWEN_WORKBENCH_PORT;
  if (port !== undefined) merged = merge(merged, { server: { port: Number(port) } });
  const unresolved = [];
  const config = expand(merged, env, unresolved, 'config');
  config.edge = config.browser.edgeCandidates.filter(Boolean);
  Object.defineProperty(config, 'unresolved', { value: unresolved, enumerable: false });
  const { errors } = validateConfig(config, { checkFiles: false });
  if (errors.length) throw new ConfigError('Invalid configuration:\n- ' + errors.join('\n- '));
  return freeze(config);
}

const posInt = (v, min = 1, max = Number.MAX_SAFE_INTEGER) => Number.isSafeInteger(v) && v >= min && v <= max;
const uuid = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
export const PLACEHOLDER_VM_ID = '00000000-0000-0000-0000-000000000000';

// Structural errors are fatal. Missing optional dependencies are warnings; the launcher
// decides which ones it needs (Edge) and the dashboard reports the rest as unavailable.
export function validateConfig(c, { checkFiles = true, exists = existsSync } = {}) {
  const errors = [], warnings = [];
  const need = (ok, message) => { if (!ok) errors.push(message); };
  need(['127.0.0.1', '::1'].includes(c.server?.host), 'server.host must be a loopback address (127.0.0.1 or ::1).');
  need(posInt(c.server?.port, 1024, 65535), 'server.port must be an integer from 1024 to 65535.');
  need(posInt(c.server?.maxRequestBytes, 1024, 64 * 1024 * 1024), 'server.maxRequestBytes must be 1 KiB to 64 MiB.');
  need(posInt(c.server?.proxyTimeoutMs), 'server.proxyTimeoutMs must be a positive integer.');
  let ollamaOk = false;
  try { const u = new URL(c.ollama?.url); ollamaOk = u.protocol === 'http:' && ['127.0.0.1', 'localhost', '[::1]'].includes(u.hostname) && !u.pathname.replace('/', ''); } catch {}
  need(ollamaOk, 'ollama.url must be an http:// loopback URL with no path.');
  need(posInt(c.ollama?.startupTimeoutMs), 'ollama.startupTimeoutMs must be a positive integer.');
  need(typeof c.models?.default === 'string' && c.models.default.length > 0, 'models.default must name a model.');
  need(Array.isArray(c.models?.preferred) && c.models.preferred.every(x => typeof x === 'string'), 'models.preferred must be a string array.');
  need(isObject(c.models?.labels) && Object.values(c.models.labels).every(x => typeof x === 'string'), 'models.labels must map names to strings.');
  need(Number.isSafeInteger(c.models?.fallbackContext) && c.models.fallbackContext >= 512 && c.models.fallbackContext <= 1048576,
    'models.fallbackContext must be an integer from 512 to 1048576.');
  need(Array.isArray(c.browser?.edgeCandidates), 'browser.edgeCandidates must be an array.');
  need(uuid.test(c.vm?.id || ''), 'vm.id must be a VirtualBox UUID.');
  need(typeof c.vm?.name === 'string' && c.vm.name.length > 0, 'vm.name is required.');
  need(posInt(c.vm?.reserveMiB, 256, 65536), 'vm.reserveMiB must be 256 to 65536.');
  for (const key of ['maxScreenshotBytes', 'shutdownPolls', 'shutdownPollMs']) need(posInt(c.vm?.[key]), `vm.${key} must be a positive integer.`);
  for (const key of ['statusTimeoutMs', 'listTimeoutMs', 'startTimeoutMs', 'screenshotTimeoutMs', 'acpiTimeoutMs']) need(posInt(c.virtualbox?.[key]), `virtualbox.${key} must be a positive integer.`);
  need(/^[A-Za-z_][\w.]*:[A-Za-z_]\w*$/.test(c.nsiFabric?.healthEntry || ''), 'nsiFabric.healthEntry must look like module:function.');
  need(posInt(c.nsiFabric?.timeoutMs) && posInt(c.nsiFabric?.maxOutputBytes, 256, 1048576), 'nsiFabric timeout and output limit must be positive integers.');
  need(Number.isSafeInteger(c.nsiFabric?.maxStaleMs) && c.nsiFabric.maxStaleMs >= 0 && c.nsiFabric.maxStaleMs <= 600000,
    'nsiFabric.maxStaleMs must be an integer from 0 to 600000.');
  for (const key of ['startupMs', 'heartbeatMs', 'graceMs', 'serverReadyMs']) need(posInt(c.lease?.[key]), `lease.${key} must be a positive integer.`);
  need(c.lease?.heartbeatMs > 10000, 'lease.heartbeatMs must exceed the 10 s window ping interval.');
  need(Array.isArray(c.capabilities?.enabled) && c.capabilities.enabled.every(x => typeof x === 'string'), 'capabilities.enabled must be a string array.');
  if (checkFiles) {
    const file = (path, label) => { if (!path || !exists(path)) warnings.push(`${label} not found${path ? ': ' + path : ''}`); };
    if (!c.browser.edgeCandidates.some(p => p && exists(p))) warnings.push('Microsoft Edge not found in browser.edgeCandidates (required by the launcher).');
    file(c.ollama.executable, 'Ollama executable');
    file(c.virtualbox.vboxmanage, 'VBoxManage');
    file(c.virtualbox.manager, 'VirtualBox Manager');
    file(c.nsiFabric.python, 'NSI-Fabric Python interpreter');
    file(c.nsiFabric.moduleDir, 'NSI-Fabric module directory');
    for (const note of c.unresolved || []) warnings.push(`Unresolved placeholder: ${note}`);
    if (c.vm.id === PLACEHOLDER_VM_ID) warnings.push(`vm.id is the published placeholder; set the enrolled VM's UUID in config/local.json (VM controls report it unavailable until then).`);
  }
  return { errors, warnings };
}

let cached;
export function getConfig() { return cached ??= loadConfig(); }

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    const c = getConfig();
    const { warnings } = validateConfig(c);
    console.log(`Configuration valid. server=${c.server.host}:${c.server.port} vm=${c.vm.name} model=${c.models.default}`);
    for (const w of warnings) console.log('warning: ' + w);
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}

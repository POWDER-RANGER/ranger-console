import { getConfig } from './config.mjs';
import { invokePython } from './python-stdio.mjs';

let pending, cache, cacheTime = 0;
const percent = x => Number.isFinite(x) && x >= 0 && x <= 100 ? x : null;
const gib = x => Number.isFinite(x) && x >= 0 ? x : null;
const volume = x => x ? { availableGiB: gib(x.available_gib), totalGiB: gib(x.total_gib), usedPercent: percent(x.used_percent) } : null;

export function sanitize(obj) {
  return { state: obj.status === 'ok' ? 'ok' : 'partial', checkedAt: typeof obj.observed_at === 'string' &&
    /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/.test(obj.observed_at) ? obj.observed_at : null,
    cpuPercent: percent(obj.cpu?.used_percent), memory: volume(obj.memory), disk: volume(obj.system_disk),
    uptimeSeconds: Number.isSafeInteger(obj.uptime_seconds) && obj.uptime_seconds >= 0 ? obj.uptime_seconds : null };
}

// Samples NSI-Fabric's msi_local.nsi_msi_health() through the ranger.stdio/1 adapter.
export async function sample({ config = getConfig(), invoke = invokePython, platform = process.platform, signal } = {}) {
  const n = config.nsiFabric;
  if (platform !== 'win32' || !process.env.LOCALAPPDATA) return { state: 'unavailable' };
  const result = await invoke({
    python: n.python, moduleDir: n.moduleDir, entry: n.healthEntry, input: {},
    timeoutMs: n.timeoutMs, maxOutputBytes: n.maxOutputBytes, signal,
    env: { SystemRoot: process.env.SystemRoot || 'C:\\Windows', LOCALAPPDATA: process.env.LOCALAPPDATA,
      TEMP: process.env.TEMP || '', PYTHONIOENCODING: 'utf-8' },
  });
  return result.ok && result.output && typeof result.output === 'object' && !Array.isArray(result.output)
    ? sanitize(result.output) : { state: 'unavailable' };
}

export async function msiHealth() {
  if (cache && Date.now() - cacheTime < 4000) return cache;
  if (!pending) pending = sample().then(v => { cache = v; cacheTime = Date.now(); return v; }).finally(() => { pending = undefined; });
  return pending;
}

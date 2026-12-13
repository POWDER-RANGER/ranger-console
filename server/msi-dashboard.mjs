import { getConfig } from './config.mjs';
import { invokePython } from './python-stdio.mjs';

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

// Read-through cache for host health samples.
//   age < freshMs                    -> cached reading, no sample
//   age < maxStaleMs, last reading ok -> cached reading now, one background refresh (single-flight)
//   otherwise (or no usable reading)  -> wait for a sample (single-flight)
// A sample costs ~1.25 s on the MSI (STATUS.md, MSI run: ~1.0 s of it importing NSI-Fabric's
// msi_local). Serving the last reading while one refresh runs keeps the VM panel's 8 s refresh
// from waiting on it. Readings carry checkedAt, so their age stays visible. maxStaleMs 0 restores
// the old behaviour (wait whenever the reading is older than freshMs). An 'unavailable' reading
// is never served stale. VM start safety reads os.freemem() itself and does not use this cache.
export function createHealthCache({ sampleFn = sample, freshMs = 4000, maxStaleMs = 0, now = Date.now } = {}) {
  let pending, cache, cacheTime = 0;
    const refresh = () => {
    if (!pending) pending = Promise.resolve().then(sampleFn)
      .then(v => { cache = v; cacheTime = now(); return v; })
      .finally(() => { pending = undefined; });
    return pending;
  };
  return async function read() {
    const age = now() - cacheTime;
    if (cache && age < freshMs) return cache;
    if (cache && cache.state !== 'unavailable' && age < maxStaleMs) {
      refresh().catch(() => {});
      return cache;
    }
    return refresh();
  };
}

let shared;
export function msiHealth() {
  if (!shared) shared = createHealthCache({ maxStaleMs: getConfig().nsiFabric.maxStaleMs ?? 0 });
  return shared();
}

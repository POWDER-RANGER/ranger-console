// Time the VM panel waits for host health on its 8 s refresh, with the old cache (maxStaleMs 0)
// and with stale-while-revalidate (maxStaleMs 30000). The sample is a fixture that takes as long
// as the MSI's measured NSI-Fabric sample (p50 1249 ms, STATUS.md MSI run); no Python is spawned.
// The cache clock advances 8 s per refresh; between refreshes the bench waits for any background
// sample to finish, as 8 s of real time would.
//   node bench/host-health.bench.mjs [sampleMs=1249] [refreshes=8]
import { setTimeout as delay } from 'node:timers/promises';
import { createHealthCache } from '../server/msi-dashboard.mjs';

const sampleMs = Number(process.argv[2] || 1249), refreshes = Number(process.argv[3] || 8);
const pct = (xs, p) => { const s = [...xs].sort((a, b) => a - b); return s[Math.min(s.length - 1, Math.floor(p * s.length))]; };

async function run(maxStaleMs) {
  let clock = 0, samples = 0;
  const read = createHealthCache({ maxStaleMs, now: () => clock,
    sampleFn: async () => { samples++; await delay(sampleMs); return { state: 'ok' }; } });
  await read(); // panel's first load always waits
  const waits = [];
  for (let i = 0; i < refreshes; i++) {
    clock += 8000;
    const t = performance.now();
    await read();
    waits.push(performance.now() - t);
    await delay(sampleMs + 50);
  }
  return { maxStaleMs, p50: Math.round(pct(waits, 0.5)), p90: Math.round(pct(waits, 0.9)), max: Math.round(Math.max(...waits)), samples };
}

console.log(`sample ${sampleMs} ms, ${refreshes} refreshes 8 s apart (after the first load)`);
for (const r of [await run(0), await run(30000)])
  console.log(`maxStaleMs ${String(r.maxStaleMs).padStart(5)}: wait p50 ${r.p50} ms, p90 ${r.p90} ms, max ${r.max} ms; NSI-Fabric samples ${r.samples}`);

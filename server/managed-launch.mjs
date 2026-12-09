import { fork, spawn, spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { getConfig, validateConfig } from './config.mjs';

export class WindowLease {
  constructor(now, startup = 90000, heartbeat = 130000, grace = 12000) {
    Object.assign(this, {deadline: now + startup, heartbeat, grace, current: null});
  }
  event(type, id, now) {
    if (type === 'ping') {
      this.current = id;
      this.deadline = now + this.heartbeat;
    } else if (type === 'close' && this.current === id) {
      this.deadline = Math.min(this.deadline, now + this.grace);
    }
  }
  isExpired(now) { return now >= this.deadline; }
}

function watch(child) {
  child.failure = null;
  child.once('error', err => { child.failure = err; });
  return child;
}
function running(ch) { return ch && ch.pid && ch.exitCode === null && !ch.signalCode && !ch.failure; }
export function stopOwned(ch) {
  if (!running(ch)) return;
  // Only direct child processes created by this launcher are passed here.
  if (process.platform === 'win32') {
    const utility = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    spawnSync(utility, ['/PID', String(ch.pid), '/T', '/F'], {windowsHide:true,stdio:'ignore',timeout:5000});
  }
  if (running(ch)) ch.kill();
}
async function status(url, validator) {
  try {
    const res = await fetch(url,{signal:AbortSignal.timeout(700),redirect:'error'});
    return res.ok && validator(await res.json());
  } catch { return false; }
}
async function waitReady(child, probe, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (child.failure) throw child.failure;
    if (!running(child)) throw new Error('A required process exited during startup.');
    if (await probe()) return;
    await delay(250);
  }
  throw new Error('A required process did not become ready.');
}

export async function ownIfNeeded(probe, start, wait) {
  if (await probe()) return null;
  const child = start();
  try { await wait(child, probe); return child; }
  catch (error) { stopOwned(child); throw error; }
}

export async function main({ config = getConfig() } = {}) {
  const { warnings } = validateConfig(config);
  for (const warning of warnings) console.warn('Ranger Console: ' + warning);
  const edge = config.edge.find(existsSync);
  if (!edge) throw new Error('Microsoft Edge is required for the Workbench window. Set browser.edgeCandidates in config/local.json.');
  const host = config.server.host === '::1' ? '[::1]' : config.server.host;
  const address = `http://${host}:${config.server.port}`;
  const ollamaUrl = config.ollama.url;
  let existing = null;
  const already = await status(address+'/health', x => {
    if (x.application === 'qwen-workbench') existing = x;
    return !!existing;
  });
  if (already && existing.managed) {
    console.log('Ranger Console is already open. Use its existing window.');
    return;
  }
  if (already) throw new Error(`Port ${config.server.port} is held by an unmanaged Workbench. No process was stopped.`);
  const token = randomBytes(32).toString('hex');
  const lease = new WindowLease(Date.now(), config.lease.startupMs, config.lease.heartbeatMs, config.lease.graceMs);
  const ollamaProbe = () => status(ollamaUrl+'/api/version', x => typeof x.version==='string');
  let stop = false, ollama, server;
  const ending = () => { stop = true; };
  process.on('SIGINT',ending); process.on('SIGTERM',ending); process.on('SIGBREAK',ending);
  try {
    if (stop) return;
    server = watch(fork(fileURLToPath(new URL('./server.mjs',import.meta.url)),[],{
      env:{...process.env,RANGER_PORT:String(config.server.port),QWEN_WORKBENCH_LEASE:token},
      stdio:['ignore','ignore','inherit','ipc'],windowsHide:true}));
    server.on('message', msg => {
      if (msg?.type === 'ping' || msg?.type === 'close') lease.event(msg.type,msg.id,Date.now());
    });
    await waitReady(server,()=>status(address+'/health',x=>x.application==='qwen-workbench'&&x.managed===true),config.lease.serverReadyMs);
    if (stop) return;
    const browser=spawn(edge,['--app='+address+'/#qwen-lease='+token],{detached:true,stdio:'ignore'});
    await new Promise((resolve,reject)=>{ browser.once('spawn',resolve); browser.once('error',reject); });
    browser.unref();
    // The local VM dashboard does not need an inference service.
    try {
      ollama = await ownIfNeeded(ollamaProbe, () => {
        const exe=config.ollama.executable;
        if (!exe || !existsSync(exe)) throw new Error('Ollama was not found at ollama.executable.');
        return watch(spawn(exe,['serve'],{env:{...process.env,OLLAMA_HOST:new URL(ollamaUrl).host},stdio:'ignore',windowsHide:true}));
      }, (ch, probe) => waitReady(ch,probe,config.ollama.startupTimeoutMs));
    } catch(error) {
      console.warn('Ranger Console: model unavailable; the dashboard remains open. '+error.message);
    }
    while (!stop && running(server) && !lease.isExpired(Date.now())) {
      if (ollama && !running(ollama)) {
        console.warn('Ranger Console: model service stopped; the dashboard remains open.');
        ollama=null;
      }
      await delay(750);
    }
  } finally {
    stopOwned(server);
    stopOwned(ollama);
    process.removeListener('SIGINT',ending); process.removeListener('SIGTERM',ending);
    process.removeListener('SIGBREAK',ending);
  }
}
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch(e=>{ console.error('Ranger Console: '+e.message); process.exitCode=1; });
}

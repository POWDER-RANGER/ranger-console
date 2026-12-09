import { execFile } from 'node:child_process';
import { freemem, tmpdir } from 'node:os';
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { createCleanRecovery } from './kali-recovery.mjs';
import { getConfig } from './config.mjs';

const exec = promisify(execFile);
const cfg = getConfig();
const vm = cfg.vm.id;
const name = cfg.vm.name;
const vb = cfg.virtualbox;
const states = new Set(['running','poweroff','paused','saved','aborted','starting',
                        'stopping','saving','restoring','teleporting','stuck']);
const cold = new Set(['poweroff','saved','aborted']);
const MiB = 1024 ** 2;
const reserveMiB = cfg.vm.reserveMiB;
const exe = vb.vboxmanage;
let last, pending;

export function parseVmState(stdout) {
  const m = /^VMState="([a-z]+)"\r?$/m.exec(stdout);
  return m && states.has(m[1]) ? m[1] : 'unknown';
}
export function inspectConfig(stdout) {
  const memory = Number(/^memory=(\d+)\r?$/m.exec(stdout)?.[1] || 0);
  const lines = stdout.split(/\r?\n/);
  const nics = lines.filter(l=>/^nic[1-8]=/.test(l));
  const seen = new Set(nics.map(l=>l.split('=')[0]));
  const forwards = lines.filter(l=>/^Forwarding\(/.test(l));
  const networkOk = nics.length===8 && seen.size===8 &&
    nics.every(l=>/^nic[1-8]="(?:nat|none)"$/.test(l)) && forwards.every(l=>{
      const parts = /^Forwarding\([0-9]+\)="([^"]+)"$/.exec(l)?.[1].split(',');
      return parts?.length===6 && ['127.0.0.1','::1'].includes(parts[2]);
    });
  const state = parseVmState(stdout);
  const runLevel = Number(/^GuestAdditionsRunLevel=([0-3])\r?$/m.exec(stdout)?.[1] || 0);
  const guestBoot = state !== 'running' ? 'not_running' : runLevel >= 2 ? 'guest_service_up' : 'unconfirmed';
  return { state, guestBoot, memoryMiB:memory>=256 && memory<=131072?memory:null, networkOk };
}
export function activeVmBlock(stdout,target){
  const ids=new Set();
  for(const line of stdout.split(/\r?\n/).filter(x=>x.trim())){
    const row=/^".*"\s+\{([\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12})\}\s*$/i.exec(line.trim());
    if(!row)return 'vm_inventory_unavailable';
    ids.add(row[1].toLowerCase());
  }
  if([...ids].some(id=>id!==target.toLowerCase()))return 'another_vm_active';
  return ids.has(target.toLowerCase())?'not_stopped':null;
}
async function inspectStartSlot(){
  try{
    const {stdout}=await exec(exe,['list','runningvms'],{windowsHide:true,timeout:vb.listTimeoutMs,maxBuffer:262144,encoding:'utf8'});
    return activeVmBlock(stdout,vm);
  }catch{return 'vm_inventory_unavailable';}
}
export function startCheck(x, availableMiB) {
  if (!cold.has(x.state)) return 'not_stopped';
  if (x.activeVmBlock) return x.activeVmBlock;
  if (!x.networkOk) return 'network_requires_review';
  if (x.memoryMiB===null || availableMiB<x.memoryMiB+reserveMiB) return 'not_enough_free_memory';
  return null;
}
function present(data) {
  const availableMiB = Math.floor(freemem()/MiB);
  return { name, platform:'VirtualBox', state:data.state, guestBoot:data.guestBoot, checkedAt:new Date().toISOString(),
    memoryMiB:data.memoryMiB, availableMiB, starting:queue.busy, startFailure,
    recovery:recovery.phase, shutdownPending:recovery.busy,
    startBlock: recovery.startBlock(data.state) || (data.state==='unavailable' ? 'unavailable' : startCheck(data,availableMiB)) };
}
async function inspect() {
  if (process.platform === 'win32') {
    try {
      const {stdout} = await exec(exe,['showvminfo',vm,'--machinereadable'],
        {windowsHide:true,timeout:vb.statusTimeoutMs,maxBuffer:262144,encoding:'utf8'});
      const status=inspectConfig(stdout);
      if(cold.has(status.state))status.activeVmBlock=await inspectStartSlot();
      return status;
    } catch {}
  }
  return {state:'unavailable',guestBoot:'unconfirmed',memoryMiB:null,networkOk:false};
}
export async function kaliStatus() {
  if (last && Date.now()-last.time<3500) return present(last.data);
  if (!pending) {
    pending=inspect().then(data=>{ last={data,time:Date.now()}; return data; })
      .finally(()=>{pending=undefined;});
  }
  return present(await pending);
}
let startFailure = null;
export function makeStartQueue(check, run, onFinished) {
  let busy=false;
  return {
    get busy(){return busy;},
    async request(){
      if(busy)return {ok:false,reason:'already_starting'};
      busy=true;
      let reason;
      try { reason=await check(); }
      catch { reason='virtualbox_start_failed'; }
      if(reason){busy=false;return {ok:false,reason};}
      Promise.resolve().then(run).then(
        ()=>{busy=false;onFinished(null);},
        ()=>{busy=false;onFinished('virtualbox_start_failed');}
      );
      return {ok:true,pending:true};
    }
  };
}
const queue=makeStartQueue(
  async()=>{const status=await inspect();return recovery.startBlock(status.state)||startCheck(status,Math.floor(freemem()/MiB));},
  async()=>{
    startFailure=null;
    last=undefined;
    try {
      await exec(exe,['startvm',vm,'--type','headless'],{windowsHide:true,timeout:vb.startTimeoutMs,maxBuffer:65536});
    } catch (error) {
      // VirtualBox can briefly report an error while its detached frontend acquires the session.
      // Reconcile state without retrying the start or stopping the VM.
      for(let check=0;check<5;check++){
        if ((await inspect()).state==='running') return;
        if(check<4)await new Promise(resolve=>setTimeout(resolve,850));
      }
      throw error;
    }
  },
  failure=>{startFailure=failure;last=undefined;}
);
const recovery=createCleanRecovery({inspect,isStarting:()=>queue.busy,polls:cfg.vm.shutdownPolls,interval:cfg.vm.shutdownPollMs,signal:async()=>{
  last=undefined;
  await exec(exe,['controlvm',vm,'acpipowerbutton'],{windowsHide:true,timeout:vb.acpiTimeoutMs,maxBuffer:65536});
}});
export function requestCleanKaliShutdown(){return recovery.request();}
export async function startKali(){
  const result=await queue.request();
  if(result.ok)recovery.noteStart();
  return result;
}


export function makeKaliFrameReader(run = exec, status = kaliStatus, platform = process.platform) {
  let pending;
  async function capture(){
    if(platform!=='win32' || !["running","paused"].includes((await status()).state))return null;
    const dir=await mkdtemp(join(tmpdir(),"workbench-kali-display-"));
    try{
      const path=join(dir,"frame.png");
      await run(exe,["controlvm",vm,"screenshotpng",path,"0"],{windowsHide:true,timeout:vb.screenshotTimeoutMs,maxBuffer:65536});
      if((await stat(path)).size>cfg.vm.maxScreenshotBytes)return null;
      const bytes=await readFile(path);
      return bytes.length>=24&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?bytes:null;
    } finally { await rm(dir,{recursive:true,force:true}).catch(()=>{}); }
  }
  return function(){
    if(!pending) pending=capture().catch(()=>null).finally(()=>{pending=undefined;});
    return pending;
  };
}
export const kaliFrame=makeKaliFrameReader();

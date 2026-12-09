import test from 'node:test';
import assert from 'node:assert/strict';
import { fork } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createServer } from 'node:net';
import { setTimeout as delay } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import { WindowLease, ownIfNeeded } from '../server/managed-launch.mjs';

test('lease handles close, refresh, stale close, and crash expiry',()=>{
  const lease=new WindowLease(1000,90,130,12);
  assert.equal(lease.isExpired(1090),true);
  lease.event('ping','old',1100);
  lease.event('close','old',1110);
  assert.equal(lease.isExpired(1122),true);
  lease.event('ping','new',1120);
  lease.event('close','old',1121);
  assert.equal(lease.isExpired(1122),false);
  assert.equal(lease.isExpired(1250),true);
});
test('ready existing Ollama is borrowed, not started',async()=>{
  const result=await ownIfNeeded(async()=>true,()=>assert.fail('must not start Ollama'),()=>assert.fail());
  assert.equal(result,null);
});
test('unavailable Ollama is started and tracked as owned',async()=>{
  const child={pid:123};
  assert.equal(await ownIfNeeded(async()=>false,()=>child,async ch=>assert.equal(ch,child)),child);
});
test('real loopback Workbench authenticates and forwards window lifecycle',async()=>{
  const holder=createServer().listen(0,'127.0.0.1');
  await new Promise((r,j)=>{holder.once('listening',r);holder.once('error',j);});
  const port=holder.address().port;
  await new Promise(r=>holder.close(r));
  const base='http://127.0.0.1:'+port;
  const token=randomBytes(32).toString('hex');
  const child=fork(fileURLToPath(new URL('../server/server.mjs',import.meta.url)),[],{
    env:{...process.env,QWEN_WORKBENCH_PORT:String(port),QWEN_WORKBENCH_LEASE:token},
    stdio:['ignore','ignore','inherit','ipc']});
  try {
    let ready=false;
    for(let i=0;i<30;i++){
      try { ready=(await (await fetch(base+'/health')).json()).managed===true; } catch{}
      if(ready) break;
      await delay(100);
    }
    assert.equal(ready,true);
    assert.equal((await fetch(base+'/lifecycle.js')).status,200);
    const post=(type,key)=>fetch(base+'/__lifecycle/'+type,{method:'POST',
      headers:{Origin:base,'X-Workbench-Lease':key,'X-Workbench-Window':'valid-1234-window'}});
    assert.equal((await post('close','wrong')).status,403);
    const receive=()=>new Promise(r=>child.once('message',r));
    for(const type of ['ping','close']){
      const received=receive();
      assert.equal((await post(type,token)).status,204);
      assert.deepEqual(await received,{type,id:'valid-1234-window'});
    }
  } finally { child.kill(); }
});

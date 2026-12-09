import test from 'node:test';
import assert from 'node:assert/strict';
import {createCleanRecovery} from '../server/kali-recovery.mjs';
async function settle(r){for(let i=0;r.busy&&i<20;i++)await new Promise(setImmediate);assert.equal(r.busy,false);}
function setup(states,{isStarting=()=>false,fail=false,pause=async()=>{}}={}){let n=0,i=0;return {
  get calls(){return n;},
  r:createCleanRecovery({inspect:async()=>({state:states[Math.min(i++,states.length-1)]}),signal:async()=>{n++;if(fail)throw Error('simulated');},isStarting,polls:4,pause})
};}
test('requests one shutdown and waits for powered off before a manual retry',async()=>{
  const x=setup(['running','stopping','poweroff']);assert.equal((await x.r.request()).ok,true);await settle(x.r);
  assert.equal(x.calls,1);assert.equal(x.r.phase,'ready');assert.equal(x.r.startBlock('aborted'),'clean_shutdown_not_confirmed');
  assert.equal(x.r.startBlock('poweroff'),null);x.r.noteStart();assert.equal(x.r.phase,'retry_used');
});
test('rejects duplicate and concurrent startup requests',async()=>{
  let release;const block=new Promise(r=>{release=r;});
  const x=setup(['running','running','poweroff'],{pause:()=>block});await x.r.request();
  assert.equal(x.r.startBlock('poweroff'),'shutdown_pending');assert.equal((await x.r.request()).reason,'vm_busy');
  release();await settle(x.r);assert.equal(x.calls,1);
  const y=setup(['running'],{isStarting:()=>true});assert.equal((await y.r.request()).reason,'vm_busy');assert.equal(y.calls,0);
});
test('times out without sending another signal or allowing an unclean restart',async()=>{
  const x=setup(['running']);await x.r.request();await settle(x.r);assert.equal(x.calls,1);
  assert.equal(x.r.phase,'timed_out');assert.equal(x.r.startBlock('aborted'),'clean_shutdown_not_confirmed');
});
test('aborted, saved and failed are never a clean power-off',async()=>{
  for(const state of ['aborted','saved']){const x=setup(['running',state]);await x.r.request();await settle(x.r);
    assert.equal(x.r.phase,'stopped_uncleanly');assert.equal(x.r.startBlock(state),'clean_shutdown_not_confirmed');}
  const y=setup(['running'],{fail:true});assert.equal((await y.r.request()).reason,'shutdown_request_failed');assert.equal(y.r.phase,'failed');
  const z=setup(['paused']);assert.equal((await z.r.request()).reason,'vm_not_running');assert.equal(z.calls,0);
});

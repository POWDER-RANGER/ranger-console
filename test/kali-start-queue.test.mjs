import test from 'node:test';
import assert from 'node:assert/strict';
import {makeStartQueue} from '../server/kali-status.mjs';
test('returns pending immediately, ignores duplicates, and clears after completion',async()=>{
 let release;const running=new Promise(r=>release=r);
 const settled=new Promise(r=>globalThis.finished=r);
 const q=makeStartQueue(async()=>null,()=>running,globalThis.finished);
 assert.deepEqual(await q.request(),{ok:true,pending:true});
 assert.equal(q.busy,true);
 assert.deepEqual(await q.request(),{ok:false,reason:'already_starting'});
 release();
 assert.equal(await settled,null);
 assert.equal(q.busy,false);
});
test('failed guard never executes launch',async()=>{
 const q=makeStartQueue(async()=>'not_enough_free_memory',()=>assert.fail('started'),()=>{});
 assert.deepEqual(await q.request(),{ok:false,reason:'not_enough_free_memory'});
});
test('failed launch reports a final error rather than an early timeout',async()=>{
 let finished;
 const settled=new Promise(r=>finished=r);
 const q=makeStartQueue(async()=>null,async()=>{throw Error('fixture');},finished);
 assert.deepEqual(await q.request(),{ok:true,pending:true});
 assert.equal(await settled,'virtualbox_start_failed');
});

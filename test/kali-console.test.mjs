import test from 'node:test';import assert from 'node:assert/strict';
import {EventEmitter} from 'node:events';import {join} from 'node:path';
import {makeOpenKaliConsole} from '../server/kali-console.mjs';
test('opens only the installed Manager with no arguments, shell, or guest operations',async()=>{
  let detached=false;const app=makeOpenKaliConsole({platform:'win32',programFiles:'fixture',launch:(path,args,opt)=>{
    assert.equal(path,join('fixture','Oracle','VirtualBox','VirtualBox.exe'));assert.deepEqual(args,[]);
    assert.equal(opt.shell,false);assert.equal(opt.windowsHide,false);assert.equal(opt.detached,true);
    const p=new EventEmitter();p.unref=()=>{detached=true;};queueMicrotask(()=>p.emit('spawn'));return p;
  }});assert.deepEqual(await app(),{ok:true});assert.equal(detached,true);
});
test('fails closed if Manager cannot start and does not launch on other hosts',async()=>{
  const fail=makeOpenKaliConsole({platform:'win32',launch:()=>{const p=new EventEmitter();queueMicrotask(()=>p.emit('error',Error('fixture')));return p;}});
  assert.equal((await fail()).ok,false);let calls=0;
  const other=makeOpenKaliConsole({platform:'linux',launch:()=>{calls++;}});assert.equal((await other()).ok,false);assert.equal(calls,0);
});

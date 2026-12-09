import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectConfig,startCheck,kaliStatus} from '../server/kali-status.mjs';
import {msiHealth,sanitize} from '../server/msi-dashboard.mjs';
const sample=['VMState="poweroff"','memory=4096',...Array.from({length:8},(_,i)=>'nic'+(i+1)+'="'+(i===0?'nat':'none')+'"')].join('\n');
test('VM start fails closed for public forwarding, unreviewed adapters, active states, and low free RAM',()=>{
  const loop=inspectConfig(sample+'\nForwarding(0)="ssh,tcp,127.0.0.1,2222,,22"');
  assert.equal(loop.networkOk,true);
  assert.equal(startCheck(loop,5000),'not_enough_free_memory');
  assert.equal(startCheck(loop,7000),null);
  assert.equal(startCheck({...loop,state:'running'},7000),'not_stopped');
  assert.equal(inspectConfig(sample.replace('"nat"','"bridged"')).networkOk,false);
  assert.equal(inspectConfig(sample+'\nForwarding(0)="ssh,tcp,,2222,,22"').networkOk,false);
});
test('dashboard output strips unknown data and rejects invalid readings',()=>{
  const result=sanitize({status:'ok',cpu:{used_percent:500},private:'never forwarded'});
  assert.equal(result.cpuPercent,null);
  assert.equal(Object.hasOwn(result,'private'),false);
});
test('actual local telemetry is available without starting Kali',{skip:process.platform!=='win32'&&'requires the MSI'},async()=>{
  const [vm,host]=await Promise.all([kaliStatus(),msiHealth()]);
  assert.equal(vm.name,'Kali-zSecurity');
  assert.notEqual(vm.state,'unavailable');
  assert.equal(host.state,'ok');
  assert.ok(host.memory.totalGiB>0);
  console.log(JSON.stringify({vm:vm.state,startBlock:vm.startBlock,ramGiB:host.memory.availableGiB}));
});

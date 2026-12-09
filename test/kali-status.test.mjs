import test from 'node:test';
import assert from 'node:assert/strict';
import { kaliStatus, parseVmState, inspectConfig } from '../server/kali-status.mjs';
import { getConfig } from '../server/config.mjs';
test('accepts known Windows VM states and never returns other VirtualBox output', () => {
  assert.equal(parseVmState('name="example"\r\nVMState="aborted"\r\nsecret="x"'),'aborted');
  assert.equal(parseVmState('VMState="running"\n'),'running');
});
test('unknown or missing states fail closed', () => {
  assert.equal(parseVmState('VMState="unrecognized"'),'unknown');
  assert.equal(parseVmState(''),'unknown');
});
test('real MSI probe returns only bounded fields for the enrolled VM', {skip:process.platform!=='win32'&&'requires the MSI'}, async () => {
  const s=await kaliStatus();
  assert.deepEqual(Object.keys(s).sort(),['availableMiB','checkedAt','guestBoot','memoryMiB','name','platform','recovery','shutdownPending','startBlock','startFailure','starting','state']);
  assert.equal(s.name,getConfig().vm.name);
  assert.notEqual(s.state,'unavailable');
  console.log('Observed state: '+s.state);
});

test('guest readiness is bounded and distinct from hypervisor power state', () => {
  assert.equal(inspectConfig('VMState="running"\nGuestAdditionsRunLevel=2\n').guestBoot,'guest_service_up');
  assert.equal(inspectConfig('VMState="running"\nGuestAdditionsRunLevel=1\n').guestBoot,'unconfirmed');
  assert.equal(inspectConfig('VMState="running"\n').guestBoot,'unconfirmed');
  assert.equal(inspectConfig('VMState="poweroff"\nGuestAdditionsRunLevel=3\n').guestBoot,'not_running');
});
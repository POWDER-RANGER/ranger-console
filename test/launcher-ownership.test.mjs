import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { setTimeout as delay } from 'node:timers/promises';
import { ownIfNeeded, stopOwned } from '../server/managed-launch.mjs';

const sleeper = () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(()=>{},1000)'], { stdio: 'ignore', windowsHide: true });
  child.failure = null;
  return child;
};
const alive = pid => { try { process.kill(pid, 0); return true; } catch { return false; } };

test('a service that is already running is borrowed and never stopped', async () => {
  const unrelated = sleeper();
  try {
    await delay(150);
    const owned = await ownIfNeeded(async () => true, () => assert.fail('must not start'), () => assert.fail());
    assert.equal(owned, null);
    stopOwned(owned);
    await delay(300);
    assert.equal(alive(unrelated.pid), true);
  } finally { unrelated.kill(); }
});
test('shutdown stops only the process the launcher started', async () => {
  const unrelated = sleeper();
  const owned = sleeper();
  try {
    await delay(150);
    stopOwned(owned);
    await delay(500);
    assert.equal(alive(owned.pid), false);
    assert.equal(alive(unrelated.pid), true);
  } finally { unrelated.kill(); owned.kill(); }
});
test('a service that fails to become ready is stopped and the error is surfaced', async () => {
  let started;
  await assert.rejects(ownIfNeeded(async () => false, () => (started = sleeper()), async () => { throw new Error('not ready'); }), /not ready/);
  await delay(500);
  assert.equal(alive(started.pid), false);
});

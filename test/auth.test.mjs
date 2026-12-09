import test from 'node:test';
import assert from 'node:assert/strict';
import { createAuth, SCOPES, hasNoBody } from '../server/auth.mjs';

const authority = '127.0.0.1:43127', origin = 'http://' + authority, token = 'a'.repeat(64);
const req = headers => ({ headers: { host: authority, ...headers } });
const auth = createAuth({ authority, origin, leaseToken: token, isConnected: () => true });

test('rejects foreign hosts and cross-origin requests before anything else', () => {
  assert.equal(auth.authenticate(req({ host: 'evil.example:43127' })).ok, false);
  assert.equal(auth.authenticate(req({ host: 'localhost:43127' })).ok, false);
  assert.equal(auth.authenticate(req({ origin: 'http://evil.example' })).status, 403);
});
test('identifies window, same-origin and plain local principals', () => {
  assert.equal(auth.authenticate(req({ origin, 'x-workbench-lease': token })).principal.kind, 'window');
  const same = auth.authenticate(req({ origin, 'x-workbench-lease': 'b'.repeat(64) })).principal;
  assert.deepEqual({ ...same }, { kind: 'local', sameOrigin: true });
  assert.equal(auth.authenticate(req({ 'x-workbench-lease': token })).principal.kind, 'local');
  const unmanaged = createAuth({ authority, origin, leaseToken: token, isConnected: () => false });
  assert.equal(unmanaged.authenticate(req({ origin, 'x-workbench-lease': token })).principal.kind, 'local');
  const noLease = createAuth({ authority, origin, leaseToken: undefined });
  assert.equal(noLease.authenticate(req({ origin, 'x-workbench-lease': 'undefined' })).principal.kind, 'local');
});
test('scope matrix is deterministic and unknown scopes are denied', () => {
  const window = { kind: 'window', sameOrigin: true }, same = { kind: 'local', sameOrigin: true }, local = { kind: 'local', sameOrigin: false };
  const expect = { 'public.read': [1, 1, 1], 'model.invoke': [1, 1, 0], 'window.lifecycle': [1, 0, 0], 'vm.control': [1, 0, 0],
    'vm.display': [1, 0, 0], 'vm.console': [1, 0, 0], 'browser.local': [1, 1, 0] };
  assert.deepEqual(Object.keys(SCOPES).sort(), Object.keys(expect).sort());
  for (const [scope, [w, s, l]] of Object.entries(expect)) {
    assert.deepEqual([window, same, local].map(p => Number(auth.authorize(p, scope))), [w, s, l], scope);
  }
  assert.equal(auth.authorize(window, 'shell.exec'), false);
  assert.equal(auth.authorize(window, 'constructor'), false);
  assert.equal(auth.authorize(null, 'public.read'), false);
});
test('body-shape check rejects content and chunked bodies', () => {
  assert.equal(hasNoBody({ headers: {} }), true);
  assert.equal(hasNoBody({ headers: { 'content-length': '0' } }), true);
  assert.equal(hasNoBody({ headers: { 'content-length': '5' } }), false);
  assert.equal(hasNoBody({ headers: { 'transfer-encoding': 'chunked' } }), false);
});

// Single implementation of request authentication and scope authorization.
// Authentication answers "who sent this": a same-origin loopback page, or the managed
// Workbench window holding the launcher's lease token. Authorization answers "may that
// principal use this scope". Capability execution rules live in the registry, not here.
import { timingSafeEqual } from 'node:crypto';

export const SCOPES = Object.freeze({
  // Read-only observations; any same-origin loopback request.
  'public.read': () => true,
  // Model calls: the request must carry this Workbench's Origin header.
  'model.invoke': p => p.sameOrigin,
  // Anything that changes or reveals VM state beyond status needs the window lease.
  'window.lifecycle': p => p.kind === 'window',
  'vm.control': p => p.kind === 'window',
  'vm.display': p => p.kind === 'window',
  'vm.console': p => p.kind === 'window',
  // Browser-local tools run inside the leased window on attached files only.
  'browser.local': p => p.kind === 'window' || p.sameOrigin,
});

function sameSecret(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const x = Buffer.from(a), y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

export function createAuth({ authority, origin, leaseToken, isConnected = () => true }) {
  function authenticate(req) {
    const reqOrigin = req.headers.origin;
    if (req.headers.host !== authority || (reqOrigin && reqOrigin !== origin)) {
      return { ok: false, status: 403, error: 'This workbench accepts same-origin loopback requests only.' };
    }
    const sameOrigin = reqOrigin === origin;
    const window = Boolean(leaseToken) && isConnected() && sameOrigin && sameSecret(req.headers['x-workbench-lease'], leaseToken);
    return { ok: true, principal: Object.freeze({ kind: window ? 'window' : 'local', sameOrigin }) };
  }
  function authorize(principal, scope) {
    const rule = Object.hasOwn(SCOPES, scope) ? SCOPES[scope] : null;
    return Boolean(rule && principal && rule(principal));
  }
  return { authenticate, authorize };
}

// Request-shape checks shared by routes. These are validation, not authorization.
export function hasNoBody(req) {
  const length = req.headers['content-length'];
  return !(length && length !== '0') && !req.headers['transfer-encoding'];
}
export const isJsonRequest = req => /^application\/json(?:;|$)/i.test(req.headers['content-type'] || '');
export const validWindowId = id => typeof id === 'string' && /^[a-zA-Z0-9-]{12,64}$/.test(id);

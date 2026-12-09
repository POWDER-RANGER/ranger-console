// Capability registry: loads typed contracts, enforces lifecycle rules, and gates invocation.
// Registration describes a capability; it never authorizes running it. A capability runs only
// when every one of these holds: lifecycle state is Operational, its id is listed in
// config.capabilities.enabled, the caller's principal satisfies its scope, its adapter is bound
// on this server, and its input validates. Outputs are validated before they are returned.
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import { compile } from './schema.mjs';
import { projectRoot } from './config.mjs';

export const STATES = Object.freeze(['Proposed', 'Discovered', 'Specified', 'Implemented', 'Tested', 'Verified', 'Operational', 'Deprecated']);
const rank = Object.fromEntries(STATES.map((s, i) => [s, i]));

// Deterministic lifecycle rules. Returns null when the step is legal, else the reason.
export function transitionError(from, to, evidence, { origin } = {}) {
  if (!STATES.includes(to)) return 'unknown state';
  const method = evidence?.method;
  if (!method || typeof evidence.summary !== 'string') return 'evidence with method and summary is required';
  if (from === null) {
    if (to === 'Proposed' || to === 'Discovered') return null;
    if (to === 'Implemented' && origin === 'baseline-original' && method === 'source-review') return null;
    return 'a capability must enter as Proposed or Discovered (baseline code may enter as Implemented)';
  }
  if (from === 'Deprecated') return 'Deprecated is terminal';
  if (to === 'Deprecated') return method === 'retirement' ? null : 'deprecation requires retirement evidence';
  if (to === 'Implemented' && rank[from] > rank.Implemented) return method === 'failure' ? null : 'demotion requires failure evidence';
  const forward = { Discovered: ['Proposed'], Specified: ['Proposed', 'Discovered'], Implemented: ['Specified'],
    Tested: ['Implemented'], Verified: ['Tested'], Operational: ['Verified'] };
  if (!(forward[to] || []).includes(from)) return `${from} -> ${to} is not a permitted step`;
  if (to === 'Tested' && !['automated-fake', 'automated-real'].includes(method)) return 'Tested requires automated test evidence';
  if (to === 'Verified' && !['automated-real', 'operator-observed'].includes(method)) return 'Verified requires evidence from the real target';
  if (to === 'Operational' && (method !== 'operator-approval' || !evidence.approvedBy)) return 'Operational requires operator approval';
  return null;
}

export function checkHistory(contract) {
  const history = contract.lifecycle.history;
  let state = null;
  for (const step of history) {
    const error = transitionError(state, step.state, step.evidence, { origin: contract.provenance.origin });
    if (error) return `${contract.id}: ${error}`;
    state = step.state;
  }
  return state === contract.lifecycle.state ? null : `${contract.id}: lifecycle.state does not match the last history entry`;
}

const metaSchema = JSON.parse(readFileSync(join(projectRoot, 'contracts', 'capability.schema.json'), 'utf8'));
const validateContract = compile(metaSchema, 'capability.schema');

export function loadContracts(dir = join(projectRoot, 'contracts', 'capabilities')) {
  return readdirSync(dir).filter(f => f.endsWith('.json')).sort()
    .map(f => JSON.parse(readFileSync(join(dir, f), 'utf8')));
}

export function createRegistry({ contracts = loadContracts(), handlers = {}, enabled = [], authorize = () => false, now = () => Date.now() } = {}) {
  const entries = new Map();
  const enabledSet = new Set(enabled);
  for (const contract of contracts) {
    const { valid, errors } = validateContract(contract);
    if (!valid) throw new Error(`Invalid capability contract ${contract?.id}: ${errors.slice(0, 3).join('; ')}`);
    if (entries.has(contract.id)) throw new Error(`Duplicate capability id ${contract.id}`);
    const historyError = checkHistory(contract);
    if (historyError) throw new Error(historyError);
    entries.set(contract.id, {
      contract: Object.freeze(structuredClone(contract)),
      input: compile(contract.inputSchema, `${contract.id}.inputSchema`),
      output: compile(contract.outputSchema, `${contract.id}.outputSchema`),
    });
  }

  const serverSide = c => c.adapter.type === 'builtin' || c.adapter.type === 'ollama-proxy';
  const bound = c => c.adapter.type === 'ollama-proxy' || (c.adapter.type === 'builtin' && typeof handlers[c.adapter.handler] === 'function');

  function gate(id, principal) {
    const entry = entries.get(id);
    if (!entry) return { allowed: false, code: 'unknown_capability' };
    const c = entry.contract;
    if (c.lifecycle.state !== 'Operational') return { allowed: false, code: 'not_operational' };
    if (!enabledSet.has(id)) return { allowed: false, code: 'not_enabled' };
    if (!authorize(principal, c.scope)) return { allowed: false, code: 'not_authorized' };
    if (!serverSide(c)) return { allowed: false, code: 'not_server_side' };
    if (!bound(c)) return { allowed: false, code: 'adapter_unbound' };
    return { allowed: true, entry };
  }

  function checkInput(id, input) {
    const entry = entries.get(id);
    return entry ? entry.input(input) : { valid: false, errors: ['unknown capability'] };
  }

  async function invoke(id, input = {}, { principal, signal } = {}) {
    const started = now();
    const requestId = randomUUID();
    const done = (fields) => ({ protocol: 'ranger.invoke/1', id: requestId, capability: id,
      version: entries.get(id)?.contract.version || '0.0.0', durationMs: Math.max(0, now() - started), ...fields });
    const fail = (code, message) => done({ ok: false, error: { code, message } });
    const g = gate(id, principal);
    if (!g.allowed) return fail(g.code, `Capability ${id} is not available: ${g.code}.`);
    const { contract, input: checkIn, output: checkOut } = g.entry;
    if (contract.adapter.type !== 'builtin') return fail('adapter_unbound', 'Only builtin adapters are invoked through the registry in Phase 1.');
    const inCheck = checkIn(input);
    if (!inCheck.valid) return fail('invalid_input', inCheck.errors.slice(0, 3).join('; ').slice(0, 300));
    // A referenced timer (unlike AbortSignal.timeout) guarantees the deadline fires even
    // when nothing else keeps the event loop alive.
    const deadline = new AbortController();
    const timer = setTimeout(() => deadline.abort(new Error('timeout')), contract.timeoutMs);
    const timeout = deadline.signal;
    const combined = signal ? AbortSignal.any([signal, timeout]) : timeout;
    let output;
    try {
      output = await new Promise((resolve, reject) => {
        if (combined.aborted) return reject(combined.reason);
        const onAbort = () => reject(combined.reason);
        combined.addEventListener('abort', onAbort, { once: true });
        Promise.resolve().then(() => handlers[contract.adapter.handler](input, { signal: combined }))
          .then(resolve, reject).finally(() => combined.removeEventListener('abort', onAbort));
      });
    } catch (error) {
      if (timeout.aborted) return fail('timeout', `Capability ${id} exceeded ${contract.timeoutMs} ms.`);
      if (signal?.aborted) return fail('cancelled', `Capability ${id} was cancelled.`);
      return fail('adapter_error', `Capability ${id} failed.`);
    } finally {
      clearTimeout(timer);
    }
    if (contract.outputSchema.contentMediaType === 'image/png') {
      const ok = output === null || (Buffer.isBuffer(output) && output.length >= 24 &&
        output.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])));
      if (!ok) return fail('invalid_output', `Capability ${id} returned data outside its contract.`);
    } else {
      const outCheck = checkOut(output);
      if (!outCheck.valid) return fail('invalid_output', `Capability ${id} returned data outside its contract.`);
    }
    return done({ ok: true, output });
  }

  function list() {
    return [...entries.values()].map(({ contract: c }) => ({
      id: c.id, version: c.version, category: c.category, description: c.description, state: c.lifecycle.state,
      scope: c.scope, adapter: c.adapter.type, enabled: enabledSet.has(c.id), modelTool: c.modelTool?.name || null,
    }));
  }

  return { gate, invoke, list, checkInput, get: id => entries.get(id)?.contract };
}

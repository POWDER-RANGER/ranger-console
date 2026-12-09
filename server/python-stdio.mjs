// Versioned stdio protocol for calling Python functions from Node without a shell.
// One request line in, one response line out:
//   -> {"protocol":"ranger.stdio/1","id":"<uuid>","input":{...}}
//   <- {"protocol":"ranger.stdio/1","id":"<uuid>","ok":true,"output":<json>}
//   <- {"protocol":"ranger.stdio/1","id":"<uuid>","ok":false,"error":{"code":"...","message":"..."}}
// The interpreter and runner are explicit paths, arguments are an array, output is bounded,
// and timeouts and cancellation kill the whole process tree.
import { spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { projectRoot } from './config.mjs';

export const PROTOCOL = 'ranger.stdio/1';
export const RUNNER = join(projectRoot, 'adapters', 'python', 'ranger_stdio.py');
const ENTRY = /^[A-Za-z_][\w.]*:[A-Za-z_]\w*$/;
const fail = (code, message) => ({ ok: false, error: { code, message: String(message).slice(0, 300) } });

function killTree(child) {
  if (!child.pid || child.exitCode !== null || child.signalCode) return;
  if (process.platform === 'win32') {
    const tool = join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe');
    spawnSync(tool, ['/PID', String(child.pid), '/T', '/F'], { windowsHide: true, stdio: 'ignore', timeout: 5000 });
  }
  if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
}

export function invokePython({ python, moduleDir, entry, input = {}, timeoutMs = 5000, maxOutputBytes = 65536,
  maxStderrBytes = 4096, signal, env, runner = RUNNER, spawnImpl = spawn }) {
  if (typeof python !== 'string' || !python) return Promise.resolve(fail('interpreter_unavailable', 'No Python interpreter is configured.'));
  if (!ENTRY.test(entry || '')) return Promise.resolve(fail('bad_entry', 'Entry must look like module:function.'));
  if (!input || typeof input !== 'object' || Array.isArray(input)) return Promise.resolve(fail('invalid_input', 'Input must be a JSON object.'));
  if (signal?.aborted) return Promise.resolve(fail('cancelled', 'Cancelled before start.'));
  const id = randomUUID();
  return new Promise(resolve => {
    let settled = false, outBytes = 0, errBytes = 0, timer;
    const out = [], err = [];
    let child;
    const finish = result => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener('abort', onAbort);
      result.stderr = Buffer.concat(err).toString('utf8');
      resolve(result);
    };
    const stop = result => { killTree(child); finish(result); };
    const onAbort = () => stop(fail('cancelled', 'Cancelled by caller.'));
    try {
      child = spawnImpl(python, ['-I', '-u', runner, moduleDir || '.', entry], {
        cwd: moduleDir || undefined, shell: false, windowsHide: true, stdio: ['pipe', 'pipe', 'pipe'],
        env: env || { SystemRoot: process.env.SystemRoot || '', PATH: process.env.PATH || '', PYTHONIOENCODING: 'utf-8' },
      });
    } catch (error) { return finish(fail('interpreter_unavailable', error.code || 'spawn failed')); }
    timer = setTimeout(() => stop(fail('timeout', `No response within ${timeoutMs} ms.`)), timeoutMs);
    signal?.addEventListener('abort', onAbort, { once: true });
    child.once('error', error => finish(fail('interpreter_unavailable', error.code || 'spawn failed')));
    child.stdout.on('data', chunk => {
      outBytes += chunk.length;
      if (outBytes > maxOutputBytes) return stop(fail('output_limit', `Response exceeded ${maxOutputBytes} bytes.`));
      out.push(chunk);
    });
    child.stderr.on('data', chunk => {
      if (errBytes < maxStderrBytes) err.push(chunk.subarray(0, maxStderrBytes - errBytes));
      errBytes += chunk.length;
    });
    child.stdin.on('error', () => {});
    child.stdin.end(JSON.stringify({ protocol: PROTOCOL, id, input }) + '\n');
    child.once('close', code => {
      if (settled) return;
      const text = Buffer.concat(out).toString('utf8');
      const lines = text.split('\n').filter(line => line.trim());
      if (lines.length !== 1) return finish(fail(code ? 'adapter_crashed' : 'protocol_violation', `Expected one response line, got ${lines.length}.`));
      let response;
      try { response = JSON.parse(lines[0]); } catch { return finish(fail('protocol_violation', 'Response was not JSON.')); }
      if (!response || response.protocol !== PROTOCOL || response.id !== id || typeof response.ok !== 'boolean') {
        return finish(fail('protocol_violation', 'Response did not match the request protocol or id.'));
      }
      if (!response.ok) {
        const c = /^[a-z_]{1,40}$/.test(response.error?.code || '') ? response.error.code : 'adapter_error';
        return finish(fail(c, typeof response.error?.message === 'string' ? response.error.message : 'Adapter error.'));
      }
      finish({ ok: true, output: response.output });
    });
  });
}

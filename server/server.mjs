import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { kaliStatus, startKali, kaliFrame, requestCleanKaliShutdown } from './kali-status.mjs';
import { msiHealth } from './msi-dashboard.mjs';
import { openKaliConsole } from './kali-console.mjs';
import { getConfig } from './config.mjs';
import { createAuth, hasNoBody, isJsonRequest, validWindowId } from './auth.mjs';
import { createRegistry } from './registry.mjs';

const config = getConfig();
const port = config.server.port;
const authority = `${config.server.host === '::1' ? '[::1]' : config.server.host}:${port}`;
const origin = `http://${authority}`;
const ollama = config.ollama.url.replace(/\/$/, '');
const leaseToken = process.env.QWEN_WORKBENCH_LEASE;
const managed = () => Boolean(leaseToken && process.connected);

const auth = createAuth({ authority, origin, leaseToken, isConnected: () => process.connected });
const registry = createRegistry({
  enabled: config.capabilities.enabled,
  authorize: auth.authorize,
  handlers: {
    'host.health': () => msiHealth(),
    'vm.status': () => kaliStatus(),
    'vm.start': () => startKali(),
    'vm.shutdown': () => requestCleanKaliShutdown(),
    'vm.display': () => kaliFrame(),
    'vm.console': () => openKaliConsole(),
  },
});

const files = new Map([
  ['/', ['index.html', 'text/html; charset=utf-8']],
  ['/app.js', ['app.js', 'text/javascript; charset=utf-8']],
  ['/kali-panel.js', ['kali-panel.js', 'text/javascript; charset=utf-8']],
  ['/lifecycle.js', ['lifecycle.js', 'text/javascript; charset=utf-8']],
  ['/engine.js', ['engine.js', 'text/javascript; charset=utf-8']],
  ['/workbench-tools.js', ['workbench-tools.js', 'text/javascript; charset=utf-8']],
  ['/model-routing.js', ['model-routing.js', 'text/javascript; charset=utf-8']],
  ['/ranger-avatar.png', ['ranger-avatar.png', 'image/png']],
  ['/style.css', ['style.css', 'text/css; charset=utf-8']],
]);

function reply(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8' });
  res.end(JSON.stringify(data));
}

// Returns the parsed body and the exact bytes received, so /api/chat can forward the original
// bytes instead of re-serializing a body that may carry ~14 MiB of base64 images.
async function readRequest(req) {
  const limit = config.server.maxRequestBytes;
  const chunks = [];
  let length = 0;
  for await (const chunk of req.iterator({ destroyOnReturn: false })) {
    length += chunk.length;
    if (length > limit) {
      req.resume();
      throw Object.assign(new Error(`The request exceeds the ${Math.round(limit / 1048576)} MiB limit.`), { status: 413 });
    }
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks);
  try {
    return { body: JSON.parse(raw.toString('utf8')), raw };
  } catch {
    throw Object.assign(new Error('Invalid JSON request.'), { status: 400 });
  }
}

// Runs a builtin capability through the registry and maps its envelope onto HTTP.
async function capability(res, id, principal, status = () => 200) {
  const result = await registry.invoke(id, {}, { principal });
  if (!result.ok) {
    const code = { not_authorized: 403, not_enabled: 403, not_operational: 403, timeout: 504 }[result.error.code] || 502;
    return reply(res, code, { error: result.error.message, code: result.error.code });
  }
  return reply(res, status(result.output), result.output);
}

const windowDenied = 'Authorize from your Workbench window.';
const noParams = 'This endpoint does not accept parameters.';
let lastWindowPing = 0;

// One table for every dynamic route: method, required scope, request-shape rule, handler.
const routes = new Map([
  ['/health', { GET: { scope: 'public.read', run: (req, res) => reply(res, 200, {
    application: 'qwen-workbench', managed: managed(), windowActive: Date.now() - lastWindowPing < config.lease.heartbeatMs }) } }],
  ['/api/msi-health', { methodError: 'Read-only endpoint.', GET: { scope: 'public.read', run: (req, res, p) => capability(res, 'host.health.read', p) } }],
  ['/api/kali-status', { methodError: 'Read-only endpoint.', GET: { scope: 'public.read', run: (req, res, p) => capability(res, 'vm.status.read', p) } }],
  ['/api/capabilities', { methodError: 'Read-only endpoint.', GET: { scope: 'public.read', run: (req, res) => reply(res, 200, { capabilities: registry.list() }) } }],
  ['/api/ui-config', { methodError: 'Read-only endpoint.', GET: { scope: 'public.read', run: (req, res) => reply(res, 200, {
    models: { default: config.models.default, preferred: config.models.preferred, labels: config.models.labels,
      fallbackContext: config.models.fallbackContext } }) } }],
  ['/api/kali-start', { POST: { scope: 'vm.control', denied: windowDenied, noBody: noParams,
    run: (req, res, p) => capability(res, 'vm.start', p, r => r.ok ? 202 : 409) } }],
  ['/api/kali-clean-shutdown', { POST: { scope: 'vm.control', denied: windowDenied, noBody: noParams,
    run: (req, res, p) => capability(res, 'vm.shutdown.clean', p, r => r.ok ? 202 : 409) } }],
  ['/api/kali-open-console', { POST: { scope: 'vm.console', denied: windowDenied, noBody: noParams,
    run: (req, res, p) => capability(res, 'vm.console.open', p, r => r.ok ? 200 : 503) } }],
  ['/api/kali-display', { POST: { scope: 'vm.display', denied: 'Open the managed Workbench window to view Kali.', noBody: 'The display does not accept parameters.',
    run: async (req, res, p) => {
      const result = await registry.invoke('vm.display.capture', {}, { principal: p });
      if (!result.ok) return reply(res, result.error.code === 'not_authorized' ? 403 : 502, { error: result.error.message, code: result.error.code });
      if (!result.output) { res.writeHead(204); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/png', 'Content-Length': result.output.length });
      return res.end(result.output);
    } } }],
  ...['ping', 'close'].map(type => [`/__lifecycle/${type}`, { POST: { scope: 'window.lifecycle', denied: 'Workbench window authorization required.',
    run: (req, res) => {
      const id = req.headers['x-workbench-window'];
      if (!validWindowId(id) || !process.connected) return reply(res, 403, { error: 'Workbench window authorization required.' });
      if (type === 'ping') lastWindowPing = Date.now();
      process.send({ type, id });
      res.writeHead(204); return res.end();
    } } }]),
  ['/api/tags', { GET: { scope: 'public.read', proxy: 'model.list' } }],
  ['/api/ps', { methodError: 'Read-only endpoint.', GET: { scope: 'public.read', proxy: 'model.running' } }],
  ['/api/show', { POST: { scope: 'model.invoke', denied: 'Model requests must come from this Workbench.', proxy: 'model.show' } }],
  ['/api/chat', { POST: { scope: 'model.invoke', denied: 'Model requests must come from this Workbench.', proxy: 'model.chat' } }],
]);

async function proxy(req, res, path, id, principal) {
  const gate = registry.gate(id, principal);
  if (!gate.allowed) return reply(res, 403, { error: `Capability ${id} is not available: ${gate.code}.`, code: gate.code });
  const connection = new AbortController();
  res.once('close', () => connection.abort());
  try {
    const options = { method: req.method, signal: connection.signal };
    if (req.method === 'POST') {
      if (!isJsonRequest(req)) return reply(res, 403, { error: 'Model requests must come from this Workbench.' });
      const { body, raw } = await readRequest(req);
      if (!body || typeof body !== 'object' || !registry.checkInput(id, body).valid) return reply(res, 400, { error: 'Select an installed model.' });
      options.headers = { 'Content-Type': 'application/json' };
      options.body = path === '/api/show' ? JSON.stringify({ model: body.model }) : raw;
    }
    if (path !== '/api/chat') options.signal = AbortSignal.any([connection.signal, AbortSignal.timeout(config.server.proxyTimeoutMs)]);
    const upstream = await fetch(ollama + path, options);
    res.writeHead(upstream.status, { 'Content-Type': upstream.headers.get('content-type') || 'application/json' });
    if (upstream.body) await pipeline(Readable.fromWeb(upstream.body), res);
    else res.end();
  } catch (error) {
    if (res.destroyed || connection.signal.aborted) return;
    if (res.headersSent) return res.destroy();
    reply(res, error.status || 502, {
      error: error.status ? error.message : `Could not reach Ollama at ${new URL(ollama).host}. Check that Ollama is running.`,
    });
  }
}

const server = createServer(async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' blob: data:; connect-src 'self'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'; object-src 'none'");
  const identity = auth.authenticate(req);
  if (!identity.ok) return reply(res, identity.status, { error: identity.error });
  const principal = identity.principal;
  const path = req.url;
  const route = routes.get(path);
  if (route) {
    const handler = route[req.method];
    if (!handler) return reply(res, 405, { error: route.methodError || 'Method not allowed.' });
    if (!auth.authorize(principal, handler.scope)) return reply(res, 403, { error: handler.denied || 'Not authorized.' });
    if (handler.noBody && !hasNoBody(req)) return reply(res, 400, { error: handler.noBody });
    try {
      if (handler.proxy) return await proxy(req, res, path, handler.proxy, principal);
      return await handler.run(req, res, principal);
    } catch {
      if (!res.headersSent) return reply(res, 500, { error: 'The Workbench could not complete this request.' });
      return res.destroy();
    }
  }
  if (req.method === 'GET' && files.has(path)) {
    const [filename, type] = files.get(path);
    try {
      const content = await readFile(new URL('../public/' + filename, import.meta.url));
      res.writeHead(200, { 'Content-Type': type });
      return res.end(content);
    } catch {
      return reply(res, 500, { error: 'A Workbench application file is missing.' });
    }
  }
  return reply(res, 404, { error: 'Page not found.' });
});

server.on('error', (error) => {
  console.error(error.message);
  process.exitCode = 1;
});
if (process.connected && leaseToken) process.once('disconnect', () => process.exit(0));
server.listen(port, config.server.host);

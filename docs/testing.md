# Testing

```
npm test                 # node --test test/*.test.mjs
npm run check-config     # configuration errors and missing-dependency warnings
node --test test/<file>.test.mjs   # one file
```

No npm dependencies. Python tests use any Python 3 on `PATH` and skip without one.

## Evidence classes

Results are reported in three classes and never merged:

| Class | Meaning | Runs on |
|---|---|---|
| **fixture** | Logic exercised against fakes (injected `exec`, `spawn`, `inspect`, fake Ollama streams, fixture Python modules) | any OS |
| **live-local** | Real processes or sockets on the test machine: the real server route table on a loopback port, real child processes for launcher ownership, a real Python 3 interpreter for `ranger.stdio/1` | any OS with Node 22+ (and Python 3 for stdio) |
| **MSI-only** | Real VirtualBox, the enrolled Kali VM, NSI-Fabric host health, or Microsoft Edge | the MSI; reported as `SKIP` elsewhere |

A pass in one class is not evidence for another. In particular, a Linux run says nothing about
VirtualBox, Edge or NSI-Fabric behaviour.

## Suite inventory

| File | Covers | Class |
|---|---|---|
| `auth.test.mjs` | principals, loopback/origin checks, scope matrix, body shape | fixture |
| `config.test.mjs` | precedence, placeholder expansion, refusal of unsafe config, warnings | fixture |
| `registry.test.mjs` | 14 contracts vs meta-schema, Operational set equals the allowlist, lifecycle rules, gating, timeouts, PNG output, model-tool drift | fixture |
| `contract-consistency.test.mjs` | contracts vs server: builtin handlers bound (none orphaned), route capability exists/enabled with the same scope, proxy paths, browser modules served, registry error codes in `response.schema.json` | fixture (reads source as text) |
| `model-routing.test.mjs` | model selection order, case handling, non-chat filter, fallback/config drift, served-module allowlist, context window resolution (fallback `num_ctx` through the engine, stubbed fetch) | fixture |
| `source-tools.test.mjs`, `workbench-auto-tools.test.mjs` | attached-source tools, Workbench tools, tool-call loop against a fake model | fixture |
| `kali-status.test.mjs` | VM state parsing, guest readiness | fixture; one MSI-only probe |
| `msi-dashboard.test.mjs` | telemetry sanitising, VM start guards | fixture; one MSI-only probe |
| `host-health-cache.test.mjs` | host health fresh/stale/refresh rules, single-flight, unavailable never served stale | fixture |
| `kali-start-queue.test.mjs`, `kali-clean-recovery.test.mjs`, `kali-display.test.mjs`, `kali-console.test.mjs` | start queue, clean-shutdown recovery, screenshot reader, Manager launch | fixture |
| `python-stdio.test.mjs` | `ranger.stdio/1` round trip, limits, timeout, cancellation, protocol violations | live-local (Python 3) |
| `launcher-ownership.test.mjs` | borrow vs own, stop only owned processes | live-local |
| `lifecycle.test.mjs` | window lease; one real loopback server forwarding lifecycle | fixture + live-local |
| `server-routes.test.mjs` | real server: auth, scopes, methods, body rules, static allowlist | live-local |
| `model-proxy.test.mjs` | real server proxying to a fake Ollama: byte-identical chat forwarding, NDJSON streaming, `/api/show` narrowing, refused bodies never forwarded | live-local |
| `ranger-browser.test.mjs` | headless Edge against the real `public/` app with a fake backend | MSI-only (exits with `SKIP` without Edge) |

The route test never sends a valid lease to an endpoint that changes VM state.

## Continuous integration

`.github/workflows/test.yml` runs `npm test` and `npm run check-config` on Ubuntu with Node 22
and 24 and Python 3.12, on every push and pull request. It covers the fixture and live-local
classes only. MSI-only tests report as skipped there.

## Recorded results

| Date | Host | Commit | Result | Source |
|---|---|---|---|---|
| 2026-12-08 | MSI (Windows) | pre-Phase 1 baseline | 25/25 pass | documented in the capability contracts' lifecycle evidence; not re-run here |
| 2026-12-09 | Linux cloud container, Node 22.23.5, Python 3.13 | `f5ca198` (imported snapshot) | 59 tests: 57 pass, 2 skip (MSI-only), 0 fail; `ranger-browser` printed its Edge `SKIP` | `npm test`, run directly |
| 2026-12-09 | same | branch `claude/project-thread-hds7fx` | 70 tests: 68 pass, 2 skip (MSI-only), 0 fail | `npm test`, run directly |
| 2026-12-09 (second run) | same | branch `claude/project-thread-hds7fx` | 76 tests: 74 pass, 2 skip (MSI-only), 0 fail | `npm test`, run directly |
| 2026-12-09 (third run) | same | branch `claude/project-thread-hds7fx` | 77 tests: 75 pass, 2 skip (MSI-only), 0 fail | `npm test`, run directly |

The full Phase 1 suite has not yet been recorded on the MSI after the snapshot import. Until it
is, MSI-only behaviour on this tree is **unverified**.

## Benchmarks

```
node bench/chat-gateway.bench.mjs [MiB=12] [runs=15]
```

Times one `/api/chat` turn with a large image through the real server to a fake Ollama, against
the same request sent directly, and prints the gateway overhead. Live-local; no model needed.

| Date | Host | Change | Gateway overhead p50 (12 MiB body) |
|---|---|---|---|
| 2026-12-09 | Linux container, Node 22.23.5 | before: body re-serialized | 90-103 ms (3 runs × 15) |
| 2026-12-09 | same | after: received bytes forwarded | 49-54 ms (3 runs × 15) |

Not yet measured on the MSI.

## Adding tests

- Inject `exec`, `spawn`, `platform`, `inspect` or `invoke` rather than touching real VMs.
- Gate real-target tests with `{ skip: process.platform !== 'win32' && 'requires the MSI' }`
  so they report as skipped, never as passed.
- A new browser module must also be added to the server's static file map; the model-routing
  test fails otherwise.

# Development status

## Snapshot (2026-12-09)

Source: MSI Projects/ranger-console working tree, base 02e233a, including staged and untracked Phase 1 files. Node >=22, no npm dependencies. See README, contracts, adapters, and docs/decisions.
- Existing capability registry, auth, model integration, VM panel, Python stdio and tests imported.
- Public config replaces the local VM UUID with a placeholder: configure config/local.json for the target VM before live use. No local overrides or original backup history are published.

## Run log

### 2026-12-09 — branch `claude/project-thread-hds7fx` (Linux cloud container, Node 22.23.5, Python 3.13)

Baseline on the imported snapshot `f5ca198`: `npm test` 59 tests, 57 pass, 2 skip (MSI-only), 0 fail. No Phase 1 regressions found on Linux.

| Change | State | Evidence |
|---|---|---|
| Model routing extracted to `public/model-routing.js`; default model now matched case-insensitively (old code fell through to the smallest model); `/api/ui-config` fallback kept equal to `config/default.json` | implemented, tested (fixture) | `test/model-routing.test.mjs`; old function reproduced and shown to pick `tiny:0.5b` |
| Every browser module import must be in the server's static allowlist | tested (fixture) | `test/model-routing.test.mjs` |
| Config: a value with an unresolved `${NAME}` becomes `''` whole (no half-expanded `\Programs\...` probes); `check-config` warns while `vm.id` is the placeholder | implemented, tested (fixture) | `test/config.test.mjs`; `npm run check-config` on Linux |
| Model gateway forwards `/api/chat` bytes unchanged instead of re-serializing | implemented, tested (live-local), benchmarked | `test/model-proxy.test.mjs` (fails on old code); `bench/chat-gateway.bench.mjs`: overhead p50 90-103 ms → 49-54 ms at 12 MiB |
| `docs/testing.md`, `docs/recovery.md`, `docs/phase-2.md` written from code, tests and ADRs | done | README links now resolve |

After the changes: `npm test` 70 tests, 68 pass, 2 skip (MSI-only), 0 fail.

**Unverified:** nothing in this run touched the MSI. Edge browser regression, real VirtualBox status, NSI-Fabric health and the full suite on Windows have not been run on this tree. The model-picker change has not been seen in a real Workbench window.

### 2026-12-09, second run (same branch, same host)

| Change | State | Evidence |
|---|---|---|
| `test/contract-consistency.test.mjs`: every builtin contract handler is bound in `server.mjs` and no handler is orphaned; every route's capability exists, is enabled by default and has the same scope as its route; `ollama-proxy` upstream paths match their routes; browser adapters name a served module; every registry error code is in `response.schema.json`; both envelopes compile | implemented, tested (fixture) | 6 tests pass; mutation checks (route scope changed, handler unbound) each make it fail, then restored |

No inconsistencies found in the current contracts. `npm test`: 76 tests, 74 pass, 2 skip (MSI-only), 0 fail.

### 2026-12-09, third run (same branch, same host)

| Change | State | Evidence |
|---|---|---|
| `.github/workflows/test.yml`: `npm test` + `npm run check-config` on Ubuntu, Node 22 and 24 | implemented; first CI result recorded in PR #1 | owner said to continue after being asked about the workflow |
| New capability `model.running` (`GET /api/ps`, read-only, `public.read`): which Ollama models are loaded in memory. Lifecycle `Tested`, not in `capabilities.enabled`, so the route refuses with `not_operational` | implemented, tested (fixture + live-local) | `test/registry.test.mjs`, `test/server-routes.test.mjs`, `test/model-proxy.test.mjs` |

`npm test`: 77 tests, 75 pass, 2 skip (MSI-only), 0 fail.

To make `model.running` usable: observe `/api/ps` on the MSI (Verified, operator-observed), approve it (Operational, operator-approval), add it to `capabilities.enabled`. Steps in docs/capabilities.md.

## Blocked / needs the owner

- MSI validation of this branch (`npm test` on the MSI; `ranger-browser.test.mjs` needs Edge).
- `config/local.json` with the enrolled VM UUID exists only on the MSI.
- The Phase 2 plan was not in the snapshot; `docs/phase-2.md` lists only what code and ADRs defer.

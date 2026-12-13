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

### 2026-12-09, MSI run (Windows 11, Node 24.19.0, VirtualBox 7.2.16, Ollama 0.40.16, RTX 4060 8 GiB, 16 GiB RAM)

Unattended; Curtis was not at the machine. Measurements only, no code changes. Live = real VM, real NSI-Fabric probe, real local models. Bench scripts were kept outside the repo.

| Check | Result |
|---|---|
| `npm test` with the published config | 77 tests, 75 pass, **2 fail**: both MSI-only tests get `unavailable` because `vm.id` is the placeholder. Expected; there is no `config/local.json` anywhere on the MSI |
| `npm test` with `RANGER_CONFIG` pointing at a temporary override (outside the repo) that sets only `vm.id` to the enrolled Kali-zSecurity UUID | **77/77 pass**, including both MSI-only tests (VM `running`, `startBlock` `not_stopped`, host free RAM 1.5 GiB) and `ranger-browser.test.mjs` in real Edge |
| `npm run check-config` (same override) | valid |

VM status and host health latency (live, read-only: `showvminfo` and `list runningvms` only, VM was already running and was not touched). n=12 unless noted, ms:

| Path | p50 | p90 | max |
|---|---|---|---|
| `VBoxManage showvminfo --machinereadable` | 89 | 101 | 224 |
| `VBoxManage list runningvms` | 60 | 62 | 63 |
| `kaliStatus()` uncached | 157 | 197 | 329 |
| `kaliStatus()` cached | 0 | 0 | 0 |
| `kaliStatus()` x8 concurrent, cold (n=5) | 153 | 238 | 238 |
| host health `sample()` (NSI-Fabric Python spawn) | 1249 | 1531 | 1692 |
| dashboard refresh, both uncached in parallel (n=6) | 1414 | 2563 | 2563 |

Single-flight works (8 concurrent callers cost the same as one). Host health is 4-12x the ~100-300 ms that ADR 0005 assumed. Split by hand (n=6): interpreter start ~60 ms, **`import msi_local` ~1.0 s** (it pulls in pydantic_settings, which also prints an `IncompleteFieldDefinitionWarning` on every spawn), `nsi_msi_health()` itself 251 ms (a fixed 0.25 s CPU-sample sleep). The cost is in NSI-Fabric, not in this repo.

Image re-send on tool rounds (live, `hf.co/HauhauCS/Qwen3.5-9B...:Q4_K_M`, the configured preferred model, tools+vision). Two 1280x720 PNGs (1.9 MB each, 5.1 MB body), messages built the way `public/engine.js` builds them, `num_ctx` 8192, `keep_alive` 5m. Median of 4 and of 3 repeats (two runs agreed within 30 ms):

| Request | wall ms | prompt eval ms | Ollama load ms |
|---|---|---|---|
| round 1 (images new) | 3242 | 2384 | 82 |
| rounds 2, 3, 5 (same images re-sent) | 1160-1177 | 127-138 | 81-83 |
| text-only control, fresh prefix | 995 | 325 | 8 |

Ollama reuses its prompt cache across rounds, so the images are not re-encoded (2.4 s is paid once). Each extra image round still costs about **0.33 s** inside Ollama outside prompt eval and generation (~75 ms of it reported as load) against ~0.06 s for text, so up to ~1.3 s over 4 extra rounds. Wall time matched Ollama's `total_duration`, so the cost is in Ollama, not the gateway. Not measured: a round after the cache is evicted (an unrelated request in between did not evict it).

`/api/ps` (live): `GET` returns 200 `application/json`; `{"models":[]}` when idle; with a model loaded, entries carry `name, model, size, digest, details, expires_at, size_vram, context_length`. Latency n=30: p50 25 ms, p90 42 ms (`/api/tags` p50 123 ms). `POST /api/ps` upstream is 405, which matches the route's read-only method. This is the evidence BACKLOG item 4 asks for; `model.running` was **not** promoted or enabled.

**New finding (live):** with the Context window left at "Use model default" (the UI default, and reset on every model change) the configured default model `qwen3:4b-instruct-2507-q4_K_M` does **not load** on this MSI. The UI sends no `num_ctx`, the model has no `num_ctx` parameter, and Ollama 0.40.16 sizes the KV cache for its native 262,144-token context: it tried to allocate 34,359,738,368 bytes (32 GiB) and failed with `llama-server reported out-of-memory during startup`. Reproduced twice. With `num_ctx` 8192 the same model loaded in 2.7 s. The 9B loaded without `num_ctx` but took 29 s cold. Not fixed here (see BACKLOG item 1).

Memory note: with Kali running, free RAM was 1.5-2.2 GiB. Loading the 9B (6.4 GB, 5.6 GB in VRAM) took it down to 0.6 GiB. Every model was unloaded after the run.

Not done: the model picker in a real Workbench window (that needs the managed launcher to open Edge on Curtis's desktop).

### 2026-12-13 — branch `claude/project-thread-6h7vex`, stacked on PR #1 (Linux cloud container, Node 22.23.5)

Baseline: PR #1 head `b7ca145`, `npm test` 77 tests, 75 pass, 2 skip (MSI-only), 0 fail. Curtis handed these engineering calls over ("figure it out"); both are defaults that change no scope, lifecycle or enabled list.

| Change | State | Evidence |
|---|---|---|
| BACKLOG item 1: `resolveContext()` in `public/model-routing.js`. With Context on "Use model default" and no `num_ctx` in the model's Modelfile, the Workbench now sends `models.fallbackContext` (new key, default 8192, clamped to the trained length). A Modelfile `num_ctx` is still left alone (nothing sent); an explicit choice always wins; if `/api/show` has not answered, nothing is sent, as before. The context hint says when the fallback applies. | implemented, tested (fixture) | `test/model-routing.test.mjs`: rules, and a stubbed-fetch run through `public/engine.js` showing `options.num_ctx` 8192 reaches `/api/chat` only in the fallback case; mutation (fallback sends nothing) fails it. `test/config.test.mjs`, `test/server-routes.test.mjs` (`/api/ui-config` exposes it) |
| BACKLOG item 3 (this repo's side): `createHealthCache()` in `server/msi-dashboard.mjs`. After the 4 s fresh window, the last good host reading is served up to `nsiFabric.maxStaleMs` (new key, default 30000) old while one single-flight sample refreshes it. `unavailable` readings are never served stale; a failed refresh keeps the last reading; `0` restores the old wait. VM start safety reads `os.freemem()` itself and does not use this cache. | implemented, tested (fixture), benchmarked (fixture) | `test/host-health-cache.test.mjs` (6 tests, deterministic clock; mutations fail them). `bench/host-health.bench.mjs`, fixture sample 1249 ms (the MSI p50), refresh every 8 s: panel wait p50 1251 ms → 0 ms, NSI-Fabric samples 9 → 9 |

`npm test`: 86 tests, 84 pass, 2 skip (MSI-only), 0 fail. `npm run check-config`: valid.

**Unverified:** nothing ran on the MSI. Not yet seen: the default model loading and answering from a real Workbench window with "Use model default"; the VM panel's refresh feel with real NSI-Fabric. The 1.0 s `import msi_local` cost itself is in NSI-Fabric and unchanged.

## Blocked / needs the owner

- `config/local.json` does not exist on the MSI either; the enrolled UUID is only in the original tree's `default.json`. Curtis to create `config/local.json` (the MSI run used a temporary override outside the repo).
- Default model load failure: fix on branch `claude/project-thread-6h7vex` (8K fallback context); needs one real Workbench run on the MSI to confirm.
- The Phase 2 plan was not in the snapshot; `docs/phase-2.md` lists only what code and ADRs defer.

# Prioritized backlog

Done items move to engineering/STATUS.md with their evidence.

1. **MSI validation (needs the MSI):** run `npm test` and `npm run check-config` on the MSI against the latest branch; record results in docs/testing.md. Confirm the model picker still selects the expected model in the real window.
2. Validate remaining capability adapters and contract consistency: add a test that every `adapter.handler` in a contract is bound in `server/server.mjs`, and that every route's fixed capability id exists and is enabled.
3. Profile UI, model and VM status latency: `bench/chat-gateway.bench.mjs` covers the chat gateway; add equivalents for `/api/kali-status` (cache 3.5 s, single-flight) and `/api/msi-health` (cache 4 s, ~100-300 ms Python spawn per ADR 0005). Measure on the MSI before changing anything.
4. Ollama routing: the browser re-sends every image on each tool round (up to 5 rounds); measure whether `keep_alive` and prompt caching make this cheap on the MSI before changing the loop.
5. Portability: separate MSI-only checks into a clearly named group (e.g. `npm run test:portable`) so Linux CI can run without SKIP noise; consider a GitHub Actions workflow on Linux for fixture and live-local tests (owner approval: adds CI).
6. Expand authorized capability coverage incrementally with tests and documented interfaces (owner decides which capabilities; Phase 2 items in docs/phase-2.md).

Completed 2026-12-09: suite run and regression check (was 1), testing/recovery/Phase 2 docs (was 2), local model routing validation (part of 3), chat gateway latency (part of 4), config portability fix (part of 5).

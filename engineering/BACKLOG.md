# Prioritized backlog

Done items move to engineering/STATUS.md with their evidence.

1. **MSI validation (needs the MSI):** run `npm test` and `npm run check-config` on the MSI against the latest branch; record results in docs/testing.md. Confirm the model picker still selects the expected model in the real window.
2. **Needs the MSI.** Profile UI, model and VM status latency: `bench/chat-gateway.bench.mjs` covers the chat gateway; add equivalents for `/api/kali-status` (cache 3.5 s, single-flight) and `/api/msi-health` (cache 4 s, ~100-300 ms Python spawn per ADR 0005). Measure on the MSI before changing anything.
3. **Needs the MSI and models.** Ollama routing: the browser re-sends every image on each tool round (up to 5 rounds); measure whether `keep_alive` and prompt caching make this cheap on the MSI before changing the loop.
4. **Needs the MSI and the owner.** Promote `model.running`: observe `GET /api/ps` on the MSI, record Verified (operator-observed) and Operational (operator-approval) in its contract, add it to `capabilities.enabled`. Only then consider showing loaded models in the UI (owner decides).
5. **Owner decides scope.** Expand authorized capability coverage incrementally with tests and documented interfaces (owner decides which capabilities; Phase 2 items in docs/phase-2.md).

Completed 2026-12-09: suite run and regression check (was 1), testing/recovery/Phase 2 docs (was 2), local model routing validation (part of 3), chat gateway latency (part of 4), config portability fix (part of 5).
Completed 2026-12-09 (second run): contract/route/handler consistency tests (was 2).
Completed 2026-12-09 (third run): Linux CI workflow (was 4); `model.running` capability built to Tested.

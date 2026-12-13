# Prioritized backlog

Done items move to engineering/STATUS.md with their evidence.

1. **Needs the MSI.** Confirm the 8K fallback context (2026-12-13, `claude/project-thread-6h7vex`): open the Workbench, leave Context on "Use model default", pick `qwen3:4b-instruct-2507-q4_K_M`, run a short task; the hint should say it sends 8K and the model should load (it failed with a 32 GiB KV request before). Also confirm the picker selects the expected model.
2. **Needs Curtis.** Create `config/local.json` with the enrolled VM UUID (`npm test` passes 77/77 on the MSI only with it).
3. **Host health latency.** This repo's side is done (2026-12-13): the VM panel no longer waits for a sample on its 8 s refresh (`nsiFabric.maxStaleMs`). Left: confirm the panel on the MSI; the ~1.0 s `import msi_local` (pydantic_settings, plus a warning per spawn) is NSI-Fabric's to fix (lighter import or a long-lived worker), owner decides.
4. **Image tool rounds (measured on the MSI).** Re-sent images hit Ollama's prompt cache; each extra round still costs ~0.33 s. Low priority; worth doing only if multi-round image tasks are common. Possible change: drop `images` from the user message after round 1 when the model has already described them (changes model behavior, needs a test).
4a. **Needs the owner.** Promote `model.running`: `/api/ps` evidence is now in STATUS (MSI run). Record Verified (operator-observed) and Operational (operator-approval) in its contract and add it to `capabilities.enabled` only on Curtis's approval.
5. **Owner decides scope.** Expand authorized capability coverage incrementally with tests and documented interfaces (owner decides which capabilities; Phase 2 items in docs/phase-2.md).

Completed 2026-12-09: suite run and regression check (was 1), testing/recovery/Phase 2 docs (was 2), local model routing validation (part of 3), chat gateway latency (part of 4), config portability fix (part of 5).
Completed 2026-12-09 (second run): contract/route/handler consistency tests (was 2).
Completed 2026-12-09 (third run): Linux CI workflow (was 4); `model.running` capability built to Tested.
Completed 2026-12-09 (MSI run): full suite on Windows (77/77 with the enrolled VM), VM/host latency measured, image re-send measured, `/api/ps` observed.
Completed 2026-12-13: default-model load failure fixed in code with an 8K fallback context (was 1, MSI confirmation left); host health no longer blocks the VM panel (this repo's part of 3).

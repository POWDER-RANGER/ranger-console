# Prioritized backlog

Done items move to engineering/STATUS.md with their evidence.

1. **Owner decides (found on the MSI 2026-12-09).** The default model `qwen3:4b-instruct-2507-q4_K_M` fails to load when Context is "Use model default": no `num_ctx` is sent and Ollama 0.40.16 asks for a 32 GiB KV cache. Options: default the Context select to 8K (or the low-memory preset) when the model's `/api/show` has no `num_ctx`, or set `num_ctx` in a Modelfile. Then confirm in a real Workbench window that the picker selects the expected model and a task runs.
2. **Needs Curtis.** Create `config/local.json` with the enrolled VM UUID (`npm test` passes 77/77 on the MSI only with it).
3. **Host health latency (measured on the MSI).** `msi-health` costs ~1.25 s per uncached sample, ~1.0 s of it importing `msi_local` (pydantic_settings). `kali-status` is ~157 ms p50 and fine. Options, owner decides: a lighter import or a long-lived worker in NSI-Fabric, or a longer cache here. The UI polls VM status every 8 s; measure UI-visible lag before changing anything.
4. **Image tool rounds (measured on the MSI).** Re-sent images hit Ollama's prompt cache; each extra round still costs ~0.33 s. Low priority; worth doing only if multi-round image tasks are common. Possible change: drop `images` from the user message after round 1 when the model has already described them (changes model behavior, needs a test).
4a. **Needs the owner.** Promote `model.running`: `/api/ps` evidence is now in STATUS (MSI run). Record Verified (operator-observed) and Operational (operator-approval) in its contract and add it to `capabilities.enabled` only on Curtis's approval.
5. **Owner decides scope.** Expand authorized capability coverage incrementally with tests and documented interfaces (owner decides which capabilities; Phase 2 items in docs/phase-2.md).

Completed 2026-12-09: suite run and regression check (was 1), testing/recovery/Phase 2 docs (was 2), local model routing validation (part of 3), chat gateway latency (part of 4), config portability fix (part of 5).
Completed 2026-12-09 (second run): contract/route/handler consistency tests (was 2).
Completed 2026-12-09 (third run): Linux CI workflow (was 4); `model.running` capability built to Tested.
Completed 2026-12-09 (MSI run): full suite on Windows (77/77 with the enrolled VM), VM/host latency measured, image re-send measured, `/api/ps` observed.

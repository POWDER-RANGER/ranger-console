# Phase 2 starting point

The Phase 2 plan itself was not part of the imported snapshot, so this page records only what
the code and accepted decisions already leave for Phase 2. It is a starting point for the owner
to confirm or replace, not a plan. Product direction stays with the owner.

## Deferred in the code and decisions

| Item | Phase 1 state | Source |
|---|---|---|
| Generic capability invoke endpoint | None. Each route calls a fixed capability id | `docs/capabilities.md`, ADR 0004 |
| Registry invocation of non-builtin adapters | `registry.invoke` runs `builtin` only; `ollama-proxy` is gated by `registry.gate` in the server proxy; `browser` tools run in the window | `server/registry.mjs` |
| `python-stdio` as a contract adapter type | The protocol backs `host.health.read`, whose adapter is `builtin` with `backend.type: python-stdio`; no contract uses `python-stdio` as its adapter type | ADR 0005, `server/msi-dashboard.mjs` |
| Separate registry process | Registry runs inside the Node server; envelopes (`invocation.schema.json`, `response.schema.json`) are ready for a move | ADR 0004 ("revisit in Phase 2") |
| Persistent Python worker | One process per call, about 100-300 ms each | ADR 0005 ("a Phase 2 option if a capability needs lower latency") |
| Real-target evidence for VM control | `vm.start`, `vm.shutdown.clean`, `vm.display.capture`, `vm.console.open` and the model capabilities reached `Verified` on operator observation; automated tests use fakes | contract lifecycle histories |

## Preconditions recorded so far

- Run the full suite on the MSI against this tree and record it in [testing.md](testing.md).
- Enrol the VM in `config/local.json` (the published `vm.id` is a placeholder).
- Any change to scopes, lifecycle rules or enabled capabilities needs the owner's approval, as
  in Phase 1.

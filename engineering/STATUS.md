# Development snapshot ? 2026-12-09

Source: MSI Projects/ranger-console working tree, base 02e233a, including staged and untracked Phase 1 files. Node >=22, no npm dependencies. See README, contracts, adapters, and docs/decisions.
- Existing capability registry, auth, model integration, VM panel, Python stdio and tests imported.
- Public config replaces the local VM UUID with a placeholder: configure config/local.json for the target VM before live use. No local overrides or original backup history are published.
- README references docs/testing.md, docs/recovery.md and docs/phase-2.md which were not present in the source snapshot; reconstruct from evidence, not guesses.
- Run npm test and npm run check-config. Live MSI-dependent validation and Linux validation are not implied by this snapshot.

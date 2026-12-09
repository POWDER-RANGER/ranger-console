# ADR 0004: Typed capability registry inside the Node server

Status: Accepted, 2026-12-08 (Approach A)

## Decision
- Contracts are language-neutral JSON (Schema) files under `contracts/`.
- `server/registry.mjs` loads them, validates them against the meta-schema, replays the
  lifecycle history through deterministic rules, and gates invocation:
  Operational + enabled + scope + bound adapter + valid input. Output is validated too.
- Validation uses a small in-repo validator (`server/schema.mjs`) for a declared subset. It
  fails closed on unsupported keywords. There are no npm dependencies, so the app keeps
  working offline.
- The 13 existing tools and endpoints are described as contracts. Existing routes call fixed
  capability ids. There is no generic invoke endpoint.
- The interfaces are request/response envelopes (`invocation.schema.json`,
  `response.schema.json`), so the registry can move to its own process later without changing
  contracts.

## Rejected
Ajv (adds a dependency and network install for a small subset). A per-layer folder skeleton
(empty modules). A separate registry service now (more moving parts before real execution
exists; revisit in Phase 2).

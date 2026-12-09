# Capabilities, lifecycle and authorization

A **capability** is anything Ranger can describe, list or invoke. Each one has a contract in
`contracts/capabilities/<id>.json` that validates against `contracts/capability.schema.json`.
`GET /api/capabilities` lists the registry.

## Contract fields

| Field | Meaning |
|---|---|
| `id`, `version` | Unique dotted id and semver |
| `description`, `category` | What it does; `observation`, `infrastructure-control`, `model`, `analysis`, `method` |
| `inputSchema`, `outputSchema` | JSON Schema (supported subset below). PNG outputs use `contentMediaType: image/png` |
| `modelTool` | Optional. Name and description the model sees. A test fails if the browser definition drifts |
| `adapter` | `builtin` (Node handler), `ollama-proxy`, `browser` (runs in the window), `python-stdio`; `backend` records what the handler drives |
| `scope` | Authorization scope required (see auth table) |
| `resources` | Exclusive resource (e.g. `virtualbox-vm-slot`), memory notes |
| `timeoutMs`, `cancellation` | Enforced deadline; how cancellation behaves |
| `dataHandling` | Classification, egress (`none`/`loopback`), retention |
| `lifecycle` | Current state and full history with evidence |
| `validation` | Test/observation records with result and reference |
| `provenance` | Where it came from (`baseline-original`, `phase-1`, `discovered`) |

## Lifecycle

`Proposed → Discovered → Specified → Implemented → Tested → Verified → Operational`, plus
`Deprecated`. Rules (in `server/registry.mjs`, `transitionError`):

- Entry is `Proposed` or `Discovered`. Pre-registry baseline code may enter at `Implemented`
  with `source-review` evidence.
- Forward steps are one at a time (Proposed may go straight to Specified).
- `Tested` needs `automated-fake` or `automated-real` evidence.
- `Verified` needs evidence from the real target: `automated-real` or `operator-observed`.
- `Operational` needs `operator-approval` with `approvedBy`.
- Any later state may drop back to `Implemented` only with `failure` evidence.
- `Deprecated` needs `retirement` evidence and is terminal.

Every contract's history is replayed through these rules at load time. An illegal history stops
the server from starting.

## When a capability may run

Registration never authorizes. `registry.invoke` / `registry.gate` allow execution only when
**all** of these hold:

1. lifecycle state is `Operational`
2. the id is in `config.capabilities.enabled`
3. the caller's principal satisfies the contract `scope`
4. the adapter runs on the server and is bound to a handler
5. input validates against `inputSchema`

Then the handler runs under `timeoutMs` and the caller's AbortSignal. Output is validated
against `outputSchema`. A violation returns `invalid_output` and the data is withheld. Handler
errors are reported as `adapter_error` without the underlying message. Responses follow
`contracts/response.schema.json`.

Phase 1 exposes **no generic invoke endpoint**. Existing routes call fixed capability ids.

## Authorization scopes (`server/auth.mjs`)

| Scope | Window (lease) | Same-origin page | Other loopback |
|---|---|---|---|
| `public.read` | yes | yes | yes |
| `model.invoke`, `browser.local` | yes | yes | no |
| `window.lifecycle`, `vm.control`, `vm.display`, `vm.console` | yes | no | no |

Before any scope check, requests must target `127.0.0.1:<port>` and carry no foreign `Origin`.
Unknown scopes are denied.

## Current registry

| Id | State | Scope | Evidence class for Verified |
|---|---|---|---|
| host.health.read | Operational | public.read | automated-real |
| vm.status.read | Operational | public.read | automated-real |
| vm.start | Operational | vm.control | operator-observed (automated tests use fakes) |
| vm.shutdown.clean | Operational | vm.control | operator-observed (automated tests use fakes) |
| vm.display.capture | Operational | vm.display | operator-observed (automated tests use fakes) |
| vm.console.open | Operational | vm.console | operator-observed (automated tests use fakes) |
| model.list / model.show / model.chat | Operational | public.read / model.invoke | operator-observed |
| workbench.skill.read | Operational | browser.local | operator-observed |
| source.list / source.read / source.search | Operational | browser.local | operator-observed |
| model.running (`GET /api/ps`) | **Tested** | public.read | not yet: needs operator-observed evidence on the MSI, operator approval, then adding to `capabilities.enabled` |

"operator-observed" here means the operator required the capability preserved as functional
(Phase 1 authorization §4). It does not mean an automated real-target test exists.

`model.running` (added 2026-12-09) is wired to `GET /api/ps` but the registry refuses it with
`not_operational` until it is promoted. To promote it: observe `/api/ps` working on the MSI and
add a `Verified` entry with `operator-observed` evidence, add an `Operational` entry with
`operator-approval` and `approvedBy`, then add `model.running` to `capabilities.enabled`.

## Supported JSON Schema subset

`type, enum, const, properties, required, additionalProperties, items, minItems, maxItems,
minLength, maxLength, pattern, minimum, maximum`, plus annotations (`description`,
`contentMediaType`, ...). Any other keyword (`anyOf`, `$ref`, ...) makes registration fail,
so a contract never validates more loosely than it reads.

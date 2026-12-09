# Ranger Console

Local operator console for the MSI. A single loopback web app (Edge app window) that runs
Ollama tasks over attached evidence, shows MSI host health, and observes and controls the
`Kali-zSecurity` VirtualBox VM behind strict safety guards. Phase 1 adds the foundation for the
larger Ranger architecture: externalized configuration, one authentication module, and a typed
capability registry with lifecycle and authorization rules.

## Run

```
Start Workbench.cmd            (double-click), or
npm start                      (same thing: node server/managed-launch.mjs)
```

The launcher validates configuration, starts the loopback server, opens the Edge app window,
and starts Ollama **only if Ollama is not already running**. Closing the window stops what the
launcher started and nothing else.

## Layout

| Path | Contents |
|---|---|
| `server/` | Node server, launcher, config, auth, registry, Python stdio adapter, VM and host modules |
| `public/` | Browser app served to the Workbench window |
| `config/default.json` | Every tunable value. Override per machine in `config/local.json` (git-ignored) |
| `contracts/` | JSON Schema meta-contract, invocation/response schemas, one contract per capability |
| `adapters/python/` | `ranger_stdio.py`, the stdlib-only runner for protocol `ranger.stdio/1` |
| `test/` | `node --test` suite; `test/fixtures/` holds test-only code |
| `bench/` | Reproducible live-local benchmarks (no model or VM needed) |
| `docs/` | Decisions, configuration, capabilities, protocol, testing, recovery, Phase 2 start |

## Commands

```
npm test                 # full suite (MSI-only checks skip elsewhere)
npm run check-config     # validate config and list missing dependencies
```

No npm dependencies. Node >= 22 (MSI runs 24.19).

## Documentation

- [Configuration](docs/configuration.md)
- [Capabilities, lifecycle and authorization](docs/capabilities.md)
- [Python stdio protocol](docs/stdio-protocol.md)
- [Architecture decisions](docs/decisions/)
- [Testing and Phase 1 results](docs/testing.md)
- [Recovery and rollback](docs/recovery.md)
- [Phase 2 starting point](docs/phase-2.md)
- [Kali rescue checklist](docs/Kali-Rescue-Checklist.md)

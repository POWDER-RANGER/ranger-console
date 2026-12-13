# Configuration

Precedence, lowest to highest:

1. `config/default.json` (committed)
2. `config/local.json` (git-ignored), or the file named by `RANGER_CONFIG` (must exist if set)
3. Environment: `RANGER_PORT` (or legacy `QWEN_WORKBENCH_PORT`) overrides `server.port`

Objects merge deeply; arrays replace. `${NAME}` expands from the environment
(`${LOCALAPPDATA}`, `${ProgramFiles}`, `${ProgramFiles(x86)}`, ...). A value that contains any
unresolved placeholder becomes an empty string as a whole (never a half-expanded path such as
`\Programs\Ollama\ollama.exe`) and is reported as a warning.

Check with `npm run check-config`.

## Validation

Structural problems are **errors**. Server and launcher refuse to start:

- `server.host` must be `127.0.0.1` or `::1` (loopback only)
- `server.port` 1024-65535; `ollama.url` must be an `http://` loopback URL with no path
- `vm.id` must be a UUID; `vm.reserveMiB` 256-65536
- all timeouts and limits must be positive integers; `lease.heartbeatMs` > 10 s window ping
- `nsiFabric.healthEntry` must be `module:function`
- `capabilities.enabled` must be a string array

The published `vm.id` is the placeholder `00000000-0000-0000-0000-000000000000`. It loads, and
`npm run check-config` warns until `config/local.json` sets the enrolled VM's UUID.

Missing executables are **warnings**. The launcher still refuses to run without Edge. Ollama,
VirtualBox and NSI-Fabric degrade to "unavailable" in the dashboard.

## Keys

| Key | Default | Used by |
|---|---|---|
| `server.host`, `server.port` | `127.0.0.1`, `43127` | server, launcher |
| `server.maxRequestBytes` | 14 MiB | model request body limit |
| `server.proxyTimeoutMs` | 8000 | `/api/tags`, `/api/show` (chat has no timeout; cancellable) |
| `ollama.url` | `http://127.0.0.1:11434` | proxy, launcher probe |
| `ollama.executable` | `${LOCALAPPDATA}\Programs\Ollama\ollama.exe` | launcher, only when Ollama is not running |
| `ollama.startupTimeoutMs` | 20000 | launcher |
| `models.default` | `qwen3:4b-instruct-2507-q4_K_M` | browser fallback model |
| `models.preferred` | Qwen 9B (HauhauCS) | tried, in order, before `default` (case-insensitive) |
| `models.labels` | 5 labels | display names in the model picker |
| `models.fallbackContext` | 8192 | `num_ctx` sent when Context is "Use model default" and the model's Modelfile sets none (clamped to the model's trained length); 512-1048576 |
| `browser.edgeCandidates` | x86 then x64 Edge paths | launcher (first existing path) |
| `virtualbox.vboxmanage`, `.manager` | under `${ProgramFiles}\Oracle\VirtualBox` | VM modules |
| `virtualbox.*TimeoutMs` | 3500 / 3200 / 180000 / 2200 / 5000 | status, list, start, screenshot, ACPI |
| `vm.id`, `vm.name` | placeholder UUID (set in `local.json`), `Kali-zSecurity` | enrolled VM |
| `vm.reserveMiB` | 1536 | free RAM kept for Windows on top of the VM allocation |
| `vm.maxScreenshotBytes` | 12 MiB | preview size cap |
| `vm.shutdownPolls`, `vm.shutdownPollMs` | 20, 2000 | clean-shutdown confirmation window (40 s) |
| `nsiFabric.python`, `.moduleDir`, `.healthEntry` | NSI-Fabric venv and `msi_local:nsi_msi_health` | host health |
| `nsiFabric.timeoutMs`, `.maxOutputBytes` | 5000, 16384 | stdio adapter bounds |
| `nsiFabric.maxStaleMs` | 30000 | after the 4 s cache, the last good host reading is served up to this old while one background sample runs; `0` waits for every sample (previous behaviour); 0-600000 |
| `lease.startupMs`, `.heartbeatMs`, `.graceMs` | 90000, 130000, 12000 | window lease |
| `lease.serverReadyMs` | 8000 | launcher wait for the server |
| `capabilities.enabled` | the 13 baseline ids | execution allowlist (see capabilities.md) |

The browser's 10-second ping interval stays in `public/lifecycle.js`. The server rejects any
`lease.heartbeatMs` that would not tolerate it.

Example `config/local.json`:

```json
{ "vm": { "reserveMiB": 2048 }, "models": { "default": "kai-text:latest" } }
```

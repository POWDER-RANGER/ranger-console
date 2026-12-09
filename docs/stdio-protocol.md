# Python stdio protocol `ranger.stdio/1`

Node calls a Python function in a separate process without a shell.

```
python -I -u adapters/python/ranger_stdio.py <module_dir> <module:function>
stdin : {"protocol":"ranger.stdio/1","id":"<uuid>","input":{...}}\n
stdout: {"protocol":"ranger.stdio/1","id":"<uuid>","ok":true,"output":<json>}\n
    or  {"protocol":"ranger.stdio/1","id":"<uuid>","ok":false,"error":{"code":"...","message":"..."}}\n
```

Guarantees (`server/python-stdio.mjs` + runner):

- Explicit interpreter path and argument array; `shell: false`. `-I` isolates from
  `PYTHONPATH` and user site-packages; only `module_dir` is added to `sys.path`.
- `entry` must match `module:function`; otherwise it is refused before spawning.
- Input must be a JSON object and is passed as keyword arguments.
- Anything the called code prints goes to stderr. stdout carries exactly one response line.
- Exactly one line with matching `protocol` and `id`, or the call fails with `protocol_violation`.
- stdout over `maxOutputBytes` → process killed, `output_limit`.
- `timeoutMs` → process tree killed (`taskkill /T /F` on Windows), `timeout`.
- AbortSignal → process tree killed, `cancelled`.
- Exceptions → `adapter_exception` with the exception type name only. Traceback goes to stderr
  (bounded to 4 KiB, kept for diagnostics, never returned to the model).
- Non-JSON-serializable result → `unserializable_output`. Missing interpreter →
  `interpreter_unavailable`. Non-zero exit without a valid line → `adapter_crashed`.

The caller validates `output` against the capability's `outputSchema`. Current user:
`host.health.read` → `msi_local:nsi_msi_health` in the NSI-Fabric venv.

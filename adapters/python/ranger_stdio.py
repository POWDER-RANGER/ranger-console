"""Ranger stdio adapter runner, protocol ranger.stdio/1.

Usage: python -I -u ranger_stdio.py <module_dir> <module:function>

Reads one JSON request line from stdin, calls function(**input) from a module in
module_dir, and writes exactly one JSON response line to stdout. Anything the called
code prints is redirected to stderr so it cannot corrupt the protocol. Standard library
only. Exceptions are reported by type name; tracebacks go to stderr.
"""
import importlib
import json
import re
import sys
import traceback

PROTOCOL = "ranger.stdio/1"
ENTRY = re.compile(r"^[A-Za-z_][\w.]*:[A-Za-z_]\w*$")
MAX_REQUEST = 1_048_576


def respond(stream, rid, ok, output=None, code=None, message=None):
    body = {"protocol": PROTOCOL, "id": rid, "ok": ok}
    if ok:
        body["output"] = output
    else:
        body["error"] = {"code": code, "message": message}
    stream.write(json.dumps(body, separators=(",", ":"), ensure_ascii=False, allow_nan=False) + "\n")
    stream.flush()


def main():
    out = sys.stdout
    if len(sys.argv) != 3 or not ENTRY.match(sys.argv[2]):
        respond(out, None, False, code="bad_invocation", message="Expected <module_dir> <module:function>.")
        return 2
    module_dir, entry = sys.argv[1], sys.argv[2]
    line = sys.stdin.readline(MAX_REQUEST)
    try:
        request = json.loads(line)
    except ValueError:
        respond(out, None, False, code="bad_request", message="Request was not JSON.")
        return 2
    rid = request.get("id") if isinstance(request, dict) else None
    if not isinstance(request, dict) or request.get("protocol") != PROTOCOL or not isinstance(rid, str):
        respond(out, rid if isinstance(rid, str) else None, False, code="protocol_mismatch", message="Unsupported protocol.")
        return 2
    payload = request.get("input", {})
    if not isinstance(payload, dict):
        respond(out, rid, False, code="invalid_input", message="Input must be an object.")
        return 2
    module_name, _, function_name = entry.partition(":")
    sys.path.insert(0, module_dir)
    sys.stdout = sys.stderr
    try:
        function = getattr(importlib.import_module(module_name), function_name)
        result = function(**payload)
    except Exception as error:  # reported, never re-raised
        traceback.print_exc(file=sys.stderr)
        sys.stdout = out
        respond(out, rid, False, code="adapter_exception", message=type(error).__name__)
        return 1
    finally:
        sys.stdout = out
    try:
        respond(out, rid, True, output=result)
    except (TypeError, ValueError):
        respond(out, rid, False, code="unserializable_output", message="Result is not JSON-serializable.")
        return 1
    return 0


if __name__ == "__main__":
    sys.exit(main())

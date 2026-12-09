"""Test-only runner that violates the protocol in configurable ways."""
import json
import sys

mode = sys.argv[2].split(":")[1]
request = json.loads(sys.stdin.readline())
if mode == "two_lines":
    print(json.dumps({"protocol": "ranger.stdio/1", "id": request["id"], "ok": True, "output": 1}))
    print(json.dumps({"protocol": "ranger.stdio/1", "id": request["id"], "ok": True, "output": 2}))
elif mode == "wrong_id":
    print(json.dumps({"protocol": "ranger.stdio/1", "id": "someone-else", "ok": True, "output": 1}))
elif mode == "wrong_protocol":
    print(json.dumps({"protocol": "ranger.stdio/0", "id": request["id"], "ok": True, "output": 1}))
elif mode == "garbage":
    print("not json")

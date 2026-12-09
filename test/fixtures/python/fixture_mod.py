"""Test-only module for the ranger.stdio/1 adapter. Never imported by the application."""
import sys
import time


def echo(**kwargs):
    return {"received": kwargs}


def noisy():
    print("library chatter that must not reach the protocol stream")
    return {"ok": True}


def boom():
    raise RuntimeError("secret path C:/Users/should-not-leak")


def slow(seconds=30):
    time.sleep(seconds)
    return {"late": True}


def huge():
    return {"blob": "x" * 200000}


def unserializable():
    return {"value": object()}


def crash():
    sys.stdout.flush()
    import os
    os._exit(3)

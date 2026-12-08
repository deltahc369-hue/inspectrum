#!/usr/bin/env python3
"""Mock executable `adb` untuk pengujian bridge tanpa perangkat nyata."""

from __future__ import annotations

import json
import os
import signal
import socket
import subprocess
import sys
import time
from pathlib import Path

STATE = Path(os.environ.get("MOCK_ADB_STATE", "/tmp/opencode/mock-adb-state"))
DEVICE_PORT = int(os.environ.get("MOCK_DEVTOOLS_PORT", "0"))
FORWARDER = os.environ.get("MOCK_FORWARDER", "")
LOG = Path(os.environ.get("MOCK_ADB_LOG", str(STATE / "commands.log")))


def log(args):
    STATE.mkdir(parents=True, exist_ok=True)
    with LOG.open("a", encoding="utf-8") as file:
        file.write(json.dumps(args) + "\n")


def wait_port(port, timeout=4.0):
    deadline = time.time() + timeout
    while time.time() < deadline:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.settimeout(0.2)
            if probe.connect_ex(("127.0.0.1", port)) == 0:
                return True
        time.sleep(0.03)
    return False


def pid_file(port):
    return STATE / f"{port}.pid"


def start_forward(port):
    STATE.mkdir(parents=True, exist_ok=True)
    if pid_file(port).exists():
        stop_forward(port)
    process = subprocess.Popen(
        [sys.executable, FORWARDER, "--port", str(port), "--target", str(DEVICE_PORT)],
        stdout=subprocess.DEVNULL,
        stderr=subprocess.DEVNULL,
        start_new_session=True,
    )
    pid_file(port).write_text(str(process.pid))
    if not wait_port(port):
        print(f"cannot bind forward port {port}", file=sys.stderr)
        return 1
    return 0


def stop_forward(port):
    try:
        pid = int(pid_file(port).read_text())
    except (OSError, ValueError):
        return 0
    try:
        os.killpg(pid, signal.SIGTERM)
    except OSError:
        try:
            os.kill(pid, signal.SIGTERM)
        except OSError:
            pass
    try:
        pid_file(port).unlink()
    except OSError:
        pass
    return 0


def main():
    args = sys.argv[1:]
    log(args)
    if not args:
        print("adb: no command", file=sys.stderr)
        return 1

    if args[0] == "version":
        print("Android Debug Bridge version 1.0.41")
        print("Version 34.0.4-10411341")
        return 0

    if args[0] == "devices":
        print("List of devices attached")
        state = os.environ.get("MOCK_DEVICE_STATE", "device")
        print(f"MOCK123 {state} model:Pixel_7 device:panther product:panther transport_id:1")
        print("UNAUTH01 unauthorized usb:1-2 transport_id:2")
        print()
        return 0

    if args[0] in ("kill-server", "start-server"):
        if args[0] == "kill-server":
            for file in STATE.glob("*.pid"):
                try:
                    stop_forward(int(file.stem))
                except ValueError:
                    pass
        return 0

    if args[0] == "connect":
        print(f"connected to {args[1]}" if len(args) > 1 else "missing address")
        return 0

    serial = None
    rest = args
    if args[0] == "-s":
        serial = args[1] if len(args) > 1 else ""
        rest = args[2:]

    if rest[:1] == ["forward"]:
        if len(rest) >= 3 and rest[1] == "--remove":
            port = int(rest[2].split(":", 1)[1])
            return stop_forward(port)
        if len(rest) >= 3 and rest[1].startswith("tcp:"):
            port = int(rest[1].split(":", 1)[1])
            return start_forward(port)
        print("mock adb: unsupported forward", file=sys.stderr)
        return 1

    if rest[:1] == ["shell"]:
        print("")
        return 0

    print(f"mock adb: unsupported command {rest}", file=sys.stderr)
    return 1


if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""
Uji integrasi bridge tanpa perangkat Android.

Menjalankan:
    python3 tests/test_bridge.py

Komponen mock:
- tests/mock_devtools.py : endpoint HTTP/WebSocket seperti Chrome DevTools
- tests/mock_adb.py      : executable adb palsu
- tests/mock_forwarder.py: meneruskan port seperti `adb forward`
"""

from __future__ import annotations

import base64
import json
import os
import socket
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
TESTS = ROOT / "tests"
BRIDGE = ROOT / "bridge" / "bridge.py"
MOCK_ADB = TESTS / "mock_adb.py"
MOCK_DEVTOOLS = TESTS / "mock_devtools.py"
MOCK_FORWARDER = TESTS / "mock_forwarder.py"


def free_port() -> int:
    with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as sock:
        sock.bind(("127.0.0.1", 0))
        return sock.getsockname()[1]


def wait_http(url: str, timeout: float = 8.0) -> dict:
    deadline = time.time() + timeout
    last_error: Exception | None = None
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(url, timeout=1.5) as response:
                return json.loads(response.read().decode())
        except Exception as exc:  # noqa: BLE001
            last_error = exc
            time.sleep(0.08)
    raise AssertionError(f"server tidak siap: {url}: {last_error}")


def http_json(url: str, method: str = "GET", body: dict | None = None, timeout: float = 8.0):
    data = json.dumps(body).encode() if body is not None else None
    request = urllib.request.Request(
        url,
        data=data,
        method=method,
        headers={"Content-Type": "application/json"} if data else {},
    )
    with urllib.request.urlopen(request, timeout=timeout) as response:
        return json.loads(response.read().decode())


def ws_frame(payload: bytes, mask: bool = True) -> bytes:
    header = bytes([0x81])
    length = len(payload)
    mask_bit = 0x80 if mask else 0
    if length < 126:
        header += bytes([mask_bit | length])
    elif length < 65536:
        header += bytes([mask_bit | 126]) + length.to_bytes(2, "big")
    else:
        header += bytes([mask_bit | 127]) + length.to_bytes(8, "big")
    if not mask:
        return header + payload
    key = os.urandom(4)
    masked = bytes(byte ^ key[index % 4] for index, byte in enumerate(payload))
    return header + key + masked


def read_ws_frame(sock: socket.socket) -> bytes:
    def read_exact(count: int) -> bytes:
        data = b""
        while len(data) < count:
            chunk = sock.recv(count - len(data))
            if not chunk:
                raise AssertionError("socket ditutup sebelum frame lengkap")
            data += chunk
        return data

    head = read_exact(2)
    length = head[1] & 0x7F
    if length == 126:
        length = int.from_bytes(read_exact(2), "big")
    elif length == 127:
        length = int.from_bytes(read_exact(8), "big")
    masked = bool(head[1] & 0x80)
    key = read_exact(4) if masked else b""
    payload = read_exact(length) if length else b""
    if masked:
        payload = bytes(byte ^ key[index % 4] for index, byte in enumerate(payload))
    return payload


def read_headers(sock: socket.socket) -> bytes:
    data = b""
    while b"\r\n\r\n" not in data:
        chunk = sock.recv(4096)
        if not chunk:
            break
        data += chunk
    return data


class BridgeTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.tmp = tempfile.TemporaryDirectory(prefix="bridge-test-")
        cls.state = Path(cls.tmp.name) / "state"
        cls.state.mkdir()
        cls.devtools_port = free_port()
        cls.bridge_port = free_port()
        cls.ws_log = cls.state / "ws.log"
        cls.adb_log = cls.state / "adb.log"

        cls.devtools = subprocess.Popen(
            [sys.executable, str(MOCK_DEVTOOLS), "--port", str(cls.devtools_port), "--log", str(cls.ws_log)],
            stdout=subprocess.DEVNULL,
            stderr=subprocess.PIPE,
        )
        wait_http(f"http://127.0.0.1:{cls.devtools_port}/json/version", timeout=6)

        env = os.environ.copy()
        env.update(
            {
                "ADB": str(MOCK_ADB),
                "MOCK_ADB_STATE": str(cls.state),
                "MOCK_DEVTOOLS_PORT": str(cls.devtools_port),
                "MOCK_FORWARDER": str(MOCK_FORWARDER),
                "MOCK_ADB_LOG": str(cls.adb_log),
                "PYTHONUNBUFFERED": "1",
            }
        )
        cls.bridge = subprocess.Popen(
            [sys.executable, str(BRIDGE), "--port", str(cls.bridge_port), "--adb", str(MOCK_ADB), "--verbose"],
            stdout=subprocess.PIPE,
            stderr=subprocess.STDOUT,
            env=env,
        )
        wait_http(f"http://127.0.0.1:{cls.bridge_port}/health", timeout=10)

    @classmethod
    def tearDownClass(cls):
        cls.bridge.terminate()
        try:
            cls.bridge.wait(timeout=5)
        except subprocess.TimeoutExpired:
            cls.bridge.kill()
        cls.devtools.terminate()
        try:
            cls.devtools.wait(timeout=5)
        except subprocess.TimeoutExpired:
            cls.devtools.kill()
        cls.tmp.cleanup()

    def base(self, path: str) -> str:
        return f"http://127.0.0.1:{self.bridge_port}{path}"

    def test_health(self):
        data = http_json(self.base("/health"))
        self.assertTrue(data["ok"])
        self.assertEqual(data["name"], "inspectrum-bridge")
        self.assertTrue(data["adb"]["available"])
        self.assertIn("1.0.41", data["adb"]["version"])

    def test_devices(self):
        data = http_json(self.base("/devices"))
        self.assertEqual(len(data["devices"]), 2)
        device = data["devices"][0]
        self.assertEqual(device["serial"], "MOCK123")
        self.assertEqual(device["state"], "device")
        self.assertEqual(device["model"], "Pixel_7")
        self.assertTrue(device["chrome"])
        self.assertIn("Chrome/120", device["version"])
        unauthorized = data["devices"][1]
        self.assertEqual(unauthorized["state"], "unauthorized")
        self.assertFalse(unauthorized["chrome"])

    def test_target_list_rewritten(self):
        targets = http_json(self.base("/MOCK123/json/list"))
        self.assertEqual(len(targets), 1)
        self.assertEqual(targets[0]["id"], "ABC123")
        expected = f"ws://127.0.0.1:{self.bridge_port}/MOCK123/devtools/page/ABC123"
        self.assertEqual(targets[0]["webSocketDebuggerUrl"], expected)

    def test_version_rewritten(self):
        data = http_json(self.base("/MOCK123/json/version"))
        self.assertIn("Chrome/120", data["Browser"])
        self.assertTrue(data["webSocketDebuggerUrl"].startswith(f"ws://127.0.0.1:{self.bridge_port}/MOCK123/devtools/browser/"))

    def test_connect_and_restart(self):
        result = http_json(self.base("/connect"), "POST", {"address": "192.168.1.5:5555"})
        self.assertTrue(result["ok"])
        self.assertIn("connected to", result["output"])
        restart = http_json(self.base("/restart-adb"), "POST", {})
        self.assertTrue(restart["ok"])

    def test_cors_headers(self):
        request = urllib.request.Request(self.base("/health"), method="GET")
        with urllib.request.urlopen(request, timeout=5) as response:
            self.assertEqual(response.headers.get("Access-Control-Allow-Origin"), "*")

    def test_websocket_tunnel_echo(self):
        # Pastikan forward dibuat ulang (restart-adb sebelumnya menghapusnya).
        sock = socket.create_connection(("127.0.0.1", self.bridge_port), timeout=6)
        key = base64.b64encode(os.urandom(16)).decode()
        request = (
            f"GET /MOCK123/devtools/page/ABC123 HTTP/1.1\r\n"
            f"Host: 127.0.0.1:{self.bridge_port}\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Key: {key}\r\n"
            "Sec-WebSocket-Version: 13\r\n"
            "Origin: chrome-extension://abcdefghijklmnop\r\n"
            "\r\n"
        )
        sock.sendall(request.encode())
        response = read_headers(sock)
        self.assertIn(b"101 Switching Protocols", response)
        expected_accept = base64.b64encode(
            __import__("hashlib").sha1((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").encode()).digest()
        ).decode()
        self.assertIn(expected_accept.encode(), response)

        message = json.dumps({"id": 1, "method": "Browser.getVersion"}).encode()
        sock.sendall(ws_frame(message))
        echoed = read_ws_frame(sock)
        self.assertEqual(echoed, message)

        # Mock DevTools mencatat header handshake; Origin harus sudah dihapus.
        deadline = time.time() + 3
        entries = []
        while time.time() < deadline:
            if self.ws_log.exists():
                entries = [json.loads(line) for line in self.ws_log.read_text().splitlines() if line.strip()]
                if entries:
                    break
            time.sleep(0.05)
        self.assertTrue(entries, "mock devtools tidak menerima handshake")
        headers = entries[-1]["headers"]
        self.assertNotIn("origin", headers)
        self.assertRegex(headers.get("host", ""), rf"^127\.0\.0\.1:\d+$")
        sock.close()


if __name__ == "__main__":
    unittest.main(verbosity=2)

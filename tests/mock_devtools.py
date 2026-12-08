#!/usr/bin/env python3
"""Mock Chrome DevTools HTTP + WebSocket server untuk menguji bridge."""

from __future__ import annotations

import argparse
import base64
import hashlib
import json
import os
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
TARGET_ID = "ABC123"


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = "MockDevTools/1.0"
    log_path = ""
    lock = threading.Lock()

    def log_message(self, fmt, *args):
        pass

    def _json(self, data):
        body = json.dumps(data).encode()
        self.send_response(200)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def do_GET(self):
        port = self.server.server_address[1]
        if self.path in ("/json", "/json/list"):
            self._json([
                {
                    "id": TARGET_ID,
                    "title": "Mock Page",
                    "url": "https://example.test/",
                    "type": "page",
                    "webSocketDebuggerUrl": f"ws://127.0.0.1:{port}/devtools/page/{TARGET_ID}",
                }
            ])
            return
        if self.path == "/json/version":
            self._json({
                "Browser": "Chrome/120.0.0.0",
                "Protocol-Version": "1.3",
                "webSocketDebuggerUrl": f"ws://127.0.0.1:{port}/devtools/browser/BROWSER1",
            })
            return
        if self.path.startswith("/devtools/") and (self.headers.get("Upgrade") or "").lower() == "websocket":
            self._websocket()
            return
        self.send_error(404)

    def _record(self, headers):
        if not self.log_path:
            return
        entry = {
            "path": self.path,
            "headers": {k.lower(): v for k, v in headers.items()},
        }
        with self.lock:
            with open(self.log_path, "a", encoding="utf-8") as file:
                file.write(json.dumps(entry) + "\n")

    def _websocket(self):
        key = self.headers.get("Sec-WebSocket-Key", "")
        accept = base64.b64encode(hashlib.sha1((key + GUID).encode()).digest()).decode()
        self._record(self.headers)
        self.wfile.write(
            (
                "HTTP/1.1 101 Switching Protocols\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Accept: {accept}\r\n"
                "\r\n"
            ).encode()
        )
        self.wfile.flush()
        self.close_connection = True
        while True:
            frame = self._read_frame()
            if frame is None:
                break
            opcode, payload = frame
            if opcode == 0x8:
                break
            if opcode in (0x1, 0x2):
                self._send_frame(0x1, payload)
        self.connection.close()

    def _read_exact(self, count):
        data = b""
        while len(data) < count:
            chunk = self.rfile.read(count - len(data))
            if not chunk:
                return None
            data += chunk
        return data

    def _read_frame(self):
        head = self._read_exact(2)
        if not head:
            return None
        opcode = head[0] & 0x0F
        masked = bool(head[1] & 0x80)
        length = head[1] & 0x7F
        if length == 126:
            raw = self._read_exact(2)
            if raw is None:
                return None
            length = int.from_bytes(raw, "big")
        elif length == 127:
            raw = self._read_exact(8)
            if raw is None:
                return None
            length = int.from_bytes(raw, "big")
        mask = self._read_exact(4) if masked else b""
        payload = self._read_exact(length) if length else b""
        if payload is None:
            return None
        if masked:
            payload = bytes(byte ^ mask[index % 4] for index, byte in enumerate(payload))
        return opcode, payload

    def _send_frame(self, opcode, payload):
        header = bytes([0x80 | opcode])
        length = len(payload)
        if length < 126:
            header += bytes([length])
        elif length < 65536:
            header += bytes([126]) + length.to_bytes(2, "big")
        else:
            header += bytes([127]) + length.to_bytes(8, "big")
        self.wfile.write(header + payload)
        self.wfile.flush()


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--log", default="")
    args = parser.parse_args()
    Handler.log_path = args.log
    server = ThreadingHTTPServer(("127.0.0.1", args.port), Handler)
    server.daemon_threads = True
    print(f"mock devtools on {args.port}", flush=True)
    server.serve_forever()


if __name__ == "__main__":
    main()

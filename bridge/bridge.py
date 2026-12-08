#!/usr/bin/env python3
"""
Inspectrum Bridge
========================

Bridge lokal (tanpa dependensi eksternal) antara ekstensi Chrome
"Inspectrum" dan Chrome di perangkat Android.

Kenapa perlu bridge?
- Chrome Android mengekspos DevTools lewat socket abstrak
  `chrome_devtools_remote` yang hanya bisa diakses via adb.
- WebSocket DevTools menolak origin `chrome-extension://...`; bridge
  menghapus header Origin sebelum meneruskan handshake.

Endpoint HTTP (default http://127.0.0.1:9333):
    GET  /health
    GET  /devices
    POST /connect          {"address": "192.168.1.5:5555"}
    POST /restart-adb
    GET  /<serial>/json/list
    GET  /<serial>/json/version
    WS   /<serial>/devtools/page/<targetId>

Jalankan:
    python3 bridge/bridge.py
    python3 bridge/bridge.py --port 9334 --verbose

Hanya mendengarkan di 127.0.0.1 secara default. Tidak ada data yang
dikirim ke internet.
"""

from __future__ import annotations

import argparse
import errno
import json
import os
import re
import shutil
import socket
import subprocess
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

VERSION = "1.0.0"
NAME = "inspectrum-bridge"

FORWARD_FIRST_PORT = 9301
FORWARD_LAST_PORT = 9399
ANDROID_SOCKET = "chrome_devtools_remote"

RESERVED = {"health", "devices", "connect", "restart-adb", "favicon.ico"}
SERIAL_RE = re.compile(r"^[A-Za-z0-9._:-]{1,128}$")
ADDRESS_RE = re.compile(r"^[A-Za-z0-9._:\-\[\]]{1,128}$")


class BridgeError(Exception):
    """Kesalahan yang aman ditampilkan ke pengguna."""


# ---------------------------------------------------------------------------
# Utilitas
# ---------------------------------------------------------------------------


def json_bytes(data: Any) -> bytes:
    return json.dumps(data, ensure_ascii=False).encode("utf-8")


def http_get_json(port: int, path: str, timeout: float = 4.0) -> Any:
    """GET JSON dari port forward lokal tanpa memakai proxy sistem."""
    opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))
    url = f"http://127.0.0.1:{port}{path}"
    with opener.open(url, timeout=timeout) as response:
        body = response.read()
    return json.loads(body.decode("utf-8", "replace"))


def read_until(sock: socket.socket, marker: bytes, limit: int = 65536) -> tuple[bytes, bytes]:
    """Baca dari socket sampai marker, kembalikan (headers, sisa byte)."""
    buffer = b""
    while marker not in buffer:
        if len(buffer) > limit:
            raise BridgeError("Header handshake terlalu besar.")
        chunk = sock.recv(4096)
        if not chunk:
            raise BridgeError("Koneksi DevTools menutup handshake.")
        buffer += chunk
    head, _, rest = buffer.partition(marker)
    return head + marker, rest


# ---------------------------------------------------------------------------
# Bridge
# ---------------------------------------------------------------------------


class Bridge:
    def __init__(self, adb_path: str, bind: str, port: int, verbose: bool = False):
        self.adb_path = adb_path
        self.bind = bind
        self.port = port
        self.verbose = verbose
        self.forwards: dict[str, int] = {}
        self.forward_lock = threading.Lock()
        self._adb_version: str | None = None
        self._adb_version_checked = False
        self._adb_lock = threading.Lock()

    # -- logging ---------------------------------------------------------

    def log(self, message: str) -> None:
        print(f"[bridge] {message}", flush=True)

    def debug(self, message: str) -> None:
        if self.verbose:
            self.log(message)

    # -- adb -------------------------------------------------------------

    def adb_available(self) -> bool:
        if os.sep in self.adb_path or "/" in self.adb_path:
            return Path(self.adb_path).is_file()
        return shutil.which(self.adb_path) is not None

    def run_adb(self, args: list[str], timeout: float = 15.0) -> subprocess.CompletedProcess:
        try:
            return subprocess.run(
                [self.adb_path, *args],
                capture_output=True,
                text=True,
                timeout=timeout,
                check=False,
            )
        except FileNotFoundError as exc:
            raise BridgeError(
                "ADB tidak ditemukan. Pasang Android Platform Tools dan pastikan "
                "'adb' ada di PATH, atau jalankan bridge dengan --adb /path/ke/adb."
            ) from exc
        except subprocess.TimeoutExpired as exc:
            raise BridgeError(f"Perintah adb timeout: adb {' '.join(args)}") from exc
        except OSError as exc:
            raise BridgeError(f"Gagal menjalankan adb: {exc}") from exc

    def adb_version(self) -> str:
        with self._adb_lock:
            if self._adb_version_checked:
                return self._adb_version or ""
            self._adb_version_checked = True
            try:
                result = self.run_adb(["version"], timeout=8)
            except BridgeError:
                self._adb_version = None
                return ""
            text = (result.stdout or "").strip().splitlines()
            self._adb_version = text[0].strip() if text else ""
            return self._adb_version or ""

    def adb_info(self) -> dict[str, Any]:
        available = self.adb_available()
        return {
            "available": available,
            "path": shutil.which(self.adb_path) or self.adb_path,
            "version": self.adb_version() if available else "",
        }

    def list_devices(self) -> list[dict[str, Any]]:
        if not self.adb_available():
            raise BridgeError("ADB tidak ditemukan di komputer ini.")
        result = self.run_adb(["devices", "-l"], timeout=12)
        if result.returncode != 0:
            raise BridgeError((result.stderr or result.stdout or "adb devices gagal").strip())

        devices: list[dict[str, Any]] = []
        for line in (result.stdout or "").splitlines():
            line = line.strip()
            if not line or line.startswith("List of devices") or line.startswith("*"):
                continue
            parts = line.split()
            if len(parts) < 2:
                continue
            serial, state = parts[0], parts[1]
            extra: dict[str, str] = {}
            for token in parts[2:]:
                if ":" in token:
                    key, _, value = token.partition(":")
                    extra[key] = value
            devices.append(
                {
                    "serial": serial,
                    "state": state,
                    "model": extra.get("model", ""),
                    "device": extra.get("device", ""),
                    "product": extra.get("product", ""),
                    "transport_id": extra.get("transport_id", ""),
                }
            )

        # Lengkapi info Chrome untuk perangkat yang online.
        for device in devices:
            if device["state"] != "device":
                device.update({"chrome": False, "version": "", "browser": ""})
                continue
            try:
                version = self.chrome_version(device["serial"])
            except BridgeError as exc:
                self.debug(f"{device['serial']}: {exc}")
                version = None
            if version:
                device.update(
                    {
                        "chrome": True,
                        "version": version.get("Browser", ""),
                        "browser": version.get("Browser", ""),
                        "protocol": version.get("Protocol-Version", ""),
                    }
                )
            else:
                device.update({"chrome": False, "version": "", "browser": ""})
        return devices

    def _free_port(self) -> int:
        for port in range(FORWARD_FIRST_PORT, FORWARD_LAST_PORT + 1):
            with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
                try:
                    probe.bind(("127.0.0.1", port))
                except OSError:
                    continue
                return port
        raise BridgeError(
            "Tidak ada port forward yang tersedia (9301-9399). "
            "Jalankan 'adb forward --remove-all' lalu coba lagi."
        )

    def _port_listening(self, port: int) -> bool:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as probe:
            probe.settimeout(0.25)
            try:
                probe.connect(("127.0.0.1", port))
            except OSError:
                return False
            return True

    def invalidate_forward(self, serial: str) -> None:
        with self.forward_lock:
            port = self.forwards.pop(serial, None)
        if port:
            self.run_adb(["-s", serial, "forward", "--remove", f"tcp:{port}"], timeout=8)
            self.debug(f"forward {serial} -> {port} dihapus")

    def ensure_forward(self, serial: str) -> int:
        if not SERIAL_RE.match(serial):
            raise BridgeError("Serial perangkat tidak valid.")
        if not self.adb_available():
            raise BridgeError("ADB tidak ditemukan di komputer ini.")

        with self.forward_lock:
            current = self.forwards.get(serial)
            if current and self._port_listening(current):
                return current
            if current:
                self.forwards.pop(serial, None)

            for _ in range(8):
                port = self._free_port()
                result = self.run_adb(
                    [
                        "-s",
                        serial,
                        "forward",
                        f"tcp:{port}",
                        f"localabstract:{ANDROID_SOCKET}",
                    ],
                    timeout=12,
                )
                if result.returncode == 0 and self._port_listening(port):
                    self.forwards[serial] = port
                    self.debug(f"forward {serial} -> {port}")
                    return port
                self.run_adb(["-s", serial, "forward", "--remove", f"tcp:{port}"], timeout=6)
            raise BridgeError(
                f"Gagal membuat port forward untuk {serial}. "
                "Pastikan perangkat online dan USB debugging diizinkan."
            )

    def chrome_version(self, serial: str) -> dict[str, Any] | None:
        port = self.ensure_forward(serial)
        try:
            return http_get_json(port, "/json/version", timeout=4)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
            self.invalidate_forward(serial)
            self.debug(f"{serial}: /json/version gagal ({exc}); mencoba sekali lagi")
            port = self.ensure_forward(serial)
            try:
                return http_get_json(port, "/json/version", timeout=4)
            except (urllib.error.URLError, TimeoutError, OSError, ValueError):
                raise BridgeError(
                    "Chrome Android belum berjalan atau remote debugging tidak aktif."
                ) from exc

    def proxy_json(self, serial: str, subpath: str) -> Any:
        port = self.ensure_forward(serial)
        try:
            data = http_get_json(port, subpath, timeout=8)
        except (urllib.error.URLError, TimeoutError, OSError, ValueError):
            self.invalidate_forward(serial)
            port = self.ensure_forward(serial)
            try:
                data = http_get_json(port, subpath, timeout=8)
            except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
                raise BridgeError(
                    f"Tidak dapat membaca {subpath} dari {serial}. "
                    "Buka Chrome di perangkat dan pastikan halaman aktif."
                ) from exc
        return data

    def rewrite_targets(self, serial: str, host: str, data: Any) -> Any:
        if not isinstance(data, list):
            return data
        base = f"ws://{host}/{urllib.parse.quote(serial, safe='')}"
        for target in data:
            if not isinstance(target, dict):
                continue
            target_id = target.get("id")
            if target_id:
                target["webSocketDebuggerUrl"] = (
                    f"{base}/devtools/page/{urllib.parse.quote(str(target_id), safe='')}"
                )
        return data

    def rewrite_version(self, serial: str, host: str, data: Any) -> Any:
        if isinstance(data, dict):
            target_id = data.get("webSocketDebuggerUrl", "")
            if target_id:
                browser_id = target_id.rstrip("/").split("/")[-1]
                base = f"ws://{host}/{urllib.parse.quote(serial, safe='')}"
                data["webSocketDebuggerUrl"] = (
                    f"{base}/devtools/browser/{urllib.parse.quote(browser_id, safe='')}"
                )
        return data

    def connect(self, address: str) -> dict[str, Any]:
        address = address.strip()
        if not address or not ADDRESS_RE.match(address):
            raise BridgeError("Alamat tidak valid. Contoh: 192.168.1.5:5555")
        result = self.run_adb(["connect", address], timeout=25)
        output = ((result.stdout or "") + (result.stderr or "")).strip()
        ok = result.returncode == 0 and "cannot" not in output.lower() and "failed" not in output.lower()
        return {"ok": ok, "address": address, "output": output or "adb connect dijalankan."}

    def restart_adb(self) -> dict[str, Any]:
        outputs: list[str] = []
        for args in (["kill-server"], ["start-server"]):
            try:
                result = self.run_adb(args, timeout=20)
                text = ((result.stdout or "") + (result.stderr or "")).strip()
                if text:
                    outputs.append(text)
            except BridgeError as exc:
                outputs.append(str(exc))
        with self.forward_lock:
            self.forwards.clear()
        return {"ok": True, "output": "\n".join(outputs) or "ADB direstart."}

    def close(self) -> None:
        with self.forward_lock:
            serials = list(self.forwards.items())
            self.forwards.clear()
        for serial, port in serials:
            try:
                self.run_adb(["-s", serial, "forward", "--remove", f"tcp:{port}"], timeout=6)
            except BridgeError:
                pass


# ---------------------------------------------------------------------------
# HTTP handler
# ---------------------------------------------------------------------------


class BridgeHandler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"
    server_version = f"{NAME}/{VERSION}"
    bridge: Bridge  # diisi oleh server

    # -- output helpers --------------------------------------------------

    def cors_headers(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.send_header("Cache-Control", "no-store")

    def send_json(self, status: int, data: Any) -> None:
        payload = json_bytes(data)
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(payload)))
        self.cors_headers()
        self.end_headers()
        self.wfile.write(payload)

    def send_error_json(self, status: int, message: str) -> None:
        self.send_json(status, {"ok": False, "error": message})

    def log_message(self, fmt: str, *args: Any) -> None:  # noqa: A003
        if getattr(self.bridge, "verbose", False):
            super().log_message(fmt, *args)

    def log_error(self, fmt: str, *args: Any) -> None:
        # Jangan banjiri terminal saat klien menutup koneksi.
        if getattr(self.bridge, "verbose", False):
            super().log_error(fmt, *args)

    # -- routing ---------------------------------------------------------

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self.cors_headers()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        segments = [urllib.parse.unquote(part) for part in parsed.path.split("/") if part]
        try:
            if not segments:
                self.send_json(200, self.health())
                return
            head = segments[0]
            if head == "health":
                self.send_json(200, self.health())
                return
            if head == "favicon.ico":
                self.send_json(404, {"ok": False, "error": "not found"})
                return
            if head == "devices":
                self.send_json(200, self.devices_payload())
                return
            if head in RESERVED:
                self.send_error_json(404, "Endpoint tidak ditemukan.")
                return
            if len(segments) < 2:
                self.send_error_json(404, "Endpoint tidak ditemukan.")
                return

            serial = head
            rest = "/" + "/".join(segments[1:])
            if rest in ("/json", "/json/list"):
                data = self.bridge.proxy_json(serial, "/json/list")
                self.send_json(200, self.bridge.rewrite_targets(serial, self.host_header(), data))
                return
            if rest == "/json/version":
                data = self.bridge.proxy_json(serial, "/json/version")
                self.send_json(200, self.bridge.rewrite_version(serial, self.host_header(), data))
                return
            if rest.startswith("/devtools/"):
                self.handle_websocket(serial, rest)
                return
            self.send_error_json(404, "Endpoint tidak ditemukan.")
        except BridgeError as exc:
            self.send_error_json(502, str(exc))
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception as exc:  # noqa: BLE001 - bridge harus tetap hidup
            self.bridge.log(f"GET {self.path} error: {exc!r}")
            try:
                self.send_error_json(500, f"Kesalahan internal bridge: {exc}")
            except OSError:
                pass

    def do_POST(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlsplit(self.path)
        path = parsed.path.rstrip("/") or "/"
        try:
            if path == "/connect":
                payload = self.read_json_body()
                address = str(payload.get("address", "")).strip()
                result = self.bridge.connect(address)
                self.send_json(200 if result["ok"] else 502, result)
                return
            if path == "/restart-adb":
                self.send_json(200, self.bridge.restart_adb())
                return
            self.send_error_json(404, "Endpoint tidak ditemukan.")
        except BridgeError as exc:
            self.send_error_json(502, str(exc))
        except (BrokenPipeError, ConnectionResetError):
            self.close_connection = True
        except Exception as exc:  # noqa: BLE001
            self.bridge.log(f"POST {self.path} error: {exc!r}")
            try:
                self.send_error_json(500, f"Kesalahan internal bridge: {exc}")
            except OSError:
                pass

    # -- payload ---------------------------------------------------------

    def host_header(self) -> str:
        host = self.headers.get("Host") or f"127.0.0.1:{self.bridge.port}"
        return host.strip() or f"127.0.0.1:{self.bridge.port}"

    def read_json_body(self) -> dict[str, Any]:
        try:
            length = int(self.headers.get("Content-Length", "0") or "0")
        except ValueError:
            length = 0
        if length <= 0:
            return {}
        if length > 1_000_000:
            raise BridgeError("Body terlalu besar.")
        raw = self.rfile.read(length)
        try:
            data = json.loads(raw.decode("utf-8"))
        except (ValueError, UnicodeDecodeError) as exc:
            raise BridgeError("Body JSON tidak valid.") from exc
        return data if isinstance(data, dict) else {}

    def health(self) -> dict[str, Any]:
        adb = self.bridge.adb_info()
        return {
            "ok": True,
            "name": NAME,
            "version": VERSION,
            "time": int(time.time()),
            "bind": f"{self.bridge.bind}:{self.bridge.port}",
            "adb": adb,
        }

    def devices_payload(self) -> dict[str, Any]:
        adb = self.bridge.adb_info()
        if not adb["available"]:
            return {"adb": adb, "devices": []}
        devices = self.bridge.list_devices()
        return {"adb": adb, "devices": devices}

    # -- websocket tunnel ------------------------------------------------

    def handle_websocket(self, serial: str, upstream_path: str) -> None:
        if (self.headers.get("Upgrade") or "").lower() != "websocket":
            self.send_error_json(400, "Endpoint DevTools ini memerlukan upgrade WebSocket.")
            return

        key = self.headers.get("Sec-WebSocket-Key")
        version = self.headers.get("Sec-WebSocket-Version") or "13"
        if not key:
            self.send_error_json(400, "Header Sec-WebSocket-Key tidak ada.")
            return

        port = self.bridge.ensure_forward(serial)
        try:
            upstream = socket.create_connection(("127.0.0.1", port), timeout=6)
        except OSError as exc:
            raise BridgeError(f"Tidak dapat membuka tunnel ke {serial}: {exc}") from exc

        try:
            request = (
                f"GET {upstream_path} HTTP/1.1\r\n"
                f"Host: 127.0.0.1:{port}\r\n"
                "Upgrade: websocket\r\n"
                "Connection: Upgrade\r\n"
                f"Sec-WebSocket-Key: {key}\r\n"
                f"Sec-WebSocket-Version: {version}\r\n"
                "\r\n"
            )
            upstream.sendall(request.encode("ascii", "replace"))
            response, rest = read_until(upstream, b"\r\n\r\n")
            status_line = response.split(b"\r\n", 1)[0].decode("latin-1", "replace")
            if " 101 " not in status_line:
                self.bridge.log(f"Upstream menolak WebSocket untuk {serial}: {status_line}")
                self.connection.sendall(
                    b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                )
                return
        except (OSError, BridgeError) as exc:
            self.bridge.invalidate_forward(serial)
            self.bridge.log(f"Tunnel {serial} gagal: {exc}")
            try:
                self.connection.sendall(
                    b"HTTP/1.1 502 Bad Gateway\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                )
            except OSError:
                pass
            return
        finally:
            try:
                upstream.settimeout(None)
            except OSError:
                pass

        # Kirim handshake 101 apa adanya (tanpa header tambahan) ke klien.
        try:
            self.connection.sendall(response)
            if rest:
                self.connection.sendall(rest)
        except OSError:
            upstream.close()
            return

        self.close_connection = True
        self.bridge.debug(f"tunnel aktif {serial} {upstream_path}")
        self.relay_websocket(upstream, serial)

    def relay_websocket(self, upstream: socket.socket, serial: str) -> None:
        stop = threading.Event()

        def pump_upstream() -> None:
            try:
                while not stop.is_set():
                    data = upstream.recv(65536)
                    if not data:
                        break
                    self.connection.sendall(data)
            except OSError:
                pass
            finally:
                stop.set()
                try:
                    self.connection.shutdown(socket.SHUT_WR)
                except OSError:
                    pass

        thread = threading.Thread(target=pump_upstream, name=f"ws-up-{serial}", daemon=True)
        thread.start()

        try:
            while not stop.is_set():
                # self.rfile dapat memiliki byte frame yang sudah ter-buffer.
                data = self.rfile.read1(65536)
                if not data:
                    break
                upstream.sendall(data)
        except OSError:
            pass
        finally:
            stop.set()
            try:
                upstream.shutdown(socket.SHUT_WR)
            except OSError:
                pass
            thread.join(timeout=2)
            try:
                upstream.close()
            except OSError:
                pass
            self.bridge.debug(f"tunnel selesai {serial}")


class BridgeServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True

    def __init__(self, address: tuple[str, int], bridge: Bridge):
        self.bridge = bridge
        handler = type("BoundBridgeHandler", (BridgeHandler,), {"bridge": bridge})
        super().__init__(address, handler)


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------


def parse_args(argv: list[str] | None = None) -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        prog="bridge.py",
        description="Bridge lokal Inspectrum <-> Chrome Android (CDP).",
    )
    parser.add_argument("--port", type=int, default=9333, help="Port HTTP bridge (default 9333)")
    parser.add_argument("--bind", default="127.0.0.1", help="Alamat bind (default 127.0.0.1)")
    parser.add_argument("--adb", default=os.environ.get("ADB", "adb"), help="Path/perintah adb")
    parser.add_argument("--verbose", "-v", action="store_true", help="Log rinci")
    parser.add_argument("--version", action="version", version=f"%(prog)s {VERSION}")
    return parser.parse_args(argv)


def main(argv: list[str] | None = None) -> int:
    args = parse_args(argv)
    if not (1 <= args.port <= 65535):
        print("Port harus 1-65535.", file=sys.stderr)
        return 2

    bridge = Bridge(args.adb, args.bind, args.port, verbose=args.verbose)
    if args.bind not in ("127.0.0.1", "localhost", "::1"):
        print(
            "PERINGATAN: bridge mendengarkan di luar loopback. "
            "Siapa pun di jaringan dapat mengendalikan Chrome perangkat Anda.",
            file=sys.stderr,
        )

    try:
        server = BridgeServer((args.bind, args.port), bridge)
    except OSError as exc:
        if exc.errno == errno.EADDRINUSE:
            print(
                f"Port {args.port} sudah dipakai. Hentikan proses lain atau jalankan "
                f"dengan --port {args.port + 1}.",
                file=sys.stderr,
            )
        else:
            print(f"Gagal bind ke {args.bind}:{args.port}: {exc}", file=sys.stderr)
        return 1

    adb = bridge.adb_info()
    print("=" * 68)
    print(f"  Inspectrum Bridge {VERSION}")
    print("=" * 68)
    print(f"  HTTP        : http://{args.bind}:{args.port}")
    print(f"  Health      : http://{args.bind}:{args.port}/health")
    print(f"  Perangkat  : http://{args.bind}:{args.port}/devices")
    print(f"  ADB         : {adb['path'] if adb['available'] else 'TIDAK DITEMUKAN'}")
    if adb["available"]:
        print(f"  ADB versi   : {adb['version'] or '(tidak diketahui)'}")
    else:
        print("  Pasang Android Platform Tools lalu jalankan ulang bridge.")
    print()
    print("  Buka ekstensi > pilih target. Biarkan terminal ini tetap berjalan.")
    print("  Tekan Ctrl+C untuk berhenti.")
    print("=" * 68, flush=True)

    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n[bridge] dihentikan.", flush=True)
    finally:
        server.server_close()
        bridge.close()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

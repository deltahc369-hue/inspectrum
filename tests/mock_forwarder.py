#!/usr/bin/env python3
"""TCP forwarder sederhana: 127.0.0.1:port -> 127.0.0.1:target."""

from __future__ import annotations

import argparse
import socket
import threading


def pipe(src: socket.socket, dst: socket.socket, stop: threading.Event) -> None:
    try:
        while not stop.is_set():
            data = src.recv(65536)
            if not data:
                break
            dst.sendall(data)
    except OSError:
        pass
    finally:
        stop.set()
        try:
            dst.shutdown(socket.SHUT_WR)
        except OSError:
            pass


def handle(client: socket.socket, target_port: int) -> None:
    try:
        upstream = socket.create_connection(("127.0.0.1", target_port), timeout=4)
    except OSError:
        client.close()
        return
    upstream.settimeout(None)
    client.settimeout(None)
    stop = threading.Event()
    thread = threading.Thread(target=pipe, args=(upstream, client, stop), daemon=True)
    thread.start()
    pipe(client, upstream, stop)
    thread.join(timeout=2)
    for sock in (client, upstream):
        try:
            sock.close()
        except OSError:
            pass


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--port", type=int, required=True)
    parser.add_argument("--target", type=int, required=True)
    args = parser.parse_args()
    server = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    server.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    server.bind(("127.0.0.1", args.port))
    server.listen(32)
    while True:
        client, _ = server.accept()
        threading.Thread(target=handle, args=(client, args.target), daemon=True).start()


if __name__ == "__main__":
    main()

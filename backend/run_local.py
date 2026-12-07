"""Dual-stack local development server for AgroTwin (binds both 127.0.0.1 and ::1 on Windows/macOS/Linux)."""

from __future__ import annotations

import os
import socket

import uvicorn


def _bind_loopback_sockets(port: int) -> list[socket.socket]:
    sockets: list[socket.socket] = []

    s4 = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    s4.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
    s4.bind(("127.0.0.1", port))
    s4.listen(128)
    sockets.append(s4)

    try:
        s6 = socket.socket(socket.AF_INET6, socket.SOCK_STREAM)
        s6.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s6.setsockopt(socket.IPPROTO_IPV6, socket.IPV6_V6ONLY, 1)
        s6.bind(("::1", port))
        s6.listen(128)
        sockets.append(s6)
    except OSError:
        # IPv6 loopback may be disabled in some environments; IPv4 stays active.
        pass

    return sockets


def main() -> None:
    port = int(os.environ.get("PORT", "8000"))
    sockets = _bind_loopback_sockets(port)
    config = uvicorn.Config("app.main:app", log_level="info")
    server = uvicorn.Server(config)
    try:
        server.run(sockets=sockets)
    finally:
        for sock in sockets:
            try:
                sock.close()
            except OSError:
                pass


if __name__ == "__main__":
    main()

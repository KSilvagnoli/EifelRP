"""
EifelRP — Pure-Stdlib Async HTTP + RFC 6455 WebSocket Server
==============================================================
Lightweight local server built purely on Python's asyncio standard library
(zero external pip dependencies). Serves:
  - Static frontend assets from `frontend/`
  - JSON REST API endpoints registered by core & future plugins
  - Real-time RFC 6455 WebSocket stream at `/ws`
"""

from __future__ import annotations

import asyncio
import base64
from dataclasses import dataclass
import errno
import hashlib
import json
import mimetypes
from pathlib import Path
import struct
from typing import Any, Awaitable, Callable
from urllib.parse import parse_qs, urlsplit

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"

STATUS_TEXT = {
    200: "OK",
    201: "Created",
    204: "No Content",
    400: "Bad Request",
    404: "Not Found",
    405: "Method Not Allowed",
    500: "Internal Server Error",
}


@dataclass
class HttpRequest:
    method: str
    path: str
    query: dict[str, list[str]]
    headers: dict[str, str]
    body: bytes

    def json(self) -> Any:
        if not self.body:
            return {}
        return json.loads(self.body.decode("utf-8"))


RouteHandler = Callable[[HttpRequest, dict[str, str]], Awaitable[tuple[int, Any]]]


class WebSocketClient:
    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        self.reader = reader
        self.writer = writer
        self.closed = False
        self._send_lock = asyncio.Lock()

    async def send_text(self, text: str) -> None:
        if self.closed:
            return
        payload = text.encode("utf-8")
        frame = _encode_ws_frame(0x1, payload)
        async with self._send_lock:
            if self.closed:
                return
            try:
                self.writer.write(frame)
                await self.writer.drain()
            except (ConnectionError, OSError):
                self.closed = True

    async def send_json(self, obj: Any) -> None:
        await self.send_text(json.dumps(obj, separators=(",", ":"), ensure_ascii=False))

    async def send_pong(self, payload: bytes) -> None:
        if self.closed:
            return
        frame = _encode_ws_frame(0xA, payload[:125])
        async with self._send_lock:
            if self.closed:
                return
            try:
                self.writer.write(frame)
                await self.writer.drain()
            except (ConnectionError, OSError):
                self.closed = True

    async def close(self) -> None:
        if self.closed:
            return
        self.closed = True
        try:
            self.writer.write(_encode_ws_frame(0x8, b""))
            await self.writer.drain()
        except (ConnectionError, OSError):
            pass
        try:
            self.writer.close()
            await self.writer.wait_closed()
        except (ConnectionError, OSError):
            pass


def _encode_ws_frame(opcode: int, payload: bytes) -> bytes:
    header = bytearray()
    header.append(0x80 | (opcode & 0x0F))
    length = len(payload)
    if length < 126:
        header.append(length)
    elif length < 65536:
        header.append(126)
        header.extend(struct.pack("!H", length))
    else:
        header.append(127)
        header.extend(struct.pack("!Q", length))
    return bytes(header) + payload


async def _read_ws_frame(reader: asyncio.StreamReader) -> tuple[int, bytes] | None:
    try:
        hdr = await reader.readexactly(2)
    except (asyncio.IncompleteReadError, ConnectionError, OSError):
        return None

    b1, b2 = hdr[0], hdr[1]
    opcode = b1 & 0x0F
    masked = bool(b2 & 0x80)
    length = b2 & 0x7F

    try:
        if length == 126:
            length = struct.unpack("!H", await reader.readexactly(2))[0]
        elif length == 127:
            length = struct.unpack("!Q", await reader.readexactly(8))[0]

        if length > 2 * 1024 * 1024:
            return None

        mask_key = await reader.readexactly(4) if masked else b""
        data = await reader.readexactly(length) if length else b""
    except (asyncio.IncompleteReadError, ConnectionError, OSError):
        return None

    if masked and data:
        unmasked = bytes(b ^ mask_key[i & 3] for i, b in enumerate(data))
        return opcode, unmasked
    return opcode, data


class LocalAppServer:
    """Extensible local HTTP + WebSocket server for EifelRP modules."""

    def __init__(
        self,
        host: str,
        port: int,
        static_dir: Path,
        on_ws_connect: Callable[[WebSocketClient], Awaitable[None]] | None = None,
        on_ws_message: Callable[[WebSocketClient, dict[str, Any]], Awaitable[None]] | None = None,
    ) -> None:
        self.host = host
        self.port = port
        self.static_dir = static_dir.resolve()
        self.on_ws_connect = on_ws_connect
        self.on_ws_message = on_ws_message
        self.clients: set[WebSocketClient] = set()
        self._routes: list[tuple[str, list[str], RouteHandler]] = []
        self._server: asyncio.AbstractServer | None = None

    def add_route(self, method: str, pattern: str, handler: RouteHandler) -> None:
        """Register a route such as ('PUT', '/api/pois/{id}', handler)."""
        parts = [p for p in pattern.strip("/").split("/") if p]
        self._routes.append((method.upper(), parts, handler))

    def _match_route(self, method: str, path: str) -> tuple[RouteHandler, dict[str, str]] | None:
        req_parts = [p for p in path.strip("/").split("/") if p]
        for r_method, r_parts, handler in self._routes:
            if r_method != method or len(r_parts) != len(req_parts):
                continue
            params: dict[str, str] = {}
            matched = True
            for rp, qp in zip(r_parts, req_parts):
                if rp.startswith("{") and rp.endswith("}"):
                    params[rp[1:-1]] = qp
                elif rp != qp:
                    matched = False
                    break
            if matched:
                return handler, params
        return None

    async def start(self, fallback_ports: tuple[int, ...] = ()) -> int:
        candidates: list[int] = [int(self.port)]
        for p in fallback_ports:
            pi = int(p)
            if pi not in candidates:
                candidates.append(pi)

        last_exc: OSError | None = None
        for idx, cand in enumerate(candidates):
            try:
                self._server = await asyncio.start_server(self._handle_client, self.host, cand)
                sock = self._server.sockets[0] if self._server.sockets else None
                self.port = int(sock.getsockname()[1]) if sock is not None else cand
                return self.port
            except OSError as exc:
                last_exc = exc
                winerr = getattr(exc, "winerror", None)
                retryable = (
                    exc.errno in (errno.EACCES, errno.EADDRINUSE)
                    or winerr in (10013, 10048)
                )
                if not retryable or idx == len(candidates) - 1:
                    raise
        assert last_exc is not None
        raise last_exc

    async def stop(self) -> None:
        for client in list(self.clients):
            await client.close()
        self.clients.clear()
        if self._server is not None:
            self._server.close()
            await self._server.wait_closed()
            self._server = None

    async def broadcast_json(self, obj: Any) -> None:
        if not self.clients:
            return
        text = json.dumps(obj, separators=(",", ":"), ensure_ascii=False)
        dead: list[WebSocketClient] = []
        await asyncio.gather(*(c.send_text(text) for c in list(self.clients)), return_exceptions=True)
        for c in list(self.clients):
            if c.closed:
                dead.append(c)
        for c in dead:
            self.clients.discard(c)

    async def _handle_client(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter
    ) -> None:
        try:
            raw_head = await asyncio.wait_for(reader.readuntil(b"\r\n\r\n"), timeout=10.0)
        except (asyncio.TimeoutError, asyncio.IncompleteReadError, ConnectionError, OSError):
            writer.close()
            return

        head_text = raw_head.decode("iso-8859-1", errors="replace")
        lines = head_text.split("\r\n")
        if not lines or " " not in lines[0]:
            writer.close()
            return

        req_line = lines[0].split(" ")
        if len(req_line) < 2:
            writer.close()
            return
        method = req_line[0].upper()
        raw_target = req_line[1]

        headers: dict[str, str] = {}
        for line in lines[1:]:
            if ":" in line:
                k, v = line.split(":", 1)
                headers[k.strip().lower()] = v.strip()

        parsed_url = urlsplit(raw_target)
        path = parsed_url.path or "/"
        query = parse_qs(parsed_url.query)

        # WebSocket upgrade on /ws
        if (
            method == "GET"
            and path == "/ws"
            and headers.get("upgrade", "").lower() == "websocket"
            and "sec-websocket-key" in headers
        ):
            await self._handle_websocket(reader, writer, headers["sec-websocket-key"])
            return

        # Read HTTP request body if present
        content_len = int(headers.get("content-length", "0") or "0")
        body = b""
        if 0 < content_len <= 2 * 1024 * 1024:
            try:
                body = await asyncio.wait_for(reader.readexactly(content_len), timeout=10.0)
            except (asyncio.TimeoutError, asyncio.IncompleteReadError, ConnectionError, OSError):
                writer.close()
                return

        req = HttpRequest(method=method, path=path, query=query, headers=headers, body=body)

        # CORS preflight support
        if method == "OPTIONS":
            await self._send_response(writer, 204, b"", "text/plain")
            return

        # Dynamic API route
        match = self._match_route(method, path)
        if match is not None:
            handler, params = match
            try:
                status, payload = await handler(req, params)
                body_bytes = (
                    payload
                    if isinstance(payload, (bytes, bytearray))
                    else json.dumps(payload, ensure_ascii=False).encode("utf-8")
                )
                await self._send_response(writer, status, bytes(body_bytes), "application/json; charset=utf-8")
            except ValueError as exc:
                err_bytes = json.dumps({"error": str(exc)}).encode("utf-8")
                await self._send_response(writer, 400, err_bytes, "application/json; charset=utf-8")
            except Exception as exc:  # pragma: no cover
                err_bytes = json.dumps({"error": str(exc)}).encode("utf-8")
                await self._send_response(writer, 500, err_bytes, "application/json; charset=utf-8")
            return

        # Static frontend asset serving
        if method in ("GET", "HEAD"):
            await self._serve_static(writer, path, head_only=(method == "HEAD"))
            return

        await self._send_response(
            writer, 404, b'{"error":"Not found"}', "application/json; charset=utf-8"
        )

    async def _handle_websocket(
        self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter, ws_key: str
    ) -> None:
        accept_raw = hashlib.sha1((ws_key + WS_GUID).encode("ascii")).digest()
        accept_b64 = base64.b64encode(accept_raw).decode("ascii")
        handshake = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept_b64}\r\n\r\n"
        )
        writer.write(handshake.encode("ascii"))
        await writer.drain()

        client = WebSocketClient(reader, writer)
        self.clients.add(client)
        try:
            if self.on_ws_connect is not None:
                await self.on_ws_connect(client)

            while not client.closed:
                frame = await _read_ws_frame(reader)
                if frame is None:
                    break
                opcode, data = frame
                if opcode == 0x8:  # Close
                    break
                elif opcode == 0x9:  # Ping
                    await client.send_pong(data)
                elif opcode == 0x1 and self.on_ws_message is not None:
                    try:
                        msg = json.loads(data.decode("utf-8"))
                        if isinstance(msg, dict):
                            await self.on_ws_message(client, msg)
                    except (UnicodeDecodeError, json.JSONDecodeError):
                        pass
        finally:
            self.clients.discard(client)
            await client.close()

    async def _serve_static(
        self, writer: asyncio.StreamWriter, url_path: str, head_only: bool = False
    ) -> None:
        rel = "index.html" if url_path in ("/", "") else url_path.lstrip("/")
        target = (self.static_dir / rel).resolve()
        if not target.is_relative_to(self.static_dir) or not target.is_file():
            await self._send_response(writer, 404, b"Not Found", "text/plain; charset=utf-8")
            return

        ctype, _ = mimetypes.guess_type(str(target))
        if target.suffix.lower() == ".ogg":
            ctype = "audio/ogg"
        if not ctype:
            ctype = "application/octet-stream"
        if ctype.startswith("text/") or ctype in ("application/javascript", "application/json"):
            ctype += "; charset=utf-8"

        data = target.read_bytes()
        await self._send_response(writer, 200, b"" if head_only else data, ctype, content_length=len(data))

    async def _send_response(
        self,
        writer: asyncio.StreamWriter,
        status: int,
        body: bytes,
        content_type: str,
        content_length: int | None = None,
    ) -> None:
        reason = STATUS_TEXT.get(status, "OK")
        clen = len(body) if content_length is None else content_length
        header = (
            f"HTTP/1.1 {status} {reason}\r\n"
            f"Content-Type: {content_type}\r\n"
            f"Content-Length: {clen}\r\n"
            "Cache-Control: no-store\r\n"
            "Access-Control-Allow-Origin: *\r\n"
            "Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS\r\n"
            "Access-Control-Allow-Headers: Content-Type\r\n"
            "Connection: close\r\n\r\n"
        )
        try:
            writer.write(header.encode("ascii") + body)
            await writer.drain()
        except (ConnectionError, OSError):
            pass
        finally:
            try:
                writer.close()
                await writer.wait_closed()
            except (ConnectionError, OSError):
                pass

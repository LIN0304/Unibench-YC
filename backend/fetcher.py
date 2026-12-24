"""Bounded public source retrieval with validated and pinned network addresses."""

import http.client
import ipaddress
import socket
import ssl
import time
from urllib.parse import urljoin, urlsplit

from .sources import normalized_url

MAX_BYTES = 4 * 1024 * 1024
TIMEOUT = 8
MAX_REDIRECTS = 4


def public_addresses(host, port):
    try:
        results = socket.getaddrinfo(host, port, type=socket.SOCK_STREAM)
    except OSError as error:
        raise ValueError(f"DNS lookup failed for {host}") from error
    addresses = list(dict.fromkeys(result[4][0] for result in results))
    if not addresses or any(not ipaddress.ip_address(address).is_global for address in addresses):
        raise ValueError("Source address is not a public network destination")
    return addresses


class PinnedHTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, host, address, port, timeout):
        super().__init__(host, port=port, timeout=timeout, context=ssl.create_default_context())
        self.address = address

    def connect(self):
        raw = socket.create_connection((self.address, self.port), self.timeout)
        try:
            self.sock = self._context.wrap_socket(raw, server_hostname=self.host)
        except BaseException:
            raw.close()
            raise


def retrieve(url, allowed_hosts, *, timeout=TIMEOUT, max_bytes=MAX_BYTES, conditional=None, user_agent=None):
    """GET one fixed source. `conditional` ({"etag", "lastModified"}) adds If-None-Match and
    If-Modified-Since; a 304 then returns an empty body with httpStatus 304 ("unchanged")."""
    current = normalized_url(url)
    conditional = conditional or {}
    for hop in range(MAX_REDIRECTS + 1):
        parsed = urlsplit(current)
        host = parsed.hostname
        if host not in allowed_hosts:
            raise ValueError("Redirect host is outside the fixed source registry")
        port = parsed.port or (443 if parsed.scheme == "https" else 80)
        addresses = public_addresses(host, port)
        address = addresses[0]
        if parsed.scheme == "https":
            connection = PinnedHTTPSConnection(host, address, port, timeout)
        else:
            connection = http.client.HTTPConnection(address, port=port, timeout=timeout)
        try:
            deadline = time.monotonic() + timeout
            path = parsed.path or "/"
            if parsed.query:
                path += "?" + parsed.query
            headers = {
                "Host": parsed.netloc, "User-Agent": user_agent or "UniBench-Local-Source-Monitor/1.0 (+source-verification)",
                "Accept": "text/html,application/json,text/plain,application/pdf;q=0.9,*/*;q=0.5",
                "Accept-Encoding": "identity",
            }
            # Validators belong to the URL that issued them, so they go only on the first hop.
            if hop == 0 and conditional.get("etag"):
                headers["If-None-Match"] = conditional["etag"]
            if hop == 0 and conditional.get("lastModified"):
                headers["If-Modified-Since"] = conditional["lastModified"]
            connection.request("GET", path, headers=headers)
            response = connection.getresponse()
            if response.status in (301, 302, 303, 307, 308):
                location = response.getheader("Location")
                if not location or hop == MAX_REDIRECTS:
                    raise ValueError("Source redirect limit or missing destination")
                destination = normalized_url(urljoin(current, location))
                if parsed.scheme == "https" and urlsplit(destination).scheme != "https":
                    raise ValueError("Source redirect would downgrade HTTPS")
                current = destination
                continue
            if response.status == 304 and (conditional.get("etag") or conditional.get("lastModified")):
                return {"body": b"", "finalUrl": current, "httpStatus": 304,
                        "contentType": (response.getheader("Content-Type") or "")[:200],
                        "etag": (response.getheader("ETag") or conditional.get("etag") or "")[:512],
                        "lastModified": (response.getheader("Last-Modified") or conditional.get("lastModified") or "")[:512]}
            if response.status != 200:
                raise ValueError(f"Source returned HTTP {response.status}")
            declared = response.getheader("Content-Length")
            if declared and (not declared.isdigit() or int(declared) > max_bytes):
                raise ValueError("Source response exceeds the byte limit")
            chunks, size = [], 0
            while True:
                remaining = deadline - time.monotonic()
                if remaining <= 0:
                    raise ValueError("Source response exceeded the time limit")
                if connection.sock is not None:
                    connection.sock.settimeout(remaining)
                chunk = response.read1(min(65536, max_bytes + 1 - size))
                if not chunk:
                    break
                chunks.append(chunk)
                size += len(chunk)
                if size > max_bytes:
                    raise ValueError("Source response exceeds the byte limit")
            body = b"".join(chunks)
            encoding = (response.getheader("Content-Encoding") or "identity").lower()
            if encoding not in ("", "identity"):
                # A server that disregards identity must not trigger unbounded decompression.
                raise ValueError(f"Unsupported source content encoding: {encoding[:40]}")
            return {
                "body": body, "finalUrl": current, "httpStatus": response.status,
                "contentType": (response.getheader("Content-Type") or "application/octet-stream")[:200],
                "etag": (response.getheader("ETag") or "")[:512],
                "lastModified": (response.getheader("Last-Modified") or "")[:512],
            }
        finally:
            connection.close()
    raise ValueError("Source redirect limit exceeded")


TRANSIENT = ("timed out", "time limit", "HTTP 429", "HTTP 500", "HTTP 502", "HTTP 503", "HTTP 504", "DNS lookup failed")


def retrieve_with_retries(url, allowed_hosts, *, attempts=2, backoff=4.0, sleep=time.sleep, **options):
    """`retrieve` with one retry after a pause for transient failures (timeouts, 429, 5xx, DNS).

    Allowlist, redirect, downgrade, size and encoding refusals are never retried: they are the
    source misbehaving, and repeating the request would not change the answer.
    """
    options.setdefault("user_agent", "UniBench-Availability-Monitor/1.0 (+https://github.com/LIN0304/Unibench-YC)")
    for attempt in range(1, attempts + 1):
        try:
            return retrieve(url, allowed_hosts, **options)
        except (OSError, ValueError) as error:
            transient = isinstance(error, OSError) or any(marker in str(error) for marker in TRANSIENT)
            if attempt == attempts or not transient:
                raise
            sleep(backoff * attempt)
    raise ValueError("unreachable")

"""Gemeinsamer Abruf von Daten aus dem Internet."""

import gzip
import http.client
import json
import socket
import threading
import urllib.request
from collections.abc import Callable
from urllib.request import Request

# So lange darf der Verbindungsaufbau zu einer Adresse dauern. Manche Dienste haben auch eine IPv6-Adresse,
# die im Heimnetz nicht erreichbar ist: Ohne diese Grenze wartet jeder Abruf erst die ganze Zeit (15 s),
# bevor IPv4 versucht wird.
CONNECT_SECONDS = 3.0

# Welche Adressfamilie (IPv4/IPv6) je Server zuletzt geklappt hat; die wird zuerst versucht.
_working: dict[str, int] = {}


def connect(address: tuple[str, int], timeout=socket._GLOBAL_DEFAULT_TIMEOUT, source_address=None, *,
            resolve=socket.getaddrinfo, make=socket.socket) -> socket.socket:
    """Wie `socket.create_connection`, aber jede Adresse nur kurz versuchen und die erfolgreiche Familie merken.

    Beispiel: Transitous hat eine IPv6- und eine IPv4-Adresse. Hängt IPv6, ist nach 3 s IPv4 dran,
    und ab dem nächsten Abruf kommt IPv4 gleich zuerst.
    """
    host, port = address
    read_timeout = None if timeout is socket._GLOBAL_DEFAULT_TIMEOUT else timeout
    found = resolve(host, port, 0, socket.SOCK_STREAM)
    found.sort(key=lambda info: info[0] != _working.get(host))  # sort ist stabil: sonst Reihenfolge des Systems
    error: OSError = OSError(f"Keine Adresse für {host}")
    for family, kind, proto, _, target in found:
        sock = make(family, kind, proto)
        try:
            sock.settimeout(CONNECT_SECONDS if read_timeout is None else min(CONNECT_SECONDS, read_timeout))
            if source_address:
                sock.bind(source_address)
            sock.connect(target)
        except OSError as failure:
            sock.close()
            error = failure
            continue
        sock.settimeout(read_timeout)
        _working[host] = family
        return sock
    raise error


class _HTTPConnection(http.client.HTTPConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = connect


class _HTTPSConnection(http.client.HTTPSConnection):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._create_connection = connect


class _HTTPHandler(urllib.request.HTTPHandler):
    def http_open(self, req):
        return self.do_open(_HTTPConnection, req)


class _HTTPSHandler(urllib.request.HTTPSHandler):
    def https_open(self, req):
        return self.do_open(_HTTPSConnection, req, context=self._context)


_opener = urllib.request.build_opener(_HTTPHandler, _HTTPSHandler)


def urlopen(url, timeout: float):
    """`urllib.request.urlopen` mit dem schnellen Verbindungsaufbau von oben."""
    return _opener.open(url, timeout=timeout)


def request_json(url: str, headers: dict[str, str], body: dict | None = None) -> dict:
    """JSON mit eigenen Kopfzeilen abrufen; mit `body` als POST. HTTP-Fehler werfen `HTTPError`."""
    data = None if body is None else json.dumps(body).encode("utf-8")
    request = Request(
        url,
        data=data,
        method="GET" if body is None else "POST",
        headers={
            "User-Agent": "umweg/0.1",
            "Accept": "application/json",
            **({"Content-Type": "application/json"} if body is not None else {}),
            **headers,
        },
    )
    with urlopen(request, timeout=15) as response:
        return json.load(response)


def request_bytes(url: str, headers: dict[str, str]) -> tuple[bytes, dict[str, str]]:
    """Rohdaten und Antwort-Kopfzeilen abrufen, komprimiert übertragen. HTTP-Fehler werfen `HTTPError`."""
    request = Request(url, headers={"User-Agent": "umweg/0.1", "Accept-Encoding": "gzip", **headers})
    with urlopen(request, timeout=60) as response:
        data = response.read()
        if response.headers.get("Content-Encoding") == "gzip":
            data = gzip.decompress(data)
        return data, dict(response.headers.items())


class TtlCache[K, V]:
    """Kleiner Zwischenspeicher: Ein Eintrag gilt `seconds` lang (nach `clock`).

    Höchstens `limit` Einträge; darüber fliegen erst die abgelaufenen, dann die ältesten raus.
    So wächst der Speicher eines lange laufenden Servers nicht ohne Ende.
    """

    def __init__(self, seconds: float, clock: Callable[[], float], limit: int = 500) -> None:
        self._seconds, self._clock, self._limit = seconds, clock, limit
        self._items: dict[K, tuple[float, V]] = {}
        self._lock = threading.Lock()  # der Server beantwortet Anfragen gleichzeitig in mehreren Threads

    def get(self, key: K) -> V | None:
        with self._lock:
            hit = self._items.get(key)
            if hit is None:
                return None
            if self._clock() - hit[0] < self._seconds:
                return hit[1]
            del self._items[key]
            return None

    def put(self, key: K, value: V) -> None:
        with self._lock:
            self._put(key, value)

    def _put(self, key: K, value: V) -> None:
        now = self._clock()
        self._items.pop(key, None)
        if len(self._items) >= self._limit:
            self._items = {k: hit for k, hit in self._items.items() if now - hit[0] < self._seconds}
            while len(self._items) >= self._limit:
                del self._items[next(iter(self._items))]  # der älteste (Reihenfolge des Eintragens)
        self._items[key] = (now, value)

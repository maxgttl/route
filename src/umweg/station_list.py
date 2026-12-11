"""Bahnhofsliste von DB OpenStation, lokal gespeichert und lokal durchsucht (ADR 0010).

OpenStation hat keine Suche, sondern liefert alle Bahnhöfe der DB als NeTEx-XML, in Seiten
zu höchstens 100 Bahnhöfen (`GET /netex?page=1&limit=100`; die nächste Seite steht in der
Kopfzeile `Link`). Die App lädt die Liste einmal im Monat im Hintergrund, behält nur Name und
EVA-Nummer und speichert sie außerhalb des Repositorys (öffentliche Daten, Lizenz CC0).
"""

import functools
import json
import re
import threading
import time
import unicodedata
import xml.etree.ElementTree as ET
from collections.abc import Callable
from pathlib import Path
from urllib.error import HTTPError

from umweg.net import request_bytes
from umweg.trains import Station, TrainError

URL = "https://apis.deutschebahn.com/db-api-marketplace/apis/open-station/v1/netex"
DEFAULT_PATH = Path.home() / ".cache" / "umweg" / "stations.json"
MAX_AGE_SECONDS = 30 * 24 * 3600
# Mitgelieferte Liste (CC0) für das Hosting: Eine Funktion kann nicht minutenlang im Hintergrund laden.
BUNDLED = Path(__file__).with_name("stations.json")
MAX_PAGES = 200  # Schutz vor einer endlosen Kette von "nächste Seite"
RETRY_SECONDS = 10 * 60  # nach einem Fehler erst später erneut versuchen
_NS = "{http://www.netex.org.uk/netex}"

Fetch = Callable[[str, dict[str, str]], tuple[bytes, dict[str, str]]]


def parse_page(data: bytes) -> list[Station]:
    """Bahnhöfe einer NeTEx-Seite: Name und EVA-Nummer(n)."""
    try:
        root = ET.fromstring(data)
    except ET.ParseError as error:
        raise TrainError(f"Bahnhofsliste unlesbar: {error}") from None
    stations = []
    for place in root.iter(f"{_NS}StopPlace"):
        name = (place.findtext(f"{_NS}Name") or "").strip()
        for pair in place.iterfind(f"{_NS}keyList/{_NS}KeyValue"):
            if pair.findtext(f"{_NS}Key") == "EVA":
                eva = (pair.findtext(f"{_NS}Value") or "").strip()
                if eva.isdigit() and name:
                    stations.append(Station(eva, name))
    return stations


def next_page(headers: dict[str, str]) -> str | None:
    """Pfad der nächsten Seite aus `Link: </netex?page=2&limit=100>; rel="next", ...`."""
    link = next((v for k, v in headers.items() if k.lower() == "link"), "")
    match = re.search(r'<([^>]+)>;\s*rel="next"', link)
    return match.group(1) if match else None


_UMLAUTS = str.maketrans({"ä": "ae", "ö": "oe", "ü": "ue", "ß": "ss"})


@functools.lru_cache(maxsize=20_000)  # die Bahnhofsnamen nur einmal umwandeln, nicht bei jeder Suche
def plain_name(text: str) -> str:
    """Für den Vergleich: klein, ohne Akzente und Satzzeichen ("Frankfurt (Main) Hbf" -> "frankfurt main hbf").

    Umlaute werden ausgeschrieben, damit "Muenchen" und "München" gleich sind;
    "Hauptbahnhof" wird zu "hbf".
    """
    text = text.casefold().translate(_UMLAUTS)
    text = "".join(c for c in unicodedata.normalize("NFKD", text) if not unicodedata.combining(c))
    return " ".join("hbf" if w == "hauptbahnhof" else w for w in re.findall(r"[a-z0-9]+", text))


def unique_names(stations: list[Station]) -> list[Station]:
    """Ein Eintrag pro Name. Große Bahnhöfe haben mehrere Nummern (z. B. S-Bahn "tief");
    die kleinste ist der Hauptteil. OpenBoards bezieht die übrigen ohnehin mit ein."""
    best: dict[str, Station] = {}
    for station in stations:
        known = best.get(station.name)
        if known is None or int(station.eva) < int(known.eva):
            best[station.name] = station
    return list(best.values())


def search(stations: list[Station], query: str, limit: int = 8) -> list[Station]:
    """Alle Wörter der Eingabe müssen vorkommen; genaue Treffer und Wortanfänge zuerst."""
    words = plain_name(query).split()
    if not words:
        return []
    scored = []
    for station in stations:
        name = plain_name(station.name)
        if not all(word in name for word in words):
            continue
        parts = name.split()
        score = (
            0 if name == " ".join(words) else 1,
            0 if name.startswith(words[0]) else 1,
            0 if all(any(p.startswith(w) for p in parts) for w in words) else 1,
            0 if "hbf" in parts else 1,  # Hauptbahnhöfe sind meist gemeint
            len(name),
        )
        scored.append((score, station.name, station))
    scored.sort(key=lambda item: item[:2])
    return [station for _, _, station in scored[:limit]]


class StationList:
    """Lädt die Liste bei Bedarf im Hintergrund; sucht danach ohne Netz."""

    def __init__(
        self,
        credentials: Callable[[], tuple[str, str]],
        fetch: Fetch = request_bytes,
        path: Path = DEFAULT_PATH,
        clock: Callable[[], float] = time.time,
        background: bool = True,
        max_age: float = MAX_AGE_SECONDS,
    ) -> None:
        self._max_age = max_age
        self._credentials = credentials
        self._fetch = fetch
        self._path = path
        self._clock = clock
        self._background = background
        self._stations: list[Station] | None = None
        self._loading = False
        self._error: str | None = None
        self._last_attempt = float("-inf")
        self._lock = threading.Lock()

    def _read_file(self) -> tuple[list[Station], float] | None:
        try:
            data = json.loads(self._path.read_text(encoding="utf-8"))
            stations = [Station(str(s["eva"]), str(s["name"])) for s in data["stations"]]
            return unique_names(stations), float(data["saved"])
        except (OSError, ValueError, KeyError, TypeError):
            return None

    def _download(self) -> None:
        try:
            client_id, api_key = self._credentials()
            headers = {"DB-Client-Id": client_id, "DB-Api-Key": api_key, "Accept": "application/xml"}
            stations: list[Station] = []
            url: str | None = f"{URL}?page=1&limit=100"
            for _ in range(MAX_PAGES):
                if url is None:
                    break
                data, response_headers = self._fetch(url, headers)
                stations.extend(parse_page(data))
                path = next_page(response_headers)
                url = f"{URL.removesuffix('/netex')}{path}" if path else None
            if not stations:
                raise TrainError("Bahnhofsliste ist leer")
            unique = unique_names(stations)
            self._path.parent.mkdir(parents=True, exist_ok=True)
            payload = {"saved": self._clock(), "stations": [{"eva": s.eva, "name": s.name} for s in unique]}
            self._path.write_text(json.dumps(payload, ensure_ascii=False), encoding="utf-8")
            with self._lock:
                self._stations, self._error = unique, None
        except HTTPError as error:
            error.close()
            message = "Die DB lehnt den Zugang ab (Abo von OpenStation prüfen)" if error.code in (401, 403) else f"HTTP {error.code}"
            with self._lock:
                self._error = f"Bahnhofsliste nicht geladen: {message}"
        except (OSError, ValueError, TrainError) as error:
            with self._lock:
                self._error = f"Bahnhofsliste nicht geladen: {error}"
        finally:
            with self._lock:
                self._loading = False

    def _start_download(self) -> None:
        with self._lock:
            if self._loading or self._clock() - self._last_attempt < RETRY_SECONDS:
                return
            self._loading = True
            self._last_attempt = self._clock()
        if self._background:
            threading.Thread(target=self._download, name="umweg-stations", daemon=True).start()
        else:
            self._download()

    def stations(self) -> list[Station]:
        """Die ganze Liste; wirft `TrainError`, solange sie (das erste Mal) geladen wird."""
        if self._stations is None:
            stored = self._read_file()
            if stored is not None:
                self._stations = stored[0]
                if self._clock() - stored[1] > self._max_age:
                    self._start_download()  # alte Liste weiter nutzen, im Hintergrund erneuern
        if self._stations is None:
            self._start_download()
            with self._lock:
                if self._stations is None:
                    raise TrainError(self._error or "Bahnhofsliste wird einmalig geladen (etwa zwei Minuten)")
        return self._stations

    def search(self, query: str) -> list[Station]:
        return search(self.stations(), query)


if __name__ == "__main__":
    # Mitgelieferte Liste erneuern: uv run python -m umweg.station_list (braucht DB_CLIENT_ID, DB_API_KEY)
    from umweg.config import db_credentials

    fresh = StationList(db_credentials, path=BUNDLED, background=False, max_age=float("-inf"))
    fresh._download()
    print(fresh._error or f"{len(fresh._stations or [])} Bahnhöfe gespeichert")

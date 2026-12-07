"""Adapter für DB OpenBoards (ADR 0010).

OpenBoards liefert Tafeln als JSON, abgefragt per POST:
  POST /departures  Abfahrten an einem Bahnhof in einem Zeitfenster (höchstens 8 Stunden)
  POST /arrivals    Ankünfte, gleich aufgebaut
Bahnhöfe stehen darin nur als EVA-Nummer; die Namen liefert die Liste `stopPlaces`.
Derselbe Zug hat an jedem Bahnhof dieselbe `journeyId`. So finden wir ihn am Ziel wieder
und kennen seine Ankunftszeit.

Die Bahnhofssuche läuft lokal über die Bahnhofsliste von OpenStation (`umweg.station_list`).
"""

import time
from collections.abc import Callable
from datetime import datetime, timedelta
from urllib.error import HTTPError

from umweg.net import request_json
from umweg.station_list import StationList
from umweg.trains import Connection, Station, TrainError, upcoming

BOARDS_URL = "https://apis.deutschebahn.com/db-api-marketplace/apis/open-boards/v1"

# Zeitfenster relativ zu jetzt. Etwas Vorlauf, weil verspätete Züge planmäßig früher fahren.
ORIGIN_WINDOW = (timedelta(minutes=-30), timedelta(hours=3))
DESTINATION_WINDOW = (timedelta(minutes=-30), timedelta(hours=7))

Request = Callable[[str, dict[str, str], dict | None], dict]


def parse_time(value: str | None) -> datetime | None:
    """"2030-03-05T07:42:00+01:00" -> 07:42 in Ortszeit, ohne Zeitzone (wie im Rest der App)."""
    if not value:
        return None
    try:
        moment = datetime.fromisoformat(value)
    except ValueError:
        return None
    return moment.astimezone().replace(tzinfo=None) if moment.tzinfo else moment


def _name(names: list[dict] | None) -> str:
    """Deutscher Name aus `localizedNames`, sonst der erste."""
    names = names or []
    german = next((n for n in names if n.get("language") == "deu"), None)
    chosen = german or (names[0] if names else {})
    return str(chosen.get("name") or "")


def station_names(data: dict) -> dict[str, str]:
    """EVA-Nummer -> Name aus der Liste `stopPlaces` einer Tafel."""
    return {
        str(place.get("evaNumber")): _name(place.get("localizedNames"))
        for place in data.get("stopPlaces") or []
        if place.get("evaNumber")
    }


def _reasons(data: dict) -> dict[int, str]:
    """messageID -> Text der Verspätungsgründe (risCauseCodes)."""
    result = {}
    for message in (data.get("messages") or {}).get("risCauseCodes") or []:
        descriptions = message.get("descriptions") or []
        german = next((d for d in descriptions if d.get("language") == "deu"), None)
        text = (german or (descriptions[0] if descriptions else {})).get("text")
        if text and message.get("messageID") is not None:
            result[int(message["messageID"])] = str(text)
    return result


def _cancelled(entry: dict) -> bool:
    info = entry.get("journeyInfo") or {}
    return any(
        bool(source.get(key))
        for source in (entry, info)
        for key in ("cancelled", "canceled", "journeyCancelled")
    )


def _line(transport: dict) -> tuple[str, str]:
    category = str(transport.get("category") or "")
    line = (transport.get("line") or {}).get("name")
    if line:
        return str(line), category
    return f"{category} {transport.get('journeyNumber') or ''}".strip(), category


def _actual(entry: dict) -> datetime | None:
    """Prognose oder Echtzeit; bei reinem Fahrplan `None`."""
    if entry.get("timeType") in (None, "SCHEDULE"):
        return None
    return parse_time(entry.get("time"))


def build_connections(
    departures: dict,
    destination: Station | None = None,
    arrivals: dict | None = None,
) -> list[Connection]:
    """Verknüpft Abfahrten am Start mit Ankünften am Ziel (ohne Netzwerk, gut testbar)."""
    names = station_names(departures)
    if arrivals:
        names.update(station_names(arrivals))
    reasons = _reasons(departures)

    # Ziel: der Bahnhof selbst und alle Haltestellen, die OpenBoards dazu zählt (z. B. "tief").
    target_evas: set[str] = set()
    arrival_by_journey: dict[str, dict] = {}
    if destination is not None:
        target_evas = {destination.eva, *map(str, ((arrivals or {}).get("meta") or {}).get("consideredStopPlaces") or [])}
        for entry in (arrivals or {}).get("arrivals") or []:
            if entry.get("journeyId"):
                arrival_by_journey[entry["journeyId"]] = entry

    result = []
    for entry in departures.get("departures") or []:
        planned = parse_time(entry.get("timeSchedule"))
        if planned is None:
            continue
        transport = entry.get("transport") or {}
        info = entry.get("journeyInfo") or {}
        via = [str(stop.get("evaNumber")) for stop in transport.get("via") or [] if stop.get("evaNumber")]

        arrival_entry = arrival_by_journey.get(entry.get("journeyId", ""))
        stops = via
        if destination is not None:
            in_via = next((i for i, eva in enumerate(via) if eva in target_evas), None)
            ends_there = str((info.get("destination") or {}).get("evaNumber")) in target_evas
            if arrival_entry is None and in_via is None and not ends_there:
                continue  # fährt nicht zum Ziel
            stops = via[:in_via] if in_via is not None else via
            if arrival_entry is not None:
                arrival_planned = parse_time(arrival_entry.get("timeSchedule"))
                if arrival_planned is not None and arrival_planned <= planned:
                    continue  # derselbe Zug in der Gegenrichtung

        line, category = _line(transport)
        end_eva = str((info.get("destination") or {}).get("evaNumber") or "")
        if not end_eva:
            direction_places = (transport.get("direction") or {}).get("stopPlaces") or []
            end_eva = str(direction_places[0].get("evaNumber")) if direction_places else ""
        reason = next((reasons[m] for m in entry.get("messages") or [] if m in reasons), "")
        result.append(
            Connection(
                id=str(entry.get("departureId") or entry.get("journeyId") or ""),
                line=line,
                category=category,
                direction=names.get(end_eva, ""),
                departure=planned,
                departure_actual=_actual(entry),
                platform=str((entry.get("platform") or {}).get("name") or ""),
                planned_platform=str((entry.get("platformSchedule") or {}).get("name") or ""),
                arrival=parse_time(arrival_entry.get("timeSchedule")) if arrival_entry else None,
                arrival_actual=_actual(arrival_entry) if arrival_entry else None,
                arrival_platform=str(((arrival_entry or {}).get("platform") or {}).get("name") or ""),
                cancelled=_cancelled(entry),
                stops=tuple(names[eva] for eva in stops if names.get(eva)),
                reason=reason,
            )
        )
    return result


class DbOpenBoards:
    """Fragt die DB ab. Antworten werden eine Minute zwischengespeichert, um das Kontingent zu schonen."""

    CACHE_SECONDS = 60

    def __init__(
        self,
        credentials: Callable[[], tuple[str, str]],
        request: Request = request_json,
        clock: Callable[[], float] = time.monotonic,
        station_list: StationList | None = None,
    ) -> None:
        # `credentials` liefert (Client-ID, API-Key); erst beim ersten Abruf gelesen.
        self._credentials = credentials
        self._station_list = station_list or StationList(credentials)
        self._request = request
        self._clock = clock
        self._cache: dict[str, tuple[float, dict]] = {}

    def _call(self, url: str, body: dict | None, product: str) -> dict:
        key = f"{url}|{body}"
        hit = self._cache.get(key)
        if hit and self._clock() - hit[0] < self.CACHE_SECONDS:
            return hit[1]
        try:
            client_id, api_key = self._credentials()
        except (OSError, ValueError) as error:
            raise TrainError(f"Zugangsdaten nicht lesbar: {error}") from None
        headers = {"DB-Client-Id": client_id, "DB-Api-Key": api_key}
        try:
            data = self._request(url, headers, body)
        except HTTPError as error:
            error.close()
            if error.code == 404:
                data = {}
            elif error.code in (401, 403):
                raise TrainError(f"Die DB lehnt den Zugang ab (Abo von {product} prüfen)") from None
            elif error.code == 429:
                raise TrainError("Zu viele Anfragen an die DB, bitte kurz warten") from None
            else:
                raise TrainError(f"Abruf fehlgeschlagen: HTTP {error.code}") from None
        except (OSError, ValueError) as error:
            raise TrainError(f"Abruf fehlgeschlagen: {error}") from None
        if not isinstance(data, dict):
            raise TrainError("unerwartete Antwort der DB")
        # Leere Tafeln (auch 404) nicht merken: Das ist bei großen Bahnhöfen meist ein Aussetzer der DB,
        # und das Nachladen jede Minute soll es gleich neu versuchen.
        if data.get("departures") or data.get("arrivals"):
            self._cache[key] = (self._clock(), data)
        return data

    def stations(self, query: str) -> list[Station]:
        return self._station_list.search(query)

    def _board(self, kind: str, eva: str, now: datetime, window: tuple[timedelta, timedelta]) -> dict:
        # Auf fünf Minuten gerundet, damit der Zwischenspeicher greift.
        base = now.astimezone().replace(second=0, microsecond=0)
        base -= timedelta(minutes=base.minute % 5)
        body = {
            "stopPlaceOrStation": {"evaNumbers": [eva]},
            "timeWindow": {
                "timeStart": (base + window[0]).isoformat(),
                "timeEnd": (base + window[1]).isoformat(),
            },
            "maxViaStops": 30,
            "maxEntriesPerTransportType": 50,
            "languages": ["deu"],
        }
        return self._call(f"{BOARDS_URL}/{kind}", body, "OpenBoards")

    def connections(
        self, origin: Station, destination: Station | None, now: datetime
    ) -> list[Connection]:
        departures = self._board("departures", origin.eva, now, ORIGIN_WINDOW)
        if not departures.get("departures"):
            departures = self._board("departures", origin.eva, now, ORIGIN_WINDOW)  # ein zweiter Versuch
        arrivals = None
        if destination is not None:
            arrivals = self._board("arrivals", destination.eva, now, DESTINATION_WINDOW)
        return upcoming(build_connections(departures, destination, arrivals), now)

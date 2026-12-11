"""Adapter für Transitous: Orte suchen und Verbindungen von Tür zu Tür (ADR 0012, 0013).

Transitous betreibt einen öffentlichen MOTIS-2-Server. Wir nutzen zwei Abfragen:
  GET /api/v1/geocode?text=…                Orte: Haltestellen, Bahnhöfe, Adressen
  GET /api/v5/plan?fromPlace=…&toPlace=…    Verbindungen ab einer Uhrzeit

Sparsam (ADR 0012/0013):
  - Jeder Suchtext wird einen Tag gespeichert; die Oberfläche fragt erst nach einer Tipppause.
  - Zu Fuß und Rad dauern zu jeder Uhrzeit gleich lang. Eine Anfrage liefert beide
    (directModes=WALK,BIKE); wir schieben den Weg dann nur auf "ab jetzt".
  - Straßenbahn und "Alle": eine Anfrage liefert mehrere Verbindungen; sie gelten einige Minuten.
Nach einem Fehler wird kurz nicht neu gefragt, und ein Tageslimit verhindert, dass ein Fehler
im Code Transitous mit Anfragen überschwemmt.
"""

import re
import time
from collections.abc import Callable
from dataclasses import dataclass
from datetime import date, datetime, timedelta, tzinfo
from urllib.error import HTTPError
from urllib.parse import urlencode

from umweg.config import Location
from umweg.journey import MODES, TRAIN, Halt, Journey, JourneyError, Leg, Place, latest_arriving
from umweg.net import TtlCache, request_json
from umweg.transit import Point

SERVER = "https://api.transitous.org"  # Stufe 2: hier die Adresse des eigenen MOTIS-Servers
# Transitous verlangt Name, Version und einen Kontakt: die Adresse des öffentlichen Repositorys.
USER_AGENT = "umweg/0.1 (+https://github.com/maxgttl/umweg)"

Request = Callable[[str, dict[str, str], dict | None], dict]

# Wie MOTIS die Verkehrsmittel nennt -> wie die App sie nennt. Eine Verbindung mit einem anderen
# Verkehrsmittel (Fähre, Flugzeug, Rufbus …) lassen wir weg.
_RAIL = ("RAIL", "HIGHSPEED_RAIL", "LONG_DISTANCE", "NIGHT_RAIL", "REGIONAL_FAST_RAIL", "REGIONAL_RAIL",
         "SUBURBAN", "SUBWAY", "METRO")
_MODES = {"WALK": "walk", "BIKE": "bike", "TRAM": "tram", "BUS": "bus", "COACH": "bus"} | {m: "train" for m in _RAIL}
_KINDS = {"STOP": "stop", "ADDRESS": "address", "PLACE": "place"}
# Welche Verkehrsmittel ein Reiter anfragt
_TRANSIT = {"tram": "TRAM,BUS", "all": "TRAM,BUS,COACH,RAIL", "train": "RAIL"}


def decode_polyline(text: str, precision: int = 6) -> tuple[Point, ...]:
    """Googles Polyline-Format -> Punkte (Breite, Länge).

    Jeder Punkt ist die Differenz zum vorigen, als Ganzzahl (Grad * 10^precision), in
    5-Bit-Stücken als Buchstaben kodiert. Beispiel mit precision 5: "_p~iF~ps|U" -> (38.5, -120.2).
    """
    factor = 10**precision
    values: list[int] = []
    number = shift = 0
    for char in text:
        chunk = ord(char) - 63
        number |= (chunk & 0x1F) << shift
        shift += 5
        if chunk < 0x20:  # letztes Stück dieser Zahl
            values.append(~(number >> 1) if number & 1 else number >> 1)
            number = shift = 0
    points: list[Point] = []
    latitude = longitude = 0
    for index in range(0, len(values) - 1, 2):
        latitude += values[index]
        longitude += values[index + 1]
        points.append((round(latitude / factor, 6), round(longitude / factor, 6)))
    return tuple(points)


@dataclass(frozen=True)
class _Batch:
    """Verbindungen aus einer Anfrage."""

    depart: datetime  # ab dieser Zeit wurde gefragt
    journeys: tuple[Journey, ...]


class TransitousJourneys:
    """`JourneyPort` mit Transitous."""

    SEARCH_SECONDS = 24 * 3600  # Orte ziehen nicht um
    CACHE_SECONDS = 5 * 60  # Fahrplan und Verspätungen ändern sich
    DIRECT_SECONDS = 6 * 3600  # Fuß und Rad: die Dauer ändert sich praktisch nie
    PAUSE_AFTER_ERROR = 60
    DAILY_LIMIT = 600  # ADR 0012: grob unter 700 Anfragen am Tag
    MAX_TRIP = timedelta(hours=5)  # längere "Verbindungen" sind Umwege über viele Busse
    ITINERARIES = 6
    SEARCH_RESULTS = 8

    def __init__(
        self,
        request: Request = request_json,
        clock: Callable[[], float] = time.monotonic,
        zone: tzinfo | None = None,  # None = Zeitzone des Rechners
        today: Callable[[], date] = date.today,
        server: str = SERVER,
    ) -> None:
        self._request = request
        self._clock = clock
        self._zone = zone
        self._today = today
        self._server = server.rstrip("/")
        self._found: TtlCache[tuple, list[Place]] = TtlCache(self.SEARCH_SECONDS, clock)
        self._direct: TtlCache[tuple, dict[str, tuple[Leg, ...]]] = TtlCache(self.DIRECT_SECONDS, clock)
        self._transit: TtlCache[tuple, _Batch] = TtlCache(self.CACHE_SECONDS, clock)
        self._arriving: TtlCache[tuple, list[Journey]] = TtlCache(self.CACHE_SECONDS, clock)
        self._failed: tuple[float, str] | None = None
        self._counted: tuple[date, int] = (date.min, 0)

    # --- Schnittstelle -------------------------------------------------------------------

    def search(self, text: str, near: Location) -> list[Place]:
        key = (" ".join(text.casefold().split()), round(near.latitude, 1), round(near.longitude, 1))
        hit = self._found.get(key)
        if hit is not None:
            return hit
        data = self._get("/api/v1/geocode", {
            "text": text.strip(), "language": "de", "numResults": self.SEARCH_RESULTS,
            "place": f"{near.latitude},{near.longitude}",
        })
        unique: dict[tuple, Place] = {}
        for match in data if isinstance(data, list) else []:
            if place := self._place(match):
                # Dieselbe Adresse kommt oft mehrfach (ein paar Meter auseinander): nur die erste.
                unique.setdefault((place.name, place.area, place.kind, round(place.latitude, 3),
                                   round(place.longitude, 3)), place)
        places = list(unique.values())
        self._found.put(key, places)
        return places

    def journeys(self, origin: Place, destination: Place, mode: str, depart: datetime,
                 arrive: bool = False) -> list[Journey]:
        if mode not in (*MODES, "all", TRAIN):
            raise JourneyError(f"Unbekannte Art: {mode}")
        depart = depart.replace(second=0, microsecond=0)
        if mode in ("walk", "bike"):
            return [self._direct_journey(origin, destination, mode, depart, arrive)]
        if arrive:
            return self._arriving_journeys(origin, destination, mode, depart)
        return self._transit_journeys(origin, destination, mode, depart)

    # --- Zu Fuß und Rad ------------------------------------------------------------------

    def _direct_journey(self, origin: Place, destination: Place, mode: str, depart: datetime,
                        arrive: bool = False) -> Journey:
        key = (self._where(origin), origin.name, self._where(destination), destination.name)
        found = self._direct.get(key)
        if found is None:
            data = self._plan(origin, destination, depart, {
                "directModes": "WALK,BIKE", "maxDirectTime": 4 * 3600, "transitModes": ""})
            found: dict[str, tuple[Leg, ...]] = {}
            for itinerary in data.get("direct") or []:
                legs = self._legs(itinerary, origin, destination)
                kind = legs[0].mode if len(legs) == 1 else ""
                if kind in ("walk", "bike") and kind not in found:
                    found[kind] = legs
            self._direct.put(key, found)
        if mode not in found:
            word = "zu Fuß" if mode == "walk" else "mit dem Rad"
            raise JourneyError(f"Transitous kennt keinen Weg {word} nach {destination.name}")
        (leg,) = found[mode]
        # Derselbe Weg, nur zeitlich so verschoben, dass er zur gewünschten Zeit beginnt (bzw. ankommt)
        length = leg.end - leg.start
        start = depart - length if arrive else depart
        moved = Leg(mode=mode, start=start, end=start + length, origin=leg.origin,
                    destination=leg.destination, path=leg.path)
        return Journey(mode=mode, legs=(moved,))

    # --- Straßenbahn und Alle ------------------------------------------------------------

    def _transit_journeys(self, origin: Place, destination: Place, mode: str, depart: datetime) -> list[Journey]:
        key = (self._where(origin), origin.name, self._where(destination), destination.name, mode)
        batch = self._transit.get(key)
        if not (batch and batch.depart <= depart and self._enough(batch, depart)):
            data = self._plan(origin, destination, depart, {
                "transitModes": _TRANSIT[mode], "numItineraries": self.ITINERARIES,
                "directModes": "WALK", "maxDirectTime": 0})
            journeys = self._itineraries(data, origin, destination, mode)
            batch = _Batch(depart=depart, journeys=tuple(journeys))
            self._transit.put(key, batch)
        found = self._after(batch, depart)
        if not found:
            word = {"tram": "keine Straßenbahn und keinen Bus", TRAIN: "keinen Zug"}.get(mode, "keine Verbindung")
            raise JourneyError(f"Transitous findet {word} nach {destination.name}")
        return found

    def _arriving_journeys(self, origin: Place, destination: Place, mode: str, by: datetime) -> list[Journey]:
        """Ankunft bis `by`: eigene Anfrage an Transitous ("arriveBy"), kurz zwischengespeichert."""
        key = (self._where(origin), origin.name, self._where(destination), destination.name, mode, by)
        found = self._arriving.get(key)
        if found is None:
            data = self._plan(origin, destination, by, {
                "transitModes": _TRANSIT[mode], "numItineraries": self.ITINERARIES,
                "directModes": "WALK", "maxDirectTime": 0, "arriveBy": "true"})
            found = latest_arriving(self._itineraries(data, origin, destination, mode), by)
            self._arriving.put(key, found)
        if not found:
            raise JourneyError(f"Transitous findet nichts, das bis {by:%H:%M} in {destination.name} ankommt")
        return found

    def _itineraries(self, data: dict, origin: Place, destination: Place, mode: str) -> list[Journey]:
        journeys = []
        for itinerary in data.get("itineraries") or []:
            legs = self._legs(itinerary, origin, destination)
            if legs and any(leg.line for leg in legs):
                journey = Journey(mode=mode, legs=legs)
                if journey.arrive - journey.leave <= self.MAX_TRIP:
                    journeys.append(journey)
        return journeys

    @classmethod
    def _enough(cls, batch: _Batch, depart: datetime) -> bool:
        """Taugt ein frischer Vorrat noch? Ja, wenn danach noch drei Verbindungen kommen. Hatte Transitous
        von vornherein weniger (abends, auf dem Land), gibt es nicht mehr: Dann taugt er, solange noch eine
        übrig ist oder er ganz leer war. Sonst fragte jedes Nachladen (jede Minute) neu."""
        left = len(cls._after(batch, depart))
        few = len(batch.journeys) < 3
        return left >= 3 or (few and (left > 0 or not batch.journeys))

    @staticmethod
    def _after(batch: _Batch, depart: datetime) -> list[Journey]:
        return sorted((j for j in batch.journeys if j.leave >= depart), key=lambda j: (j.leave, j.arrive))

    # --- Abfragen ------------------------------------------------------------------------

    @staticmethod
    def _where(place: Place) -> str:
        """Haltestellen über ihre ID (MOTIS kennt dann die Gleise), sonst über die Lage."""
        if place.kind in ("stop", "station") and place.id:
            return place.id
        return f"{place.latitude},{place.longitude}"

    def _plan(self, origin: Place, destination: Place, depart: datetime, extra: dict) -> dict:
        params = {
            "fromPlace": self._where(origin),
            "toPlace": self._where(destination),
            "time": self._aware(depart).isoformat(),
            "language": "de",
        } | extra
        data = self._get("/api/v5/plan", params)
        if not isinstance(data, dict):
            raise JourneyError("Unerwartete Antwort von Transitous")
        return data

    def _get(self, path: str, params: dict) -> dict | list:
        now = self._clock()
        if self._failed and now - self._failed[0] < self.PAUSE_AFTER_ERROR:
            raise JourneyError(self._failed[1])
        day, count = self._counted
        if day != self._today():
            day, count = self._today(), 0
        if count >= self.DAILY_LIMIT:
            raise JourneyError("Tageslimit für Anfragen an Transitous erreicht, morgen wieder")
        self._counted = (day, count + 1)
        try:
            return self._request(f"{self._server}{path}?{urlencode(params)}", {"User-Agent": USER_AGENT}, None)
        except HTTPError as error:
            error.close()
            if error.code != 429 and error.code < 500:
                # Die Anfrage selbst passte nicht (z. B. Start und Ziel am selben Punkt): keine Pause,
                # sonst scheitert danach eine Minute lang auch jede Suche.
                raise JourneyError(f"Transitous antwortet mit Fehler {error.code}") from None
            message = ("Zu viele Anfragen an Transitous, bitte später noch einmal" if error.code == 429
                       else f"Transitous antwortet mit Fehler {error.code}")
        except (OSError, ValueError) as error:
            message = f"Transitous nicht erreichbar: {error}"
        self._failed = (now, message)
        raise JourneyError(message)

    # --- Antworten lesen -----------------------------------------------------------------

    @staticmethod
    def _place(match) -> Place | None:
        if not isinstance(match, dict):
            return None
        kind = _KINDS.get(str(match.get("type")))
        latitude, longitude = match.get("lat"), match.get("lon")
        if not kind or not isinstance(latitude, (int, float)) or not isinstance(longitude, (int, float)):
            return None
        # Adressen kommen ohne ID: dann steht die Lage für den Ort. Haltestellen brauchen ihre ID.
        identifier = str(match.get("id") or "")
        if not identifier:
            if kind == "stop":
                return None
            identifier = f"at:{latitude},{longitude}"
        if kind == "stop" and any(mode in _RAIL for mode in match.get("modes") or []):
            kind = "station"
        name = str(match.get("name") or "")
        if kind == "address":
            street = " ".join(str(part) for part in (match.get("street"), match.get("houseNumber")) if part)
            name = street or name
        areas = [a for a in match.get("areas") or [] if isinstance(a, dict) and a.get("name")]
        area = next((str(a["name"]) for a in areas if a.get("default")), "")
        return Place(id=identifier, name=name, kind=kind, latitude=float(latitude),
                     longitude=float(longitude), area=area if area != name else "")

    def _aware(self, moment: datetime) -> datetime:
        return moment.replace(tzinfo=self._zone) if self._zone else moment.astimezone()

    def _local(self, value) -> datetime:
        """"2030-03-05T06:41:00Z" -> 07:41 in Ortszeit, ohne Zeitzone (wie im Rest der App)."""
        try:
            moment = datetime.fromisoformat(str(value).replace("Z", "+00:00"))
        except ValueError:
            raise JourneyError(f"Unerwartete Zeitangabe von Transitous: {value}") from None
        if moment.tzinfo is None:
            return moment
        return moment.astimezone(self._zone).replace(tzinfo=None)

    def _legs(self, itinerary: dict, origin: Place, destination: Place) -> tuple[Leg, ...]:
        legs = []
        raw = itinerary.get("legs") or []
        for index, leg in enumerate(raw):
            mode = _MODES.get(str(leg.get("mode")))
            if mode is None:
                return ()  # ein Verkehrsmittel, das die App nicht zeigt
            start_place, end_place = leg.get("from") or {}, leg.get("to") or {}
            path = self._path(leg, start_place, end_place)
            if not path:
                return ()  # ohne Punkte kann die Karte den Weg nicht zeigen
            start, end = self._local(leg.get("startTime")), self._local(leg.get("endTime"))
            if mode == "walk" and end <= start and len(raw) > 1:
                continue  # Umstieg am selben Halt: 0 Minuten, nichts zu zeigen
            ride = mode in ("tram", "bus", "train")
            # Mit Echtzeit kennt Transitous auch den Fahrplan: daraus die Verspätung
            live = ride and leg.get("realTime") is True
            planned_start = self._local(leg["scheduledStartTime"]) if live and leg.get("scheduledStartTime") else None
            planned_end = self._local(leg["scheduledEndTime"]) if live and leg.get("scheduledEndTime") else None
            # Gleis beim Einstieg; mit Echtzeit kann es vom Fahrplan abweichen ("scheduledTrack")
            track = str(start_place.get("track") or "") if ride else ""
            planned_track = str(start_place.get("scheduledTrack") or "") if track else ""
            legs.append(Leg(
                mode=mode,
                start=start,
                end=end,
                origin=origin.name if index == 0 else str(start_place.get("name") or ""),
                destination=destination.name if index == len(raw) - 1 else str(end_place.get("name") or ""),
                path=path,
                line=self._line(leg) if ride else "",
                halts=self._halts([start_place, *(leg.get("intermediateStops") or []), end_place], start, end) if ride else (),
                direction=str(leg.get("headsign") or "") if ride else "",
                planned_start=planned_start,
                planned_end=planned_end,
                track=track,
                planned_track=planned_track if planned_track != track else "",
            ))
        return tuple(legs)

    @staticmethod
    def _line(leg: dict) -> str:
        """"RB13 (22125)" -> "RB13": Die Zugnummer in Klammern braucht niemand zum Einsteigen."""
        name = str(leg.get("routeShortName") or leg.get("displayName") or "")
        return re.sub(r"\s*\(\d+\)$", "", name)

    def _halts(self, places: list, start: datetime, end: datetime) -> tuple[Halt, ...]:
        """Einstieg, Halte dazwischen und Ausstieg, jeweils mit Uhrzeit (Echtzeit, falls bekannt)."""
        halts = []
        for index, p in enumerate(places):
            if not (isinstance(p, dict) and isinstance(p.get("lat"), (int, float)) and isinstance(p.get("lon"), (int, float))):
                continue
            last = index == len(places) - 1
            value = (p.get("arrival") or p.get("departure")) if last else (p.get("departure") or p.get("arrival"))
            try:
                moment = self._local(value) if value else None
            except JourneyError:
                moment = None
            if moment is None and index in (0, len(places) - 1):
                moment = end if last else start
            halts.append(Halt(name=str(p.get("name") or ""), position=(float(p["lat"]), float(p["lon"])), time=moment))
        return tuple(halts)

    @staticmethod
    def _path(leg: dict, origin: dict, destination: dict) -> tuple[Point, ...]:
        geometry = leg.get("legGeometry") or {}
        if geometry.get("points"):
            points = decode_polyline(str(geometry["points"]), int(geometry.get("precision") or 6))
            if len(points) >= 2:
                return points
        ends = [(float(p["lat"]), float(p["lon"])) for p in (origin, destination) if "lat" in p and "lon" in p]
        return tuple(ends) if len(ends) == 2 else ()

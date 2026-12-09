"""Von Ort zu Ort: Straßenbahn, zu Fuß, Rad oder alles zusammen.

Der Rest der App kennt nur `JourneyPort`, `Place`, `Journey`, `Leg`, `Halt` und `JourneyError`.
Woher Orte und Verbindungen kommen, steckt im Adapter (`umweg.transitous` für echte Daten,
`umweg.demo` für den Demo-Modus). Welche Arten zu zwei Orten passen und welche Verbindung
die App vorschlägt, steht hier im Kern und ist ohne Netz testbar.
"""

import math
import re
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Protocol

from umweg.config import Location
from umweg.trains import late_minutes
from umweg.transit import Point

# Reiter für eine Art; "all" verbindet alles (Fuß, Straßenbahn, Bus, Zug) zu einer Verbindung.
MODES = ("tram", "walk", "bike")
# Bis zu dieser Luftlinie (km) ist eine Art sinnvoll.
REACH_KM = {"tram": 25, "walk": 4, "bike": 15}
# Näher als das (km) gelten zwei Orte als derselbe.
SAME_PLACE_KM = 0.15
# Nur Züge; für die Halte eines Zuges aus der DB-Tafel, nicht als eigener Reiter
TRAIN = "train"
# So weit darf die Abfahrt bei zwei Quellen auseinanderliegen und doch derselbe Zug sein
SAME_TRAIN = timedelta(minutes=2)


class JourneyError(Exception):
    """Orte oder Verbindungen konnten nicht ermittelt werden."""


@dataclass(frozen=True)
class Place:
    """Ein Ort für Von und Nach."""

    id: str  # beim Adapter, z. B. die Haltestellen-ID von Transitous
    name: str
    kind: str  # "station" (hält ein Zug), "stop" (Straßenbahn, Bus), "address", "place" (z. B. ein Museum), "home"
    latitude: float
    longitude: float
    area: str = ""  # Ort oder Stadtteil, zum Unterscheiden gleicher Namen

    @property
    def location(self) -> Location:
        return Location(self.name, self.latitude, self.longitude)


@dataclass(frozen=True)
class Halt:
    """Eine Haltestelle unterwegs, für die Karte und die Liste der Halte."""

    name: str
    position: Point
    time: datetime | None = None  # Abfahrt dort (am Ausstieg: Ankunft); None = unbekannt


@dataclass(frozen=True)
class Leg:
    """Ein Abschnitt: zu Fuß, mit dem Rad oder mit einer Linie."""

    mode: str  # "walk", "bike", "tram", "bus", "train"
    start: datetime
    end: datetime
    origin: str
    destination: str
    path: tuple[Point, ...]  # Verlauf für die Karte
    line: str = ""  # bei Bus und Bahn, z. B. "1" oder "RE 4"
    halts: tuple[Halt, ...] = ()  # bei Bus und Bahn: Einstieg, Halte dazwischen, Ausstieg
    direction: str = ""  # bei Bus und Bahn: Richtung
    # Bei Bus und Bahn mit Echtzeit: die Zeiten laut Fahrplan; ohne Echtzeit None
    planned_start: datetime | None = None
    planned_end: datetime | None = None
    # Gleis (oder Steig) beim Einstieg, falls bekannt; `planned_track` nur, wenn es davon abweicht
    track: str = ""
    planned_track: str = ""

    @property
    def minutes(self) -> int:
        return round((self.end - self.start).total_seconds() / 60)

    @property
    def delay(self) -> int | None:
        """Verspätung bei der Abfahrt in Minuten (nie negativ); None ohne Echtzeit."""
        return late_minutes(self.start, self.planned_start)

    @property
    def arrival_delay(self) -> int | None:
        return late_minutes(self.end, self.planned_end)


@dataclass(frozen=True)
class Journey:
    """Eine Verbindung von Tür zu Tür. `mode` ist der Reiter, aus dem sie stammt."""

    mode: str
    legs: tuple[Leg, ...]

    @property
    def leave(self) -> datetime:
        return self.legs[0].start

    @property
    def arrive(self) -> datetime:
        return self.legs[-1].end

    @property
    def transfers(self) -> int:
        return max(len(self.rides) - 1, 0)

    @property
    def rides(self) -> list[Leg]:
        return [leg for leg in self.legs if leg.line]

    @property
    def delay(self) -> int | None:
        """Verspätung der ersten Fahrt (davon hängt ab, wann man los muss); None ohne Echtzeit."""
        return self.rides[0].delay if self.rides else None

    @property
    def arrival_delay(self) -> int | None:
        return self.rides[-1].arrival_delay if self.rides else None


class JourneyPort(Protocol):
    def search(self, text: str, near: Location) -> list[Place]:
        """Orte, die zu `text` passen, die in der Nähe von `near` zuerst."""
        ...

    def journeys(self, origin: Place, destination: Place, mode: str, depart: datetime,
                 arrive: bool = False) -> list[Journey]:
        """Die nächsten Verbindungen ab `depart`; `mode` aus `MODES`, "all" oder `TRAIN`.

        Mit `arrive` ist `depart` die gewünschte Ankunft: die letzten Verbindungen, die bis dahin ankommen.
        """
        ...


def distance_km(a: Location | Place, b: Location | Place) -> float:
    """Luftlinie nach der Haversine-Formel."""
    lat1, lon1, lat2, lon2 = map(math.radians, (a.latitude, a.longitude, b.latitude, b.longitude))
    h = math.sin((lat2 - lat1) / 2) ** 2 + math.cos(lat1) * math.cos(lat2) * math.sin((lon2 - lon1) / 2) ** 2
    return 2 * 6371 * math.asin(math.sqrt(h))


def same_place(a: Place, b: Place) -> bool:
    """Derselbe Ort, auch mit anderer ID: Die Suche kennt den Bahnhof "Musterstadt Hbf" und das Gebäude
    "Musterstadt Hauptbahnhof" daneben. Dazwischen gibt es nichts zu planen."""
    return a.id == b.id or distance_km(a, b) < SAME_PLACE_KM


def fitting_modes(origin: Place, destination: Place) -> tuple[str, ...]:
    """Welche Reiter zu den beiden Orten passen, nur nach Luftlinie und ohne Anfrage."""
    km = distance_km(origin, destination)
    return tuple(mode for mode in MODES if km <= REACH_KM[mode])


def best(journeys: list[Journey], now: datetime, arrive: bool = False) -> Journey | None:
    """Vorschlag: früheste Ankunft; bei Gleichstand spätestes Losgehen (weniger Warten).

    Mit gewünschter Ankunft (`arrive`) umgekehrt: spätestes Losgehen, bei Gleichstand früher da.
    """
    now = now.replace(second=0, microsecond=0)  # wer um 20:30:40 schaut, schafft "los um 20:30" noch
    reachable = [journey for journey in journeys if journey.leave >= now]
    if arrive:
        return max(reachable, key=lambda j: (j.leave, -j.arrive.timestamp()), default=None)
    return min(reachable, key=lambda j: (j.arrive, -j.leave.timestamp()), default=None)


def latest_arriving(journeys: list[Journey], by: datetime, count: int = 4) -> list[Journey]:
    """Die letzten `count` Verbindungen, die bis `by` ankommen, früheste zuerst."""
    fitting = sorted((j for j in journeys if j.arrive <= by), key=lambda j: (j.leave, j.arrive))
    return fitting[-count:]


def _category(line: str) -> str:
    """"RE 4" -> "re", "ICE579" -> "ice": die Zuggattung ohne Nummer."""
    return re.match(r"\s*([A-Za-z]*)", line).group(1).casefold()


def same_train(journeys: list[Journey], line: str, departure: datetime, actual: datetime | None) -> Leg | None:
    """Der Zug-Abschnitt, der zu einem Zug der DB-Tafel passt.

    Zwei Quellen schreiben Linien verschieden ("ICE 579" bei der DB, "ICE" bei Transitous) und
    kennen nicht immer dieselbe Verspätung. Derselbe Zug ist es, wenn die Gattung stimmt und die
    Abfahrt höchstens `SAME_TRAIN` neben der geplanten oder der erwarteten Abfahrt liegt.
    """
    times = [departure] + ([actual] if actual else [])
    candidates = [
        leg for journey in journeys for leg in journey.legs
        if leg.mode == "train" and (not leg.line or _category(leg.line) == _category(line))
        and min(abs(leg.start - moment) for moment in times) <= SAME_TRAIN
    ]
    same_line = "".join(line.split()).casefold()  # "RE 4" und "RE4" sind dieselbe Linie
    return min(candidates, default=None, key=lambda leg: (
        "".join(leg.line.split()).casefold() != same_line,  # bei zwei Zügen zur selben Zeit: gleiche Linie zuerst
        min(abs(leg.start - moment) for moment in times),
    ))

"""Nahverkehr auf der Karte: Datenmodell und Schnittstelle.

Der Rest der App kennt nur `TransitPort`, `Stop`, `Line`, `Network` und `TransitError`.
Woher Haltestellen und Linien kommen, steckt im Adapter (bisher nur `umweg.demo`; eine echte
Quelle für Bus und Straßenbahn folgt mit Mission 10). Die Karte selbst (Kacheln) lädt die
Oberfläche direkt, sie ist keine Datenquelle des Kerns.
"""

from dataclasses import dataclass
from typing import Protocol

from umweg.config import Location

# Breite, Länge in Grad, wie in `Location`
Point = tuple[float, float]


class TransitError(Exception):
    """Haltestellen und Linien konnten nicht ermittelt werden."""


@dataclass(frozen=True)
class Stop:
    id: str
    name: str
    position: Point


@dataclass(frozen=True)
class Line:
    """Eine Linie mit ihrem Verlauf und ihren Haltestellen in Fahrtrichtung."""

    id: str
    name: str  # "2", "S 8"
    kind: str  # "tram", "bus", "train"
    path: tuple[Point, ...]  # Verlauf als Linienzug
    stops: tuple[str, ...]  # Haltestellen-IDs

    @property
    def terminus(self) -> tuple[str, str]:
        """IDs von erster und letzter Haltestelle."""
        return self.stops[0], self.stops[-1]


@dataclass(frozen=True)
class Network:
    stops: tuple[Stop, ...]
    lines: tuple[Line, ...]

    def stop(self, stop_id: str) -> Stop | None:
        return next((stop for stop in self.stops if stop.id == stop_id), None)


class TransitPort(Protocol):
    def network(self, center: Location) -> Network:
        """Haltestellen und Linien rund um `center`."""
        ...

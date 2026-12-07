"""Zugverbindungen: Datenmodell und Schnittstelle.

Der Rest der App kennt nur `TrainPort`, `Station`, `Connection` und `TrainError`.
Woher die Daten kommen (DB OpenBoards, Demo), steckt in den Adaptern
(`route.db_openboards`, `route.demo`). So lässt sich die Quelle austauschen (ADR 0010).
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol


class TrainError(Exception):
    """Es konnten keine Zugdaten ermittelt werden."""


@dataclass(frozen=True)
class Station:
    eva: str  # Bahnhofsnummer der DB, z. B. "8000105"
    name: str


@dataclass(frozen=True)
class Connection:
    """Ein Zug ab dem Startbahnhof, mit Ankunft am Ziel, falls eines gewählt ist."""

    id: str
    line: str  # "ICE 579", "RE 4", "S 8"
    category: str  # "ICE", "RE", "S", ...
    direction: str  # Endbahnhof des Zuges
    departure: datetime  # laut Fahrplan
    departure_actual: datetime | None  # Prognose; None = keine Echtzeitdaten
    platform: str  # aktuelles Gleis
    planned_platform: str
    arrival: datetime | None = None  # laut Fahrplan am Ziel
    arrival_actual: datetime | None = None
    arrival_platform: str = ""
    cancelled: bool = False
    stops: tuple[str, ...] = ()  # Halte zwischen Start und Ziel (bzw. Endbahnhof)
    reason: str = ""  # Grund für Verspätung oder Ausfall, falls bekannt

    @property
    def expected_departure(self) -> datetime:
        return self.departure_actual or self.departure

    @property
    def delay_minutes(self) -> int:
        """Verspätung bei der Abfahrt in ganzen Minuten (nie negativ)."""
        if self.departure_actual is None:
            return 0
        return max(0, round((self.departure_actual - self.departure).total_seconds() / 60))

    @property
    def arrival_delay_minutes(self) -> int:
        if self.arrival is None or self.arrival_actual is None:
            return 0
        return max(0, round((self.arrival_actual - self.arrival).total_seconds() / 60))

    @property
    def platform_changed(self) -> bool:
        return bool(self.planned_platform) and self.platform != self.planned_platform


class TrainPort(Protocol):
    def stations(self, query: str) -> list[Station]:
        """Bahnhöfe, deren Name zur Eingabe passt."""
        ...

    def connections(
        self, origin: Station, destination: Station | None, now: datetime
    ) -> list[Connection]:
        """Die nächsten Züge ab `origin`; mit `destination` nur direkte Züge dorthin."""
        ...


MAX_CONNECTIONS = 12


def upcoming(connections: list[Connection], now: datetime) -> list[Connection]:
    """Noch nicht abgefahrene Züge, nach erwarteter Abfahrt sortiert.

    Ausgefallene Züge bleiben bis zu ihrer planmäßigen Abfahrt sichtbar.
    """
    waiting = [c for c in connections if c.expected_departure >= now.replace(second=0, microsecond=0)]
    waiting.sort(key=lambda c: (c.expected_departure, c.line))
    return waiting[:MAX_CONNECTIONS]


def resolve(port: TrainPort, name: str) -> Station:
    """Der erste Bahnhof, der zum Namen aus der Konfiguration passt."""
    matches = port.stations(name)
    if not matches:
        raise TrainError(f"Bahnhof „{name}“ nicht gefunden")
    exact = next((s for s in matches if s.name.casefold() == name.casefold()), None)
    return exact or matches[0]

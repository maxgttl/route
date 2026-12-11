"""Zugverbindungen: Datenmodell und Schnittstelle.

Der Rest der App kennt nur `TrainPort`, `Station`, `Connection` und `TrainError`.
Woher die Daten kommen (DB OpenBoards, Demo), steckt in den Adaptern
(`umweg.db_openboards`, `umweg.demo`). So lässt sich die Quelle austauschen (ADR 0010).
"""

from dataclasses import dataclass
from datetime import datetime
from typing import Protocol


def late_minutes(actual: datetime | None, planned: datetime | None) -> int | None:
    """Verspätung in ganzen Minuten, nie negativ; None, wenn eine der Zeiten fehlt (keine Echtzeit)."""
    if actual is None or planned is None:
        return None
    return max(0, round((actual - planned).total_seconds() / 60))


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
    def expected_arrival(self) -> datetime | None:
        return self.arrival_actual or self.arrival

    @property
    def delay_minutes(self) -> int:
        """Verspätung bei der Abfahrt in ganzen Minuten (nie negativ)."""
        return late_minutes(self.departure_actual, self.departure) or 0

    @property
    def arrival_delay_minutes(self) -> int:
        return late_minutes(self.arrival_actual, self.arrival) or 0

    @property
    def platform_changed(self) -> bool:
        return bool(self.planned_platform) and self.platform != self.planned_platform


class TrainPort(Protocol):
    def stations(self, query: str) -> list[Station]:
        """Bahnhöfe, deren Name zur Eingabe passt."""
        ...

    def connections(
        self, origin: Station, destination: Station | None, now: datetime, until: datetime | None = None
    ) -> list[Connection]:
        """Die nächsten Züge ab `origin`; mit `destination` nur direkte Züge dorthin.

        Mit `until` (nur zusammen mit `destination`): die letzten Züge, die bis dahin ankommen.
        """
        ...


MAX_CONNECTIONS = 12


def upcoming(connections: list[Connection], now: datetime, until: datetime | None = None) -> list[Connection]:
    """Noch nicht abgefahrene Züge, nach erwarteter Abfahrt sortiert.

    Ausgefallene Züge bleiben bis zu ihrer planmäßigen Abfahrt sichtbar. Mit `until` nur Züge, die bis
    dahin ankommen, und davon die letzten: Die kurz vor der gewünschten Ankunft sind die passendsten.
    Erst filtern, dann kürzen, sonst fehlen auf dichten Strecken genau diese.
    """
    waiting = [c for c in connections if c.expected_departure >= now.replace(second=0, microsecond=0)]
    if until is not None:
        waiting = [c for c in waiting if c.expected_arrival and c.expected_arrival <= until]
    waiting.sort(key=lambda c: (c.expected_departure, c.line))
    return waiting[-MAX_CONNECTIONS:] if until is not None else waiting[:MAX_CONNECTIONS]


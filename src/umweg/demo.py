"""Erfundene Daten für den Demo-Modus und die Tests."""

import math
from dataclasses import replace
from datetime import datetime, timedelta

from umweg.config import Location
from umweg.journey import MODES, TRAIN, Halt, Journey, JourneyError, Leg, distance_km, latest_arriving
from umweg.journey import Place as JourneyPlace
from umweg.trains import Connection, Station, TrainError, upcoming
from umweg.transit import Line, Network, Point, Stop

# Der Name ist erfunden; die Koordinaten liegen in einer Stadtmitte (Kassel, mitten in Deutschland), damit die
# Demo-Karte Straßen zeigt. Echte Orte kommen nie ins Repository.
HOME = Location("Musterstadt", 51.3127, 9.4797)

# Erfundene Bahnhöfe; die Nummern gibt es bei der DB nicht.
DEMO_STATIONS = [
    Station("1000001", "Musterstadt Hbf"),
    Station("1000002", "Beispielburg"),
    Station("1000003", "Testhausen Mitte"),
    Station("1000004", "Neustadt (Demo)"),
    Station("1000005", "Altdorf Süd"),
    Station("1000006", "Flughafen Muster"),
]

_SLOTS = [
    (4, "S 8", "S", "Flughafen Muster", 24, 0, "1", "1", False),
    (12, "RE 4", "RE", "Neustadt (Demo)", 17, 7, "3", "5", False),
    (21, "ICE 579", "ICE", "Altdorf Süd", 11, 2, "7", "7", False),
    (34, "S 8", "S", "Flughafen Muster", 24, 0, "1", "1", False),
    (42, "RB 15", "RB", "Testhausen Mitte", 21, 0, "4", "4", True),
    (51, "RE 4", "RE", "Neustadt (Demo)", 17, 14, "3", "3", False),
]
_REASONS = {
    "RE 4": "Verspätung eines vorausfahrenden Zuges",
    "RB 15": "Reparatur am Zug",
}
_VIA = ("Musterstadt Ost", "Beispielburg", "Wiesental", "Testhausen Mitte")


class DemoTrains:
    """Erfundene Abfahrten im festen Takt, mit Verspätung, Gleiswechsel und Ausfall."""

    def stations(self, query: str) -> list[Station]:
        text = query.strip().casefold()
        found = [s for s in DEMO_STATIONS if text in s.name.casefold()]
        return found or [Station("1000099", f"{query.strip().title()} Hbf (Demo)")]

    def connections(self, origin: Station, destination: Station | None, now: datetime,
                    until: datetime | None = None) -> list[Connection]:
        if destination is not None and destination.eva == origin.eva:
            raise TrainError("Start und Ziel sind derselbe Bahnhof")
        base = now.replace(minute=0, second=0, microsecond=0)
        found = []
        for hour in range(-1, 3):
            for minute, line, category, end, minutes, delay, planned_platform, platform, cancelled in _SLOTS:
                departure = base + timedelta(hours=hour, minutes=minute)
                arrival = departure + timedelta(minutes=minutes) if destination else None
                found.append(
                    Connection(
                        id=f"demo-{departure:%H%M}-{line}",
                        line=line,
                        category=category,
                        direction=end,
                        departure=departure,
                        departure_actual=None if cancelled else departure + timedelta(minutes=delay),
                        platform=platform,
                        planned_platform=planned_platform,
                        arrival=arrival,
                        arrival_actual=arrival + timedelta(minutes=delay) if arrival and not cancelled else None,
                        arrival_platform="2" if arrival else "",
                        cancelled=cancelled,
                        stops=_VIA[: 1 if destination else len(_VIA)],
                        reason=_REASONS.get(line, "") if delay >= 5 or cancelled else "",
                    )
                )
        return upcoming(found, now, until)


# Erfundene Straßenbahn: Haltestellen als Versatz zur Ortsmitte in Metern (Osten, Norden)
_DEMO_STOPS = {
    "hbf": ("Hauptbahnhof", (-1800, -400)),
    "brunnenweg": ("Brunnenweg", (-1100, -250)),
    "markt": ("Markt", (0, 0)),
    "theater": ("Theater", (600, 150)),
    "linden": ("Lindenallee", (1300, 450)),
    "ostpark": ("Ostpark", (2000, 500)),
    "weiher": ("Am Weiher", (-200, -1900)),
    "schule": ("Schulzentrum", (-150, -1000)),
    "uni": ("Universität", (300, 900)),
    "nordbad": ("Nordbad", (250, 1800)),
}
# Linie, Haltestellen und Knicke dazwischen (Versatz in Metern), damit sie nicht schnurgerade fährt
_DEMO_LINES = [
    ("1", ("hbf", "brunnenweg", "markt", "theater", "linden", "ostpark"), {2: (-500, -180), 4: (950, 380)}),
    ("4", ("weiher", "schule", "markt", "uni", "nordbad"), {1: (-60, -1450), 3: (180, 420)}),
]


def _shifted(center: Location, east: float, north: float) -> Point:
    """Ein Punkt `east`/`north` Meter neben `center` (genau genug für ein paar Kilometer)."""
    metres_per_degree = 111_320
    latitude = center.latitude + north / metres_per_degree
    longitude = center.longitude + east / (metres_per_degree * math.cos(math.radians(center.latitude)))
    return round(latitude, 6), round(longitude, 6)


class DemoTransit:
    """Zwei erfundene Straßenbahnlinien, die sich am Markt kreuzen, rund um jeden Ort."""

    def network(self, center: Location) -> Network:
        stops = tuple(
            Stop(id=f"demo:{key}", name=name, position=_shifted(center, *offset))
            for key, (name, offset) in _DEMO_STOPS.items()
        )
        lines = []
        for name, keys, bends in _DEMO_LINES:
            path: list[Point] = []
            for index, key in enumerate(keys):
                if index in bends:
                    path.append(_shifted(center, *bends[index]))
                path.append(_shifted(center, *_DEMO_STOPS[key][1]))
            lines.append(
                Line(id=f"demo:{name}", name=name, kind="tram", path=tuple(path),
                     stops=tuple(f"demo:{key}" for key in keys))
            )
        return Network(stops=stops, lines=tuple(lines))


# Erfundener Standort im Demo-Modus: im Osten der Demo-Stadt, nahe der Lindenallee
DEMO_DOORSTEP = Location("Mein Standort", *_shifted(HOME, 1400, 780))
# Erfundene Bahnhöfe außerhalb (Name, Meter östlich, Meter nördlich der Ortsmitte)
_DEMO_FAR = {"Beispielburg": (3000, 28000), "Testhausen Mitte": (9500, -1500), "Flughafen Muster": (-4000, -19000)}
# Erfundene Adressen (Name, Meter östlich, Meter nördlich)
_DEMO_ADDRESSES = {"Lindenallee 12": (1250, 560), "Am Markt 3": (60, -40), "Schulweg 7": (-300, -1150)}


class DemoJourneys:
    """Erfundene Verbindungen in der Demo-Stadt, passend zu den Linien auf der Karte.

    Straßenbahn: Linie 1 und 4 fahren alle 10 Minuten, 2 Minuten von Halt zu Halt, Umstieg am Markt.
    Zug: S 8 ab Musterstadt Hbf um …:04 und …:34 zu den Bahnhöfen außerhalb (70 km/h).
    Zu Fuß 4,8 km/h und mit dem Rad 15 km/h, jeweils mit 25 % Umweg.
    """

    CITY_KM = 6  # weiter weg von der Ortsmitte fährt keine Straßenbahn
    TRAIN_AT = (4, 34)

    def __init__(self, transit: "DemoTransit | None" = None) -> None:
        network = (transit or DemoTransit()).network(HOME)
        self.network = network
        self.hbf = self._stop_place(network.stop("demo:hbf"))
        far = [JourneyPlace(f"demo:far:{n}", n, "station", *_shifted(HOME, *o)) for n, o in _DEMO_FAR.items()]
        addresses = [JourneyPlace(f"demo:adr:{n}", n, "address", *_shifted(HOME, *o), area="Musterstadt")
                     for n, o in _DEMO_ADDRESSES.items()]
        self.places = [self._stop_place(stop) for stop in network.stops] + far + addresses

    @staticmethod
    def _stop_place(stop: Stop) -> JourneyPlace:
        if stop.id == "demo:hbf":
            return JourneyPlace(stop.id, "Musterstadt Hbf", "station", *stop.position, area="Musterstadt")
        return JourneyPlace(stop.id, stop.name, "stop", *stop.position, area="Musterstadt")

    def search(self, text: str, near: Location) -> list[JourneyPlace]:
        words = text.casefold().split()
        found = [p for p in self.places if all(word in p.name.casefold() for word in words)]
        return sorted(found, key=lambda p: distance_km(p, near))

    def journeys(self, origin: JourneyPlace, destination: JourneyPlace, mode: str, depart: datetime,
                 arrive: bool = False) -> list[Journey]:
        if mode not in (*MODES, "all", TRAIN):
            raise JourneyError(f"Unbekannte Art: {mode}")
        depart = depart.replace(second=0, microsecond=0)
        if mode in ("walk", "bike"):
            leg = self._direct(origin, destination, mode, depart)
            if arrive:  # derselbe Weg, so verschoben, dass er zur gewünschten Zeit ankommt
                leg = replace(leg, start=leg.start - (leg.end - depart), end=depart)
            return [Journey(mode, (leg,))]
        if arrive and mode != TRAIN:
            return self._arriving(origin, destination, mode, depart)
        if mode == TRAIN:
            return self._board_trains(origin, destination, depart)
        if mode == "tram" and not (self._in_city(origin) and self._in_city(destination)):
            raise JourneyError(f"Keine Straßenbahn nach {destination.name}")
        found: dict[datetime, Journey] = {}
        start = depart
        for _ in range(20):  # die nächsten vier verschiedenen Verbindungen
            legs = self._city(origin, destination, start) if mode == "tram" else self._chain(origin, destination, start)
            rides = [leg for leg in legs if leg.line]
            if not rides:
                raise JourneyError(f"Keine Straßenbahn nach {destination.name}, das ist zu Fuß näher")
            main = max(rides, key=lambda leg: leg.end - leg.start)  # die längste Fahrt unterscheidet sie
            found.setdefault(main.start, Journey(mode, tuple(legs)))
            if len(found) == 4:
                break
            start = rides[0].start + timedelta(minutes=1)
        return sorted(found.values(), key=lambda j: j.leave)

    def _arriving(self, origin: JourneyPlace, destination: JourneyPlace, mode: str, by: datetime) -> list[Journey]:
        """Ankunft bis `by`: von früher an alle Verbindungen sammeln, dann die letzten passenden."""
        longest = max(j.arrive - j.leave for j in self.journeys(origin, destination, mode, by))
        start, seen = by - longest - timedelta(hours=1), {}
        while start <= by:
            batch = self.journeys(origin, destination, mode, start)
            for journey in batch:
                seen.setdefault((journey.leave, journey.arrive), journey)
            start = max(j.leave for j in batch) + timedelta(minutes=1)
        found = latest_arriving(list(seen.values()), by)
        if not found:
            raise JourneyError(f"Nichts kommt bis {by:%H:%M} in {destination.name} an")
        return found

    # --- Bausteine -----------------------------------------------------------------------

    def _in_city(self, place: Place) -> bool:
        return distance_km(place, HOME) <= self.CITY_KM

    @staticmethod
    def _minutes(a: JourneyPlace, b: JourneyPlace, speed: float) -> int:
        return max(1, round(distance_km(a, b) * 1.25 / speed * 60))

    def _direct(self, a: JourneyPlace, b: JourneyPlace, mode: str, start: datetime) -> Leg:
        minutes = self._minutes(a, b, 4.8 if mode == "walk" else 15)
        bend = ((a.latitude + b.latitude) / 2 + 0.002, (a.longitude + b.longitude) / 2)
        return Leg(mode, start, start + timedelta(minutes=minutes), a.name, b.name,
                   ((a.latitude, a.longitude), bend, (b.latitude, b.longitude)))

    def _nearest(self, place: Place) -> JourneyPlace:
        stops = [p for p in self.places if p.kind in ("stop", "station") and self._in_city(p)]
        return min(stops, key=lambda stop: distance_km(stop, place))

    def _city(self, a: JourneyPlace, b: JourneyPlace, start: datetime) -> list[Leg]:
        """Fuß, Straßenbahn (zur Not mit Umstieg am Markt), Fuß."""
        first, last = self._nearest(a), self._nearest(b)
        if first.id == last.id or distance_km(a, b) < 0.6:
            return [self._direct(a, b, "walk", start)]
        to_stop = self._minutes(a, first, 4.8) if first.id != a.id else 0
        rides = []
        line = self._line_with(first.id, last.id)
        board = start + timedelta(minutes=to_stop)
        if line:
            rides.append(self._ride(line, first.id, last.id, board))
        else:
            rides.append(self._ride(self._line_with(first.id, "demo:markt"), first.id, "demo:markt", board))
            rides.append(self._ride(self._line_with("demo:markt", last.id), "demo:markt", last.id,
                                    rides[0].end + timedelta(minutes=2)))
        legs: list[Leg] = []
        if to_stop:
            walk = self._direct(a, first, "walk", rides[0].start - timedelta(minutes=to_stop))
            legs.append(walk)
        legs += rides
        if last.id != b.id:
            legs.append(self._direct(last, b, "walk", rides[-1].end))
        return legs

    def _line_with(self, *stop_ids: str) -> Line | None:
        return next((line for line in self.network.lines if all(s in line.stops for s in stop_ids)), None)

    def _ride(self, line: Line, from_id: str, to_id: str, ready: datetime) -> Leg:
        i, j = line.stops.index(from_id), line.stops.index(to_id)
        ids = line.stops[i : j + 1] if i < j else tuple(reversed(line.stops[j : i + 1]))
        stops = [self.network.stop(stop_id) for stop_id in ids]
        positions = list(line.path)
        a, b = positions.index(stops[0].position), positions.index(stops[-1].position)
        path = positions[a : b + 1] if a < b else list(reversed(positions[b : a + 1]))
        planned = ready + timedelta(minutes=(2 - ready.minute) % 10)  # alle 10 Minuten, …:02, …:12 …
        # Erfundene Echtzeit: die Bahn um …:12 ist 4 Minuten zu spät, die um …:42 hat keine Echtzeit.
        live = planned.minute != 42
        board = planned + timedelta(minutes=4 if planned.minute == 12 else 0)
        minutes = timedelta(minutes=2 * (len(stops) - 1))
        names = [self._stop_place(stop).name for stop in stops]
        terminus = self._stop_place(self.network.stop(line.stops[-1] if i < j else line.stops[0])).name
        return Leg("tram", board, board + minutes, names[0], names[-1],
                   tuple(path), line=line.name, direction=terminus,
                   halts=tuple(Halt(name, stop.position, board + timedelta(minutes=2 * index))
                               for index, (name, stop) in enumerate(zip(names, stops))),
                   planned_start=planned if live else None, planned_end=planned + minutes if live else None)

    def _train(self, a: JourneyPlace, b: JourneyPlace, ready: datetime) -> Leg:
        board = ready.replace(minute=0)
        while board < ready or board.minute not in self.TRAIN_AT:
            board += timedelta(minutes=1)
        minutes = max(5, round(distance_km(a, b) / 70 * 60) + 3)
        # Ohne Gleis, wie Transitous an kleinen Bahnhöfen: Das trägt die API von der Demo-Tafel nach.
        return self._train_leg(a, b, board, minutes, "S 8", b.name)

    @staticmethod
    def _train_leg(a: JourneyPlace, b: JourneyPlace, board: datetime, minutes: int, line: str, direction: str,
                   track: str = "", planned_track: str = "") -> Leg:
        middle = ((a.latitude + b.latitude) / 2, (a.longitude + b.longitude) / 2 + 0.01)
        return Leg("train", board, board + timedelta(minutes=minutes), a.name, b.name,
                   ((a.latitude, a.longitude), middle, (b.latitude, b.longitude)), line=line, direction=direction,
                   track=track, planned_track=planned_track,
                   halts=(Halt(a.name, (a.latitude, a.longitude), board),
                          Halt(_VIA[0], middle, board + timedelta(minutes=minutes // 2)),
                          Halt(b.name, (b.latitude, b.longitude), board + timedelta(minutes=minutes))))

    def _board_trains(self, a: JourneyPlace, b: JourneyPlace, depart: datetime) -> list[Journey]:
        """Die Züge der Demo-Tafel (gleicher Takt, gleiche Verspätung), mit Halten und Strecke."""
        if a.kind != "station" or b.kind != "station":
            raise JourneyError(f"Kein Zug von {a.name} nach {b.name}")
        base = depart.replace(minute=0)
        found = []
        for hour in range(3):
            for minute, line, _, end, minutes, delay, *_, cancelled in _SLOTS:
                start = base + timedelta(hours=hour, minutes=minute + delay)
                if not cancelled and start >= depart:
                    found.append(Journey(TRAIN, (self._train_leg(a, b, start, minutes, line, end),)))
        return sorted(found, key=lambda journey: journey.leave)

    def _chain(self, a: JourneyPlace, b: JourneyPlace, start: datetime) -> list[Leg]:
        """Alle: in der Stadt Straßenbahn, nach außerhalb über den Hauptbahnhof mit dem Zug."""
        far_a, far_b = not self._in_city(a), not self._in_city(b)
        if not far_a and not far_b:
            return self._city(a, b, start)
        if far_a and far_b:
            return [self._train(a, b, start)]
        if far_a:
            train = self._train(a, self.hbf, start)
            return [train] + (self._city(self.hbf, b, train.end) if b.id != self.hbf.id else [])
        to_hbf = self._city(a, self.hbf, start) if a.id != self.hbf.id else []
        train = self._train(self.hbf, b, to_hbf[-1].end + timedelta(minutes=3) if to_hbf else start)
        if to_hbf:  # so spät wie möglich los, damit man nicht lange am Gleis wartet
            arrive = train.start - timedelta(minutes=3)
            later = self._city(a, self.hbf, start + (arrive - to_hbf[-1].end))
            if later[-1].end <= arrive:
                to_hbf = later
        return to_hbf + [train]

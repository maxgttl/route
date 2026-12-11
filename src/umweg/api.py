"""Die API von umweg. Start lokal: uv run python -m umweg.api [--demo]

Endpunkte (alle nur lesend, bis auf die Anmeldung wird nichts verändert):
  POST /api/login          {"code": …} Zugangscode prüfen, setzt ein Cookie
  GET  /api/status         zeigt, ob erfundene Demo-Daten laufen
  POST /api/journey/places Orte für Von und Bis: {"q": …, "near": Ort?}
  POST /api/journeys       Verbindungen: {"origin": Ort, "destination": Ort, "mode"?, "shift"?,
                           "when"? (Ortszeit), "arrive"? (when ist die gewünschte Ankunft)};
                           ohne mode nur die passenden Reiter;
                           mode "train" mit line, at, actual: Halte eines Zuges der DB-Tafel
  GET  /api/trains         Zugtafel der DB (?from=&to= nur Bahnhofsnummern; ?shift= Stunden früher/später;
                           ?when= eigene Uhrzeit, ?arrive=true: nur Züge, die bis dahin ankommen)
  GET  /api/map            Liniennetz: Mitte, Haltestellen und Linien

Der Server merkt sich nichts über Nutzer: Der Browser schickt jeden Ort vollständig mit.
Suchtexte und Orte stehen im Anfragetext (POST), nicht in der Adresse, damit sie in keinem
Zugriffsprotokoll landen (ADR 0003).
"""

import hashlib
import hmac
import os
import sys
import time
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass, replace
from datetime import datetime, timedelta
from pathlib import Path
from typing import Literal

import uvicorn
from fastapi import FastAPI, HTTPException, Query, Request, Response
from fastapi.middleware.trustedhost import TrustedHostMiddleware
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field

from umweg.config import Location, db_credentials
from umweg.db_openboards import DbOpenBoards
from umweg.demo import DEMO_DOORSTEP, HOME, DemoJourneys, DemoTrains, DemoTransit
from umweg.journey import SAME_TRAIN, TRAIN, Journey, JourneyError, JourneyPort, Leg, best, fitting_modes, same_place, same_train
from umweg.journey import Place as JourneyPlace
from umweg.station_list import BUNDLED, StationList, plain_name
from umweg.trains import Connection, Station, TrainError, TrainPort
from umweg.transit import Line, Network, Point, TransitError, TransitPort
from umweg.transitous import TransitousJourneys

HOST = "127.0.0.1"
PORT = 8766
# So viele Stunden darf die Zugtafel zurück bzw. voraus blättern.
SHIFT_LIMIT = (6, 24)
# So weit voraus lässt sich eine eigene Uhrzeit wählen
AHEAD_DAYS = 60
# Zugtafel bei gewünschter Ankunft: beginnt so viel früher
ARRIVE_BOARD = timedelta(hours=2)
# Ergebnis von `npm run build`
FRONTEND = Path(__file__).resolve().parents[2] / "frontend" / "dist"
# Ohne "Zuhause" sucht die Ortssuche rund um die Mitte Deutschlands.
GERMANY = Location("Deutschland", 51.16, 10.45)
# Alte Namen von Cookie und Prüfwert bleiben: Sonst müssten alle den Code neu eingeben.
COOKIE = "route_session"
COOKIE_SECONDS = 365 * 24 * 3600
MIN_CODE_LENGTH = 8
# Im Bahnhofs-Zwischenspeicher: noch nie gefragt (None heißt dort "kein Bahnhof der DB")
_UNKNOWN = object()


class FreshFiles(StaticFiles):
    """Die Seite selbst fragt der Browser bei jedem Aufruf nach, ob es eine neue Version gibt
    (sonst zeigt er nach einem Neubau oft noch die alte an).

    Die Dateien unter `assets/` tragen eine Prüfsumme im Namen und ändern sich nie: Die darf der
    Browser ein Jahr behalten. Das spart beim Öffnen das Nachfragen für über 1 MB Kartencode.
    """

    async def get_response(self, path, scope):
        response = await super().get_response(path, scope)
        immutable = path.startswith("assets/") and response.status_code == 200
        response.headers["Cache-Control"] = "public, max-age=31536000, immutable" if immutable else "no-cache"
        return response


@dataclass(frozen=True)
class Sources:
    """Woher die Daten kommen. Im Demo-Modus und in Tests sind es andere Quellen."""

    center: Location = GERMANY  # Mitte der Karte und der Ortssuche
    trains: TrainPort | None = None
    transit: TransitPort | None = None  # Haltestellen und Linien für die Karte; None = noch keine Quelle
    journeys: JourneyPort | None = None  # Orte und Verbindungen; None = keine Quelle
    now: Callable[[], datetime] = datetime.now
    demo: bool = False
    # None: ohne Zugangscode (nur lokal). Leer: alles gesperrt. Sonst ein Code je Person.
    access_codes: tuple[str, ...] | None = None
    hosts: tuple[str, ...] | None = ("127.0.0.1", "localhost")  # None: jeder Hostname (hinter Vercel)


def real_sources(**options) -> Sources:
    stations = StationList(db_credentials, path=BUNDLED, max_age=float("inf")) if BUNDLED.is_file() else None
    return Sources(trains=DbOpenBoards(db_credentials, station_list=stations), journeys=TransitousJourneys(), **options)


def demo_sources(**options) -> Sources:
    return Sources(center=HOME, trains=DemoTrains(), transit=DemoTransit(), journeys=DemoJourneys(), demo=True,
                   **options)


def _naive(moment: datetime) -> datetime:
    """Zeiten ohne Zone sind Ortszeit wie überall in der App; mit Zone werden sie umgerechnet."""
    return moment.astimezone().replace(tzinfo=None) if moment.tzinfo else moment


def _minute(moment: datetime) -> datetime:
    return _naive(moment).replace(second=0, microsecond=0)


def _iso(moment: datetime | None) -> str | None:
    return moment.isoformat() if moment else None


def station_json(station: Station | None) -> dict | None:
    return None if station is None else {"eva": station.eva, "name": station.name}


def connection_json(connection: Connection) -> dict:
    return {
        "id": connection.id,
        "line": connection.line,
        "category": connection.category,
        "direction": connection.direction,
        "departure": connection.departure.isoformat(),
        "departure_actual": _iso(connection.departure_actual),
        "delay": connection.delay_minutes,
        "platform": connection.platform,
        "planned_platform": connection.planned_platform,
        "platform_changed": connection.platform_changed,
        "arrival": _iso(connection.arrival),
        "arrival_actual": _iso(connection.arrival_actual),
        "arrival_delay": connection.arrival_delay_minutes,
        "arrival_platform": connection.arrival_platform,
        "cancelled": connection.cancelled,
        "stops": list(connection.stops),
        "reason": connection.reason,
    }


def journey_place_json(place: JourneyPlace) -> dict:
    """Ein Ort für Von und Bis, so wie der Browser ihn speichert und wieder mitschickt."""
    return {"id": place.id, "name": place.name, "kind": place.kind, "area": place.area,
            "latitude": place.latitude, "longitude": place.longitude}


def journey_json(journey: Journey) -> dict:
    """Eine Verbindung; Punkte als [Länge, Breite] wie bei der Karte."""
    return {
        "mode": journey.mode,
        "leave": journey.leave.isoformat(),
        "arrive": journey.arrive.isoformat(),
        "transfers": journey.transfers,
        # Minuten; None, wenn es keine Echtzeit gibt
        "delay": journey.delay,
        "arrival_delay": journey.arrival_delay,
        "legs": [
            {"mode": leg.mode, "start": leg.start.isoformat(), "end": leg.end.isoformat(), "minutes": leg.minutes,
             "delay": leg.delay, "arrival_delay": leg.arrival_delay,
             "from": leg.origin, "to": leg.destination, "line": leg.line, "direction": leg.direction,
             "track": leg.track or None, "planned_track": leg.planned_track or None,
             "halts": [{"name": halt.name, "position": [halt.position[1], halt.position[0]], "time": _iso(halt.time)}
                       for halt in leg.halts],
             "path": [[point[1], point[0]] for point in leg.path]}
            for leg in journey.legs
        ],
    }


def network_json(network: Network) -> dict:
    """Haltestellen und Linien als GeoJSON-taugliche Werte: [Länge, Breite] wie bei MapLibre."""

    def lon_lat(point: Point) -> list[float]:
        return [point[1], point[0]]

    def names(line: Line) -> list[str]:
        return [stop.name for stop_id in line.terminus if (stop := network.stop(stop_id))]

    return {
        "stops": [
            {"id": stop.id, "name": stop.name, "position": lon_lat(stop.position),
             "lines": [line.name for line in network.lines if stop.id in line.stops]}
            for stop in network.stops
        ],
        "lines": [
            {"id": line.id, "name": line.name, "kind": line.kind, "path": [lon_lat(p) for p in line.path],
             "stops": list(line.stops), "from": names(line)[0], "to": names(line)[-1]}
            for line in network.lines
        ],
    }


class PlaceBody(BaseModel):
    id: str = Field(min_length=1, max_length=200)
    name: str = Field(min_length=1, max_length=200)
    kind: Literal["station", "stop", "address", "place", "home"]
    area: str = Field("", max_length=200)
    latitude: float = Field(ge=-90, le=90)
    longitude: float = Field(ge=-180, le=180)

    def place(self) -> JourneyPlace:
        return JourneyPlace(self.id, self.name, self.kind, self.latitude, self.longitude, self.area)


class SearchBody(BaseModel):
    q: str = Field(min_length=2, max_length=80)
    near: PlaceBody | None = None  # "Zuhause" aus dem Browser: Treffer in der Nähe zuerst


class JourneysBody(BaseModel):
    origin: PlaceBody
    destination: PlaceBody
    mode: Literal["all", "tram", "walk", "bike", "train"] | None = None
    shift: int = Field(0, ge=0, le=SHIFT_LIMIT[1])
    # Eigene Uhrzeit statt jetzt; mit `arrive` ist es die gewünschte Ankunft
    when: datetime | None = None
    arrive: bool = False
    # Ohne `mode`: mit `first` gleich die Verbindungen des ersten Reiters mitschicken (spart eine Runde)
    first: bool = False
    line: str = Field("", max_length=20)
    at: datetime | None = None
    actual: datetime | None = None


class LoginBody(BaseModel):
    code: str = Field(max_length=200)


def parse_codes(text: str | None) -> tuple[str, ...] | None:
    """Die Codes aus `ACCESS_CODES` ("anna:…,ben:…"). Die Namen helfen nur beim Verwalten.

    None, wenn nichts gesetzt ist. Stimmt ein Eintrag nicht (ohne Namen, zu kurz, doppelt), gilt
    keiner: Lieber fällt ein Tippfehler sofort auf, als dass unbemerkt etwas offen bleibt.
    """
    if text is None:
        return None
    entries = [entry.partition(":") for entry in text.split(",") if entry.strip()]
    names = [name.strip() for name, _, _ in entries]
    codes = [code.strip() for _, _, code in entries]
    valid = (all(names) and all(len(code) >= MIN_CODE_LENGTH for code in codes)
             and len(set(names)) == len(names) and len(set(codes)) == len(codes))
    return tuple(codes) if valid else ()


def session_token(code: str) -> str:
    """Was im Cookie steht: aus dem Code berechnet, verrät ihn aber nicht. Code gelöscht = abgemeldet."""
    return hmac.new(code.encode(), b"route-session", hashlib.sha256).hexdigest()


def create_app(sources: Sources | None = None) -> FastAPI:
    sources = sources or real_sources()
    # Ohne die automatischen Doku-Seiten: Sie laden Skripte aus dem Internet.
    app = FastAPI(title="umweg", docs_url=None, redoc_url=None, openapi_url=None)
    if sources.hosts:  # lokal nur Anfragen an den eigenen Rechner; schützt vor "DNS Rebinding"
        app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(sources.hosts))
    codes = sources.access_codes
    tokens = [session_token(code).encode() for code in codes or ()]

    def known(given: str, valid: list[bytes]) -> bool:
        # Immer mit allen vergleichen: Die Antwortzeit verrät nicht, welcher Eintrag passt.
        return any([hmac.compare_digest(given.encode(), value) for value in valid])

    @app.middleware("http")
    async def require_code(request: Request, call_next):
        path = request.url.path
        if codes is not None and path.startswith("/api/"):
            if not codes:
                return JSONResponse({"detail": "Der Zugangscode ist nicht eingerichtet"}, status_code=503)
            given = request.cookies.get(COOKIE, "")
            if path != "/api/login" and not known(given, tokens):
                return JSONResponse({"detail": "Zugangscode fehlt"}, status_code=401)
        return await call_next(request)

    @app.post("/api/login", status_code=204)
    def login(body: LoginBody, request: Request) -> Response:
        response = Response(status_code=204, headers={"Cache-Control": "no-store"})
        if codes is None:
            return response
        code = body.code.strip()
        if not known(code, [value.encode() for value in codes]):
            time.sleep(1)  # bremst das Durchprobieren
            raise HTTPException(status_code=403, detail="Der Code stimmt nicht")
        local = request.url.hostname in ("127.0.0.1", "localhost")
        response.set_cookie(COOKIE, session_token(code), max_age=COOKIE_SECONDS, httponly=True,
                            samesite="strict", secure=not local)
        return response

    @app.get("/api/status")
    def status(response: Response) -> dict:
        response.headers["Cache-Control"] = "no-store"
        if not sources.demo:
            return {"demo": False}
        # Erfundener Standort: In der Demo fragt die Oberfläche den echten nie ab.
        return {"demo": True, "location": {"latitude": DEMO_DOORSTEP.latitude, "longitude": DEMO_DOORSTEP.longitude}}

    # Bahnhöfe der DB zu Ortsnamen (für den Reiter "Zug"); None = kein Bahnhof der DB
    db_stations: dict[str, Station | None] = {}

    def db_station(place: JourneyPlace) -> Station | None:
        """Der Bahnhof der DB zu diesem Ort, für die Tafel unter "Zug"."""
        return db_station_named(place.name) if place.kind == "station" else None

    def db_station_named(name: str) -> Station | None:
        """Der Bahnhof der DB mit diesem Namen (Satzzeichen, Umlaute, Groß/klein und "Hauptbahnhof"/"Hbf" egal)."""
        if sources.trains is None:
            return None
        # Mehrere Threads nutzen das dict gleichzeitig: nur einmal lesen und das Ergebnis selbst behalten,
        # sonst kann ein `clear()` dazwischen den Eintrag wegnehmen.
        known = db_stations.get(name, _UNKNOWN)
        if known is not _UNKNOWN:
            return known
        try:
            matches = sources.trains.stations(name)
        except TrainError:
            return None  # beim nächsten Mal noch einmal versuchen
        wanted = plain_name(name)
        station = next((s for s in matches if plain_name(s.name) == wanted), None)
        if len(db_stations) > 2000:  # nicht endlos wachsen lassen
            db_stations.clear()
        db_stations[name] = station
        return station

    def db_track(leg: Leg) -> Leg:
        """Gleis eines Zuges von der Abfahrtstafel der DB, wenn Transitous keines kennt (oft an kleinen Bahnhöfen)."""
        station = db_station_named(leg.origin)
        if station is None:
            return leg
        planned = _minute(leg.planned_start or leg.start)
        try:
            board = sources.trains.connections(station, None, planned - timedelta(minutes=1))
        except TrainError:
            return leg
        same_time = [c for c in board if _minute(c.departure) == planned and c.platform]
        # Dieselbe Linie ("RB13" bei Transitous, "RB 13" bei der DB); sonst der einzige Zug zu dieser Minute
        line = "".join(leg.line.split()).casefold()
        hit = next((c for c in same_time if "".join(c.line.split()).casefold() == line), None)
        if hit is None and len(same_time) == 1:
            hit = same_time[0]
        if hit is None:
            return leg
        changed = hit.planned_platform and hit.planned_platform != hit.platform
        return replace(leg, track=hit.platform, planned_track=hit.planned_platform if changed else "")

    def with_tracks(journeys: list[Journey]) -> list[Journey]:
        """Fehlende Gleise bei Zügen von der DB nachtragen; die Tafeln werden gleichzeitig abgefragt."""
        if sources.trains is None:
            return journeys
        missing = list({id(leg): leg for j in journeys for leg in j.legs if leg.mode == TRAIN and not leg.track}.values())
        if not missing:
            return journeys
        # Höchstens drei gleichzeitig: OpenBoards erlaubt 10 Anfragen je Sekunde, und eine leere Tafel
        # wird einmal wiederholt. So bleibt eine Suche bei höchstens sechs Anfragen auf einmal.
        with ThreadPoolExecutor(max_workers=min(len(missing), 3)) as pool:
            filled = dict(zip(map(id, missing), pool.map(db_track, missing)))
        return [replace(j, legs=tuple(filled.get(id(leg), leg) for leg in j.legs)) for j in journeys]

    def chosen_time(when: datetime | None) -> datetime:
        """Die gewählte Zeit (in Ortszeit, ohne Zone), sonst jetzt; nie weiter als `AHEAD_DAYS` Tage voraus.

        Nach Kalendertagen wie das Datumsfeld der Oberfläche: Der letzte wählbare Tag gilt bis 23:59.
        """
        now = sources.now()
        if when is None:
            return now
        when = _naive(when)
        if not now - timedelta(days=1) <= when or when.date() > (now + timedelta(days=AHEAD_DAYS)).date():
            raise HTTPException(status_code=422, detail=f"Die Uhrzeit muss zwischen gestern und {AHEAD_DAYS} Tagen voraus liegen")
        return when

    @app.post("/api/journey/places")
    def journey_places(body: SearchBody, response: Response) -> dict:
        response.headers["Cache-Control"] = "no-store"
        if sources.journeys is None:
            return {"places": [], "error": "Keine Quelle für Orte eingerichtet"}
        try:
            found = sources.journeys.search(body.q, body.near.place().location if body.near else sources.center)
        except JourneyError as error:
            return {"places": [], "error": str(error)}
        return {"places": [journey_place_json(p) for p in found], "error": None}

    @app.post("/api/journeys")
    def journeys(body: JourneysBody, response: Response) -> dict:
        response.headers["Cache-Control"] = "no-store"
        if sources.journeys is None:
            raise HTTPException(status_code=503, detail="Keine Quelle für Verbindungen eingerichtet")
        result: dict = {"origin": None, "destination": None, "modes": [], "stations": None,
                        "journeys": [], "best": None, "missing": [], "error": None}
        origin, destination = body.origin.place(), body.destination.place()
        mode, shift = body.mode, body.shift
        if same_place(origin, destination):
            raise HTTPException(status_code=422, detail="Von und Bis sind derselbe Ort")
        result.update(origin=journey_place_json(origin), destination=journey_place_json(destination))

        # Reiter: "Alle" immer, "Zug" für zwei Bahnhöfe der DB, sonst nach Luftlinie
        fitting = fitting_modes(origin, destination)
        stations = (db_station(origin), db_station(destination))
        modes = ["all"] + (["train"] if all(stations) else []) + list(fitting)
        result.update(modes=modes)
        if all(stations):
            result["stations"] = {"from": station_json(stations[0]), "to": station_json(stations[1])}
        if mode is None:
            # Nur die Reiter; mit `first` auch schon der erste (außer der Zugtafel, die hat eine eigene Abfrage).
            if body.first and not all(stations):
                result["first"] = {"mode": "all", **connections(origin, destination, "all", fitting, body)}
            return result
        if mode not in modes:
            return {**result, "error": "Diese Art passt nicht zu dieser Strecke"}
        if mode == TRAIN:
            return {**result, **train_halts(origin, destination, body.line, body.at, body.actual)}
        return {**result, **connections(origin, destination, mode, fitting, body)}

    def connections(origin: JourneyPlace, destination: JourneyPlace, mode: str, fitting: tuple[str, ...],
                    body: JourneysBody) -> dict:
        """Verbindungen einer Art. "Alle": durchgehende und, wo es passt, zu Fuß und Rad zum Vergleich.

        Die Anfragen an die Quelle laufen gleichzeitig, sonst addieren sich die Wartezeiten.
        """
        depart = chosen_time(body.when) + timedelta(hours=body.shift)
        kinds = ["all", *(m for m in ("walk", "bike") if m in fitting)] if mode == "all" else [mode]

        def ask(kind: str) -> list[Journey] | JourneyError:
            try:
                return sources.journeys.journeys(origin, destination, kind, depart, body.arrive)
            except JourneyError as error:
                return error

        with ThreadPoolExecutor(max_workers=len(kinds)) as pool:
            answers = list(pool.map(ask, kinds))
        found = with_tracks([j for answer in answers if not isinstance(answer, JourneyError) for j in answer])
        missing = [{"mode": kind, "reason": str(answer)} for kind, answer in zip(kinds, answers)
                   if isinstance(answer, JourneyError)]
        if not found:
            return {"journeys": [], "best": None, "missing": [],
                    "error": missing[0]["reason"] if missing else "Keine Verbindung gefunden"}
        suggestion = best(found, sources.now(), body.arrive)
        return {"journeys": [journey_json(j) for j in found], "best": found.index(suggestion) if suggestion else None,
                "missing": missing if mode == "all" else [], "error": None}

    def train_halts(origin: JourneyPlace, destination: JourneyPlace, line: str,
                    at: datetime | None, actual: datetime | None) -> dict:
        """Ein Zug der DB-Tafel mit Halten, Zeiten und Strecke von Transitous (nur auf Antippen)."""
        if not line or at is None:
            raise HTTPException(status_code=422, detail="Für die Halte fehlen Linie und Abfahrt")
        at, actual = _naive(at), _naive(actual) if actual else None
        try:
            found = sources.journeys.journeys(origin, destination, TRAIN, min(at, actual or at) - SAME_TRAIN)
        except JourneyError as error:
            return {"error": str(error)}
        leg = same_train(found, line, at, actual)
        if leg is None:
            return {"error": f"Transitous kennt die Halte des {line} um {at:%H:%M} nicht"}
        return {"journeys": [journey_json(Journey(TRAIN, (leg,)))], "best": 0}

    @app.get("/api/trains")
    def trains(
        response: Response,
        origin_eva: str = Query(alias="from", pattern=r"^\d{1,10}$"),
        target_eva: str | None = Query(None, alias="to", pattern=r"^\d{1,10}$"),
        shift: int = Query(0, ge=-SHIFT_LIMIT[0], le=SHIFT_LIMIT[1]),
        when: datetime | None = Query(None),
        arrive: bool = Query(False),
    ) -> dict:
        # Die Tafel darf der Browser eine Minute wiederverwenden; "private": kein Zwischenspeicher für alle.
        response.headers["Cache-Control"] = "private, max-age=60"
        # "Früher" und "Später": die Tafel beginnt `shift` Stunden vor oder nach jetzt (bzw. der gewählten Zeit).
        # Bei gewünschter Ankunft blättert die Ankunft mit; die Tafel beginnt früher und zeigt nur Züge,
        # die bis dahin ankommen.
        moment = chosen_time(when) + timedelta(hours=shift)
        until = moment if arrive and when is not None and target_eva is not None else None
        start = moment - ARRIVE_BOARD if until else moment
        # Nur die Nummern: Namen stünden in der Adresse und damit im Zugriffsprotokoll (ADR 0003).
        # Die Oberfläche kennt die Namen ohnehin aus /api/journeys.
        origin = Station(origin_eva, origin_eva)
        destination = Station(target_eva, target_eva) if target_eva else None
        result: dict = {"connections": [], "error": None,
                        "start": start.replace(second=0, microsecond=0).isoformat(timespec="minutes"),
                        "until": until.replace(second=0, microsecond=0).isoformat(timespec="minutes") if until else None}
        if sources.trains is None:
            return {**result, "error": "Keine Zugdatenquelle eingerichtet"}
        try:
            found = sources.trains.connections(origin, destination, start, until)
        except TrainError as error:
            # Kein HTTP-Fehler: Die Oberfläche zeigt den Grund in der Karte.
            return {**result, "error": str(error)}
        return {**result, "connections": [connection_json(c) for c in found]}

    @app.get("/api/map")
    def transit_map(response: Response) -> dict:
        """Mitte der Karte und, falls es eine Quelle gibt, Haltestellen und Linien."""
        response.headers["Cache-Control"] = "no-store"
        center = sources.center
        result: dict = {
            "center": {"name": center.name, "position": [center.longitude, center.latitude]},
            "configured": sources.transit is not None,
            "stops": [],
            "lines": [],
            "error": None,
        }
        if sources.transit is None:
            return result
        try:
            return {**result, **network_json(sources.transit.network(center))}
        except TransitError as error:
            return {**result, "error": str(error)}

    # Nach den API-Routen: alles andere ist die gebaute Oberfläche.
    if FRONTEND.is_dir():
        app.mount("/", FreshFiles(directory=FRONTEND, html=True))

    return app


if __name__ == "__main__":
    # ACCESS_CODES ist lokal freiwillig, zum Ausprobieren der Anmeldung.
    build = demo_sources if "--demo" in sys.argv else real_sources
    app = create_app(build(access_codes=parse_codes(os.environ.get("ACCESS_CODES"))))
    # Ohne Zugriffsprotokoll: Die Adressen der Anfragen enthalten Suchtexte.
    uvicorn.run(app, host=HOST, port=PORT, access_log=False)

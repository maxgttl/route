"""Transitous-Adapter mit erfundenen MOTIS-Antworten, ohne Netzwerk (ADR 0012, 0013)."""

import unittest
from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from urllib.error import HTTPError
from urllib.parse import parse_qs, urlparse

from umweg.config import Location
from umweg.journey import JourneyError, Place
from umweg.transitous import USER_AGENT, TransitousJourneys, decode_polyline

ZONE = timezone(timedelta(hours=1))  # Winterzeit, fest, damit der Test überall gleich läuft
NEAR = Location("Musterstadt", 50.0, 10.0)
HOME = Place("home", "Zuhause", "home", 50.01, 10.03)  # erfunden
HBF = Place("demo_hbf", "Musterstadt Hbf", "station", 50.0, 10.0)
FAR = Place("demo_bsp", "Beispielburg", "station", 50.3, 10.1)
DAY = datetime(2030, 3, 5, 7, 0)


def _utc(local: datetime) -> str:
    return local.replace(tzinfo=ZONE).astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _iso_z(moment: datetime) -> str:
    return moment.astimezone(timezone.utc).isoformat().replace("+00:00", "Z")


def _place(name, lat, lon):
    return {"name": name, "lat": lat, "lon": lon}


def _leg(mode, start, end, origin, destination, **extra):
    return {"mode": mode, "startTime": _utc(start), "endTime": _utc(end),
            "from": origin, "to": destination, "legGeometry": {"points": "", "precision": 6, "length": 0},
            **extra}


DOOR = _place("Start", 50.01, 10.03)
STOP = _place("Lindenallee", 50.008, 10.02)
TRAM_HBF = _place("Musterstadt Hbf (Straßenbahn)", 50.0, 10.0)
PLATFORM = _place("Musterstadt Hbf", 50.0, 10.0)
END = _place("Beispielburg", 50.3, 10.1)


def _trip(board: datetime, train=False) -> dict:
    """4 Min zu Fuß, 9 Min Linie 1 mit 3 Halten dazwischen; mit `train` danach RE 4 nach Beispielburg."""
    walk = _leg("WALK", board - timedelta(minutes=4), board, DOOR, STOP)
    tram = _leg("TRAM", board, board + timedelta(minutes=9), STOP, TRAM_HBF, displayName="1", headsign="Hauptbahnhof",
                intermediateStops=[{**_place(f"Halt {n}", 50.0, 10.0), "departure": _utc(board + timedelta(minutes=2 * n + 2))}
                                   for n in range(3)])
    change = _leg("WALK", board + timedelta(minutes=9), board + timedelta(minutes=11), TRAM_HBF, PLATFORM)
    legs = [walk, tram, change]
    if train:
        legs.append(_leg("REGIONAL_RAIL", board + timedelta(minutes=15), board + timedelta(minutes=45),
                         {**PLATFORM, "track": "5", "scheduledTrack": "3"}, END,
                         displayName="RE 4 (4711)", headsign="Neustadt", intermediateStops=[_place("Wiesental", 50.1, 10.05)]))
    return {"startTime": walk["startTime"], "endTime": legs[-1]["endTime"], "legs": legs}


class FakeTransitous:
    """Antwortet wie MOTIS: Linie 1 fährt …:02, …:12, … ab der Lindenallee."""

    def __init__(self, fail=None, trips=5, direct=("WALK", "BIKE")):
        self.calls, self.fail, self.trips, self.direct = [], fail, trips, direct

    def plans(self):
        return [query for path, query in self.calls if path.endswith("/plan")]

    def __call__(self, url, headers, body):
        parts = urlparse(url)
        query = {key: values[0] for key, values in parse_qs(parts.query, keep_blank_values=True).items()}
        self.calls.append((parts.path, query))
        self.headers = headers
        if self.fail:
            raise self.fail
        if parts.path == "/api/v1/geocode":
            return [
                {"type": "STOP", "name": "Musterstadt Hbf", "id": "demo_hbf", "lat": 50.0, "lon": 10.0,
                 "modes": ["REGIONAL_RAIL", "TRAM"], "areas": [{"name": "Musterstadt", "default": True}]},
                {"type": "STOP", "name": "Lindenallee", "id": "demo_linden", "lat": 50.008, "lon": 10.02, "modes": ["TRAM"]},
                {"type": "ADDRESS", "name": "Lindenallee", "street": "Lindenallee", "houseNumber": "12",
                 "id": "", "lat": 50.009, "lon": 10.021, "areas": [{"name": "Musterstadt", "default": True}]},
                # Dieselbe Adresse ein zweites Mal, ein paar Meter daneben (so antwortet MOTIS oft)
                {"type": "ADDRESS", "name": "Lindenallee", "street": "Lindenallee", "houseNumber": "12",
                 "id": "", "lat": 50.00901, "lon": 10.02101, "areas": [{"name": "Musterstadt", "default": True}]},
                {"type": "STOP", "name": "ohne Lage", "id": "x"},
            ]
        depart = datetime.fromisoformat(query["time"]).astimezone(ZONE).replace(tzinfo=None)
        if query.get("transitModes"):
            # Mit "arriveBy" ist `time` die Ankunft: Die Bahnen fahren dann vorher.
            board = depart - timedelta(minutes=60) if query.get("arriveBy") == "true" else depart + timedelta(minutes=4)
            board += timedelta(minutes=(2 - board.minute) % 10)
            train = "RAIL" in query["transitModes"]
            return {"itineraries": [_trip(board + timedelta(minutes=10 * n), train) for n in range(self.trips)], "direct": []}
        return {"itineraries": [], "direct": [self._direct(mode, depart) for mode in self.direct]}

    def _direct(self, mode, depart):
        minutes = {"WALK": 40, "BIKE": 13}[mode]
        leg = _leg(mode, depart, depart + timedelta(minutes=minutes), DOOR, PLATFORM)
        leg["legGeometry"] = {"points": "_p~iF~ps|U_ulLnnqC", "precision": 5, "length": 2}
        return {"startTime": leg["startTime"], "endTime": leg["endTime"], "legs": [leg]}


class Clock:
    def __init__(self):
        self.now = 0.0

    def __call__(self):
        return self.now


def _adapter(fake, clock=None, today=lambda: date(2030, 3, 5)):
    return TransitousJourneys(request=fake, clock=clock or Clock(), zone=ZONE, today=today,
                              server="https://motis.example")


class PolylineTest(unittest.TestCase):
    def test_google_example(self):
        self.assertEqual(decode_polyline("_p~iF~ps|U_ulLnnqC_mqNvxq`@", precision=5),
                         ((38.5, -120.2), (40.7, -120.95), (43.252, -126.453)))

    def test_empty(self):
        self.assertEqual(decode_polyline(""), ())


class SearchTest(unittest.TestCase):
    def test_kinds_names_and_areas(self):
        fake = FakeTransitous()
        found = _adapter(fake).search("linden", NEAR)
        self.assertEqual([(p.id, p.name, p.kind, p.area) for p in found], [
            ("demo_hbf", "Musterstadt Hbf", "station", "Musterstadt"),  # hält ein Zug: Bahnhof
            ("demo_linden", "Lindenallee", "stop", ""),
            ("at:50.009,10.021", "Lindenallee 12", "address", "Musterstadt"),
        ])  # ohne Lage fällt weg, die doppelte Adresse auch
        path, query = fake.calls[0]
        self.assertEqual((path, query["text"], query["place"]), ("/api/v1/geocode", "linden", "50.0,10.0"))
        self.assertEqual(fake.headers["User-Agent"], USER_AGENT)

    def test_same_text_is_asked_once(self):
        fake, clock = FakeTransitous(), Clock()
        adapter = _adapter(fake, clock)
        adapter.search("Linden", NEAR)
        adapter.search(" linden ", NEAR)
        self.assertEqual(len(fake.calls), 1)
        clock.now = 25 * 3600
        adapter.search("linden", NEAR)
        self.assertEqual(len(fake.calls), 2)


class DirectTest(unittest.TestCase):
    def test_walk_and_bike_from_one_request(self):
        fake = FakeTransitous()
        adapter = _adapter(fake)
        [walk] = adapter.journeys(HOME, HBF, "walk", DAY)
        [bike] = adapter.journeys(HOME, HBF, "bike", DAY.replace(hour=9, second=30))
        self.assertEqual((walk.leave, walk.arrive), (DAY, DAY + timedelta(minutes=40)))
        self.assertEqual((bike.leave, bike.arrive), (DAY.replace(hour=9), DAY.replace(hour=9, minute=13)))
        self.assertEqual((walk.legs[0].origin, walk.legs[0].destination), ("Zuhause", "Musterstadt Hbf"))
        self.assertEqual(len(fake.plans()), 1)
        query = fake.plans()[0]
        self.assertEqual((query["fromPlace"], query["toPlace"], query["directModes"]), ("50.01,10.03", "demo_hbf", "WALK,BIKE"))
        self.assertNotIn("arriveBy", query)

    def test_missing_mode(self):
        with self.assertRaisesRegex(JourneyError, "keinen Weg mit dem Rad"):
            _adapter(FakeTransitous(direct=("WALK",))).journeys(HOME, HBF, "bike", DAY)


class TransitTest(unittest.TestCase):
    def test_tram_journeys_from_now(self):
        fake = FakeTransitous()
        found = _adapter(fake).journeys(HOME, HBF, "tram", DAY)
        self.assertEqual([j.leave.strftime("%H:%M") for j in found], ["07:08", "07:18", "07:28", "07:38", "07:48"])
        first = found[0]
        self.assertEqual([leg.mode for leg in first.legs], ["walk", "tram", "walk"])
        tram = first.legs[1]
        self.assertEqual((tram.line, tram.direction, len(tram.halts)), ("1", "Hauptbahnhof", 5))
        self.assertEqual((tram.halts[0].name, tram.halts[-1].name), ("Lindenallee", "Musterstadt Hbf (Straßenbahn)"))
        # Uhrzeit je Halt: Einstieg und Ausstieg aus dem Abschnitt, dazwischen von MOTIS
        self.assertEqual([h.time.strftime("%H:%M") for h in tram.halts], ["07:12", "07:14", "07:16", "07:18", "07:21"])
        self.assertEqual(fake.plans()[0]["transitModes"], "TRAM,BUS")

    def test_all_with_train(self):
        fake = FakeTransitous()
        first = _adapter(fake).journeys(HOME, FAR, "all", DAY)[0]
        self.assertEqual([leg.mode for leg in first.legs], ["walk", "tram", "walk", "train"])
        train = first.legs[-1]
        self.assertEqual((train.line, train.destination, [h.name for h in train.halts]),
                         ("RE 4", "Beispielburg", ["Musterstadt Hbf", "Wiesental", "Beispielburg"]))
        self.assertEqual(first.transfers, 1)
        self.assertEqual((train.track, train.planned_track), ("5", "3"))  # Gleiswechsel
        self.assertEqual(first.legs[1].track, "")  # Transitous kennt hier kein Gleis
        self.assertIn("RAIL", fake.plans()[0]["transitModes"])

    def test_train_only(self):
        fake = FakeTransitous()
        found = _adapter(fake).journeys(HOME, FAR, "train", DAY)
        self.assertTrue(found)
        self.assertEqual(fake.plans()[0]["transitModes"], "RAIL")

    def test_reuses_the_supply_for_a_few_minutes(self):
        fake, clock = FakeTransitous(), Clock()
        adapter = _adapter(fake, clock)
        adapter.journeys(HOME, HBF, "tram", DAY)
        clock.now = 60
        adapter.journeys(HOME, HBF, "tram", DAY + timedelta(minutes=1))
        self.assertEqual(len(fake.plans()), 1)
        clock.now = 6 * 60  # zu alt
        adapter.journeys(HOME, HBF, "tram", DAY + timedelta(minutes=6))
        self.assertEqual(len(fake.plans()), 2)

    def test_asks_again_when_supply_runs_out(self):
        fake = FakeTransitous(trips=3)
        adapter = _adapter(fake)
        adapter.journeys(HOME, HBF, "tram", DAY)
        adapter.journeys(HOME, HBF, "tram", DAY + timedelta(minutes=15))  # nur noch eine Bahn im Vorrat
        self.assertEqual(len(fake.plans()), 2)

    def test_few_connections_are_reused_too(self):
        # Nur zwei Bahnen insgesamt: Mehr gibt es nicht, also kein neues Fragen bei jedem Nachladen.
        fake = FakeTransitous(trips=2)
        adapter = _adapter(fake)
        adapter.journeys(HOME, HBF, "tram", DAY)
        adapter.journeys(HOME, HBF, "tram", DAY + timedelta(minutes=1))
        self.assertEqual(len(fake.plans()), 1)
        # Beide abgefahren: dann doch neu fragen
        adapter.journeys(HOME, HBF, "tram", DAY + timedelta(minutes=30))
        self.assertEqual(len(fake.plans()), 2)

    def test_no_connection_is_not_asked_again_right_away(self):
        fake = FakeTransitous(trips=0)
        adapter = _adapter(fake)
        for minute in (0, 1):
            with self.assertRaises(JourneyError):
                adapter.journeys(HOME, HBF, "tram", DAY + timedelta(minutes=minute))
        self.assertEqual(len(fake.plans()), 1)

    def test_delay_from_realtime(self):
        fake = FakeTransitous()

        def late(url, headers, body):
            data = fake(url, headers, body)
            for trip in data.get("itineraries", []):
                tram = trip["legs"][1]
                start = datetime.fromisoformat(tram["startTime"].replace("Z", "+00:00"))
                end = datetime.fromisoformat(tram["endTime"].replace("Z", "+00:00"))
                tram.update(realTime=True, scheduledStartTime=_iso_z(start - timedelta(minutes=3)),
                            scheduledEndTime=_iso_z(end - timedelta(minutes=2)))
            return data

        first = _adapter(late).journeys(HOME, HBF, "tram", DAY)[0]
        self.assertEqual((first.delay, first.arrival_delay), (3, 2))
        self.assertIsNone(_adapter(FakeTransitous()).journeys(HOME, HBF, "tram", DAY)[0].delay)  # ohne Echtzeit

    def test_arrive_by(self):
        fake = FakeTransitous()
        by = DAY + timedelta(hours=1)
        found = _adapter(fake).journeys(HOME, HBF, "tram", by, arrive=True)
        self.assertEqual(fake.plans()[0]["arriveBy"], "true")
        self.assertTrue(found and all(j.arrive <= by for j in found))
        [walk] = _adapter(fake).journeys(HOME, HBF, "walk", by, arrive=True)
        self.assertEqual(walk.arrive, by)

    def test_no_tram(self):
        with self.assertRaisesRegex(JourneyError, "keine Straßenbahn"):
            _adapter(FakeTransitous(trips=0)).journeys(HOME, HBF, "tram", DAY)

    def test_endless_bus_chains_are_dropped(self):
        class Detour(FakeTransitous):
            def __call__(self, url, headers, body):
                data = super().__call__(url, headers, body)
                for trip in data.get("itineraries", []):
                    last = trip["legs"][-1]
                    last["endTime"] = _utc(DAY + timedelta(hours=8))
                return data

        with self.assertRaisesRegex(JourneyError, "keine Straßenbahn"):
            _adapter(Detour()).journeys(HOME, HBF, "tram", DAY)

    def test_zero_minute_transfer_is_dropped(self):
        class Stay(FakeTransitous):
            def __call__(self, url, headers, body):
                data = super().__call__(url, headers, body)
                for trip in data.get("itineraries", []):
                    tram_end = trip["legs"][1]["endTime"]
                    trip["legs"].insert(2, {**_leg("WALK", DAY, DAY, TRAM_HBF, TRAM_HBF), "startTime": tram_end, "endTime": tram_end})
                return data

        first = _adapter(Stay()).journeys(HOME, HBF, "tram", DAY)[0]
        self.assertEqual([leg.mode for leg in first.legs], ["walk", "tram", "walk"])

    def test_unknown_mode(self):
        with self.assertRaises(JourneyError):
            _adapter(FakeTransitous()).journeys(HOME, HBF, "boot", DAY)


class ErrorTest(unittest.TestCase):
    def test_network_error(self):
        with self.assertRaisesRegex(JourneyError, "nicht erreichbar"):
            _adapter(FakeTransitous(fail=OSError("kein Netz"))).journeys(HOME, HBF, "walk", DAY)

    def test_too_many_requests(self):
        error = HTTPError("u", 429, "Too Many Requests", {}, BytesIO())
        with self.assertRaisesRegex(JourneyError, "Zu viele Anfragen"):
            _adapter(FakeTransitous(fail=error)).search("linden", NEAR)

    def test_pause_after_error(self):
        fake, clock = FakeTransitous(fail=OSError("kein Netz")), Clock()
        adapter = _adapter(fake, clock)
        for _ in range(3):
            with self.assertRaises(JourneyError):
                adapter.journeys(HOME, HBF, "walk", DAY)
        self.assertEqual(len(fake.calls), 1)
        clock.now = 61
        fake.fail = None
        adapter.journeys(HOME, HBF, "walk", DAY)

    def test_no_pause_after_bad_request(self):
        fake = FakeTransitous(fail=HTTPError("u", 400, "Bad Request", {}, BytesIO()))
        adapter = _adapter(fake, Clock())
        with self.assertRaisesRegex(JourneyError, "Fehler 400"):
            adapter.journeys(HOME, HBF, "walk", DAY)
        fake.fail = None
        adapter.search("linden", NEAR)  # die Suche geht gleich weiter

    def test_daily_limit(self):
        fake, clock, today = FakeTransitous(), Clock(), [date(2030, 3, 5)]
        adapter = _adapter(fake, clock, today=lambda: today[0])
        adapter.DAILY_LIMIT = 1
        adapter.journeys(HOME, HBF, "walk", DAY)
        with self.assertRaisesRegex(JourneyError, "Tageslimit"):
            adapter.search("linden", NEAR)
        today[0] = date(2030, 3, 6)
        adapter.search("linden", NEAR)


if __name__ == "__main__":
    unittest.main()

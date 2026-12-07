"""Von Ort zu Ort: Kern, Demo-Adapter und /api/journeys, ohne Netzwerk."""

import unittest
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from route.api import Sources, create_app
from route.config import Location
from route.demo import DEMO_DOORSTEP, DemoJourneys, DemoTrains
from route.journey import Halt, Journey, JourneyError, Leg, Place, best, distance_km, fitting_modes, same_train
from route.trains import Station

NOW = datetime(2030, 3, 5, 7, 30)
CENTER = Location("Musterstadt", 50.0, 10.0)


def _place(id, km_north, kind="stop", name=None):
    """Ein erfundener Ort `km_north` Kilometer nördlich der Mitte."""
    return Place(id, name or id, kind, 50.0 + km_north / 111.2, 10.0)


def _journey(leave_minute, arrive_minute, mode="all"):
    leg = Leg("tram", NOW.replace(minute=0) + timedelta(minutes=leave_minute),
              NOW.replace(minute=0) + timedelta(minutes=arrive_minute), "A", "B", ((50.0, 10.0), (50.1, 10.0)), line="1")
    return Journey(mode, (leg,))


class CoreTest(unittest.TestCase):
    def test_distance(self):
        self.assertAlmostEqual(distance_km(_place("a", 0), _place("b", 10)), 10, places=1)

    def test_fitting_modes_by_distance(self):
        start = _place("a", 0)
        for km, expected in ((2, ("tram", "walk", "bike")), (8, ("tram", "bike")), (20, ("tram",)), (40, ())):
            with self.subTest(km=km):
                self.assertEqual(fitting_modes(start, _place("b", km)), expected)

    def test_best_is_earliest_arrival(self):
        slow, fast = _journey(35, 70), _journey(40, 60)
        self.assertIs(best([slow, fast], NOW), fast)

    def test_best_tie_prefers_leaving_later(self):
        early, late = _journey(35, 60), _journey(45, 60)
        self.assertIs(best([early, late], NOW), late)

    def test_best_only_reachable(self):
        gone, later = _journey(20, 40), _journey(40, 70)
        self.assertIs(best([gone, later], NOW), later)
        self.assertIsNone(best([gone], NOW))

    def test_seconds_do_not_make_it_unreachable(self):
        now = _journey(30, 50)
        self.assertIs(best([now], NOW.replace(second=40)), now)

    def test_transfers(self):
        two = Journey("all", (_journey(30, 40).legs[0], _journey(42, 50).legs[0]))
        self.assertEqual((two.transfers, _journey(30, 40).transfers), (1, 0))


def _train(line, minute):
    start = NOW.replace(minute=0) + timedelta(minutes=minute)
    return Journey("train", (Leg("train", start, start + timedelta(minutes=20), "A", "B", ((50.0, 10.0), (50.2, 10.0)),
                                 line=line),))


class SameTrainTest(unittest.TestCase):
    """Ein Zug der DB-Tafel und derselbe Zug bei Transitous."""

    def test_category_and_time(self):
        found = [_train("RE4", 40), _train("ICE", 42), _train("RE 9", 52)]
        at = NOW.replace(minute=42)
        self.assertIs(same_train(found, "ICE 579", at, None), found[1].legs[0])  # Nummer egal, Gattung zählt
        self.assertIs(same_train(found, "RE 4", at, None), found[0].legs[0])  # 2 Minuten daneben geht noch
        self.assertIsNone(same_train(found, "S 8", at, None))

    def test_same_line_wins(self):
        found = [_train("RE 89", 26), _train("RE80", 27)]  # zwei gekoppelte Züge
        self.assertIs(same_train(found, "RE 80", NOW.replace(minute=26), None), found[1].legs[0])

    def test_delay_counts(self):
        found = [_train("RE 4", 49)]
        planned = NOW.replace(minute=42)
        self.assertIsNone(same_train(found, "RE 4", planned, None))
        self.assertIs(same_train(found, "RE 4", planned, planned + timedelta(minutes=7)), found[0].legs[0])

    def test_only_trains(self):
        tram = _journey(40, 60)
        self.assertIsNone(same_train([tram], "", NOW.replace(minute=40), None))


class DemoJourneysTest(unittest.TestCase):
    def setUp(self):
        self.demo = DemoJourneys()
        self.by_name = {p.name: p for p in self.demo.places}
        self.home = Place("home", "Zuhause", "home", DEMO_DOORSTEP.latitude, DEMO_DOORSTEP.longitude)

    def test_search(self):
        self.assertEqual(sorted(p.name for p in self.demo.search("schul", CENTER)), ["Schulweg 7", "Schulzentrum"])
        self.assertEqual(self.by_name["Musterstadt Hbf"].kind, "station")

    def test_tram_in_the_city(self):
        found = self.demo.journeys(self.home, self.by_name["Musterstadt Hbf"], "tram", NOW)
        self.assertEqual(len(found), 4)
        self.assertEqual([leg.mode for leg in found[0].legs], ["walk", "tram"])
        self.assertTrue(all(a.leave < b.leave for a, b in zip(found, found[1:])))
        tram = found[0].legs[1]
        self.assertGreaterEqual(len(tram.halts), 2)
        self.assertEqual((tram.halts[0].time, tram.halts[-1].time), (tram.start, tram.end))

    def test_all_takes_the_train_to_far_stations(self):
        first = self.demo.journeys(self.home, self.by_name["Beispielburg"], "all", NOW)[0]
        self.assertEqual([leg.mode for leg in first.legs], ["walk", "tram", "train"])
        self.assertLessEqual(first.legs[1].end + timedelta(minutes=3), first.legs[2].start)

    def test_no_tram_out_of_town(self):
        with self.assertRaises(JourneyError):
            self.demo.journeys(self.home, self.by_name["Beispielburg"], "tram", NOW)

    def test_trains_match_the_demo_board(self):
        hbf, far = self.by_name["Musterstadt Hbf"], self.by_name["Beispielburg"]
        found = self.demo.journeys(hbf, far, "train", NOW)
        board = DemoTrains().connections(Station("1000001", "Musterstadt Hbf"), Station("1000002", "Beispielburg"), NOW)
        for connection in board:
            leg = same_train(found, connection.line, connection.departure, connection.departure_actual)
            if connection.cancelled or connection.expected_departure < NOW:
                continue
            self.assertIsNotNone(leg, connection.line)
            self.assertEqual((leg.line, leg.end), (connection.line, connection.arrival_actual))
            self.assertEqual([h.name for h in leg.halts], ["Musterstadt Hbf", *connection.stops, "Beispielburg"])
        with self.assertRaises(JourneyError):
            self.demo.journeys(self.home, far, "train", NOW)

    def test_walk(self):
        [walk] = self.demo.journeys(self.home, self.by_name["Lindenallee"], "walk", NOW)
        self.assertEqual((walk.leave, len(walk.legs)), (NOW, 1))


class FakeJourneys:
    """Orte aus einer festen Liste; Verbindungen je Art mit fester Dauer."""

    PLACES = [
        Place("p_hbf", "Musterstadt Hbf", "station", 50.0, 10.0),
        Place("p_linden", "Lindenallee", "stop", 50.01, 10.0),
        Place("p_far", "Beispielburg", "station", 50.4, 10.0),
        Place("p_adr", "Lindenallee 12", "address", 50.011, 10.0),
    ]

    def __init__(self, fail=()):
        self.fail, self.calls = fail, []

    def search(self, text, near):
        self.calls.append(("search", text))
        return [p for p in self.PLACES if text.casefold() in p.name.casefold()]

    def journeys(self, origin, destination, mode, depart):
        self.calls.append((mode, origin.id, destination.id))
        if mode in self.fail:
            raise JourneyError(f"kein Weg: {mode}")
        if mode == "train":  # der gesuchte Zug fährt 2 Minuten nach `depart` (API fragt etwas früher)
            start = depart + timedelta(minutes=2)
            halts = (Halt(origin.name, (50.0, 10.0), start), Halt("Wiesental", (50.2, 10.0)),
                     Halt(destination.name, (50.4, 10.0), start + timedelta(minutes=30)))
            return [Journey(mode, (Leg("walk", start - timedelta(minutes=3), start, "Eingang", origin.name, ((50.0, 10.0),) * 2),
                                   Leg("train", start, start + timedelta(minutes=30), origin.name, destination.name,
                                       ((50.0, 10.0), (50.4, 10.0)), line="RE4", halts=halts)))]
        minutes = {"all": 20, "tram": 15, "walk": 25, "bike": 8}[mode]
        leg = Leg("walk" if mode == "walk" else "bike" if mode == "bike" else "tram", depart,
                  depart + timedelta(minutes=minutes), origin.name, destination.name, ((50.0, 10.0), (50.01, 10.0)),
                  line="" if mode in ("walk", "bike") else "1",
                  halts=() if mode in ("walk", "bike") else (Halt(origin.name, (50.0, 10.0), depart), Halt("Mitte", (50.005, 10.0))))
        return [Journey(mode, (leg,))]


class Trains:
    def stations(self, query):
        return [s for s in (Station("1000001", "Musterstadt Hbf"), Station("1000002", "Beispielburg"))
                if query.casefold() in s.name.casefold()]

    def connections(self, origin, destination, now):
        return []


def _client(journeys=None, doorstep=Location("Zu Hause", 50.012, 10.0), trains=Trains()):
    sources = Sources(center=CENTER, trains=trains, journeys=journeys, doorstep=doorstep, now=lambda: NOW)
    return TestClient(create_app(sources), base_url="http://127.0.0.1")


def _ids(client, *queries):
    return [client.get(f"/api/journey/places?q={q}").json()["places"][0]["id"] for q in queries]


class JourneysApiTest(unittest.TestCase):
    def test_search_without_coordinates_and_home_first(self):
        data = _client(FakeJourneys()).get("/api/journey/places?q=zu").json()
        self.assertEqual(data["places"], [{"id": "home", "name": "Zuhause", "kind": "home", "area": ""}])
        data = _client(FakeJourneys()).get("/api/journey/places?q=linden").json()
        self.assertEqual([p["kind"] for p in data["places"]], ["stop", "address"])
        self.assertNotIn("latitude", data["places"][0])

    def test_tabs_only_with_mode_no_request(self):
        fake = FakeJourneys()
        client = _client(fake)
        linden, = _ids(client, "linden")
        data = client.get(f"/api/journeys?from=home&to={linden}").json()
        self.assertEqual(data["modes"], ["all", "tram", "walk", "bike"])
        self.assertEqual((data["journeys"], data["stations"]), ([], None))
        self.assertEqual([call for call in fake.calls if call[0] != "search"], [])

    def test_two_db_stations_get_the_train_tab(self):
        client = _client(FakeJourneys())
        hbf, far = _ids(client, "musterstadt", "beispiel")
        data = client.get(f"/api/journeys?from={hbf}&to={far}").json()
        self.assertEqual(data["modes"], ["all", "train"])  # 44 km: weder Fuß, Rad noch Straßenbahn
        self.assertEqual(data["stations"], {"from": {"eva": "1000001", "name": "Musterstadt Hbf"},
                                            "to": {"eva": "1000002", "name": "Beispielburg"}})

    def test_all_compares_with_walk_and_bike(self):
        fake = FakeJourneys()
        client = _client(fake)
        linden, = _ids(client, "linden")
        data = client.get(f"/api/journeys?from=home&to={linden}&mode=all").json()
        self.assertEqual([j["mode"] for j in data["journeys"]], ["all", "walk", "bike"])
        self.assertEqual(data["best"], 2)  # das Rad kommt am frühesten an
        leg = data["journeys"][0]["legs"][0]
        self.assertEqual((leg["line"], leg["path"][0]), ("1", [10.0, 50.0]))  # Länge, Breite
        halts = [(h["name"], h["position"], h["time"]) for h in leg["halts"]]
        self.assertEqual(halts, [("Zuhause", [10.0, 50.0], data["journeys"][0]["legs"][0]["start"]),
                                 ("Mitte", [10.0, 50.005], None)])  # ohne Zeit: null

    def test_all_names_what_is_missing(self):
        client = _client(FakeJourneys(fail=("walk",)))
        linden, = _ids(client, "linden")
        data = client.get(f"/api/journeys?from=home&to={linden}&mode=all").json()
        self.assertEqual(data["missing"], [{"mode": "walk", "reason": "kein Weg: walk"}])
        self.assertIsNone(data["error"])

    def test_single_mode_error(self):
        client = _client(FakeJourneys(fail=("tram",)))
        linden, = _ids(client, "linden")
        data = client.get(f"/api/journeys?from=home&to={linden}&mode=tram").json()
        self.assertEqual((data["journeys"], data["error"], data["missing"]), ([], "kein Weg: tram", []))

    def test_mode_that_does_not_fit(self):
        fake = FakeJourneys()
        client = _client(fake)
        hbf, far = _ids(client, "musterstadt", "beispiel")
        data = client.get(f"/api/journeys?from={hbf}&to={far}&mode=walk").json()
        self.assertEqual(data["journeys"], [])
        self.assertIn("passt nicht", data["error"])
        self.assertEqual([call for call in fake.calls if call[0] != "search"], [])

    def test_halts_of_a_board_train(self):
        fake = FakeJourneys()
        client = _client(fake)
        hbf, far = _ids(client, "musterstadt", "beispiel")
        url = f"/api/journeys?from={hbf}&to={far}&mode=train&line=RE%204"
        data = client.get(url + "&at=2030-03-05T07:42:00").json()
        self.assertIsNone(data["error"])
        [journey] = data["journeys"]
        [leg] = journey["legs"]  # nur der Zug, ohne Fußweg im Bahnhof
        self.assertEqual((leg["mode"], leg["start"], [h["name"] for h in leg["halts"]]),
                         ("train", "2030-03-05T07:42:00", ["Musterstadt Hbf", "Wiesental", "Beispielburg"]))
        self.assertEqual(fake.calls[-1], ("train", hbf, far))
        # Ein anderer Zug zur selben Zeit: lieber nichts als falsche Halte
        other = client.get(url.replace("RE%204", "S%208") + "&at=2030-03-05T07:42:00").json()
        self.assertEqual((other["journeys"], other["error"]), ([], "Transitous kennt die Halte des S 8 um 07:42 nicht"))
        self.assertEqual(client.get(f"/api/journeys?from={hbf}&to={far}&mode=train").status_code, 422)

        client = _client(FakeJourneys())
        self.assertEqual(client.get("/api/journeys?from=home&to=gibtsnicht").status_code, 404)
        self.assertEqual(client.get("/api/journeys?from=home&to=home").status_code, 422)
        # Andere ID, aber gleich daneben (wie Bahnhof und Bahnhofsgebäude): auch derselbe Ort
        address, = _ids(client, "lindenallee 12")
        response = client.get(f"/api/journeys?from=home&to={address}")
        self.assertEqual((response.status_code, response.json()["detail"]), (422, "Von und Bis sind derselbe Ort"))
        self.assertEqual(client.get("/api/journeys?from=home").status_code, 422)

    def test_without_doorstep_no_home(self):
        client = _client(FakeJourneys(), doorstep=None)
        self.assertEqual(client.get("/api/journey/places?q=zu").json()["places"], [])
        self.assertEqual(client.get("/api/journeys?from=home&to=p_hbf").status_code, 404)

    def test_shift_departs_later(self):
        client = _client(FakeJourneys())
        linden, = _ids(client, "linden")
        data = client.get(f"/api/journeys?from=home&to={linden}&mode=tram&shift=2").json()
        self.assertEqual(data["journeys"][0]["leave"], "2030-03-05T09:30:00")

    def test_without_source(self):
        self.assertEqual(_client(None).get("/api/journeys?from=a&to=b").status_code, 503)

    def test_rejects_unknown_mode(self):
        self.assertEqual(_client(FakeJourneys()).get("/api/journeys?from=home&to=p_hbf&mode=boot").status_code, 422)


if __name__ == "__main__":
    unittest.main()

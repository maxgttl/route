"""Von Ort zu Ort: Kern, Demo-Adapter und /api/journeys, ohne Netzwerk."""

import unittest
from dataclasses import replace
from datetime import datetime, timedelta

from fastapi.testclient import TestClient

from umweg.api import Sources, create_app
from umweg.config import Location
from umweg.demo import DEMO_DOORSTEP, DemoJourneys, DemoTrains
from umweg.journey import Halt, Journey, JourneyError, Leg, Place, best, distance_km, fitting_modes, latest_arriving, same_train
from umweg.station_list import search as station_search
from umweg.trains import Connection, Station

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

    def test_best_when_arriving_is_latest_leave(self):
        early, late = _journey(35, 60), _journey(45, 62)
        self.assertIs(best([early, late], NOW, arrive=True), late)

    def test_latest_arriving(self):
        start = NOW.replace(minute=0)
        journeys = [_journey(m, m + 20) for m in (30, 40, 50, 60, 70, 80)]  # an nach 50 … 100 Minuten
        found = latest_arriving(journeys, start + timedelta(minutes=95), 2)
        self.assertEqual([(j.arrive - start) // timedelta(minutes=1) for j in found], [80, 90])

    def test_delay_from_planned_times(self):
        leg = _journey(30, 50).legs[0]
        live = replace(leg, planned_start=leg.start - timedelta(minutes=4), planned_end=leg.end - timedelta(minutes=3))
        self.assertEqual((leg.delay, live.delay, live.arrival_delay), (None, 4, 3))
        self.assertEqual(Journey("tram", (live,)).delay, 4)
        early = replace(leg, planned_start=leg.start + timedelta(minutes=1))
        self.assertEqual(early.delay, 0)  # zu früh zählt nicht als Verspätung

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

    def test_arrive_by(self):
        by = NOW + timedelta(hours=1)
        found = self.demo.journeys(self.home, self.by_name["Musterstadt Hbf"], "tram", by, arrive=True)
        self.assertTrue(found)
        self.assertTrue(all(j.arrive <= by for j in found))
        self.assertGreater(found[-1].arrive, by - timedelta(minutes=15))  # die letzte passende, nicht irgendeine
        [walk] = self.demo.journeys(self.home, self.by_name["Lindenallee"], "walk", by, arrive=True)
        self.assertEqual(walk.arrive, by)

    def test_invented_delays(self):
        found = self.demo.journeys(self.home, self.by_name["Musterstadt Hbf"], "tram", NOW.replace(minute=0))
        delays = {j.rides[0].planned_start.minute if j.rides[0].planned_start else None: j.delay for j in found}
        self.assertEqual(delays.get(12), 4)
        self.assertIn(0, delays.values())


class FakeJourneys:
    """Orte aus einer festen Liste; Verbindungen je Art mit fester Dauer."""

    PLACES = [
        Place("p_hbf", "Musterstadt Hbf", "station", 50.0, 10.0),
        Place("p_linden", "Lindenallee", "stop", 50.01, 10.0),
        Place("p_far", "Beispielburg", "station", 50.4, 10.0),
        Place("p_adr", "Lindenallee 12", "address", 50.011, 10.0),
    ]

    def __init__(self, fail=()):
        self.fail, self.calls, self.asked = fail, [], []

    def search(self, text, near):
        self.calls.append(("search", text))
        return [p for p in self.PLACES if text.casefold() in p.name.casefold()]

    def journeys(self, origin, destination, mode, depart, arrive=False):
        self.calls.append((mode, origin.id, destination.id))
        self.asked.append((depart, arrive))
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

    def connections(self, origin, destination, now, until=None):
        return []


def _client(journeys=None, trains=Trains()):
    sources = Sources(center=CENTER, trains=trains, journeys=journeys, now=lambda: NOW)
    return TestClient(create_app(sources), base_url="http://127.0.0.1")


def _where(id, name, kind, latitude, longitude=10.0):
    return {"id": id, "name": name, "kind": kind, "area": "", "latitude": latitude, "longitude": longitude}


# Orte, wie der Browser sie mitschickt
PLACES = {p.id: _where(p.id, p.name, p.kind, p.latitude) for p in FakeJourneys.PLACES}
PLACES["home"] = _where("home", "Zuhause", "home", 50.012)


def _go(client, origin, destination, **extra):
    return client.post("/api/journeys", json={"origin": PLACES[origin], "destination": PLACES[destination], **extra})


class JourneysApiTest(unittest.TestCase):
    def test_search_returns_whole_places(self):
        data = _client(FakeJourneys()).post("/api/journey/places", json={"q": "linden"}).json()
        self.assertEqual([p["kind"] for p in data["places"]], ["stop", "address"])
        self.assertEqual(data["places"][0], PLACES["p_linden"])

    def test_search_text_is_not_accepted_in_the_address(self):
        self.assertNotEqual(_client(FakeJourneys()).get("/api/journey/places?q=linden").status_code, 200)

    def test_tabs_only_without_mode_no_request(self):
        fake = FakeJourneys()
        data = _go(_client(fake), "home", "p_linden").json()
        self.assertEqual(data["modes"], ["all", "tram", "walk", "bike"])
        self.assertEqual((data["journeys"], data["stations"], fake.calls), ([], None, []))

    def test_first_tab_comes_along(self):
        data = _go(_client(FakeJourneys()), "home", "p_linden", first=True).json()
        self.assertEqual(data["first"]["mode"], "all")
        self.assertEqual([j["mode"] for j in data["first"]["journeys"]], ["all", "walk", "bike"])
        self.assertEqual(data["journeys"], [])  # die Reiter-Antwort selbst bleibt leer

    def test_no_first_for_the_train_board(self):
        data = _go(_client(FakeJourneys()), "p_hbf", "p_far", first=True).json()
        self.assertNotIn("first", data)

    def test_missing_track_comes_from_the_db_board(self):
        class TrainInAll(FakeJourneys):
            def journeys(self, origin, destination, mode, depart, arrive=False):
                return super().journeys(origin, destination, "train" if mode == "all" else mode, depart, arrive)

        class Board(Trains):
            def connections(self, origin, destination, now, until=None):
                train = now + timedelta(minutes=1)  # die API fragt eine Minute vor der Abfahrt
                return [Connection("x", "RE 4", "RE", "Beispielburg", train, None, "5", "3"),
                        Connection("y", "S 1", "S", "Altdorf", train, None, "1", "1")]

        data = _go(_client(TrainInAll(), trains=Board()), "p_hbf", "p_linden", mode="all").json()
        train = data["journeys"][0]["legs"][1]
        self.assertEqual((train["line"], train["track"], train["planned_track"]), ("RE4", "5", "3"))

    def test_two_db_stations_get_the_train_tab(self):
        data = _go(_client(FakeJourneys()), "p_hbf", "p_far").json()
        self.assertEqual(data["modes"], ["all", "train"])  # 44 km: weder Fuß, Rad noch Straßenbahn
        self.assertEqual(data["stations"], {"from": {"eva": "1000001", "name": "Musterstadt Hbf"},
                                            "to": {"eva": "1000002", "name": "Beispielburg"}})

    def test_station_names_are_compared_like_the_station_search(self):
        # Transitous schreibt "Hauptbahnhof" und Umlaute, die DB "Hbf" und Klammern ohne Leerzeichen.
        class Listed(Trains):
            def stations(self, query):
                return station_search([Station("1000001", "Musterstadt Hbf"),
                                       Station("1000002", "Münchhausen(Ost)")], query)

        origin = {**PLACES["p_hbf"], "name": "Musterstadt Hauptbahnhof"}
        destination = {**PLACES["p_far"], "name": "Muenchhausen (Ost)"}
        client = _client(FakeJourneys(), trains=Listed())
        data = client.post("/api/journeys", json={"origin": origin, "destination": destination}).json()
        self.assertIn("train", data["modes"])
        self.assertEqual((data["stations"]["from"]["eva"], data["stations"]["to"]["eva"]), ("1000001", "1000002"))

    def test_all_compares_with_walk_and_bike(self):
        data = _go(_client(FakeJourneys()), "home", "p_linden", mode="all").json()
        self.assertEqual([j["mode"] for j in data["journeys"]], ["all", "walk", "bike"])
        self.assertEqual(data["best"], 2)  # das Rad kommt am frühesten an
        leg = data["journeys"][0]["legs"][0]
        self.assertEqual((leg["line"], leg["path"][0]), ("1", [10.0, 50.0]))  # Länge, Breite
        halts = [(h["name"], h["position"], h["time"]) for h in leg["halts"]]
        self.assertEqual(halts, [("Zuhause", [10.0, 50.0], leg["start"]), ("Mitte", [10.0, 50.005], None)])

    def test_all_names_what_is_missing(self):
        data = _go(_client(FakeJourneys(fail=("walk",))), "home", "p_linden", mode="all").json()
        self.assertEqual(data["missing"], [{"mode": "walk", "reason": "kein Weg: walk"}])
        self.assertIsNone(data["error"])

    def test_single_mode_error(self):
        data = _go(_client(FakeJourneys(fail=("tram",))), "home", "p_linden", mode="tram").json()
        self.assertEqual((data["journeys"], data["error"], data["missing"]), ([], "kein Weg: tram", []))

    def test_mode_that_does_not_fit(self):
        fake = FakeJourneys()
        data = _go(_client(fake), "p_hbf", "p_far", mode="walk").json()
        self.assertEqual((data["journeys"], fake.calls), ([], []))
        self.assertIn("passt nicht", data["error"])

    def test_halts_of_a_board_train(self):
        fake = FakeJourneys()
        client = _client(fake)
        data = _go(client, "p_hbf", "p_far", mode="train", line="RE 4", at="2030-03-05T07:42:00").json()
        self.assertIsNone(data["error"])
        [journey] = data["journeys"]
        [leg] = journey["legs"]  # nur der Zug, ohne Fußweg im Bahnhof
        self.assertEqual((leg["mode"], leg["start"], [h["name"] for h in leg["halts"]]),
                         ("train", "2030-03-05T07:42:00", ["Musterstadt Hbf", "Wiesental", "Beispielburg"]))
        self.assertEqual(fake.calls[-1], ("train", "p_hbf", "p_far"))
        # Ein anderer Zug zur selben Zeit: lieber nichts als falsche Halte
        other = _go(client, "p_hbf", "p_far", mode="train", line="S 8", at="2030-03-05T07:42:00").json()
        self.assertEqual((other["journeys"], other["error"]), ([], "Transitous kennt die Halte des S 8 um 07:42 nicht"))
        self.assertEqual(_go(client, "p_hbf", "p_far", mode="train").status_code, 422)

    def test_same_place(self):
        client = _client(FakeJourneys())
        self.assertEqual(_go(client, "home", "home").status_code, 422)
        # Andere ID, aber gleich daneben (wie Bahnhof und Bahnhofsgebäude): auch derselbe Ort
        response = _go(client, "home", "p_adr")
        self.assertEqual((response.status_code, response.json()["detail"]), (422, "Von und Bis sind derselbe Ort"))

    def test_invalid_place_is_rejected(self):
        broken = {**PLACES["home"], "latitude": 200}
        body = {"origin": broken, "destination": PLACES["p_far"]}
        self.assertEqual(_client(FakeJourneys()).post("/api/journeys", json=body).status_code, 422)

    def test_shift_departs_later(self):
        data = _go(_client(FakeJourneys()), "home", "p_linden", mode="tram", shift=2).json()
        self.assertEqual(data["journeys"][0]["leave"], "2030-03-05T09:30:00")

    def test_own_time_and_arrival(self):
        fake = FakeJourneys()
        data = _go(_client(fake), "home", "p_linden", mode="tram", when="2030-03-06T08:15:00", arrive=True).json()
        self.assertEqual(fake.asked[-1], (datetime(2030, 3, 6, 8, 15), True))
        self.assertIn("delay", data["journeys"][0])
        self.assertEqual(_go(_client(fake), "home", "p_linden", mode="tram", when="2031-01-01T08:00:00").status_code, 422)
        # Der letzte Tag im Datumsfeld (NOW + 60 Tage) gilt bis zum Abend, der Tag danach nicht mehr.
        for when, status in (("2030-05-04T23:50:00", 200), ("2030-05-05T00:10:00", 422)):
            with self.subTest(when=when):
                self.assertEqual(_go(_client(fake), "home", "p_linden", mode="tram", when=when).status_code, status)

    def test_without_source(self):
        self.assertEqual(_go(_client(None), "home", "p_far").status_code, 503)

    def test_rejects_unknown_mode(self):
        self.assertEqual(_go(_client(FakeJourneys()), "home", "p_hbf", mode="boot").status_code, 422)


if __name__ == "__main__":
    unittest.main()

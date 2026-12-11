"""Tests für Zugdaten: alles erfunden, ohne Netzwerk und ohne Schlüsselbund."""

import unittest
from datetime import datetime, timedelta, timezone
from io import BytesIO
from urllib.error import HTTPError

from fastapi.testclient import TestClient

from umweg.api import Sources, create_app
from umweg.db_openboards import (
    DbOpenBoards,
    build_connections,
    parse_time,
    station_names,
)
from umweg.demo import DemoTrains
from umweg.trains import Connection, Station, TrainError, upcoming

NOW = datetime(2030, 3, 5, 7, 30)
HOME = Station("1000001", "Musterstadt Hbf")
WORK = Station("1000002", "Beispielburg")

# Erfundene Antworten im Format von DB OpenBoards und RIS::Stations.
def _place(eva, name):
    return {"evaNumber": eva, "localizedNames": [{"language": "deu", "name": name}]}


PLACES = [
    _place("1000001", "Musterstadt Hbf"),
    _place("1000002", "Beispielburg"),
    _place("1000003", "Musterstadt Ost"),
    _place("1000004", "Neustadt"),
    _place("1000005", "Flughafen Muster"),
    _place("1000006", "Altdorf Süd"),
]


def _departure(id, journey, category, number, line, planned, actual, platform, planned_platform,
               end, via, time_type="REAL", messages=(), **extra):
    return {
        "departureId": id,
        "journeyId": journey,
        "journeyInfo": {"destination": {"evaNumber": end}, **extra.pop("info", {})},
        "messages": list(messages),
        "platform": {"name": platform},
        "platformSchedule": {"name": planned_platform},
        "time": actual,
        "timeSchedule": planned,
        "timeType": time_type,
        "transport": {
            "category": category,
            "journeyNumber": number,
            **({"line": {"name": line}} if line else {}),
            "via": [{"evaNumber": eva, "displayPriority": i} for i, eva in enumerate(via)],
        },
        **extra,
    }


DEPARTURES = {
    "departures": [
        _departure("d1", "j-re", "RE", 4711, "RE4", "2030-03-05T07:42:00+01:00", "2030-03-05T07:49:00+01:00",
                   "5", "3", "1000004", ["1000003", "1000002"], messages=[7]),
        _departure("d2", "j-ice", "ICE", 579, None, "2030-03-05T07:51:00+01:00", "2030-03-05T07:51:00+01:00",
                   "7", "7", "1000006", ["1000002"], info={"journeyCancelled": True}),
        _departure("d3", "j-s", "S", 35123, "S8", "2030-03-05T07:55:00+01:00", "2030-03-05T07:55:00+01:00",
                   "1", "1", "1000005", [], time_type="SCHEDULE"),
    ],
    "stopPlaces": PLACES,
    "messages": {
        "risCauseCodes": [
            {"code": "43", "messageID": 7,
             "descriptions": [{"language": "deu", "text": "Verspätung eines vorausfahrenden Zuges"}]}
        ]
    },
}

ARRIVALS = {
    "arrivals": [
        {"arrivalId": "a1", "journeyId": "j-re", "timeSchedule": "2030-03-05T07:59:00+01:00",
         "time": "2030-03-05T08:06:00+01:00", "timeType": "PREVIEW", "platform": {"name": "2"}},
    ],
    "stopPlaces": PLACES,
    "meta": {"consideredStopPlaces": ["1000002"]},
}

def _connection(minute, **extra):
    values = dict(
        id=f"c{minute}", line="S 8", category="S", direction="Flughafen Muster",
        departure=datetime(2030, 3, 5, 7, minute), departure_actual=None,
        platform="1", planned_platform="1",
    )
    return Connection(**{**values, **extra})


class ParsingTest(unittest.TestCase):
    def test_time_becomes_local_without_zone(self):
        moment = parse_time("2030-03-05T07:42:00+01:00")
        self.assertIsNone(moment.tzinfo)
        self.assertEqual(moment, datetime(2030, 3, 5, 6, 42, tzinfo=timezone.utc).astimezone().replace(tzinfo=None))
        self.assertIsNone(parse_time(None))
        self.assertIsNone(parse_time("kaputt"))

    def test_station_names(self):
        self.assertEqual(station_names(DEPARTURES)["1000002"], "Beispielburg")


class ConnectionsTest(unittest.TestCase):
    def test_departure_board(self):
        found = {c.line: c for c in build_connections(DEPARTURES)}
        self.assertEqual(set(found), {"RE4", "ICE 579", "S8"})
        re = found["RE4"]
        self.assertEqual(re.delay_minutes, 7)
        self.assertEqual((re.platform, re.planned_platform, re.platform_changed), ("5", "3", True))
        self.assertEqual(re.direction, "Neustadt")
        self.assertEqual(re.stops, ("Musterstadt Ost", "Beispielburg"))
        self.assertEqual(re.reason, "Verspätung eines vorausfahrenden Zuges")
        self.assertTrue(found["ICE 579"].cancelled)
        # Reiner Fahrplan: keine Prognose
        self.assertIsNone(found["S8"].departure_actual)

    def test_destination_keeps_only_trains_going_there(self):
        found = {c.line: c for c in build_connections(DEPARTURES, WORK, ARRIVALS)}
        self.assertEqual(set(found), {"RE4", "ICE 579"})
        re = found["RE4"]
        self.assertEqual(re.arrival_delay_minutes, 7)
        self.assertEqual(re.arrival_platform, "2")
        self.assertEqual(re.stops, ("Musterstadt Ost",))
        # Der ICE hält laut Laufweg dort, steht aber nicht in den Ankünften.
        self.assertIsNone(found["ICE 579"].arrival)

    def test_opposite_direction_is_dropped(self):
        backwards = {**ARRIVALS, "arrivals": [{**ARRIVALS["arrivals"][0], "timeSchedule": "2030-03-05T07:30:00+01:00"}]}
        departures = {**DEPARTURES, "departures": [{**DEPARTURES["departures"][0], "transport": {"category": "RE", "via": []}}]}
        self.assertEqual(build_connections(departures, WORK, backwards), [])

    def test_upcoming_sorts_by_expected_time_and_drops_departed(self):
        late = _connection(20, departure_actual=datetime(2030, 3, 5, 7, 40))
        gone = _connection(25)
        soon = _connection(35)
        self.assertEqual(upcoming([soon, gone, late], NOW), [soon, late])

    def test_arrive_by_keeps_the_last_trains_before_the_arrival(self):
        # S-Bahn alle 2 Minuten ab 07:30, je 10 Minuten Fahrt; gewünscht: an bis 08:30.
        trains = [_connection(0, id=f"s{n}", departure=NOW + timedelta(minutes=2 * n),
                              arrival=NOW + timedelta(minutes=2 * n + 10)) for n in range(40)]
        until = NOW + timedelta(hours=1)
        found = upcoming(trains, NOW, until)
        self.assertEqual(len(found), 12)
        # Die letzten zwölf, die bis 08:30 ankommen (Abfahrt 07:58 … 08:20), nicht die ersten zwölf ab 07:30
        self.assertEqual((found[0].departure, found[-1].departure),
                         (NOW + timedelta(minutes=28), NOW + timedelta(minutes=50)))
        self.assertTrue(all(c.arrival <= until for c in found))


class FakeRequest:
    """Liefert erfundene Antworten je nach Adresse und zählt die Abrufe."""

    def __init__(self, fail=None):
        self.calls, self.fail = [], fail

    def __call__(self, url, headers, body):
        self.calls.append((url, headers, body))
        if self.fail:
            raise self.fail
        if url.endswith("/departures"):
            return DEPARTURES
        if url.endswith("/arrivals"):
            return ARRIVALS
        raise HTTPError(url, 404, "Not Found", {}, BytesIO())


class StubList:
    def search(self, query):
        return [HOME]


class DbOpenBoardsTest(unittest.TestCase):
    def _api(self, request, clock=lambda: 0.0):
        return DbOpenBoards(lambda: ("id-erfunden", "key-erfunden"), request, clock, station_list=StubList())

    def test_sends_credentials_and_board_request(self):
        request = FakeRequest()
        self._api(request).connections(HOME, None, NOW)
        url, headers, body = request.calls[0]
        self.assertTrue(url.endswith("/open-boards/v1/departures"))
        self.assertEqual(headers, {"DB-Client-Id": "id-erfunden", "DB-Api-Key": "key-erfunden"})
        self.assertEqual(body["stopPlaceOrStation"], {"evaNumbers": ["1000001"]})
        window = body["timeWindow"]
        span = datetime.fromisoformat(window["timeEnd"]) - datetime.fromisoformat(window["timeStart"])
        self.assertLessEqual(span.total_seconds(), 8 * 3600)

    def test_connections_with_destination(self):
        found = self._api(FakeRequest()).connections(HOME, WORK, NOW)
        self.assertEqual({c.line for c in found}, {"RE4", "ICE 579"})

    def test_answers_are_cached(self):
        request, moment = FakeRequest(), [0.0]
        api = self._api(request, lambda: moment[0])
        api.connections(HOME, WORK, NOW)
        self.assertEqual(len(request.calls), 2)
        api.connections(HOME, WORK, NOW)
        self.assertEqual(len(request.calls), 2)
        moment[0] = 120.0
        api.connections(HOME, WORK, NOW)
        self.assertEqual(len(request.calls), 4)

    def test_empty_board_is_asked_again_and_not_cached(self):
        answers = [HTTPError("u", 404, "Not Found", {}, BytesIO()), {"departures": []}, DEPARTURES]
        calls = []

        def request(url, headers, body):
            calls.append(url)
            if url.endswith("/arrivals"):
                return ARRIVALS
            answer = answers.pop(0)
            if isinstance(answer, Exception):
                raise answer
            return answer

        api = self._api(request)
        self.assertEqual(api.connections(HOME, WORK, NOW), [])  # 404, dann leer: wirklich nichts
        # Die nächste Anfrage fragt neu, statt die leere Tafel aus dem Zwischenspeicher zu nehmen
        self.assertEqual({c.line for c in api.connections(HOME, WORK, NOW)}, {"RE4", "ICE 579"})
        self.assertEqual(sum(url.endswith("/departures") for url in calls), 3)

    def test_missing_subscription_names_the_product(self):
        error = HTTPError("u", 401, "Unauthorized", {}, BytesIO())
        with self.assertRaisesRegex(TrainError, "OpenBoards"):
            self._api(FakeRequest(fail=error)).connections(HOME, None, NOW)

    def test_network_error(self):
        with self.assertRaises(TrainError):
            self._api(FakeRequest(fail=OSError("kein Netz"))).connections(HOME, None, NOW)

    def test_missing_credentials(self):
        def missing():
            raise OSError("Eintrag fehlt")

        with self.assertRaisesRegex(TrainError, "Zugangsdaten"):
            DbOpenBoards(missing, FakeRequest(), station_list=StubList()).connections(HOME, None, NOW)

    def test_station_search_uses_station_list(self):
        self.assertEqual(self._api(FakeRequest()).stations("Muster"), [HOME])


class DemoTrainsTest(unittest.TestCase):
    def test_demo_rejects_same_station(self):
        with self.assertRaises(TrainError):
            DemoTrains().connections(HOME, HOME, NOW)


class StubTrains:
    def __init__(self, fail=None):
        self.fail, self.calls = fail, []

    def stations(self, query):
        if self.fail:
            raise self.fail
        return [HOME, WORK]

    def connections(self, origin, destination, now, until=None):
        self.calls.append((origin, destination, now, until))
        if self.fail:
            raise self.fail
        return [_connection(42, departure_actual=datetime(2030, 3, 5, 7, 49), planned_platform="3", platform="5")]


def _client(trains=None):
    return TestClient(create_app(Sources(trains=trains, now=lambda: NOW)), base_url="http://127.0.0.1")


ROUTE = "/api/trains?from=1000001&to=1000002"


class TrainApiTest(unittest.TestCase):
    def test_route(self):
        stub = StubTrains()
        data = _client(stub).get(ROUTE).json()
        self.assertNotIn("origin", data)  # Namen kennt die Oberfläche, sie gehören nicht in die Adresse
        connection = data["connections"][0]
        self.assertEqual((connection["delay"], connection["platform_changed"]), (7, True))
        origin, destination, now, until = stub.calls[0]
        self.assertEqual((origin.eva, destination.eva, now, until), (HOME.eva, WORK.eva, NOW, None))

    def test_without_source(self):
        self.assertIsNotNone(_client(None).get(ROUTE).json()["error"])

    def test_custom_search(self):
        stub = StubTrains()
        _client(stub).get("/api/trains?from=1000002").json()
        self.assertEqual((stub.calls[0][0].eva, stub.calls[0][1]), (WORK.eva, None))

    def test_error_is_shown_not_raised(self):
        response = _client(StubTrains(fail=TrainError("kein Netz"))).get(ROUTE)
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["error"], "kein Netz")

    def test_earlier_and_later(self):
        for shift, start in ((-1, NOW - timedelta(hours=1)), (2, NOW + timedelta(hours=2))):
            with self.subTest(shift=shift):
                stub = StubTrains()
                data = _client(stub).get(f"{ROUTE}&shift={shift}").json()
                self.assertEqual(stub.calls[0][2], start)
                self.assertEqual(data["start"], start.replace(second=0, microsecond=0).isoformat(timespec="minutes"))

    def test_arrive_by_pages_with_the_arrival(self):
        for shift, until in ((0, "2030-03-05T09:00"), (1, "2030-03-05T10:00")):
            with self.subTest(shift=shift):
                stub = StubTrains()
                data = _client(stub).get(f"{ROUTE}&when=2030-03-05T09:00:00&arrive=true&shift={shift}").json()
                self.assertEqual(data["until"], until)
                self.assertEqual(stub.calls[0][2], datetime.fromisoformat(until) - timedelta(hours=2))
                self.assertEqual(stub.calls[0][3], datetime.fromisoformat(until))

    def test_rejects_shift_out_of_range(self):
        for shift in (-7, 25, "x"):
            with self.subTest(shift=shift):
                self.assertEqual(_client(StubTrains()).get(f"{ROUTE}&shift={shift}").status_code, 422)

    def test_rejects_invalid_station_number(self):
        self.assertEqual(_client(StubTrains()).get("/api/trains?from=abc").status_code, 422)


if __name__ == "__main__":
    unittest.main()

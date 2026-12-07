"""Karte: Demo-Netz und /api/map, ohne Netzwerk."""

import unittest

from fastapi.testclient import TestClient

from umweg.api import Sources, create_app
from umweg.config import Location
from umweg.demo import DemoTransit
from umweg.transit import Line, Network, Stop, TransitError

HOME = Location("Musterstadt", 50.0, 10.0)


def _client(transit=None):
    return TestClient(create_app(Sources(center=HOME, transit=transit)), base_url="http://127.0.0.1")


class StubTransit:
    def __init__(self, network=None, error=None):
        self.result, self.error, self.centers = network, error, []

    def network(self, center):
        self.centers.append(center)
        if self.error:
            raise self.error
        return self.result


TINY = Network(
    stops=(Stop("a", "Erster Halt", (50.0, 10.0)), Stop("b", "Zweiter Halt", (50.01, 10.02))),
    lines=(Line("l", "7", "tram", ((50.0, 10.0), (50.005, 10.01), (50.01, 10.02)), ("a", "b")),),
)


class DemoTransitTest(unittest.TestCase):
    def test_lines_run_through_their_stops_near_the_center(self):
        network = DemoTransit().network(HOME)
        self.assertEqual([line.name for line in network.lines], ["1", "4"])
        for line in network.lines:
            for stop_id in line.stops:
                stop = network.stop(stop_id)
                self.assertIsNotNone(stop)
                self.assertIn(stop.position, line.path)
                # alles innerhalb von gut zwei Kilometern um die Mitte
                self.assertLess(abs(stop.position[0] - HOME.latitude), 0.03)
                self.assertLess(abs(stop.position[1] - HOME.longitude), 0.04)

    def test_lines_cross_at_market(self):
        network = DemoTransit().network(HOME)
        self.assertTrue(all("demo:markt" in line.stops for line in network.lines))
        self.assertEqual(network.stop("demo:markt").position, (HOME.latitude, HOME.longitude))

    def test_follows_another_center(self):
        elsewhere = Location("Beispielburg", 48.0, 12.0)
        self.assertEqual(DemoTransit().network(elsewhere).stop("demo:markt").position, (48.0, 12.0))


class MapApiTest(unittest.TestCase):
    def test_network_as_lon_lat(self):
        stub = StubTransit(TINY)
        data = _client(stub).get("/api/map").json()
        self.assertEqual(stub.centers, [HOME])
        self.assertEqual(data["center"], {"name": "Musterstadt", "position": [10.0, 50.0]})
        self.assertTrue(data["configured"])
        self.assertIsNone(data["error"])
        self.assertEqual(data["stops"][1], {"id": "b", "name": "Zweiter Halt", "position": [10.02, 50.01], "lines": ["7"]})
        line = data["lines"][0]
        self.assertEqual(line["path"][1], [10.01, 50.005])
        self.assertEqual((line["from"], line["to"], line["kind"]), ("Erster Halt", "Zweiter Halt", "tram"))

    def test_without_source_only_center(self):
        data = _client().get("/api/map").json()
        self.assertFalse(data["configured"])
        self.assertEqual((data["stops"], data["lines"]), ([], []))
        self.assertEqual(data["center"]["position"], [10.0, 50.0])

    def test_source_error_is_reported(self):
        data = _client(StubTransit(error=TransitError("Dienst nicht erreichbar"))).get("/api/map").json()
        self.assertEqual(data["error"], "Dienst nicht erreichbar")
        self.assertEqual(data["lines"], [])


if __name__ == "__main__":
    unittest.main()

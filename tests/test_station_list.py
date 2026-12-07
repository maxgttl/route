"""Tests für die Bahnhofsliste von OpenStation: erfundene Daten, ohne Netzwerk."""

import json
import tempfile
import unittest
from io import BytesIO
from pathlib import Path
from urllib.error import HTTPError

from umweg.station_list import StationList, next_page, parse_page, search, unique_names
from umweg.trains import Station, TrainError


def _page(*places):
    """Eine erfundene NeTEx-Seite im Format von OpenStation."""
    body = "".join(
        f"""<StopPlace id="x{i}"><keyList>
              <KeyValue><Key>RIL</Key><Value>XX</Value></KeyValue>
              {''.join(f'<KeyValue><Key>EVA</Key><Value>{eva}</Value></KeyValue>' for eva in evas)}
            </keyList><Name lang="de">{name}</Name></StopPlace>"""
        for i, (name, *evas) in enumerate(places)
    )
    return f"""<?xml version="1.0" encoding="UTF-8"?>
<PublicationDelivery xmlns="http://www.netex.org.uk/netex"><dataObjects>{body}</dataObjects></PublicationDelivery>""".encode()


PAGE_1 = _page(("Musterstadt Hbf", "1000001", "1090001"), ("Musterstadt Ost", "1000003"))
PAGE_2 = _page(("Beispielburg", "1000002"), ("Münchhausen Hauptbahnhof", "1000007"))
STATIONS = [
    Station("1000001", "Musterstadt Hbf"),
    Station("1000003", "Musterstadt Ost"),
    Station("1000002", "Beispielburg"),
    Station("1000007", "Münchhausen Hauptbahnhof"),
    Station("1000008", "Altmusterstadt"),
]


class ParsingTest(unittest.TestCase):
    def test_page(self):
        self.assertEqual(
            parse_page(PAGE_1),
            [Station("1000001", "Musterstadt Hbf"), Station("1090001", "Musterstadt Hbf"), Station("1000003", "Musterstadt Ost")],
        )

    def test_broken_page(self):
        with self.assertRaises(TrainError):
            parse_page(b"<kaputt")

    def test_next_page_from_link_header(self):
        headers = {"link": '</netex?page=1&limit=100>; rel="prev", </netex?page=3&limit=100>; rel="next"'}
        self.assertEqual(next_page(headers), "/netex?page=3&limit=100")
        self.assertIsNone(next_page({"Link": '</netex?page=1&limit=100>; rel="first"'}))

    def test_one_entry_per_name_with_smallest_number(self):
        found = unique_names([Station("1090001", "Musterstadt Hbf"), Station("1000001", "Musterstadt Hbf")])
        self.assertEqual(found, [Station("1000001", "Musterstadt Hbf")])


class SearchTest(unittest.TestCase):
    def _names(self, query):
        return [s.name for s in search(STATIONS, query)]

    def test_prefix_and_hbf_first(self):
        self.assertEqual(self._names("muster")[:2], ["Musterstadt Hbf", "Musterstadt Ost"])
        self.assertIn("Altmusterstadt", self._names("muster"))

    def test_all_words_must_match(self):
        self.assertEqual(self._names("musterstadt ost"), ["Musterstadt Ost"])

    def test_umlauts_and_hauptbahnhof(self):
        self.assertEqual(self._names("Muenchhausen Hbf"), ["Münchhausen Hauptbahnhof"])
        self.assertEqual(self._names("münchhausen"), ["Münchhausen Hauptbahnhof"])

    def test_empty_query(self):
        self.assertEqual(search(STATIONS, " - "), [])


class FakeFetch:
    def __init__(self, fail=None):
        self.calls, self.fail = [], fail

    def __call__(self, url, headers):
        self.calls.append((url, headers))
        if self.fail:
            raise self.fail
        if "page=1" in url:
            return PAGE_1, {"Link": '</netex?page=2&limit=100>; rel="next"'}
        return PAGE_2, {"Link": '</netex?page=1&limit=100>; rel="first"'}


class StationListTest(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.path = Path(folder.name) / "stations.json"
        self.now = [1000.0]

    def _list(self, fetch, background=False):
        return StationList(
            lambda: ("id-erfunden", "key-erfunden"), fetch, self.path, lambda: self.now[0], background
        )

    def test_downloads_all_pages_and_saves_them(self):
        fetch = FakeFetch()
        found = self._list(fetch).search("Beispiel")
        self.assertEqual(found, [Station("1000002", "Beispielburg")])
        self.assertEqual(len(fetch.calls), 2)
        self.assertTrue(fetch.calls[1][0].endswith("/open-station/v1/netex?page=2&limit=100"))
        self.assertEqual(fetch.calls[0][1]["DB-Client-Id"], "id-erfunden")
        saved = json.loads(self.path.read_text(encoding="utf-8"))
        self.assertEqual(len(saved["stations"]), 4)

    def test_uses_saved_list_without_network(self):
        self._list(FakeFetch()).stations()
        fetch = FakeFetch()
        self.assertEqual(len(self._list(fetch).stations()), 4)
        self.assertEqual(fetch.calls, [])

    def test_old_list_is_used_while_refreshing(self):
        self._list(FakeFetch()).stations()
        self.now[0] += 31 * 24 * 3600
        fetch = FakeFetch()
        self.assertEqual(len(self._list(fetch).stations()), 4)
        self.assertEqual(len(fetch.calls), 2)

    def test_missing_subscription_is_explained_and_not_retried_at_once(self):
        fetch = FakeFetch(fail=HTTPError("u", 401, "Unauthorized", {}, BytesIO()))
        stations = self._list(fetch)
        with self.assertRaisesRegex(TrainError, "OpenStation"):
            stations.stations()
        with self.assertRaises(TrainError):
            stations.stations()
        self.assertEqual(len(fetch.calls), 1)

    def test_first_load_in_background_says_so(self):
        class Slow:
            def __call__(self, url, headers):
                raise AssertionError("wird in diesem Test nicht abgerufen")

        stations = self._list(Slow(), background=True)
        stations._start_download = lambda: None  # Hintergrund-Thread hier nicht starten
        with self.assertRaisesRegex(TrainError, "einmalig geladen"):
            stations.stations()


if __name__ == "__main__":
    unittest.main()

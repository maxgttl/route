"""Grundlegendes der API: Status, Schutz und Zugangsdaten."""

import unittest

from fastapi.testclient import TestClient

from route.api import Sources, create_app, demo_sources
from route.config import db_credentials


def client(sources=Sources(), base="http://127.0.0.1"):
    return TestClient(create_app(sources), base_url=base)


class ApiTest(unittest.TestCase):
    def test_reports_demo_mode(self):
        self.assertEqual(client(demo_sources()).get("/api/status").json(), {"demo": True})
        self.assertEqual(client().get("/api/status").json(), {"demo": False})

    def test_rejects_foreign_host_names(self):
        self.assertEqual(client(base="http://evil.example").get("/api/status").status_code, 400)

    def test_demo_has_home_in_the_search(self):
        data = client(demo_sources()).get("/api/journey/places?q=Zuh").json()
        self.assertEqual(data["places"][0]["id"], "home")


class CredentialsTest(unittest.TestCase):
    def test_reads_environment(self):
        self.assertEqual(db_credentials({"DB_CLIENT_ID": "a", "DB_API_KEY": "b"}), ("a", "b"))

    def test_missing_values_are_an_error(self):
        with self.assertRaises(OSError):
            db_credentials({"DB_CLIENT_ID": "a"})


if __name__ == "__main__":
    unittest.main()

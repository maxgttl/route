"""Grundlegendes der API: Status, Schutz und Zugangsdaten."""

import unittest
from unittest import mock

from fastapi.testclient import TestClient

from route.api import Sources, create_app, demo_sources
from route.config import db_credentials


def client(sources=Sources(), base="http://127.0.0.1"):
    return TestClient(create_app(sources), base_url=base)


class ApiTest(unittest.TestCase):
    def test_reports_demo_mode(self):
        status = client(demo_sources()).get("/api/status").json()
        self.assertEqual((status["demo"], sorted(status["location"])), (True, ["latitude", "longitude"]))
        self.assertEqual(client().get("/api/status").json(), {"demo": False})

    def test_rejects_foreign_host_names(self):
        self.assertEqual(client(base="http://evil.example").get("/api/status").status_code, 400)


CODE = "erfundener-testcode"


class AccessTest(unittest.TestCase):
    def test_locked_without_cookie(self):
        self.assertEqual(client(demo_sources(access_code=CODE)).get("/api/status").status_code, 401)

    def test_right_code_opens(self):
        web = client(demo_sources(access_code=CODE))
        response = web.post("/api/login", json={"code": CODE})
        self.assertEqual(response.status_code, 204)
        cookie = response.headers["set-cookie"]
        self.assertIn("HttpOnly", cookie)
        self.assertNotIn(CODE, cookie)
        self.assertEqual(web.get("/api/status").status_code, 200)

    def test_wrong_code(self):
        web = client(demo_sources(access_code=CODE))
        with mock.patch("route.api.time.sleep") as sleep:
            self.assertEqual(web.post("/api/login", json={"code": "falsch"}).status_code, 403)
        sleep.assert_called_once()
        self.assertEqual(web.get("/api/status").status_code, 401)

    def test_cookie_is_secure_outside_this_computer(self):
        web = client(demo_sources(access_code=CODE, hosts=None), base="https://route.example")
        self.assertIn("Secure", web.post("/api/login", json={"code": CODE}).headers["set-cookie"])

    def test_missing_or_short_code_keeps_everything_closed(self):
        for code in ("", "kurz"):
            with self.subTest(code=code):
                web = client(demo_sources(access_code=code))
                self.assertEqual(web.get("/api/status").status_code, 503)
                self.assertEqual(web.post("/api/login", json={"code": code}).status_code, 503)


class CredentialsTest(unittest.TestCase):
    def test_reads_environment(self):
        self.assertEqual(db_credentials({"DB_CLIENT_ID": "a", "DB_API_KEY": "b"}), ("a", "b"))

    def test_missing_values_are_an_error(self):
        with self.assertRaises(OSError):
            db_credentials({"DB_CLIENT_ID": "a"})


if __name__ == "__main__":
    unittest.main()

"""Gemeinsame Grundtypen. Einstellungen und Geheimnisse kommen aus Umgebungsvariablen (ADR 0001)."""

import os
from dataclasses import dataclass


@dataclass(frozen=True)
class Location:
    name: str
    latitude: float
    longitude: float


def db_credentials(environ=os.environ) -> tuple[str, str]:
    """Client-ID und API-Key für den DB API Marketplace (OpenBoards, OpenStation)."""
    client_id, api_key = environ.get("DB_CLIENT_ID", ""), environ.get("DB_API_KEY", "")
    if not client_id or not api_key:
        raise OSError("DB_CLIENT_ID und DB_API_KEY sind nicht gesetzt")
    return client_id, api_key

"""Einstieg für Vercel: Die Datei heißt `app.py` und enthält `app`, so erkennt Vercel die FastAPI-App.

Lokal wird sie nicht gebraucht (dafür `python -m umweg.api`).
"""

import os
import sys
import time
from pathlib import Path

# Vercel rechnet in UTC. Die App arbeitet mit deutscher Ortszeit.
os.environ["TZ"] = "Europe/Berlin"
time.tzset()
sys.path.insert(0, str(Path(__file__).parent / "src"))

from umweg.api import create_app, parse_codes, real_sources  # noqa: E402

# Ohne ACCESS_CODES bleibt alles gesperrt ("" statt None).
app = create_app(real_sources(access_codes=parse_codes(os.environ.get("ACCESS_CODES", "")), hosts=None))

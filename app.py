"""Einstieg für Vercel: Die Datei heißt `app.py` und enthält `app`, so erkennt Vercel die FastAPI-App.

Lokal wird sie nicht gebraucht (dafür `python -m route.api`).
"""

import os
import sys
import time
from pathlib import Path

# Vercel rechnet in UTC. Die App arbeitet mit deutscher Ortszeit.
os.environ["TZ"] = "Europe/Berlin"
time.tzset()
sys.path.insert(0, str(Path(__file__).parent / "src"))

from route.api import create_app, real_sources  # noqa: E402

# Ohne ACCESS_CODE bleibt alles gesperrt ("" statt None).
app = create_app(real_sources(access_code=os.environ.get("ACCESS_CODE", ""), hosts=None))

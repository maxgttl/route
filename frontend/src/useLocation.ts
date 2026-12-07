// Standort des Geräts: erst nach einem Tipp, danach beim Öffnen von selbst. Gespeichert wird nur,
// dass er erlaubt ist, nie die Position.
import { useCallback, useEffect, useState } from "react";
import type { JourneyPlace } from "./api";
import { type Position, herePlace } from "./start";

// Alter Name bleibt, sonst fragt die App wieder neu.
const KEY = "route.locate";
const wanted = () => {
  try {
    return localStorage.getItem(KEY) === "1";
  } catch {
    return false;
  }
};
const keep = (yes: boolean) => {
  try {
    if (yes) localStorage.setItem(KEY, "1");
    else localStorage.removeItem(KEY);
  } catch {
    /* dann wird beim nächsten Öffnen wieder gefragt */
  }
};

/** `demo`: der erfundene Standort im Demo-Modus; der echte wird dann nie abgefragt. */
export function useLocation(demo: Position | undefined) {
  const [here, setHere] = useState<JourneyPlace | null>(null);
  const [state, setState] = useState<"idle" | "searching" | "failed">("idle");

  const locate = useCallback(() => {
    const found = (position: Position) => {
      setHere(herePlace(position));
      setState("idle");
      keep(true);
    };
    if (demo) return found(demo);
    if (!navigator.geolocation) return setState("failed");
    setState("searching");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => found(coords),
      (error) => {
        // Abgelehnt: nicht wieder von selbst fragen.
        if (error.code === error.PERMISSION_DENIED) keep(false);
        setState("failed");
      },
      { timeout: 10_000, maximumAge: 60_000 },
    );
  }, [demo]);

  useEffect(() => {
    if (wanted()) locate();
    // Zurück in der App: Man ist vielleicht woanders.
    const again = () => {
      if (!document.hidden && wanted()) locate();
    };
    document.addEventListener("visibilitychange", again);
    return () => document.removeEventListener("visibilitychange", again);
  }, [locate]);

  return { here, locate, searching: state === "searching", failed: state === "failed" };
}

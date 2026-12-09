// Standort des Geräts: erst nach einem Tipp, danach beim Öffnen von selbst. Gespeichert wird nur,
// dass er erlaubt ist, nie die Position.
//
// Solange die App sichtbar ist, verfolgt der Browser den Standort (`watchPosition`). Ein neuer gilt
// erst ab 100 m (`movedFar` in start.ts): So springt er nicht um ein paar Meter hin und her. Eine Verbindung
// ab "Mein Standort" sucht die Ansicht erst ab 300 m neu (`followHere`). Im Hintergrund ruht alles (Akku).
import { useCallback, useEffect, useRef, useState } from "react";
import type { JourneyPlace } from "./api";
import { type Position, herePlace, movedFar } from "./start";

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
  // Die zuletzt übernommene (genaue) Position, zum Vergleichen
  const last = useRef<Position | null>(null);
  const watch = useRef<number | null>(null);

  const found = useCallback((position: Position) => {
    setState("idle");
    keep(true);
    if (!movedFar(last.current, position)) return;
    last.current = { latitude: position.latitude, longitude: position.longitude };
    setHere(herePlace(position));
  }, []);

  const stop = useCallback(() => {
    if (watch.current !== null) navigator.geolocation.clearWatch(watch.current);
    watch.current = null;
  }, []);

  const locate = useCallback(() => {
    if (demo) return found(demo);
    if (!navigator.geolocation) return setState("failed");
    if (watch.current !== null) {
      if (last.current) return; // läuft schon und kennt den Standort
      stop(); // noch nichts gefunden: neu anfragen
    }
    if (!last.current) setState("searching");
    watch.current = navigator.geolocation.watchPosition(
      ({ coords }) => found(coords),
      (error) => {
        // Abgelehnt: nicht wieder von selbst fragen.
        if (error.code === error.PERMISSION_DENIED) {
          keep(false);
          stop();
        }
        // Kurz kein Signal (Tunnel): den letzten Standort behalten
        if (!last.current) setState("failed");
      },
      { timeout: 15_000, maximumAge: 30_000 },
    );
  }, [demo, found, stop]);

  useEffect(() => {
    if (wanted()) locate();
    // Im Hintergrund nicht verfolgen; zurück in der App weiter (man ist vielleicht woanders).
    const again = () => {
      if (document.hidden) stop();
      else if (wanted()) locate();
    };
    document.addEventListener("visibilitychange", again);
    return () => {
      document.removeEventListener("visibilitychange", again);
      stop();
    };
  }, [locate, stop]);

  return { here, locate, searching: state === "searching", failed: state === "failed" };
}

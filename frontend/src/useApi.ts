import { useEffect, useState } from "react";

export type Load<T> =
  | { status: "loading" }
  | { status: "error"; message: string }
  | { status: "ready"; data: T };

/**
 * Lädt Daten beim Start und immer wieder, wenn sich `key` ändert (z. B. ein Zähler für
 * "Aktualisieren" oder der gewählte Ort). Mit `enabled = false` wird nichts geladen.
 */
const LOADING = { status: "loading" } as const;

export function useApi<T>(
  load: (signal: AbortSignal) => Promise<T>,
  key: string | number,
  enabled = true,
): Load<T> {
  // Das Ergebnis merkt sich, zu welchem `key` es gehört: Direkt nach einem Wechsel gilt das alte
  // nicht mehr (es könnte sogar eine andere Art Daten sein), bis der Effekt neu geladen hat.
  const [state, setState] = useState<{ key: string | number; load: Load<T> }>({ key, load: LOADING });

  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    setState({ key, load: LOADING });
    load(controller.signal)
      .then((data) => setState({ key, load: { status: "ready", data } }))
      .catch((error: Error) => {
        if (!controller.signal.aborted) setState({ key, load: { status: "error", message: error.message } });
      });
    return () => controller.abort();
    // `load` ändert sich mit `key`; deshalb genügt `key`.
  }, [key, enabled]); // eslint-disable-line react-hooks/exhaustive-deps

  return state.key === key ? state.load : LOADING;
}

/** Die aktuelle Uhrzeit, alle `intervalMs` neu (für Countdowns). */
export function useNow(intervalMs = 15_000): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const timer = setInterval(() => setNow(new Date()), intervalMs);
    return () => clearInterval(timer);
  }, [intervalMs]);
  return now;
}

/**
 * Behält beim Neuladen die letzten Daten, statt kurz "lädt …" zu zeigen.
 * Für Daten, die regelmäßig im Hintergrund aktualisiert werden (Züge).
 * `same` beschreibt, *was* geladen wird (z. B. die Strecke): Ändert es sich,
 * gelten die alten Daten nicht mehr, und es erscheint wieder "lädt …".
 */
export function useSticky<T>(state: Load<T>, same = ""): Load<T> {
  const [last, setLast] = useState<{ same: string; state: Load<T> }>({ same, state });
  useEffect(() => {
    if (state.status !== "loading") setLast({ same, state });
  }, [state]); // eslint-disable-line react-hooks/exhaustive-deps
  const keep = state.status === "loading" && last.same === same && last.state.status === "ready";
  return keep ? last.state : state;
}

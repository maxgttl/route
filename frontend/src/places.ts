// "Zuhause" und zuletzt gesuchte Orte bleiben nur in diesem Browser (ADR 0001).
import type { JourneyPlace } from "./api";

export type Saved = { home: JourneyPlace | null; recent: JourneyPlace[] };

const KEY = "route.places";
export const MAX_RECENT = 5;
const EMPTY: Saved = { home: null, recent: [] };

type Store = Pick<Storage, "getItem" | "setItem">;

const isPlace = (value: unknown): value is JourneyPlace => {
  const place = value as JourneyPlace | null;
  return (
    typeof place?.id === "string" && typeof place.name === "string" && typeof place.kind === "string" &&
    typeof place.latitude === "number" && typeof place.longitude === "number"
  );
};

/** Ohne Speicher (privates Fenster) oder mit kaputtem Inhalt: nichts gespeichert. */
export function loadSaved(store?: Store): Saved {
  try {
    const data = JSON.parse((store ?? localStorage).getItem(KEY) ?? "null");
    return {
      home: isPlace(data?.home) ? data.home : null,
      recent: Array.isArray(data?.recent) ? data.recent.filter(isPlace).slice(0, MAX_RECENT) : [],
    };
  } catch {
    return EMPTY;
  }
}

export function storeSaved(saved: Saved, store?: Store): void {
  try {
    (store ?? localStorage).setItem(KEY, JSON.stringify(saved));
  } catch {
    /* dann gilt es nur bis zum Neuladen */
  }
}

/** Der gewählte Ort steht vorn, jeder nur einmal. */
export const remember = (saved: Saved, place: JourneyPlace): Saved => ({
  ...saved,
  recent: [place, ...saved.recent.filter((other) => other.id !== place.id)].slice(0, MAX_RECENT),
});

/** Die Vorschläge im leeren Feld: Zuhause zuerst, dann die letzten Orte ohne Zuhause. */
export const suggestions = (saved: Saved): JourneyPlace[] =>
  saved.home ? [saved.home, ...saved.recent.filter((place) => place.id !== saved.home!.id)] : saved.recent;

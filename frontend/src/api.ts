// Beschreibt das JSON der API (siehe src/umweg/api.py).
import { type When, NOW, apiTime } from "./when";

export class ApiError extends Error {
  constructor(message: string, readonly status: number) {
    super(message);
  }
}

async function failure(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null);
  const message =
    typeof body?.detail === "string"
      ? body.detail
      : // Bei ungültigen Eingaben liefert FastAPI eine Liste; der Text darin ist nicht für Menschen gedacht.
        response.status === 422
        ? "Die Eingabe ist ungültig."
        : `Fehler ${response.status}`;
  return new ApiError(message, response.status);
}

async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw await failure(response);
  return response.json();
}

/** Suchtexte und Orte gehen im Anfragetext mit, nie in der Adresse (ADR 0003). */
async function post<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const response = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!response.ok) throw await failure(response);
  return (response.status === 204 ? undefined : await response.json()) as T;
}

export const login = (code: string) => post<void>("/api/login", { code });

export const loadStatus = (signal: AbortSignal) =>
  get<{ demo: boolean; location?: { latitude: number; longitude: number } }>("/api/status", signal);

// Karte: Positionen als [Länge, Breite], so wie MapLibre und GeoJSON sie erwarten.
export type LonLat = [number, number];
export type TransitStop = { id: string; name: string; position: LonLat; lines: string[] };
export type TransitLine = {
  id: string;
  name: string;
  kind: "tram" | "bus" | "train";
  path: LonLat[];
  stops: string[];
  from: string;
  to: string;
};
export type MapResponse = {
  center: { name: string; position: LonLat };
  configured: boolean; // false: noch keine Quelle für Haltestellen und Linien
  stops: TransitStop[];
  lines: TransitLine[];
  error: string | null;
};
export const loadMap = (signal: AbortSignal) => get<MapResponse>("/api/map", signal);

export type Station = { eva: string; name: string };
export type Connection = {
  id: string;
  line: string; // "ICE 579", "RE 4", "S 8"
  category: string;
  direction: string; // Endbahnhof
  departure: string; // Fahrplan, Ortszeit
  departure_actual: string | null; // Prognose; null = keine Echtzeitdaten
  delay: number; // Minuten
  platform: string;
  planned_platform: string;
  platform_changed: boolean;
  arrival: string | null; // nur mit Ziel
  arrival_actual: string | null;
  arrival_delay: number;
  arrival_platform: string;
  cancelled: boolean;
  stops: string[]; // Halte bis zum Ziel bzw. Endbahnhof
  reason: string; // Grund für Verspätung oder Ausfall, falls bekannt
};

/** Reiter unter Von und Bis: alles zusammen, Zug (DB-Tafel), Straßenbahn, zu Fuß, Rad. */
export type JourneyMode = "all" | "train" | "tram" | "walk" | "bike";

/** Ein Ort für Von und Nach. Der Server merkt sich nichts: Die Oberfläche schickt ihn vollständig mit. */
export type JourneyPlace = {
  id: string;
  name: string;
  kind: "station" | "stop" | "address" | "place" | "home";
  area: string;
  latitude: number;
  longitude: number;
};

/** `time`: Abfahrt dort (am Ausstieg Ankunft), Ortszeit; null = unbekannt */
export type Halt = { name: string; position: LonLat; time: string | null };

export type JourneyLeg = {
  mode: "walk" | "bike" | "tram" | "bus" | "train";
  start: string;
  end: string;
  minutes: number;
  from: string;
  to: string;
  line: string;
  direction: string;
  /** Bei Bus und Bahn: Einstieg, Halte dazwischen, Ausstieg */
  halts: Halt[];
  /** Verspätung in Minuten; null = keine Echtzeit (oder zu Fuß) */
  delay: number | null;
  arrival_delay: number | null;
  /** Gleis beim Einstieg, falls bekannt; `planned_track` nur bei einem Gleiswechsel */
  track?: string | null;
  planned_track?: string | null;
  path: LonLat[];
};

export type Journey = {
  mode: JourneyMode;
  leave: string;
  arrive: string;
  transfers: number;
  /** Verspätung der ersten bzw. Ankunft der letzten Fahrt in Minuten; null = keine Echtzeit */
  delay: number | null;
  arrival_delay: number | null;
  legs: JourneyLeg[];
};

export type JourneysResponse = {
  origin: JourneyPlace | null;
  destination: JourneyPlace | null;
  /** Passende Reiter; "train" nur, wenn beide Orte Bahnhöfe der DB sind. */
  modes: JourneyMode[];
  /** Die Bahnhöfe der DB für die Tafel unter "Zug" */
  stations: { from: Station; to: Station } | null;
  journeys: Journey[];
  /** Index des Vorschlags: früheste Ankunft */
  best: number | null;
  /** Nur bei "Alle": Arten ohne Verbindung, mit Grund */
  missing: { mode: JourneyMode; reason: string }[];
  error: string | null;
  /** Nur bei der Frage nach den Reitern (`loadTabs`): gleich die Verbindungen des ersten Reiters */
  first?: Pick<JourneysResponse, "journeys" | "best" | "missing" | "error"> & { mode: JourneyMode };
};

/** Von und Nach: zwei Orte aus der Suche. */
export type JourneyRoute = { from: JourneyPlace; to: JourneyPlace };

const body = (route: JourneyRoute) => ({ origin: route.from, destination: route.to });

/** Ohne `mode` nur Orte und passende Reiter (ohne Anfrage an Transitous). */
export const loadJourneys = (signal: AbortSignal, route: JourneyRoute, mode: Exclude<JourneyMode, "train">, shift = 0, when: When = NOW) =>
  post<JourneysResponse>("/api/journeys", { ...body(route), mode, shift, when: apiTime(when), arrive: when.arrive }, signal);

/** Orte und passende Reiter, dazu (außer bei der Zugtafel) schon die Verbindungen unter "Alle": eine Runde statt zwei. */
export const loadTabs = (signal: AbortSignal, route: JourneyRoute, when: When = NOW) =>
  post<JourneysResponse>("/api/journeys", { ...body(route), first: true, when: apiTime(when), arrive: when.arrive }, signal);

/** Ein Zug der DB-Tafel mit Halten, Zeiten und Strecke von Transitous (eine Verbindung oder `error`). */
export const loadTrainHalts = (signal: AbortSignal, route: JourneyRoute, connection: Connection) =>
  post<JourneysResponse>(
    "/api/journeys",
    {
      ...body(route),
      mode: "train",
      line: connection.line,
      at: connection.departure,
      actual: connection.departure_actual,
    },
    signal,
  );

export const loadJourneyPlaces = (query: string, near: JourneyPlace | null, signal: AbortSignal) =>
  post<{ places: JourneyPlace[]; error: string | null }>("/api/journey/places", { q: query, near }, signal);

export type TrainsResponse = {
  origin: Station | null;
  destination: Station | null;
  connections: Connection[];
  error: string | null;
  /** Ab wann die Tafel gilt (Ortszeit); mit `shift` früher oder später als jetzt. */
  start: string;
  /** Bei gewünschter Ankunft: bis wann die Züge ankommen; sonst null */
  until: string | null;
};

/** Eine eigene Suche: Abfahrten ab `origin`, mit `destination` nur Züge dorthin; `shift` blättert stundenweise. */
export function loadTrains(signal: AbortSignal, origin: Station, destination: Station | null, shift = 0, when: When = NOW) {
  const params = new URLSearchParams({ from: origin.eva, from_name: origin.name });
  if (destination) {
    params.set("to", destination.eva);
    params.set("to_name", destination.name);
  }
  if (shift) params.set("shift", String(shift));
  const at = apiTime(when);
  if (at) params.set("when", at);
  if (at && when.arrive) params.set("arrive", "true");
  return get<TrainsResponse>(`/api/trains?${params}`, signal);
}

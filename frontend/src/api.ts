// Beschreibt das JSON der API (siehe src/route/api.py).
async function failure(response: Response): Promise<Error> {
  const body = await response.json().catch(() => null);
  if (typeof body?.detail === "string") return new Error(body.detail);
  // Bei ungültigen Eingaben liefert FastAPI eine Liste; der Text darin ist nicht für Menschen gedacht.
  return new Error(
    response.status === 422 ? "Die Eingabe ist ungültig." : `Fehler ${response.status}`,
  );
}

async function get<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(path, { signal });
  if (!response.ok) throw await failure(response);
  return response.json();
}

export const loadStatus = (signal: AbortSignal) =>
  get<{ demo: boolean }>("/api/status", signal);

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

/** Ein Ort für Von und Nach; Koordinaten kennt nur die API, die Oberfläche schickt die ID. */
export type JourneyPlace = { id: string; name: string; kind: "station" | "stop" | "address" | "place" | "home"; area: string };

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
  path: LonLat[];
};

export type Journey = { mode: JourneyMode; leave: string; arrive: string; transfers: number; legs: JourneyLeg[] };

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
};

/** Von und Nach: zwei Orte aus der Suche, als ID. */
export type JourneyRoute = { from: string; to: string };

const routeParams = (route: JourneyRoute) => new URLSearchParams({ from: route.from, to: route.to });

/** Ohne `mode` nur Orte und passende Reiter (ohne Anfrage an Transitous). */
export function loadJourneys(signal: AbortSignal, route: JourneyRoute, mode?: Exclude<JourneyMode, "train">, shift = 0) {
  const params = routeParams(route);
  if (mode) params.set("mode", mode);
  if (shift) params.set("shift", String(shift));
  return get<JourneysResponse>(`/api/journeys?${params}`, signal);
}

/** Ein Zug der DB-Tafel mit Halten, Zeiten und Strecke von Transitous (eine Verbindung oder `error`). */
export function loadTrainHalts(signal: AbortSignal, route: JourneyRoute, connection: Connection) {
  const params = routeParams(route);
  params.set("mode", "train");
  params.set("line", connection.line);
  params.set("at", connection.departure);
  if (connection.departure_actual) params.set("actual", connection.departure_actual);
  return get<JourneysResponse>(`/api/journeys?${params}`, signal);
}

export const loadJourneyPlaces = (query: string, signal: AbortSignal) =>
  get<{ places: JourneyPlace[]; error: string | null }>(`/api/journey/places?${new URLSearchParams({ q: query })}`, signal);

export type TrainsResponse = {
  origin: Station | null;
  destination: Station | null;
  connections: Connection[];
  error: string | null;
  /** Ab wann die Tafel gilt (Ortszeit); mit `shift` früher oder später als jetzt. */
  start: string;
};

/** Eine eigene Suche: Abfahrten ab `origin`, mit `destination` nur Züge dorthin; `shift` blättert stundenweise. */
export function loadTrains(signal: AbortSignal, origin: Station, destination: Station | null, shift = 0) {
  const params = new URLSearchParams({ from: origin.eva, from_name: origin.name });
  if (destination) {
    params.set("to", destination.eva);
    params.set("to_name", destination.name);
  }
  if (shift) params.set("shift", String(shift));
  return get<TrainsResponse>(`/api/trains?${params}`, signal);
}

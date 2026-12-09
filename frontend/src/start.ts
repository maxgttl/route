// Logik der Startseite: Standort und was ein Tipp auf einen Favoriten sucht.
import type { JourneyPlace, JourneyRoute } from "./api";
import { isHere } from "./places";

export type Position = { latitude: number; longitude: number };

/** Der Standort als Ort für die Suche; gerundet auf etwa 10 m. */
export function herePlace({ latitude, longitude }: Position): JourneyPlace {
  const round = (value: number) => Math.round(value * 1e4) / 1e4;
  const [lat, lon] = [round(latitude), round(longitude)];
  return { id: `here:${lat},${lon}`, name: "Mein Standort", kind: "address", area: "", latitude: lat, longitude: lon };
}

/** Erst ab dieser Strecke (Meter) gilt man als woanders: Der Standort springt sonst ständig um ein paar Meter. */
const MOVED_METERS = 100;

/** Luftlinie in Metern (für kurze Strecken genau genug). */
export function meters(a: Position, b: Position): number {
  const rad = Math.PI / 180;
  const x = (b.longitude - a.longitude) * rad * Math.cos(((a.latitude + b.latitude) / 2) * rad);
  const y = (b.latitude - a.latitude) * rad;
  return Math.sqrt(x * x + y * y) * 6_371_000;
}

/** Ist man so weit gegangen, dass der Standort neu gelten soll? */
export const movedFar = (before: Position | null, now: Position, limit = MOVED_METERS) =>
  !before || meters(before, now) >= limit;

/** Eine gefundene Strecke ab "Mein Standort" wird erst ab dieser Strecke (Meter) neu gesucht. */
export const FOLLOW_METERS = 300;

/** Steht ein alter Standort (mehr als `FOLLOW_METERS` entfernt) in der Strecke, gilt jetzt der neue; sonst null. */
export function followHere(route: JourneyRoute, here: JourneyPlace): JourneyRoute | null {
  const follow = (place: JourneyPlace) => (isHere(place) && movedFar(place, here, FOLLOW_METERS) ? here : place);
  const next = { from: follow(route.from), to: follow(route.to) };
  return next.from === route.from && next.to === route.to ? null : next;
}

/** Von wo zu `target`? Das Feld Von, sonst der Standort, sonst Zuhause (außer man will dorthin). */
export function originFor(
  target: JourneyPlace,
  from: JourneyPlace | null,
  here: JourneyPlace | null,
  home: JourneyPlace | null,
): JourneyPlace | null {
  return [from, here, home].find((place) => place && place.id !== target.id) ?? null;
}

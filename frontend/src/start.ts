// Logik der Startseite: Standort, Gruß und was ein Tipp auf einen Favoriten sucht.
import type { JourneyPlace } from "./api";

export type Position = { latitude: number; longitude: number };

/** Der Standort als Ort für die Suche; gerundet auf etwa 10 m. */
export function herePlace({ latitude, longitude }: Position): JourneyPlace {
  const round = (value: number) => Math.round(value * 1e4) / 1e4;
  const [lat, lon] = [round(latitude), round(longitude)];
  return { id: `here:${lat},${lon}`, name: "Mein Standort", kind: "address", area: "", latitude: lat, longitude: lon };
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

export function greeting(hour: number): string {
  if (hour >= 5 && hour < 11) return "Guten Morgen";
  if (hour >= 11 && hour < 18) return "Hallo";
  return "Guten Abend";
}

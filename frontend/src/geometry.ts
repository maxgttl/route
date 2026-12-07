import type { JourneyLeg, LonLat } from "./api";
import type { SimStop } from "./simulation";

/*
 * Rechnen mit Linienzügen der Karte, ohne MapLibre (deshalb ohne Browser testbar).
 * Punkte sind [Länge, Breite] wie bei MapLibre; für kurze Strecken genügt der einfache Abstand.
 */

/** Punkt auf einem Linienzug nach Anteil `share` (0 bis 1) der Strecke. */
export function along(path: LonLat[], share: number): LonLat {
  if (path.length < 2) return path[0];
  const lengths = path.slice(1).map((point, i) => Math.hypot(point[0] - path[i][0], point[1] - path[i][1]));
  let rest = Math.max(0, Math.min(1, share)) * lengths.reduce((sum, length) => sum + length, 0);
  for (let i = 0; i < lengths.length; i++) {
    if (rest <= lengths[i] || i === lengths.length - 1) {
      const f = lengths[i] ? Math.min(rest / lengths[i], 1) : 0;
      return [path[i][0] + (path[i + 1][0] - path[i][0]) * f, path[i][1] + (path[i + 1][1] - path[i][1]) * f];
    }
    rest -= lengths[i];
  }
  return path.at(-1)!;
}

/** Index des Punktes auf `path`, der `point` am nächsten liegt. */
export function nearest(path: LonLat[], point: LonLat): number {
  let best = 0;
  path.forEach((p, i) => {
    if (Math.hypot(p[0] - point[0], p[1] - point[1]) < Math.hypot(path[best][0] - point[0], path[best][1] - point[1])) best = i;
  });
  return best;
}

/** Der Weg zwischen zwei Halten entlang der Linie (nicht quer durch die Stadt). */
export function between(path: LonLat[], from: LonLat, to: LonLat): LonLat[] {
  if (path.length < 2) return [from, to];
  const a = nearest(path, from);
  const b = nearest(path, to);
  const part = a <= b ? path.slice(a, b + 1) : path.slice(b, a + 1).reverse();
  return [from, ...part, to];
}

/** Wie der Punkt von einem Halt zum nächsten fährt: auf der Linie, beim Umstieg direkt. */
export function route(legs: JourneyLeg[], from: SimStop, to: SimStop): LonLat[] {
  if (!from.position || !to.position) return [];
  if (from.leg !== to.leg) return [from.position, to.position];
  const leg = legs[to.leg];
  if (leg.halts.length < 2) return leg.path.length > 1 ? leg.path : [from.position, to.position];
  return between(leg.path, from.position, to.position);
}

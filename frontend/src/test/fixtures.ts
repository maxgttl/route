import type { Journey, JourneyLeg, LonLat } from "../api";

/** Erfundene Testdaten: eine Straßenbahn durch Musterstadt und Wege drumherum. */

export const at = (hhmm: string) => `2030-03-05T${hhmm}:00`;

export function tram(start: string, names: string[], times: string[], path: LonLat[]): JourneyLeg {
  return {
    mode: "tram",
    start: at(start),
    end: at(times.at(-1)!),
    minutes: 0,
    from: names[0],
    to: names.at(-1)!,
    line: "4",
    direction: "Nordbad",
    halts: names.map((name, index) => ({ name, position: path[index * 2] ?? path.at(-1)!, time: at(times[index]) })),
    path,
    delay: null,
    arrival_delay: null,
  };
}

export function walk(start: string, end: string, from: string, to: string, path: LonLat[]): JourneyLeg {
  return { mode: "walk", start: at(start), end: at(end), minutes: 0, from, to, line: "", direction: "", halts: [], path, delay: null, arrival_delay: null };
}

export function journey(leave: string, arrive: string, mode: Journey["mode"] = "all", line = "1"): Journey {
  const leg: JourneyLeg = {
    mode: line ? "tram" : "walk",
    start: at(leave),
    end: at(arrive),
    minutes: 0,
    from: "Am Weiher",
    to: "Ostpark",
    line,
    direction: "",
    halts: [],
    path: [[10, 50], [10, 50.01]],
    delay: null,
    arrival_delay: null,
  };
  return { mode, leave: at(leave), arrive: at(arrive), transfers: 0, delay: null, arrival_delay: null, legs: [leg] };
}

/** Linie mit fünf Punkten; Halte liegen auf Punkt 0, 2 und 4. */
export const LINE: LonLat[] = [[10, 50], [10, 50.01], [10.01, 50.01], [10.02, 50.01], [10.02, 50.02]];

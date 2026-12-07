import { describe, expect, test } from "vitest";
import { at } from "../test/fixtures";
import { labelAnchor, liveIndex, nextHalt, stripLayout } from "./HaltStrip";

const now = (hhmm: string) => new Date(at(hhmm));

describe("liveIndex: wo der Zug jetzt ist", () => {
  const timed = [
    { name: "Musterstadt Hbf", time: at("12:00") },
    { name: "Musterstadt Ost", time: at("12:10") },
    { name: "Beispielburg", time: at("12:30") },
  ];

  test("vor der Abfahrt und nach der Ankunft: nirgends", () => {
    expect(liveIndex(timed, now("11:59"))).toBeNull();
    expect(liveIndex(timed, now("12:30"))).toBeNull();
  });

  test("nach den Zeiten der Halte", () => {
    expect(liveIndex(timed, now("12:05"))).toBe(0.5);
    expect(liveIndex(timed, now("12:20"))).toBe(1.5); // der zweite Abschnitt dauert doppelt so lang
  });

  test("ohne Zeiten dazwischen (DB-Tafel): gleichmäßig", () => {
    const board = [timed[0], { name: "Musterstadt Ost", time: null }, timed[2]];
    expect(liveIndex(board, now("12:15"))).toBe(1);
  });

  test("ohne Abfahrt oder Ankunft: unbekannt", () => {
    expect(liveIndex([{ name: "A", time: null }, timed[2]], now("12:15"))).toBeNull();
  });
});

describe("stripLayout: Namen oder nur Punkte", () => {
  test("genug Platz: alle Namen unter der Achse", () => {
    expect(stripLayout(900, 3)).toBe("names");
    expect(stripLayout(0, 11)).toBe("names"); // noch nicht gemessen
  });

  test("viele Halte: nur Punkte, auf dem Mac wie auf dem iPhone", () => {
    expect(stripLayout(900, 11)).toBe("dots");
    expect(stripLayout(340, 11)).toBe("dots");
  });
});

describe("nextHalt: der nächste Halt eines fahrenden Zuges", () => {
  test("zwischen zwei Halten: der vordere", () => {
    expect(nextHalt(2.4)).toBe(3);
    expect(nextHalt(0.1)).toBe(1);
  });

  test("nicht unterwegs: keiner", () => {
    expect(nextHalt(null)).toBeNull();
  });
});

describe("labelAnchor: Name ragt nicht über den Rand", () => {
  test("vorne links-, hinten rechtsbündig, sonst mittig", () => {
    expect(labelAnchor(0.1)).toBe("start");
    expect(labelAnchor(0.5)).toBe("center");
    expect(labelAnchor(0.9)).toBe("end");
  });
});

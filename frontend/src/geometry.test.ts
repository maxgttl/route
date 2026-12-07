import { describe, expect, test } from "vitest";
import { along, between, nearest, route } from "./geometry";
import { simStops } from "./simulation";
import { LINE, tram, walk } from "./test/fixtures";

describe("along: Punkt nach Anteil der Strecke", () => {
  const line = [[0, 0], [10, 0], [10, 10]] as [number, number][];

  test("Anfang, Mitte (Knick) und Ende", () => {
    expect(along(line, 0)).toEqual([0, 0]);
    expect(along(line, 0.5)).toEqual([10, 0]);
    expect(along(line, 1)).toEqual([10, 10]);
  });

  test("Werte außerhalb von 0 bis 1 bleiben auf der Strecke", () => {
    expect(along(line, -1)).toEqual([0, 0]);
    expect(along(line, 2)).toEqual([10, 10]);
  });
});

describe("between: Weg zwischen zwei Halten entlang der Linie", () => {
  test("vorwärts", () => {
    expect(nearest(LINE, [10.011, 50.01])).toBe(2);
    expect(between(LINE, LINE[0], LINE[2])).toEqual([LINE[0], LINE[0], LINE[1], LINE[2], LINE[2]]);
  });

  test("rückwärts (Rückfahrt auf derselben Linie)", () => {
    expect(between(LINE, LINE[4], LINE[2])).toEqual([LINE[4], LINE[4], LINE[3], LINE[2], LINE[2]]);
  });
});

describe("route: wie der Punkt der Simulation fährt", () => {
  const legs = [
    walk("07:00", "07:05", "Zuhause", "Am Weiher", [[9.99, 50], [9.995, 50.002], [10, 50]]),
    tram("07:06", ["Am Weiher", "Schulzentrum", "Markt"], ["07:06", "07:08", "07:10"], LINE),
  ];
  const stops = simStops(legs);

  test("Fußweg: den ganzen Weg", () => {
    expect(route(legs, stops[0], stops[1])).toEqual(legs[0].path);
  });

  test("Bahn: nur das Stück bis zum nächsten Halt, über die Punkte der Linie", () => {
    expect(route(legs, stops[2], stops[3])).toEqual([LINE[0], LINE[0], LINE[1], LINE[2], LINE[2]]);
  });

  test("Umstieg: direkt hinüber", () => {
    expect(route(legs, stops[1], stops[2])).toEqual([[10, 50], [10, 50]]);
  });
});

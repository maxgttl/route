import { describe, expect, test } from "vitest";
import type { Connection } from "../api";
import { at } from "../test/fixtures";
import { departed, stillWaiting } from "./trains";

const train = (departure: string, actual: string | null = null): Connection => ({
  id: departure, line: "RE 4", category: "RE", direction: "Beispielburg", departure, departure_actual: actual,
  delay: 0, platform: "1", planned_platform: "1", platform_changed: false, arrival: null, arrival_actual: null,
  arrival_delay: 0, arrival_platform: "", cancelled: false, stops: [], reason: "",
});
const now = (hhmm: string, seconds = 0) => new Date(new Date(at(hhmm)).getTime() + seconds * 1000);

describe("departed: Tafel und „Nächster Zug“ sagen dasselbe", () => {
  test("in der Abfahrtsminute noch nicht abgefahren", () => {
    expect(departed(train(at("12:00")), now("12:00", 30))).toBe(false);
    expect(stillWaiting([train(at("12:00"))], now("12:00", 30))).toHaveLength(1);
  });

  test("eine Minute danach abgefahren und nicht mehr der nächste Zug", () => {
    expect(departed(train(at("12:00")), now("12:01", 1))).toBe(true);
    expect(stillWaiting([train(at("12:00"))], now("12:01", 1))).toHaveLength(0);
  });

  test("Verspätung zählt", () => {
    expect(departed(train(at("12:00"), at("12:07")), now("12:05"))).toBe(false);
  });
});

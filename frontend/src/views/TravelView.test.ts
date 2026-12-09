import { describe, expect, it } from "vitest";
import type { JourneyPlace } from "../api";
import { routeHint } from "./TravelView";
import { trainCountdown } from "./TrainBoard";
import type { Connection } from "../api";
import { at } from "../test/fixtures";

const hbf: JourneyPlace = { id: "demo:hbf", name: "Musterstadt Hbf", kind: "station", area: "Musterstadt", latitude: 50, longitude: 10 };
const linden: JourneyPlace = { id: "demo:linden", name: "Lindenallee", kind: "stop", area: "Musterstadt", latitude: 50, longitude: 10 };

describe("routeHint", () => {
  it("schweigt, solange alles passt", () => {
    expect(routeHint({ from: hbf, to: null })).toBeNull();
    expect(routeHint({ from: null, to: null })).toBeNull();
    expect(routeHint({ from: hbf, to: linden })).toBeNull();
  });

  it("nennt denselben Ort", () => {
    expect(routeHint({ from: hbf, to: hbf })).toBe("Von und Bis sind derselbe Ort. Wähle ein anderes Ziel.");
  });
});

describe("trainCountdown", () => {
  const train: Connection = {
    id: "1", line: "S 8", category: "S", direction: "Beispielburg", departure: at("12:00"), departure_actual: null,
    delay: 0, platform: "1", planned_platform: "1", platform_changed: false, arrival: at("12:30"), arrival_actual: null,
    arrival_delay: 0, arrival_platform: "", cancelled: false, stops: [], reason: "",
  };
  it("vor der Abfahrt ein Countdown, danach unterwegs, nach der Ankunft abgefahren", () => {
    expect(trainCountdown(train, new Date(at("11:55")))).toBe("in 5 Min");
    expect(trainCountdown(train, new Date(at("12:00")))).toBe("jetzt");
    expect(trainCountdown(train, new Date(at("12:15")))).toBe("unterwegs");
    expect(trainCountdown(train, new Date(at("12:45")))).toBe("abgefahren");
  });
});

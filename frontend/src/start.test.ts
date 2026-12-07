import { describe, expect, it } from "vitest";
import type { JourneyPlace } from "./api";
import { greeting, herePlace, originFor } from "./start";

const place = (id: string): JourneyPlace => ({ id, name: id, kind: "stop", area: "", latitude: 50, longitude: 10 });

describe("Startseite", () => {
  it("rundet den Standort", () => {
    expect(herePlace({ latitude: 50.123456, longitude: 10.987654 }).id).toBe("here:50.1235,10.9877");
  });

  it("nimmt Von, dann den Standort, dann Zuhause", () => {
    const [target, from, here, home] = ["t", "f", "s", "h"].map(place);
    expect(originFor(target, from, here, home)).toBe(from);
    expect(originFor(target, null, here, home)).toBe(here);
    expect(originFor(target, null, null, home)).toBe(home);
    expect(originFor(home, null, null, home)).toBeNull();
    expect(originFor(from, from, here, home)).toBe(here);
  });

  it("grüßt nach der Uhrzeit", () => {
    expect([7, 13, 22, 3].map(greeting)).toEqual(["Guten Morgen", "Hallo", "Guten Abend", "Guten Abend"]);
  });
});

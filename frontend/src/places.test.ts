import { describe, expect, it } from "vitest";
import type { JourneyPlace } from "./api";
import { MAX_RECENT, loadSaved, remember, storeSaved, suggestions } from "./places";

const place = (id: string): JourneyPlace => ({ id, name: id, kind: "stop", area: "", latitude: 50, longitude: 10 });

function memory(value: string | null = null) {
  return { value, getItem() { return this.value; }, setItem(_: string, next: string) { this.value = next; } };
}

describe("gespeicherte Orte", () => {
  it("behält die neuesten zuerst, ohne Doppelte", () => {
    let saved = loadSaved(memory());
    for (const id of ["a", "b", "c", "d", "e", "f", "b"]) saved = remember(saved, place(id));
    expect(saved.recent.map((p) => p.id)).toEqual(["b", "f", "e", "d", "c"]);
    expect(saved.recent).toHaveLength(MAX_RECENT);
  });

  it("zeigt Zuhause zuerst und nicht doppelt", () => {
    const saved = { home: place("h"), recent: [place("a"), place("h")] };
    expect(suggestions(saved).map((p) => p.id)).toEqual(["h", "a"]);
  });

  it("schreibt und liest", () => {
    const store = memory();
    storeSaved({ home: place("h"), recent: [] }, store);
    expect(loadSaved(store).home?.id).toBe("h");
  });

  it("verwirft kaputten Inhalt", () => {
    expect(loadSaved(memory("{kaputt"))).toEqual({ home: null, recent: [] });
    expect(loadSaved(memory('{"home":{"id":1},"recent":[null]}'))).toEqual({ home: null, recent: [] });
  });
});

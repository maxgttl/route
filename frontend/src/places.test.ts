import { describe, expect, it } from "vitest";
import type { JourneyPlace } from "./api";
import { MAX_RECENT, addFavorite, loadSaved, recentOnly, remember, removeFavorite, storeSaved, suggestions } from "./places";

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

  it("zeigt Zuhause, dann Favoriten, dann Zuletzt, keinen doppelt", () => {
    const saved = { home: place("h"), recent: [place("a"), place("h"), place("u")], favorites: [{ label: "Uni", icon: "uni" as const, place: place("u") }] };
    expect(suggestions(saved).map((p) => p.id)).toEqual(["h", "u", "a"]);
  });

  it("schreibt und liest", () => {
    const store = memory();
    storeSaved({ home: place("h"), recent: [], favorites: [] }, store);
    expect(loadSaved(store).home?.id).toBe("h");
  });

  it("verwirft kaputten Inhalt", () => {
    expect(loadSaved(memory("{kaputt"))).toEqual({ home: null, recent: [], favorites: [] });
    expect(loadSaved(memory('{"home":{"id":1},"recent":[null]}'))).toEqual({ home: null, recent: [], favorites: [] });
  });

  it("fügt Favoriten hinzu, ersetzt und entfernt sie", () => {
    const store = memory();
    let saved = addFavorite(loadSaved(store), { label: "Uni", icon: "uni", place: place("u") });
    saved = addFavorite(saved, { label: "Campus", icon: "star", place: place("u") });
    storeSaved(saved, store);
    expect(loadSaved(store).favorites.map((f) => f.label)).toEqual(["Campus"]);
    expect(removeFavorite(saved, "u").favorites).toEqual([]);
  });

  it("merkt sich den Standort nicht und zeigt Favoriten nicht unter Zuletzt", () => {
    let saved = remember(loadSaved(memory()), place("here:50,10"));
    expect(saved.recent).toEqual([]);
    for (const id of ["a", "u", "h"]) saved = remember(saved, place(id));
    saved = addFavorite({ ...saved, home: place("h") }, { label: "Uni", icon: "uni", place: place("u") });
    expect(recentOnly(saved).map((p) => p.id)).toEqual(["a"]);
  });

  it("lässt einen geänderten Favoriten an seiner Stelle", () => {
    const favorite = (id: string, label = id) => ({ label, icon: "star" as const, place: place(id) });
    let saved = addFavorite(addFavorite(loadSaved(memory()), favorite("a")), favorite("b"));
    saved = addFavorite(saved, favorite("a", "neu"));
    expect(saved.favorites.map((f) => f.label)).toEqual(["neu", "b"]);
  });
});

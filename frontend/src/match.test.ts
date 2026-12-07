import { describe, expect, it } from "vitest";
import { matches } from "./match";

describe("eigene Orte beim Tippen", () => {
  it("findet jedes Wort, egal in welchem Text", () => {
    expect(matches("zu", ["Zuhause", "Lindenallee 12"])).toBe(true);
    expect(matches("linden 12", ["Zuhause", "Lindenallee 12"])).toBe(true);
    expect(matches("markt", ["Zuhause", "Lindenallee 12"])).toBe(false);
    expect(matches("  ", ["Zuhause"])).toBe(false);
  });
});

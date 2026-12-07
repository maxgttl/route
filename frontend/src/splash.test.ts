import { describe, expect, it } from "vitest";
import { SHOWN_MS, remaining } from "./splash";

describe("Startanimation", () => {
  it("wartet nur den Rest und nie bei reduzierter Bewegung", () => {
    expect(remaining(500, false)).toBe(SHOWN_MS - 500);
    expect(remaining(5000, false)).toBe(0);
    expect(remaining(0, true)).toBe(0);
  });
});

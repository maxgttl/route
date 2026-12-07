import { describe, expect, test } from "vitest";
import { journey } from "../test/fixtures";
import { journeyTags, journeyTitle } from "./Trip";

describe("journeyTags: was am schnellsten ist", () => {
  test("früheste Ankunft ist auch die kürzeste Fahrt: nur eine Markierung", () => {
    const early = journey("07:00", "07:16");
    const later = journey("07:10", "07:30");
    const tags = journeyTags([early, later], early);
    expect([...tags.entries()]).toEqual([[early, "Am schnellsten da"]]);
  });

  test("eine spätere, aber kürzere Fahrt heißt „Kürzeste Fahrt“", () => {
    const slow = journey("07:00", "07:30"); // 30 Min, aber zuerst da
    const quick = journey("07:20", "07:35"); // 15 Min
    const tags = journeyTags([slow, quick], slow);
    expect(tags.get(slow)).toBe("Am schnellsten da");
    expect(tags.get(quick)).toBe("Kürzeste Fahrt");
  });

  test("gleich lang: keine zweite Markierung, egal in welcher Reihenfolge", () => {
    const a = journey("07:00", "07:10");
    const b = journey("07:10", "07:20");
    expect(journeyTags([a, b], a).size).toBe(1);
    expect(journeyTags([b, a], a).size).toBe(1);
  });

  test("ohne Vorschlag: nur die kürzeste", () => {
    const a = journey("07:00", "07:30");
    const b = journey("07:05", "07:15");
    expect([...journeyTags([a, b]).values()]).toEqual(["Kürzeste Fahrt"]);
  });
});

test("journeyTitle: Linien oder die Art", () => {
  expect(journeyTitle(journey("07:00", "07:10", "all", "4"))).toBe("4");
  expect(journeyTitle(journey("07:00", "07:10", "walk", ""))).toBe("Zu Fuß");
});

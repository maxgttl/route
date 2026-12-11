import { describe, expect, it } from "vitest";
import { NOW, apiTime, dayName, lastDay, quickDays, whenLabel } from "./when";

const now = new Date(2030, 2, 5, 20, 30); // Dienstag, 5. März 2030

describe("eigene Uhrzeit", () => {
  it("benennt Tage kurz", () => {
    expect(dayName("2030-03-05", now)).toBe("heute");
    expect(dayName("2030-03-06", now)).toBe("morgen");
    expect(dayName("2030-03-07", now)).toBe("Do 7.3.");
  });

  it("schlägt heute und die drei Tage danach vor, auch über das Monatsende", () => {
    expect(quickDays(new Date(2030, 2, 30, 12))).toEqual(["2030-03-30", "2030-03-31", "2030-04-01", "2030-04-02"]);
  });

  it("beschriftet den Knopf", () => {
    expect(whenLabel(NOW, now)).toBe("Jetzt");
    expect(whenLabel({ at: "2030-03-05T21:15", arrive: false }, now)).toBe("Ab 21:15");
    expect(whenLabel({ at: "2030-03-06T07:45", arrive: true }, now)).toBe("An morgen 07:45");
  });

  it("schickt Ortszeit mit Sekunden an die API", () => {
    expect(apiTime(NOW)).toBeNull();
    expect(apiTime({ at: "2030-03-06T07:45", arrive: true })).toBe("2030-03-06T07:45:00");
  });
});

describe("lastDay", () => {
  it("liegt 60 Tage voraus, auch über Monatsgrenzen", () => {
    expect(lastDay(new Date(2030, 2, 5, 23, 50))).toBe("2030-05-04");
  });
});

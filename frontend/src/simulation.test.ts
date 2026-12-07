import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";
import { SIM_END, SIM_HOLD, SIM_MOVE, nextStep, prefersCalm, simStops, startStepper, stepDelay } from "./simulation";
import { LINE, tram, walk } from "./test/fixtures";

describe("simStops: die Halte der Simulation", () => {
  const legs = [
    walk("07:00", "07:05", "Zuhause", "Am Weiher", [[9.99, 50], [10, 50]]),
    tram("07:06", ["Am Weiher", "Schulzentrum", "Markt"], ["07:06", "07:08", "07:10"], LINE),
  ];

  test("Fußweg mit Anfang und Ende, die Bahn mit jedem Halt", () => {
    const stops = simStops(legs);
    expect(stops.map((stop) => [stop.leg, stop.halt, stop.name])).toEqual([
      [0, 0, "Zuhause"],
      [0, 1, "Am Weiher"],
      [1, 0, "Am Weiher"],
      [1, 1, "Schulzentrum"],
      [1, 2, "Markt"],
    ]);
  });

  test("Zeiten und Lage kommen mit", () => {
    const stops = simStops(legs);
    expect(stops[0].time).toBe("2030-03-05T07:00:00");
    expect(stops[3]).toMatchObject({ time: "2030-03-05T07:08:00", position: [10.01, 50.01] });
  });

  test("Halte aus der DB-Tafel haben keine Lage (keine Strecke)", () => {
    const board = { ...tram("07:06", ["A", "B"], ["07:06", "07:20"], LINE), path: [] };
    expect(simStops([board]).map((stop) => stop.position)).toEqual([null, null]);
  });
});

test("ohne Browser wünscht niemand weniger Bewegung", () => {
  expect(prefersCalm()).toBe(false);
});

describe("Takt: von Halt zu Halt", () => {
  test("weiter, nach dem Ziel wieder von vorn", () => {
    expect([0, 1, 2].map((step) => nextStep(step, 3))).toEqual([1, 2, 0]);
  });

  test("an jedem Halt kurz, am Ziel länger", () => {
    expect(stepDelay(0, 3)).toBe(SIM_MOVE + SIM_HOLD);
    expect(stepDelay(1, 3)).toBe(SIM_MOVE + SIM_HOLD);
    expect(stepDelay(2, 3)).toBe(SIM_MOVE + SIM_END);
  });
});

describe("startStepper mit simulierter Uhr", () => {
  // Statt echter Sekunden spult der Test die Zeit selbst vor: schnell und immer gleich.
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const hold = SIM_MOVE + SIM_HOLD; // 1,6 s an einem Halt
  const end = SIM_MOVE + SIM_END; // 3,1 s am Ziel

  test("drei Halte: 1, 2, Pause am Ziel, dann wieder 0", () => {
    const steps: number[] = [];
    startStepper(3, (step) => steps.push(step));
    expect(steps).toEqual([]); // beginnt still bei 0

    vi.advanceTimersByTime(hold - 1);
    expect(steps).toEqual([]); // eine Millisekunde zu früh
    vi.advanceTimersByTime(1);
    expect(steps).toEqual([1]);

    vi.advanceTimersByTime(hold);
    expect(steps).toEqual([1, 2]);

    vi.advanceTimersByTime(hold); // am Ziel reicht die kurze Pause nicht
    expect(steps).toEqual([1, 2]);
    vi.advanceTimersByTime(end - hold);
    expect(steps).toEqual([1, 2, 0]);

    vi.advanceTimersByTime(hold);
    expect(steps).toEqual([1, 2, 0, 1]);
  });

  test("Anhalten: danach kommt kein Schritt mehr", () => {
    const steps: number[] = [];
    const stop = startStepper(3, (step) => steps.push(step));
    vi.advanceTimersByTime(hold);
    stop();
    vi.advanceTimersByTime(60_000);
    expect(steps).toEqual([1]);
    expect(vi.getTimerCount()).toBe(0); // keine Uhr läuft weiter
  });

  test("nur ein Halt: nichts zu fahren, keine Uhr", () => {
    const steps: number[] = [];
    startStepper(1, (step) => steps.push(step));
    vi.advanceTimersByTime(60_000);
    expect(steps).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });
});

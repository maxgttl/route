import { useEffect, useMemo, useState } from "react";
import type { JourneyLeg, LonLat } from "./api";

/**
 * Simulation von Halt zu Halt: Ein Takt springt alle paar Augenblicke zum nächsten Halt einer
 * Verbindung, am Ende kurze Pause, dann von vorn. Achse und Karte zeigen denselben Schritt.
 *
 * Beispiel Straßenbahn Am Weiher → Markt: Schritte 0 (Am Weiher), 1 (Schulzentrum), 2 (Markt).
 * Fuß- und Radwege haben nur Anfang und Ende.
 */

/** So lange fährt der Punkt von einem Halt zum nächsten (ms); die Achse nutzt denselben Wert in CSS. */
export const SIM_MOVE = 900;
/** So lange bleibt er an einem Halt stehen */
export const SIM_HOLD = 700;
/** Pause am Ziel, bevor es von vorn beginnt */
export const SIM_END = 2200;

export type SimStop = {
  /** Abschnitt der Verbindung */
  leg: number;
  /** Halt im Abschnitt; bei Fuß und Rad 0 (Anfang) und 1 (Ende) */
  halt: number;
  name: string;
  time: string | null;
  position: LonLat | null;
};

/** Alle Halte einer Verbindung der Reihe nach, über alle Abschnitte. */
export function simStops(legs: JourneyLeg[]): SimStop[] {
  return legs.flatMap((leg, index) => {
    if (leg.halts.length >= 2) {
      return leg.halts.map((halt, number) => ({
        leg: index,
        halt: number,
        name: halt.name,
        time: halt.time,
        position: leg.path.length ? halt.position : null,
      }));
    }
    return [
      { leg: index, halt: 0, name: leg.from, time: leg.start, position: leg.path[0] ?? null },
      { leg: index, halt: 1, name: leg.to, time: leg.end, position: leg.path.at(-1) ?? null },
    ];
  });
}

/** Will das System weniger Bewegung? Dann läuft nichts von selbst. */
export function prefersCalm(): boolean {
  return typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** Der Schritt nach `step`: weiter zum nächsten Halt, nach dem Ziel wieder von vorn. */
export function nextStep(step: number, count: number): number {
  return step >= count - 1 ? 0 : step + 1;
}

/** So lange bleibt der Takt auf `step` (ms): hinfahren und kurz halten, am Ziel länger. */
export function stepDelay(step: number, count: number): number {
  return SIM_MOVE + (step >= count - 1 ? SIM_END : SIM_HOLD);
}

/**
 * Startet den Takt bei Schritt 0 und meldet jeden neuen Schritt an `onStep`.
 * Gibt eine Funktion zurück, die ihn anhält. Ohne React, damit er sich mit einer simulierten Uhr testen lässt.
 */
export function startStepper(count: number, onStep: (step: number) => void): () => void {
  if (count < 2) return () => {};
  let current = 0;
  let timer: ReturnType<typeof setTimeout>;
  const advance = () => {
    current = nextStep(current, count);
    onStep(current);
    timer = setTimeout(advance, stepDelay(current, count));
  };
  timer = setTimeout(advance, stepDelay(current, count));
  return () => clearTimeout(timer);
}

/** Der aktuelle Schritt (0 … count-1) oder null, wenn die Simulation steht. */
export function useStepper(count: number, running: boolean, key: string): number | null {
  const [step, setStep] = useState(0);
  useEffect(() => {
    setStep(0);
    if (!running) return;
    return startStepper(count, setStep);
  }, [count, running, key]);
  return running && count >= 2 ? step : null;
}

/** Simulation einer ganzen Verbindung: die Halte und wo sie gerade ist. */
export function useJourneySim(legs: JourneyLeg[], running: boolean) {
  const stops = useMemo(() => simStops(legs), [legs]);
  const key = useMemo(() => legs.map((leg) => leg.start + leg.line).join("|"), [legs]);
  const step = useStepper(stops.length, running, key);
  return { stops, step, at: step === null ? null : stops[step] };
}

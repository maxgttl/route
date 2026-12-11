// Eigene Uhrzeit statt "jetzt": als Abfahrt oder als gewünschte Ankunft.
// Zeiten als Text in Ortszeit ("2030-03-06T07:45"), so wie <input type="date"> und "time" sie liefern.

export type When = {
  /** null = jetzt */
  at: string | null;
  /** true: `at` ist die gewünschte Ankunft */
  arrive: boolean;
};

export const NOW: When = { at: null, arrive: false };

const pad = (n: number) => String(n).padStart(2, "0");
const WEEKDAYS = ["So", "Mo", "Di", "Mi", "Do", "Fr", "Sa"];

/** "2030-03-06" für ein Datum in Ortszeit */
export const dayOf = (date: Date) => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
/** "07:45" */
export const timeOf = (date: Date) => `${pad(date.getHours())}:${pad(date.getMinutes())}`;

const addDays = (date: Date, days: number) => new Date(date.getFullYear(), date.getMonth(), date.getDate() + days);

/** Kurzer Name eines Tages: "heute", "morgen" oder "Mi 10.3." */
export function dayName(day: string, now: Date): string {
  if (day === dayOf(now)) return "heute";
  if (day === dayOf(addDays(now, 1))) return "morgen";
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(year, month - 1, date);
  return `${WEEKDAYS[value.getDay()]} ${value.getDate()}.${value.getMonth() + 1}.`;
}

/** So weit voraus nimmt die API eine eigene Uhrzeit an (`AHEAD_DAYS` in src/umweg/api.py). */
export const AHEAD_DAYS = 60;

/** Der letzte Tag, den man wählen kann. */
export const lastDay = (now: Date) => dayOf(addDays(now, AHEAD_DAYS));

/** Die Tage zur schnellen Wahl: heute, morgen und die zwei danach. */
export const quickDays = (now: Date) => [0, 1, 2, 3].map((n) => dayOf(addDays(now, n)));

/** Was über den Verbindungen steht: "Jetzt", "Ab 07:45", "An morgen 07:45" */
export function whenLabel(when: When, now: Date): string {
  if (!when.at) return "Jetzt";
  const [day, time] = when.at.split("T");
  const name = dayName(day, now);
  return `${when.arrive ? "An" : "Ab"} ${name === "heute" ? "" : `${name} `}${time}`;
}

/** Für die API: mit Sekunden, ohne Zone (Ortszeit). */
export const apiTime = (when: When) => (when.at ? `${when.at}:00` : null);

const WEEKDAY = new Intl.DateTimeFormat("de-DE", { weekday: "short" });
const NUMBER = new Intl.NumberFormat("de-DE", { maximumFractionDigits: 1 });

function parseDay(iso: string): Date {
  const [year, month, day] = iso.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function daysFromToday(date: Date): number {
  const today = new Date();
  const start = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((date.getTime() - start.getTime()) / 86_400_000);
}

/** "2030-03-05" -> "Heute" / "Mi." */
export function weekday(iso: string): string {
  const date = parseDay(iso.slice(0, 10));
  return daysFromToday(date) === 0 ? "Heute" : WEEKDAY.format(date);
}

export const hourLabel = (iso: string) => `${new Date(iso).getHours()}`.padStart(2, "0");
export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });
export const degrees = (value: number) => `${Math.round(value)}°`;
export const decimal = (value: number) => NUMBER.format(value);

const COMPASS = ["N", "NO", "O", "SO", "S", "SW", "W", "NW"];
/** Windrichtung in Grad -> "NW" (der Wind kommt aus dieser Richtung). */
export const compass = (degrees: number) => COMPASS[Math.round(degrees / 45) % 8];

export function uvLabel(index: number): string {
  if (index < 3) return "niedrig";
  if (index < 6) return "mäßig";
  if (index < 8) return "hoch";
  if (index < 11) return "sehr hoch";
  return "extrem";
}

/** Minuten bis zu einem Zeitpunkt (abgerundet, negativ = vorbei). */
const minutesUntil = (iso: string, now: Date) =>
  Math.floor((new Date(iso).getTime() - now.getTime()) / 60_000);

/** "jetzt", "in 8 Min", "in 1 Std 5 Min" */
export function countdown(iso: string, now: Date): string {
  const minutes = minutesUntil(iso, now);
  if (minutes <= 0) return "jetzt";
  if (minutes < 60) return `in ${minutes} Min`;
  const rest = minutes % 60;
  return `in ${Math.floor(minutes / 60)} Std${rest ? ` ${rest} Min` : ""}`;
}

/** Dauer zwischen zwei Zeitpunkten: "17 Min" oder "1 Std 5 Min" */
export function duration(from: string, to: string): string {
  const minutes = Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000);
  if (minutes < 60) return `${minutes} Min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} Std${rest ? ` ${rest} Min` : ""}`;
}

export const clock = (iso: string) =>
  new Date(iso).toLocaleTimeString("de-DE", { hour: "2-digit", minute: "2-digit" });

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

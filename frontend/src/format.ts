// Einmal gebaut statt bei jedem Aufruf (toLocaleTimeString baut sonst jedes Mal einen neuen Formatierer)
const TIME = new Intl.DateTimeFormat("de-DE", { hour: "2-digit", minute: "2-digit" });
export const clock = (iso: string) => TIME.format(new Date(iso));

/** Minuten bis zu einem Zeitpunkt (abgerundet, negativ = vorbei). */
const minutesUntil = (iso: string, now: Date) =>
  Math.floor((new Date(iso).getTime() - now.getTime()) / 60_000);

/** "jetzt", "in 8 Min", "in 1 Std 5 Min" */
export function countdown(iso: string, now: Date): string {
  const minutes = minutesUntil(iso, now);
  return minutes <= 0 ? "jetzt" : `in ${minutesText(minutes)}`;
}

/** Dauer zwischen zwei Zeitpunkten: "17 Min" oder "1 Std 5 Min" */
export function duration(from: string, to: string): string {
  return minutesText(Math.round((new Date(to).getTime() - new Date(from).getTime()) / 60_000));
}

/** "17 Min" oder "1 Std 5 Min" */
function minutesText(minutes: number): string {
  if (minutes < 60) return `${minutes} Min`;
  const rest = minutes % 60;
  return `${Math.floor(minutes / 60)} Std${rest ? ` ${rest} Min` : ""}`;
}

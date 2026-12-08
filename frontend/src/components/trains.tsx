import type { Connection } from "../api";
import { clock } from "../format";

/** Ab 3 Minuten gilt ein Zug (oder eine Bahn) als verspätet und steht in Rot da. */
export const LATE_FROM = 3;

/** Verspätung aus der Echtzeit: null (unbekannt) und kleine zählen nicht. */
export const isLate = (minutes: number | null) => minutes !== null && minutes >= LATE_FROM;

export type TrainStatus = "ok" | "late" | "cancelled";

export function statusOf(connection: Connection): TrainStatus {
  if (connection.cancelled) return "cancelled";
  return connection.delay >= LATE_FROM ? "late" : "ok";
}

/**
 * Züge, die laut Prognose noch nicht abgefahren sind. Die Daten kommen nur jede Minute;
 * so verschwindet ein abgefahrener Zug trotzdem sofort.
 */
export function stillWaiting(connections: Connection[], now: Date): Connection[] {
  return connections.filter((c) => !departed(c, now));
}

/**
 * Abgefahren erst eine Minute nach der (erwarteten) Abfahrt: So lange steht der Zug noch oben als
 * "Nächster Zug" mit "jetzt", und die Tafel sagt dasselbe statt schon "abgefahren".
 */
export function departed(connection: Connection, now: Date): boolean {
  return new Date(connection.departure_actual ?? connection.departure).getTime() < now.getTime() - 60_000;
}

/** Linie als Pille: Fernverkehr gefüllt, Nahverkehr mit Rand. */
export function LinePill({ connection }: { connection: Connection }) {
  const long = ["ICE", "IC", "EC", "ECE", "RJ", "RJX", "NJ", "EN", "TGV", "FLX"].includes(connection.category);
  return <span className={long ? "pill long" : "pill"}>{connection.line}</span>;
}

/** "pünktlich", "+7" oder "fällt aus", farbig nur, wenn es etwas bedeutet. */
export function TrainState({ connection }: { connection: Connection }) {
  const status = statusOf(connection);
  const text =
    status === "cancelled" ? "fällt aus" : connection.delay > 0 ? `+${connection.delay}` : connection.departure_actual ? "pünktlich" : "";
  return (
    <span className="state" data-status={status}>
      {text}
    </span>
  );
}

/** Uhrzeit laut Fahrplan; bei Verspätung die neue Zeit daneben. */
export function TimeCell({ planned, actual, delay, cancelled }: { planned: string; actual: string | null; delay: number; cancelled: boolean }) {
  return (
    <span className="time-cell">
      <span className="time" data-struck={cancelled || undefined}>
        {clock(planned)}
      </span>
      {!cancelled && delay > 0 && actual && (
        <span className="state" data-status={delay >= LATE_FROM ? "late" : "ok"}>
          {clock(actual)}
        </span>
      )}
    </span>
  );
}

/** Gleis; bei Gleiswechsel das alte durchgestrichen. */
export function Platform({ connection }: { connection: Connection }) {
  if (!connection.platform) return <span className="sub">–</span>;
  return (
    <span data-changed={connection.platform_changed || undefined}>
      Gl. {connection.platform}
      {connection.platform_changed && <s className="sub"> {connection.planned_platform}</s>}
    </span>
  );
}

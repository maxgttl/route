import { ChevronIcon, ChevronLeftIcon } from "./icons";

/** So weit darf "Früher"/"Später" blättern (Stunden, wie in der API). */
export const EARLIEST = -6;
export const LATEST = 24;

/** `base`: wohin "zurück" blättert, "Jetzt" oder die eigene Uhrzeit ("Ab 07:45") */
export function Pager({ shift, onShift, earliest, base }: { shift: number; onShift: (shift: number) => void; earliest: number; base: string }) {
  return (
    <div className="pager">
      {earliest < 0 && (
        <button className="pill-button" onClick={() => onShift(shift - 1)} disabled={shift <= earliest}>
          <ChevronLeftIcon size={13} />
          Früher
        </button>
      )}
      {shift !== 0 && (
        <button className="pill-button" onClick={() => onShift(0)}>
          {base}
        </button>
      )}
      <button className="pill-button" onClick={() => onShift(shift + 1)} disabled={shift >= LATEST}>
        Später
        <ChevronIcon size={13} />
      </button>
    </div>
  );
}

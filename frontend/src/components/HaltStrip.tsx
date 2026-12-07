import { type CSSProperties, useEffect, useLayoutEffect, useRef, useState } from "react";
import type { JourneyLeg } from "../api";
import { clock } from "../format";
import { SIM_MOVE } from "../simulation";
import { ChevronIcon } from "./icons";

export type StripHalt = { name: string; time: string | null };

type Props = {
  halts: StripHalt[];
  mode: JourneyLeg["mode"];
  /** Halt, an dem die Simulation gerade ist; null = keine Simulation */
  current: number | null;
  /** Wo der Zug wirklich ist, als Halt mit Nachkommastelle (1.5 = zwischen 2. und 3. Halt); null = nicht unterwegs */
  live?: number | null;
};

/** Ab so viel Platz je Abschnitt (px) stehen alle Namen unter der Achse; sonst nur Punkte. */
const ROOMY = 104;

export type StripLayout = "names" | "dots";

/**
 * Wie viel unter der Achse steht: genug Platz → alle Namen, sonst nur Punkte (der Name des Halts, an dem
 * die Simulation gerade ist, wandert darunter mit; alle Namen gibt es in der Liste zum Aufklappen).
 * Beispiel: 900 px und 3 Halte (je 450 px) → "names"; 340 px und 12 Halte (je 31 px) → "dots".
 */
export function stripLayout(width: number, sections: number): StripLayout {
  return width <= 0 || width / sections >= ROOMY ? "names" : "dots";
}

/** Der nächste Halt eines Zuges, der zwischen zwei Halten ist (live 2.4 → 3). */
export function nextHalt(live: number | null): number | null {
  return live === null ? null : Math.floor(live) + 1;
}

/** Ein Name unter der Achse soll nicht über den Rand ragen: am Anfang links-, am Ende rechtsbündig. */
export function labelAnchor(fraction: number): "start" | "center" | "end" {
  return fraction < 0.2 ? "start" : fraction > 0.8 ? "end" : "center";
}

/**
 * Die Halte einer Linie als Achse in Fahrtrichtung, immer quer: Einstieg und Ausstieg groß darüber.
 * Mit genug Platz stehen die Halte dazwischen mit Namen darunter, sonst als Punkte. Darunter der nächste
 * Halt (wenn der Zug unterwegs ist) und ein Knopf, der alle Halte als Liste aufklappt.
 */
export function HaltStrip({ halts, mode, current, live = null }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  const [open, setOpen] = useState(false);
  useLayoutEffect(() => {
    const element = box.current;
    if (!element) return;
    const observer = new ResizeObserver(([entry]) => setWidth(entry.contentRect.width));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  // Springt die Simulation vom Ziel zurück zum Anfang, nicht rückwärts gleiten.
  const previous = useRef<number | null>(null);
  const jump = current !== null && previous.current !== null && current < previous.current;
  useEffect(() => {
    previous.current = current;
  }, [current]);

  const last = halts.length - 1;
  if (last < 1) return null;
  const at = (index: number) => `${(index / last) * 100}%`;
  const dots = stripLayout(width, last) === "dots";
  const first = halts[0];
  const end = halts[last];
  const underway = live !== null && live > 0 && live < last ? live : null;
  const coming = nextHalt(underway);
  const between = last - 1;
  // Wo der Punkt gerade ist: Simulation oder echte Lage; bis dahin ist die Linie kräftig.
  const position = current ?? underway;
  const style = {
    "--done": position === null ? "100%" : at(position),
    "--sim-move": `${jump ? 0 : SIM_MOVE}ms`,
    "--strip-gap": width ? `${width / last}px` : undefined,
  } as CSSProperties;
  // Im Punkte-Modus wandert der Name des Halts mit, an dem die Simulation gerade ist (nicht an den Enden).
  const mark = dots && current !== null && current > 0 && current < last ? halts[current] : null;

  return (
    <div ref={box} className="strip" data-mode={mode} data-dots={dots || undefined} style={style}>
      <div className="strip-ends" aria-hidden="true">
        <span>
          <b>{first.name}</b> {first.time && <time>{clock(first.time)}</time>}
        </span>
        <span>
          <b>{end.name}</b> {end.time && <time>{clock(end.time)}</time>}
        </span>
      </div>
      <div className="strip-axis">
        <div className="strip-line" aria-hidden="true" />
        <ol aria-label="Halte in Fahrtrichtung">
          {halts.map((halt, index) => (
            <li
              key={`${index}|${halt.name}`}
              style={{ left: at(index) }}
              data-end={index === 0 || index === last || undefined}
              aria-current={current === index ? "location" : undefined}
            >
              <span className="strip-dot" aria-hidden="true" />
              {!dots && index > 0 && index < last ? (
                <span className="strip-name">
                  {halt.name}
                  {halt.time && <time> {clock(halt.time)}</time>}
                </span>
              ) : (
                <span className="sr-only">
                  {halt.name}
                  {halt.time && ` ${clock(halt.time)}`}
                </span>
              )}
            </li>
          ))}
        </ol>
        {current !== null && <span className="strip-sim" style={{ left: at(current) }} aria-hidden="true" />}
        {underway !== null && (
          <span className="strip-live" style={{ left: at(underway) }} title="Hier ist der Zug jetzt" aria-hidden="true" />
        )}
        {mark && current !== null && (
          <span className="strip-mark" data-anchor={labelAnchor(current / last)} style={{ left: at(current) }} aria-hidden="true">
            {mark.name}
          </span>
        )}
      </div>
      {(coming !== null || (dots && between > 0)) && (
        <div className="strip-foot">
          <span>
            {coming !== null && (
              <>
                <span className="sub">Nächster Halt</span> {halts[coming].name}
                {halts[coming].time && <span className="sub"> {clock(halts[coming].time!)}</span>}
              </>
            )}
          </span>
          {dots && between > 0 && (
            <button className="strip-more" aria-expanded={open} onClick={() => setOpen(!open)}>
              {between === 1 ? "1 Halt" : `${between} Halte`}
              <ChevronIcon size={13} />
            </button>
          )}
        </div>
      )}
      {open && dots && <HaltList halts={halts} current={current} coming={coming} />}
    </div>
  );
}

/** Alle Halte untereinander, wenn man sie aufklappt: Name links, Uhrzeit rechts. */
function HaltList({ halts, current, coming }: { halts: StripHalt[]; current: number | null; coming: number | null }) {
  const last = halts.length - 1;
  return (
    <ol className="halt-list">
      {halts.map((halt, index) => (
        <li
          key={`${index}|${halt.name}`}
          data-end={index === 0 || index === last || undefined}
          aria-current={current === index ? "location" : undefined}
          data-next={coming === index || undefined}
        >
          <span className="strip-dot" aria-hidden="true" />
          <span>{halt.name}</span>
          {halt.time ? <time>{clock(halt.time)}</time> : <span />}
        </li>
      ))}
    </ol>
  );
}

/** Wo ein Fahrzeug jetzt ist, als Halt mit Nachkommastelle; ohne Zeiten dazwischen gleichmäßig. */
export function liveIndex(halts: StripHalt[], now: Date): number | null {
  const last = halts.length - 1;
  const start = halts[0]?.time;
  const end = halts[last]?.time;
  if (!start || !end) return null;
  const t = now.getTime();
  const begin = new Date(start).getTime();
  const finish = new Date(end).getTime();
  if (t <= begin || t >= finish) return null;
  const timed = halts.map((halt, index) => ({ index, ms: halt.time ? new Date(halt.time).getTime() : null }))
    .filter((halt): halt is { index: number; ms: number } => halt.ms !== null);
  for (let i = 0; i < timed.length - 1; i++) {
    const a = timed[i];
    const b = timed[i + 1];
    if (t >= a.ms && t <= b.ms) return a.index + ((b.index - a.index) * (t - a.ms)) / Math.max(b.ms - a.ms, 1);
  }
  return ((t - begin) / (finish - begin)) * last;
}

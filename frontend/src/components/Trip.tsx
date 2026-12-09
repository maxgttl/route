import { type ReactNode, Suspense, lazy, useState } from "react";
import type { Journey, JourneyLeg, JourneyMode } from "../api";
import { clock, countdown, duration } from "../format";
import { type SimStop, prefersCalm, useJourneySim } from "../simulation";
import type { Theme } from "../theme";
import { HaltStrip } from "./HaltStrip";
import { isLate } from "./trains";

// MapLibre erst laden, wenn die Karte wirklich gezeigt wird.
const JourneyMap = lazy(() => import("./JourneyMap"));

export const MODE_LABEL: Record<JourneyMode, string> = {
  all: "Alle",
  train: "Zug",
  tram: "Straßenbahn",
  walk: "Zu Fuß",
  bike: "Rad",
};

/** Was man zuerst tut: zu Fuß los, aufs Rad oder gleich einsteigen (Start an einer Haltestelle). */
const START_LABEL: Record<JourneyLeg["mode"], string> = {
  walk: "Losgehen",
  bike: "Losfahren",
  tram: "Abfahrt",
  bus: "Abfahrt",
  train: "Abfahrt",
};

const MINUTE = 60_000;
const STEP = 5 * MINUTE; // Die Zeitachse beginnt und endet auf vollen fünf Minuten.

const time = (iso: string) => new Date(iso).getTime();
const rides = (journey: Journey) => journey.legs.filter((leg) => leg.line);

/** "Linie 1 → RE 4", "Zu Fuß" oder "Rad": woran man eine Verbindung erkennt. */
export function journeyTitle(journey: Journey): string {
  const lines = rides(journey).map((leg) => leg.line);
  if (lines.length) return lines.join(" → ");
  return journey.legs[0]?.mode === "bike" ? "Rad" : "Zu Fuß";
}

function journeyFacts(journey: Journey): string {
  const parts = [duration(journey.leave, journey.arrive)];
  if (rides(journey).length) {
    parts.push(journey.transfers === 0 ? "ohne Umstieg" : journey.transfers === 1 ? "1 Umstieg" : `${journey.transfers} Umstiege`);
  }
  return parts.join(" · ");
}

// Apple Karten öffnet den Weg selbst; dirflg: r = öffentlich, w = zu Fuß (Rad kennt die Adresse nicht).
function appleMaps(journey: Journey) {
  const [fromLon, fromLat] = journey.legs[0].path[0];
  const [toLon, toLat] = journey.legs.at(-1)!.path.at(-1)!;
  const params = new URLSearchParams({ saddr: `${fromLat},${fromLon}`, daddr: `${toLat},${toLon}` });
  if (rides(journey).length) params.set("dirflg", "r");
  else if (journey.legs[0].mode === "walk") params.set("dirflg", "w");
  return `https://maps.apple.com/?${params}`;
}

/** Eine Linie im Ablauf: Pille, Richtung, Zahl der Halte und darunter die Halte als Achse. */
export function LegLine({ leg, current }: { leg: JourneyLeg; current: number | null }) {
  if (leg.mode === "walk") return <>{leg.minutes} Min zu Fuß bis {leg.to}</>;
  if (leg.mode === "bike") return <>{leg.minutes} Min mit dem Rad bis {leg.to}</>;
  const between = Math.max(leg.halts.length - 1, 1);
  return (
    <>
      <span className="pill" data-mode={leg.mode}>
        {leg.line}
      </span>{" "}
      {leg.mode === "train" && leg.track && (
        <>
          <span className="track" data-changed={leg.planned_track ? true : undefined}>
            Gl. {leg.track}
            {leg.planned_track && <s className="sub"> {leg.planned_track}</s>}
          </span>
          {" · "}
        </>
      )}
      {leg.direction && <>Richtung {leg.direction} · </>}
      {between === 1 ? "1 Halt" : `${between} Halte`} bis {leg.to}
      {leg.halts.length >= 2 && <HaltStrip halts={leg.halts} mode={leg.mode} current={current} />}
    </>
  );
}

/** Die Simulation läuft von selbst, außer das System wünscht weniger Bewegung. */
export function useSimRunning(): boolean {
  const [running] = useState(() => !prefersCalm());
  return running;
}

type MapPaneProps = {
  legs: JourneyLeg[];
  others?: JourneyLeg[][];
  theme: Theme;
  /** Nur sichtbar eingehängt bekommt die Karte eine Größe. */
  active: boolean;
  stops: SimStop[];
  step: number | null;
};

/** Die Karte der Verbindung (erst geladen, wenn sie gebraucht wird) oder ein Hinweis, warum sie fehlt. */
export function MapPane({ legs, others, theme, active, stops, step }: MapPaneProps) {
  const [mapError, setMapError] = useState<string | null>(null);
  if (mapError) return <p className="sub">{mapError}</p>;
  if (!active) return null;
  return (
    <Suspense fallback={<div className="journey-map" />}>
      <JourneyMap key={theme} theme={theme} legs={legs} others={others} stops={stops} step={step} onError={setMapError} />
    </Suspense>
  );
}

type TimelineProps = {
  journeys: Journey[];
  chosen: Journey;
  onPick: (journey: Journey) => void;
  now: Date;
  /** Der Vorschlag (früheste Ankunft) */
  best?: Journey;
};

/** Linien als farbige Pillen ("4 → 1"), sonst "Zu Fuß" oder "Rad". */
function JourneyName({ journey }: { journey: Journey }) {
  const lines = rides(journey);
  if (!lines.length) return <>{journeyTitle(journey)}</>;
  return (
    <>
      {lines.map((leg, index) => (
        <span key={leg.start + leg.line}>
          {index > 0 && <span className="sub"> → </span>}
          <span className="pill" data-mode={leg.mode}>
            {leg.line}
          </span>
        </span>
      ))}
    </>
  );
}

const minutesOf = (journey: Journey) => time(journey.arrive) - time(journey.leave);

/**
 * Was am schnellsten ist: Der Vorschlag (früheste Ankunft) heißt "Am schnellsten da". Ist eine andere
 * Verbindung kürzer unterwegs (z. B. später los, aber ohne Umweg), heißt sie "Kürzeste Fahrt".
 */
export function journeyTags(journeys: Journey[], best?: Journey): Map<Journey, string> {
  const tags = new Map<Journey, string>();
  if (best) tags.set(best, "Am schnellsten da");
  const shortest = journeys.reduce<Journey | undefined>((a, b) => (!a || minutesOf(b) < minutesOf(a) ? b : a), undefined);
  if (shortest && shortest !== best && (!best || minutesOf(shortest) < minutesOf(best))) tags.set(shortest, "Kürzeste Fahrt");
  return tags;
}

/**
 * Jede Verbindung eine Zeile auf derselben Zeitachse, jeder Abschnitt in der Farbe seiner Art.
 * So sieht man auf einen Blick, wann man jeweils los muss, wo man wartet und wann man ankommt.
 */
export function Timeline({ journeys, chosen, onPick, now, best }: TimelineProps) {
  // "jetzt" gehört nur auf die Achse, wenn die erste Verbindung bald fährt (nicht bei "morgen 07:45").
  const earliest = Math.min(...journeys.map((j) => time(j.leave)));
  const soon = earliest - now.getTime() < 60 * 60_000;
  const first = Math.floor(Math.min(soon ? now.getTime() : earliest, earliest) / STEP) * STEP;
  const last = Math.ceil(Math.max(...journeys.map((j) => time(j.arrive))) / STEP) * STEP;
  const span = Math.max(last - first, STEP);
  const at = (ms: number) => `${((ms - first) / span) * 100}%`;
  const bar = (from: string, to: string) => ({ left: at(time(from)), width: `${((time(to) - time(from)) / span) * 100}%` });
  const nowAt = at(Math.min(now.getTime(), last));
  const label = (ms: number) => clock(new Date(ms).toISOString());
  const tags = journeyTags(journeys, best);

  return (
    <div className="timeline" role="group" aria-label="Verbindungen auf einer Zeitachse">
      {journeys.map((journey) => (
        <button key={`${journey.mode}|${journey.leave}|${journeyTitle(journey)}`} aria-pressed={journey === chosen} onClick={() => onPick(journey)}>
          <span className="row-head">
            <span className="title">
              <JourneyName journey={journey} />
              {isLate(journey.delay) && (
                <span className="late-badge" aria-label={`${journey.delay} Minuten zu spät`}>
                  +{journey.delay}
                </span>
              )}
              {tags.has(journey) && <span className="tag">{tags.get(journey)}</span>}
            </span>
            <span className="row-facts">
              <b>{duration(journey.leave, journey.arrive)}</b>
              <span className="sub">
                <span data-late={isLate(journey.delay) || undefined}>{clock(journey.leave)}</span> –{" "}
                <span data-late={isLate(journey.arrival_delay) || undefined}>{clock(journey.arrive)}</span>
              </span>
            </span>
          </span>
          <span className="bars" aria-hidden="true">
            {journey.legs.map((leg) => (
              <span key={leg.start + leg.mode} data-mode={leg.mode} style={bar(leg.start, leg.end)} />
            ))}
            {soon && <i style={{ left: nowAt }} />}
          </span>
        </button>
      ))}
      <div className="axis" aria-hidden="true">
        {soon ? <span className="now">jetzt</span> : <span>{label(first)}</span>}
        <span>{label(Math.round((first + span / 2) / STEP) * STEP)}</span>
        <span>{label(last)}</span>
      </div>
    </div>
  );
}

type TripProps = {
  journey: Journey;
  /** Die anderen Verbindungen, grau auf der Karte */
  others?: JourneyLeg[][];
  now: Date;
  theme: Theme;
  /** Nur sichtbar eingehängt bekommt die Karte eine Größe. */
  active: boolean;
  /** Steht über dem Ablauf, z. B. der Zeitstrahl */
  children?: ReactNode;
  /** Ohne die große Abfahrtszeit, wenn sie schon darüber steht (Zug aus der DB-Tafel) */
  head?: boolean;
};

/** Tür zu Tür: wann man los muss, der Ablauf bis zum Ziel und rechts die Karte. */
export function Trip({ journey, others, now, theme, active, children, head = true }: TripProps) {
  // Simulation: ein Punkt fährt die Verbindung von Halt zu Halt ab, auf der Achse und auf der Karte.
  const sim = useJourneySim(journey.legs, useSimRunning());
  const destination = journey.legs.at(-1)?.to ?? "";

  return (
    <div className="journey-grid">
      <div>
        {children}
        {head && (
          <div className="now">
            <span className="big leave" data-late={isLate(journey.delay) || undefined}>{clock(journey.leave)}</span>
            <span>
              {START_LABEL[journey.legs[0].mode]} · {countdown(journey.leave, now)}
              <Punctuality minutes={journey.delay} />
              <br />
              <span className="sub">
                an <span data-late={isLate(journey.arrival_delay) || undefined}>{clock(journey.arrive)}</span> in {destination} ·{" "}
                {journeyFacts(journey)}
              </span>
            </span>
          </div>
        )}
        <ol className="steps">
          {journey.legs.map((leg, index) => (
            <li key={leg.start + leg.mode} data-mode={leg.mode} aria-current={sim.at?.leg === index ? "step" : undefined}>
              <time className="sub" data-late={isLate(leg.delay) || undefined}>{clock(leg.start)}</time>
              <span>
                <LegLine leg={leg} current={sim.at?.leg === index ? sim.at.halt : null} />
              </span>
            </li>
          ))}
          <li>
            <time className="sub" data-late={isLate(journey.arrival_delay) || undefined}>{clock(journey.arrive)}</time>
            <span>an {destination}</span>
          </li>
        </ol>
        <p className="map-links">
          <a href={appleMaps(journey)} target="_blank" rel="noreferrer">
            In Apple Karten öffnen
          </a>
          <a href="#/karte">Liniennetz</a>
        </p>
      </div>
      <MapPane legs={journey.legs} others={others} theme={theme} active={active} stops={sim.stops} step={sim.step} />
    </div>
  );
}

/** Hinter "in 5 Min": "+4 Min" in Rot, "pünktlich" in Grün; ohne Echtzeit nichts. */
function Punctuality({ minutes }: { minutes: number | null }) {
  if (minutes === null) return null;
  return (
    <span className="state" data-status={isLate(minutes) ? "late" : "ok"}>
      {minutes === 0 ? " · pünktlich" : ` · +${minutes} Min`}
    </span>
  );
}

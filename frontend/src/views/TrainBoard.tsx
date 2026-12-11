// Unter "Zug": die Tafel der DB mit dem nächsten Zug oben.
import { useEffect, useMemo, useRef, useState } from "react";
import type { Connection, JourneyLeg, JourneyRoute, Station, TrainsResponse } from "../api";
import { loadTrainHalts } from "../api";
import { HaltStrip, liveIndex } from "../components/HaltStrip";
import { MapIcon } from "../components/icons";
import { EARLIEST, LATEST, Pager } from "../components/Pager";
import { LinePill, Platform, TimeCell, TrainState, departed, statusOf, stillWaiting } from "../components/trains";
import { MapPane, useSimRunning } from "../components/Trip";
import { Loading, Section } from "../components/ui";
import { clock, countdown, duration } from "../format";
import { useJourneySim } from "../simulation";
import type { Theme } from "../theme";
import { useApi, useNow } from "../useApi";
import { type When, whenLabel } from "../when";
function SourceNote({ now }: { now: Date }) {
  return (
    <p className="source sub">
      Zugdaten: <a href="https://developers.deutschebahn.com/db-api-marketplace/apis/product/open-boards">Deutsche Bahn</a> ·
      aktualisiert {clock(now.toISOString())}
    </p>
  );
}
type TrainsProps = {
  data: TrainsResponse;
  /** Die Bahnhöfe der DB zur Strecke (aus /api/journeys); die Tafel selbst liefert nur Züge. */
  stations: { from: Station; to: Station };
  route: JourneyRoute;
  theme: Theme;
  active: boolean;
  shift: number;
  onShift: (shift: number) => void;
  when: When;
  allDepartures: boolean;
  onAllDepartures: (all: boolean) => void;
};

/** Zug (DB-Tafel): der nächste groß, darunter die Tafel zum Blättern. */
export function TrainBoard({ data, stations, route, theme, active, shift, onShift, when, allDepartures, onAllDepartures }: TrainsProps) {
  const now = useNow();
  // Ab jetzt: nicht geblättert und keine eigene Uhrzeit
  const live = shift === 0 && when.at === null;
  // Ab jetzt verschwinden abgefahrene Züge sofort; beim Blättern bleibt die Tafel, wie sie kam.
  const connections = live ? stillWaiting(data.connections, now) : data.connections;
  const next = live ? connections.find((connection) => !connection.cancelled) : undefined;
  // Oben steht der nächste Zug oder der, den man in der Tafel antippt.
  const [picked, setPicked] = useState<string | null>(null);
  const shown = connections.find((connection) => connection.id === picked) ?? next;
  const target = allDepartures ? undefined : stations.to.name;
  const pager = (
    <>
      <button className="pill-button" aria-pressed={allDepartures} onClick={() => onAllDepartures(!allDepartures)}>
        Alle Abfahrten
      </button>
      <Pager shift={shift} onShift={onShift} earliest={EARLIEST} base={whenLabel(when, now)} />
    </>
  );
  const title = data.until
    ? `Ankunft bis ${clock(data.until)}`
    : live
      ? target ? "Verbindungen ab jetzt" : "Abfahrten ab jetzt"
      : `Ab ${clock(data.start)}`;

  return (
    <>
      {shown && (
        <NextTrain
          key={shown.id}
          connection={shown}
          next={shown === next}
          now={now}
          from={stations.from.name}
          to={target ?? shown.direction}
          route={target ? route : null}
          theme={theme}
          active={active}
        />
      )}
      <Section title={title} actions={pager}>
        {connections.length === 0 ? (
          <p className="sub">{target ? `Keine direkten Züge nach ${target}` : "Keine Abfahrten"} in diesem Zeitraum.</p>
        ) : (
          <ul className="departures">
            {connections.map((connection) => (
              <Departure
                key={connection.id}
                connection={connection}
                now={now}
                withArrival={Boolean(target)}
                chosen={connection === shown}
                onPick={() => setPicked(connection.id)}
              />
            ))}
          </ul>
        )}
        {shift < LATEST && (
          <button className="pill-button more-button" onClick={() => onShift(shift + 1)}>
            Spätere Verbindungen
          </button>
        )}
      </Section>
      <SourceNote now={now} />
    </>
  );
}

type NextTrainProps = {
  connection: Connection;
  /** Der nächste Zug (sonst einer, den man in der Tafel angetippt hat) */
  next: boolean;
  now: Date;
  from: string;
  to: string;
  /** Nur mit Ziel: dann kann Transitous Zeiten und Strecke der Halte liefern. */
  route: JourneyRoute | null;
  theme: Theme;
  active: boolean;
};

function NextTrain({ connection, next, now, from, to, route, theme, active }: NextTrainProps) {
  const departure = connection.departure_actual ?? connection.departure;
  const arrival = connection.arrival_actual ?? connection.arrival;
  const late = statusOf(connection) === "late";
  // In der Tafel angetippt: nach oben holen, sonst sieht man nicht, dass sich etwas geändert hat.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!next) box.current?.scrollIntoView({ block: "start" });
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Halte sofort aus der DB-Tafel (nur Namen); auf Wunsch einmal bei Transitous mit Zeiten und Strecke.
  const [wanted, setWanted] = useState(false);
  const halts = useApi(
    (signal) => loadTrainHalts(signal, route!, connection),
    `${connection.id}|${connection.departure_actual}`,
    wanted && route !== null,
  );
  const timed = wanted && halts.status === "ready" ? halts.data.journeys[0]?.legs[0] : undefined;
  const failed = wanted && (halts.status === "error" ? halts.message : halts.status === "ready" ? halts.data.error : null);
  const legs = useMemo(() => [timed ?? boardLeg(connection, from, to)], [timed, connection, from, to]);
  // Ist der Zug wirklich unterwegs, zeigt die Achse nur, wo er ist; die Simulation pausiert so lange.
  const live = connection.cancelled ? null : liveIndex(legs[0].halts, now);
  const sim = useJourneySim(legs, useSimRunning() && !connection.cancelled && live === null);
  const leg = legs[0];

  return (
    <div ref={box} className="scroll-anchor">
      <Section title={next ? "Nächster Zug" : `Zug um ${clock(connection.departure)}`} className="next-train">
        <div className="now">
          <span className="big">{clock(departure)}</span>
          <span>
            <LinePill connection={connection} /> nach {connection.direction}
            <br />
            <span className="sub">
              <Platform connection={connection} /> · {trainCountdown(connection, now)}
              {arrival && ` · an ${clock(arrival)} (${duration(departure, arrival)})`}
            </span>
          </span>
          <TrainState connection={connection} />
        </div>
        {(late || connection.platform_changed) && (
          <p className="note">
            {late && `${connection.line} hat ${connection.delay} Minuten Verspätung. `}
            {connection.platform_changed && `Heute von Gleis ${connection.platform}. `}
            {connection.reason && `Grund: ${connection.reason}`}
          </p>
        )}
        <HaltStrip halts={leg.halts} mode="train" current={sim.at?.halt ?? null} live={live} />
        {wanted && halts.status === "loading" && <Loading text="Zeiten und Strecke werden gesucht …" />}
        {failed && <p className="sub">{failed}</p>}
        {route && !wanted && !connection.cancelled && (
          <p className="train-actions">
            <button className="pill-button" onClick={() => setWanted(true)}>
              <MapIcon size={16} />
              Karte und genaue Zeiten
            </button>
          </p>
        )}
        {timed && (
          <div className="train-map">
            <MapPane legs={legs} theme={theme} active={active} stops={sim.stops} step={sim.step} />
          </div>
        )}
      </Section>
    </div>
  );
}

/** "in 5 Min", "jetzt", "unterwegs" (abgefahren, noch nicht angekommen) oder "abgefahren". */
export function trainCountdown(connection: Connection, now: Date): string {
  const departure = connection.departure_actual ?? connection.departure;
  if (!departed(connection, now)) return countdown(departure, now);
  const arrival = connection.arrival_actual ?? connection.arrival;
  return arrival && new Date(arrival) > now ? "unterwegs" : "abgefahren";
}

/** Die Halte aus der DB-Tafel als Linie, nur Namen; Ein- und Ausstieg mit Zeit. */
function boardLeg(connection: Connection, from: string, to: string): JourneyLeg {
  const names = [from, ...connection.stops, to];
  const last = names.length - 1;
  const departure = connection.departure_actual ?? connection.departure;
  const arrival = connection.arrival_actual ?? connection.arrival;
  return {
    mode: "train",
    start: departure,
    end: arrival ?? departure,
    minutes: 0,
    from,
    to,
    line: connection.line,
    direction: connection.direction,
    halts: names.map((name, index) => ({
      name,
      position: [0, 0],
      time: index === 0 ? departure : index === last ? arrival : null,
    })),
    path: [],
    // Mit Echtzeit dieselbe Verspätung wie in der Tafel
    delay: connection.departure_actual ? connection.delay : null,
    arrival_delay: connection.arrival_actual ? connection.arrival_delay : null,
  };
}

type DepartureProps = { connection: Connection; now: Date; withArrival: boolean; chosen: boolean; onPick: () => void };

function Departure({ connection, now, withArrival, chosen, onPick }: DepartureProps) {
  const departure = connection.departure_actual ?? connection.departure;
  const arrival = connection.arrival_actual ?? connection.arrival;
  const via = connection.stops.slice(0, 3).join(", ");
  const troubled = statusOf(connection) !== "ok";
  const gone = departed(connection, now);
  // Der Countdown hilft nur in der nächsten Stunde; danach genügt die Uhrzeit.
  const soon = new Date(departure).getTime() - now.getTime() < 60 * 60_000;
  return (
    // Antippen zeigt den Zug oben, mit seinen Halten
    <li
      data-status={statusOf(connection)}
      data-past={gone || undefined}
      role="button"
      tabIndex={0}
      aria-pressed={chosen}
      onClick={onPick}
      onKeyDown={(event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          onPick();
        }
      }}
    >
      <TimeCell planned={connection.departure} actual={connection.departure_actual} delay={connection.delay} cancelled={connection.cancelled} />
      <LinePill connection={connection} />
      <span className="what">
        <span className="title">{connection.direction}</span>
        {troubled && connection.reason ? (
          <span className="state" data-status={statusOf(connection)}>{connection.reason}</span>
        ) : (
          via && <span className="sub">über {via}</span>
        )}
      </span>
      <Platform connection={connection} />
      {withArrival && <span className="sub">{arrival ? `an ${clock(arrival)}` : "–"}</span>}
      <span className="sub end">
        {connection.cancelled ? (
          <TrainState connection={connection} />
        ) : gone ? (
          "abgefahren"
        ) : soon ? (
          countdown(departure, now)
        ) : null}
      </span>
    </li>
  );
}

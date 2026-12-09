import { type ReactNode, Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { Connection, Journey, JourneyLeg, JourneyMode, JourneyPlace, JourneyRoute, JourneysResponse, TrainsResponse } from "../api";
import { loadJourneyPlaces, loadJourneys, loadTrainHalts, loadTrains } from "../api";
import { placeIcon } from "../components/PlaceIcon";
import { Search } from "../components/Search";
import { HaltStrip, liveIndex } from "../components/HaltStrip";
import { MODE_LABEL, MapPane, Timeline, Trip, journeyTitle, useSimRunning } from "../components/Trip";
import { LinePill, Platform, TimeCell, TrainState, departed, statusOf, stillWaiting } from "../components/trains";
import { Favorites } from "../components/Favorites";
import { type Saved, isHere, loadSaved, remember, storeSaved, suggestions } from "../places";
import { type Position, followHere, originFor } from "../start";
import { useLocation } from "../useLocation";
import { useJourneySim } from "../simulation";
import { Loading, Problem, Section } from "../components/ui";
import { ChevronDownIcon, ChevronIcon, ChevronLeftIcon, HomeIcon, LocateIcon, MapIcon, PinIcon, StartIcon, SwapIcon } from "../components/icons";
import { clock, countdown, duration } from "../format";
import type { Theme } from "../theme";
import { useApi, useNow, useSticky } from "../useApi";
import { TimeSheet } from "../components/TimeSheet";
import { type When, NOW, whenLabel } from "../when";

const StartMap = lazy(() => import("../components/StartMap"));

type Props = {
  /** Nur im Demo-Modus: der erfundene Standort */
  demoLocation?: Position;
  /** Ändert sich bei "Aktualisieren". */
  reload: number;
  theme: Theme;
  /** Sichtbar? Nur dann laden Verbindungen jede Minute nach; Karten brauchen eine Größe. */
  active: boolean;
};

/** So weit darf "Früher"/"Später" blättern (Stunden, wie in der API). */
const EARLIEST = -6;
const LATEST = 24;

const KIND_LABEL: Record<JourneyPlace["kind"], string> = {
  station: "Bahnhof",
  stop: "Haltestelle",
  address: "Adresse",
  place: "Ort",
  home: "Zuhause",
};

const routeKey = (route: JourneyRoute | null) => (route ? `${route.from.id}|${route.to.id}` : "");

type Draft = { from: JourneyPlace | null; to: JourneyPlace | null };

/** Ein Hinweis nur, wenn etwas nicht passt; sonst erklären die Felder Von und Bis sich selbst. */
export function routeHint({ from, to }: Draft): string | null {
  return from && to && from.id === to.id ? "Von und Bis sind derselbe Ort. Wähle ein anderes Ziel." : null;
}

export function TravelView({ reload, theme, active, demoLocation }: Props) {
  // Nichts vorgewählt: Erst wenn Von und Bis gewählt sind, wird gesucht.
  const [route, setRouteState] = useState<JourneyRoute | null>(null);
  // Von ohne Nach (oder umgekehrt): steht im Feld, gesucht wird noch nicht.
  const [draft, setDraft] = useState<Draft>({ from: null, to: null });
  // "Zuhause" und die letzten Orte, nur in diesem Browser
  const [saved, setSavedState] = useState(loadSaved);
  const setSaved = (next: Saved) => {
    setSavedState(next);
    storeSaved(next);
  };
  const { here, locate, searching, failed } = useLocation(demoLocation);
  const [tab, setTabState] = useState<JourneyMode | null>(null);
  // Stunden nach (bei der Zugtafel auch vor) jetzt
  const [shift, setShift] = useState(0);
  const [allDepartures, setAllDepartures] = useState(false);
  // Eigene Uhrzeit (Abfahrt oder Ankunft); schon auf der Startseite wählbar, bleibt beim Wechsel der Strecke
  const [when, setWhenState] = useState<When>(NOW);
  const [picking, setPicking] = useState(false);
  const setWhen = (next: When) => {
    setWhenState(next);
    setShift(0);
    setPicking(false);
  };
  const setRoute = (next: JourneyRoute | null) => {
    setRouteState(next);
    setTabState(null);
    setShift(0);
    setAllDepartures(false);
  };
  const setTab = (next: JourneyMode) => {
    setTabState(next);
    setShift(0);
  };

  // Verbindungen ändern sich laufend: jede Minute still nachladen, solange die Seite offen ist
  // (nicht für eine eigene Zeit in mehr als zwei Stunden: Daran ändert sich so bald nichts).
  const [tick, setTick] = useState(0);
  const timely = when.at === null || new Date(when.at).getTime() - Date.now() < 2 * 3_600_000;
  useEffect(() => {
    if (!active || !route || !timely) return;
    const timer = setInterval(() => {
      if (!document.hidden) setTick((value) => value + 1);
    }, 60_000);
    return () => clearInterval(timer);
  }, [active, route, timely]);


  // Erst Orte und passende Reiter (ohne Anfrage an Transitous), dann die gewählte Art.
  const key = routeKey(route);
  const meta = useSticky(useApi((signal) => loadJourneys(signal, route!), `${reload}|${key}`, route !== null), key);
  const info = route && meta.status === "ready" ? meta.data : null;
  const modes = info?.modes ?? [];
  const shown: JourneyMode | null = tab ?? (info ? (modes.includes("train") ? "train" : "all") : null);
  const train = shown === "train" && info?.stations ? info.stations : null;
  const loadKey = `${key}|${shown}|${shift}|${allDepartures}|${when.at}|${when.arrive}`;
  const result = useSticky(
    useApi<TrainsResponse | JourneysResponse>(
      (signal) =>
        train
          ? loadTrains(signal, train.from, allDepartures ? null : train.to, shift, when)
          : loadJourneys(signal, route!, shown as Exclude<JourneyMode, "train">, shift, when),
      `${reload}|${tick}|${loadKey}`,
      info !== null && shown !== null,
    ),
    loadKey,
  );

  // In den Feldern: die gewählten Orte (nach dem Laden so, wie die API sie kennt)
  // Ist Von leer, gilt der Standort (außer er steht schon bei Bis).
  const from = info?.origin ?? draft.from ?? (route || (draft.to && isHere(draft.to)) ? null : here);
  const to = info?.destination ?? draft.to;

  // Neuer Standort (erst ab 100 m, siehe useLocation):
  const followed = useRef(0);
  useEffect(() => {
    if (!here) return;
    // Ziel schon gewählt, Standort kommt erst danach: gleich suchen.
    if (!route && !draft.from && draft.to && !isHere(draft.to)) return setRoute({ from: here, to: draft.to });
    // Unterwegs: Steht "Mein Standort" in der Strecke, gilt der neue (ab FOLLOW_METERS, höchstens alle
    // zwei Minuten, sonst fragt eine Fahrt in der Straßenbahn Transitous ständig neu). Reiter und Blättern bleiben.
    const moved = route && Date.now() - followed.current >= 120_000 && followHere(route, here);
    if (moved) {
      followed.current = Date.now();
      setRouteState(moved);
      setDraft(moved);
    }
  }, [here, tick]); // eslint-disable-line react-hooks/exhaustive-deps

  const choose = (side: "from" | "to", place: JourneyPlace) => {
    const next: Draft = { from, to, [side]: place };
    setSaved(remember(saved, place));
    setDraft(next);
    if (next.from && next.to && next.from.id !== next.to.id) setRoute({ from: next.from, to: next.to });
    else setRoute(null);
  };
  // Tipp auf einen Favoriten: gleich die Verbindung dorthin
  const go = (place: JourneyPlace) => {
    const next: Draft = { from: originFor(place, draft.from, here, saved.home), to: place };
    setSaved(remember(saved, place));
    setDraft(next);
    if (next.from) setRoute({ from: next.from, to: place });
    window.scrollTo({ top: 0 });
  };
  const back = () => {
    setDraft({ from: null, to: null });
    setRoute(null);
  };
  const point = (place: JourneyPlace | null): [number, number] | null => (place ? [place.longitude, place.latitude] : null);
  // Tauschen geht auch, wenn erst ein Feld gewählt ist.
  const swap = () => {
    const next: Draft = { from: to, to: from };
    setDraft(next);
    setRoute(next.from && next.to && next.from.id !== next.to.id ? { from: next.from, to: next.to } : null);
  };

  return (
    <>
      {/* Ohne sichtbaren Titel: Von und Bis sind der Kopf der Seite (wie in Apple Karten) */}
      <h1 className="sr-only">umweg</h1>
      {route ? (
        <button className="link back" onClick={back}>
          <ChevronLeftIcon size={14} />
          Start
        </button>
      ) : (
        <div className="start-map">
          {active && (
            <Suspense fallback={null}>
              <StartMap theme={theme} here={point(here)} around={point(saved.home) ?? (demoLocation ? [demoLocation.longitude, demoLocation.latitude] : null)} />
            </Suspense>
          )}
          <button className="locate" onClick={locate} aria-label="Meinen Standort verwenden" title="Meinen Standort verwenden">
            <LocateIcon size={18} />
          </button>
        </div>
      )}
      <div className={route ? undefined : "start-sheet"}>
      {/* Nur Von und Bis, dazwischen der Knopf zum Tauschen */}
      <div className="route-bar">
        <PlaceField label="Von" here={here} icon={<StartIcon size={18} tone="start" />} value={from} saved={saved} onSaved={setSaved} onSelect={(place) => choose("from", place)} />
        <button className="round swap" onClick={swap} disabled={!from && !to} aria-label="Von und Bis tauschen" title="Von und Bis tauschen">
          <SwapIcon size={18} />
        </button>
        <PlaceField label="Bis" here={here} placeholder={route ? undefined : "Wohin?"} icon={<PinIcon size={18} tone="end" />} value={to} saved={saved} onSaved={setSaved} onSelect={(place) => choose("to", place)} />
      </div>

      {/* Wann (schon vor der Suche wählbar), und wie du fährst: nur die Reiter, die zur Strecke passen */}
      <div className="travel-bar">
        <button className="when-button" onClick={() => setPicking(true)} aria-haspopup="dialog">
          {whenLabel(when, new Date())}
          <ChevronDownIcon size={12} />
        </button>
        {modes.length > 1 && (
          <div className="segments" role="group" aria-label="Wie du fährst">
            {modes.map((mode) => (
              <button key={mode} aria-pressed={mode === shown} onClick={() => setTab(mode)}>
                {MODE_LABEL[mode]}
              </button>
            ))}
          </div>
        )}
      </div>
      {picking && <TimeSheet when={when} now={new Date()} onDone={setWhen} onClose={() => setPicking(false)} />}

      {!route && routeHint(draft) && <p className="sub">{routeHint(draft)}</p>}
      {!route && !draft.from && draft.to && !here && <p className="sub">Wähle noch, von wo du losfährst.</p>}
      {!route && !here && (
        <button className="pill-button use-location" onClick={locate} disabled={searching}>
          <LocateIcon size={14} />
          {searching ? "Standort wird gesucht …" : "Meinen Standort verwenden"}
        </button>
      )}
      {!route && !here && failed && <p className="sub">Standort nicht verfügbar. Gib bei "Von" einen Ort ein.</p>}
      {!route && <Favorites saved={saved} onSaved={setSaved} onGo={go} />}
      </div>
      {route && meta.status === "loading" && <Loading text="Orte werden gesucht …" />}
      {route && meta.status === "error" && <Problem>{meta.message}</Problem>}
      {info?.error && <Problem>{info.error}</Problem>}
      {info && !info.error && result.status === "loading" && (
        <Loading text={train ? "Züge werden gesucht …" : "Verbindungen werden gesucht …"} />
      )}
      {info && !info.error && result.status === "error" && <Problem>{result.message}</Problem>}
      {info && !info.error && result.status === "ready" && (
        train ? (
          <TrainBoard
            key={loadKey}
            data={result.data as TrainsResponse}
            route={route!}
            theme={theme}
            active={active}
            shift={shift}
            onShift={setShift}
            when={when}
            allDepartures={allDepartures}
            onAllDepartures={setAllDepartures}
          />
        ) : (
          <Journeys
            data={result.data as JourneysResponse}
            mode={shown!}
            shift={shift}
            onShift={setShift}
            base={whenLabel(when, new Date())}
            theme={theme}
            active={active}
          />
        )
      )}
    </>
  );
}

/** Ein Feld für Von oder Bis: ohne Beispieltext, das Wort selbst steht im leeren Feld. */
type PlaceFieldProps = {
  label: string;
  /** Der Standort, falls bekannt: steht oben in der Auswahl */
  here: JourneyPlace | null;
  placeholder?: string;
  icon: ReactNode;
  value: JourneyPlace | null;
  saved: Saved;
  onSaved: (saved: Saved) => void;
  onSelect: (place: JourneyPlace) => void;
};

const detail = (place: JourneyPlace) => [KIND_LABEL[place.kind], place.area].filter(Boolean).join(" · ");

function PlaceField({ label, here, placeholder, icon, value, saved, onSaved, onSelect }: PlaceFieldProps) {
  const isHome = (place: JourneyPlace) => place.id === saved.home?.id;
  const favorite = (place: JourneyPlace) => saved.favorites.find((f) => f.place.id === place.id);
  const own = suggestions(saved);
  return (
    <Search
      label={`${label}: Ort suchen`}
      placeholder={placeholder ?? label}
      value={value?.name}
      find={(query, signal) =>
        loadJourneyPlaces(query, saved.home, signal).then(({ places, error }) => ({ items: places, error }))
      }
      keyOf={(place) => place.id}
      nameOf={(place) => place.name}
      detailOf={detail}
      iconOf={(place) =>
        isHere(place) ? <LocateIcon size={18} tone="start" /> : isHome(place) ? <HomeIcon size={18} /> : placeIcon(place)
      }
      onSelect={onSelect}
      // Mein Standort, Zuhause, Favoriten und die letzten Orte
      suggested={here ? [here, ...own] : own}
      suggestedDetail={(place) =>
        isHere(place) ? "Standort" : isHome(place) ? "Zuhause" : favorite(place) ? `Favorit · ${favorite(place)!.label}` : detail(place)
      }
      suggestedAction={(place) =>
        isHere(place) || favorite(place)
          ? null
          : {
              label: isHome(place) ? "Entfernen" : "Als Zuhause",
              run: () => onSaved({ ...saved, home: isHome(place) ? null : place }),
            }
      }
      minLength={3}
      delay={450}
      boxed
      icon={icon}
    />
  );
}

/** `base`: wohin "zurück" blättert, "Jetzt" oder die eigene Uhrzeit ("Ab 07:45") */
function Pager({ shift, onShift, earliest, base }: { shift: number; onShift: (shift: number) => void; earliest: number; base: string }) {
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

type JourneysProps = {
  data: JourneysResponse;
  mode: JourneyMode;
  shift: number;
  onShift: (shift: number) => void;
  base: string;
  theme: Theme;
  active: boolean;
};

/** Tür zu Tür: Zeitstrahl der Verbindungen, die gewählte mit Ablauf und Karte. */
function Journeys({ data, mode, shift, onShift, base, theme, active }: JourneysProps) {
  const now = useNow();
  const [picked, setPicked] = useState<string | null>(null);
  const id = (journey: Journey) => `${journey.mode}|${journey.leave}|${journeyTitle(journey)}`;
  const suggested = data.best !== null ? data.journeys[data.best] : data.journeys[0];
  const chosen = data.journeys.find((journey) => id(journey) === picked) ?? suggested;
  // Andere Wege grau auf der Karte, je Weg nur einmal (spätere Fahrten derselben Linie nicht)
  const others = useMemo(() => {
    if (mode !== "all" || !chosen) return undefined;
    const seen = new Set([journeyTitle(chosen)]);
    return data.journeys
      .filter((journey) => !seen.has(journeyTitle(journey)) && seen.add(journeyTitle(journey)))
      .map((journey) => journey.legs);
  }, [data, mode, chosen]);
  const many = data.journeys.length > 1;

  return (
    <>
      <Section
        title={mode === "all" ? "Alle Verbindungen" : MODE_LABEL[mode]}
        className="journey"
        actions={many ? <Pager shift={shift} onShift={onShift} earliest={0} base={base} /> : undefined}
      >
        {chosen ? (
          <Trip journey={chosen} others={others} now={now} theme={theme} active={active}>
            {many && (
              <Timeline
                journeys={data.journeys}
                chosen={chosen}
                best={data.best !== null ? data.journeys[data.best] : undefined}
                onPick={(journey) => setPicked(id(journey))}
                now={now}
              />
            )}
            {data.missing.length > 0 && (
              <p className="missing-ways sub">
                {data.missing.map((item) => (
                  <span key={item.mode} title={item.reason}>
                    {MODE_LABEL[item.mode]}: nichts gefunden
                  </span>
                ))}
              </p>
            )}
          </Trip>
        ) : (
          <p className="sub">{data.error ?? "Keine Verbindung gefunden."}</p>
        )}
      </Section>
      <p className="source sub">
        Verbindungen: <a href="https://transitous.org/">Transitous</a> (<a href="https://transitous.org/sources/">Datenquellen</a>) · aktualisiert {clock(now.toISOString())}
      </p>
    </>
  );
}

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
function TrainBoard({ data, route, theme, active, shift, onShift, when, allDepartures, onAllDepartures }: TrainsProps) {
  const now = useNow();
  // Ab jetzt: nicht geblättert und keine eigene Uhrzeit
  const live = shift === 0 && when.at === null;
  // Ab jetzt verschwinden abgefahrene Züge sofort; beim Blättern bleibt die Tafel, wie sie kam.
  const connections = live ? stillWaiting(data.connections, now) : data.connections;
  const next = live ? connections.find((connection) => !connection.cancelled) : undefined;
  // Oben steht der nächste Zug oder der, den man in der Tafel antippt.
  const [picked, setPicked] = useState<string | null>(null);
  const shown = connections.find((connection) => connection.id === picked) ?? next;
  const target = data.destination?.name;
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
          from={data.origin?.name ?? ""}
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

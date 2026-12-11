import { type ReactNode, Suspense, lazy, useEffect, useMemo, useRef, useState } from "react";
import type { Journey, JourneyMode, JourneyPlace, JourneyRoute, JourneysResponse, TrainsResponse } from "../api";
import { loadJourneyPlaces, loadJourneys, loadTabs, loadTrains } from "../api";
import { placeIcon } from "../components/PlaceIcon";
import { Search } from "../components/Search";
import { MODE_LABEL, Timeline, Trip, journeyTitle } from "../components/Trip";
import { Favorites } from "../components/Favorites";
import { type Saved, isHere, loadSaved, remember, storeSaved, suggestions } from "../places";
import { type Position, followHere, originFor } from "../start";
import { useLocation } from "../useLocation";
import { Loading, Problem, Section } from "../components/ui";
import { ChevronDownIcon, ChevronLeftIcon, HomeIcon, LocateIcon, PinIcon, StartIcon, SwapIcon } from "../components/icons";
import { clock } from "../format";
import type { Theme } from "../theme";
import { type Load, useApi, useNow, useSticky } from "../useApi";
import { TimeSheet } from "../components/TimeSheet";
import { Pager } from "../components/Pager";
import { TrainBoard } from "./TrainBoard";
import { type When, NOW, whenLabel } from "../when";

const StartMap = lazy(() => import("../components/StartMap"));

/**
 * Wird wahr, sobald der Browser nach dem Start nichts mehr zu tun hat. Die Startkarte (gut 0,8 MB Kartencode)
 * lädt erst dann, damit sie nicht mit der ersten Suche um die Leitung streitet.
 */
function useIdle(): boolean {
  const [idle, setIdle] = useState(false);
  useEffect(() => {
    if ("requestIdleCallback" in window) {
      const handle = requestIdleCallback(() => setIdle(true), { timeout: 1500 });
      return () => cancelIdleCallback(handle);
    }
    const timer = setTimeout(() => setIdle(true), 300); // ältere Safari ohne requestIdleCallback
    return () => clearTimeout(timer);
  }, []);
  return idle;
}

type Props = {
  /** Nur im Demo-Modus: der erfundene Standort */
  demoLocation?: Position;
  /** Ändert sich bei "Aktualisieren". */
  reload: number;
  theme: Theme;
  /** Sichtbar? Nur dann laden Verbindungen jede Minute nach; Karten brauchen eine Größe. */
  active: boolean;
};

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
  const idle = useIdle();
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
    setTick(0);
    setPicking(false);
  };
  const setRoute = (next: JourneyRoute | null) => {
    setRouteState(next);
    setTabState(null);
    setShift(0);
    setTick(0);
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


  // Erst Orte und passende Reiter, gleich mit den Verbindungen unter "Alle"; danach die gewählte Art.
  const key = routeKey(route);
  const tabs = useApi((signal) => loadTabs(signal, route!, when), `${reload}|${key}|${when.at}|${when.arrive}`, route !== null);
  const meta = useSticky(tabs, key);
  const info = route && meta.status === "ready" ? meta.data : null;
  const modes = info?.modes ?? [];
  const shown: JourneyMode | null = tab ?? (info ? (modes.includes("train") ? "train" : "all") : null);
  const train = shown === "train" && info?.stations ? info.stations : null;
  const loadKey = `${key}|${shown}|${shift}|${allDepartures}|${when.at}|${when.arrive}`;
  // Die mitgeschickten Verbindungen gelten, bis geblättert oder (nach einer Minute) nachgeladen wird.
  const first = tabs.status === "ready" && tabs.data.first?.mode === shown && shift === 0 && tick === 0 ? tabs.data.first : null;
  const prefilled = useMemo<Load<JourneysResponse> | null>(
    () => (first && tabs.status === "ready" ? { status: "ready", data: { ...tabs.data, ...first } } : null),
    [tabs, first],
  );
  const fetched = useApi<TrainsResponse | JourneysResponse>(
    (signal) =>
      train
        ? loadTrains(signal, train.from, allDepartures ? null : train.to, shift, when)
        : loadJourneys(signal, route!, shown as Exclude<JourneyMode, "train">, shift, when),
    `${reload}|${tick}|${loadKey}`,
    info !== null && shown !== null && prefilled === null,
  );
  const result = useSticky(prefilled ?? fetched, loadKey);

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
          {active && idle && (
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
            stations={train}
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

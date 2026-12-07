import { Suspense, lazy, useEffect, useState } from "react";
import type { TransitLine } from "../api";
import { loadMap } from "../api";
import { ChevronLeftIcon } from "../components/icons";
import { Loading, PageHead, Problem, Section } from "../components/ui";
import type { Theme } from "../theme";
import { useApi, useSticky } from "../useApi";

// MapLibre ist groß; es wird erst geladen, wenn jemand das Liniennetz öffnet.
const TransitMap = lazy(() => import("../components/TransitMap"));

type Props = { theme: Theme; active: boolean; reload: number };

export function MapView({ theme, active, reload }: Props) {
  // Daten erst laden, wenn die Ansicht zum ersten Mal geöffnet wird.
  const [seen, setSeen] = useState(active);
  useEffect(() => {
    if (active) setSeen(true);
  }, [active]);
  const result = useSticky(useApi(loadMap, reload, seen));
  const [selected, setSelected] = useState<string | null>(null);
  const [mapError, setMapError] = useState<string | null>(null);
  useEffect(() => setMapError(null), [reload]);

  const data = result.status === "ready" ? result.data : null;
  const toggle = (id: string | null) => setSelected((current) => (id && id !== current ? id : null));
  const sub = data && (data.lines.length > 0 ? `${data.center.name} · ${data.lines.length} Linien` : data.center.name);

  return (
    <>
      <PageHead title="Liniennetz" sub={sub ?? undefined}>
        <a className="pill-button" href="#/">
          <ChevronLeftIcon size={13} />
          Start
        </a>
      </PageHead>
      {result.status === "loading" && <Loading text="Karte wird geladen …" />}
      {result.status === "error" && <Problem>{result.message}</Problem>}
      {data && (
        <>
          {mapError ? (
            <Problem>{mapError}</Problem>
          ) : (
            // Nur sichtbar eingehängt: Eine Karte in einem versteckten Bereich hätte keine Größe.
            active && (
              <Suspense fallback={<div className="transit-map" />}>
                <TransitMap key={theme} theme={theme} data={data} selected={selected} onSelect={toggle} onError={setMapError} />
              </Suspense>
            )
          )}
          {data.error && <Problem>Haltestellen nicht verfügbar: {data.error}</Problem>}
          {!data.configured && (
            <p className="sub">Haltestellen und Linien erscheinen hier, sobald eine Quelle für Bus und Straßenbahn angebunden ist.</p>
          )}
          {data.lines.length > 0 && (
            <Section title="Linien">
              <ul className="line-list">
                {data.lines.map((line) => (
                  <LineRow key={line.id} line={line} chosen={line.id === selected} onClick={() => toggle(line.id)} names={data.stops} />
                ))}
              </ul>
            </Section>
          )}
        </>
      )}
    </>
  );
}

type RowProps = { line: TransitLine; chosen: boolean; onClick: () => void; names: { id: string; name: string }[] };

function LineRow({ line, chosen, onClick, names }: RowProps) {
  const stops = line.stops.map((id) => names.find((stop) => stop.id === id)?.name ?? "").filter(Boolean);
  return (
    <li>
      <button onClick={onClick} aria-pressed={chosen}>
        <span className="pill">{line.name}</span>
        <span className="what">
          <span className="title">
            {line.from} → {line.to}
          </span>
          <span className="sub">{chosen ? stops.join(" · ") : `${stops.length} Halte`}</span>
        </span>
      </button>
    </li>
  );
}

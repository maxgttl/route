import { useEffect, useRef, useState } from "react";
import type { Feature, FeatureCollection } from "geojson";
import type { JourneyLeg, LonLat } from "../api";
import { clock } from "../format";
import { along, route } from "../geometry";
import { SIM_MOVE, type SimStop } from "../simulation";
import type { Theme } from "../theme";
import { OFFLINE, boundsOf, calm, createMap, maplibregl, prepare, token } from "./mapBase";

type Props = {
  legs: JourneyLeg[];
  /** Weitere Verbindungen zum Vergleich; sie liegen grau unter der gewählten. */
  others?: JourneyLeg[][];
  theme: Theme;
  /** Halte der Simulation (alle Abschnitte) und der aktuelle Schritt; null = keine Simulation */
  stops?: SimStop[];
  step?: number | null;
  onError: (message: string) => void;
};

// Fester Wert statt "= []" im Aufruf: sonst wäre es bei jedem Neuzeichnen ein neues Feld, und die Karte spränge zurück.
const NONE: JourneyLeg[][] = [];

/** Farbe je Art aus tokens.css; Fußwege im Akzent (gepunktet). */
const COLOR_TOKEN: Record<JourneyLeg["mode"], string> = {
  walk: "--accent",
  bike: "--mode-bike",
  tram: "--mode-tram",
  bus: "--mode-tram",
  train: "--mode-train",
};

function mapData(legs: JourneyLeg[], others: JourneyLeg[][]): FeatureCollection {
  const features: Feature[] = [
    ...others.flat().map((leg) => ({
      type: "Feature" as const,
      properties: { mode: leg.mode, other: true },
      geometry: { type: "LineString" as const, coordinates: leg.path },
    })),
    ...legs.map((leg) => ({
      type: "Feature" as const,
      properties: { mode: leg.mode },
      geometry: { type: "LineString" as const, coordinates: leg.path },
    })),
  ];
  // Haltestellen: Ein- und Ausstieg groß und beschriftet, die Halte dazwischen klein
  for (const leg of legs) {
    leg.halts.forEach((halt, index) => {
      const end = index === 0 || index === leg.halts.length - 1;
      features.push({
        type: "Feature",
        properties: { halt: end ? "end" : "between", name: halt.name, mode: leg.mode },
        geometry: { type: "Point", coordinates: halt.position },
      });
    });
  }
  const start = legs[0]?.path[0];
  const finish = legs.at(-1)?.path.at(-1);
  if (start) features.push({ type: "Feature", properties: { point: "start", name: legs[0].from }, geometry: { type: "Point", coordinates: start } });
  if (finish) features.push({ type: "Feature", properties: { point: "finish", name: legs.at(-1)!.to }, geometry: { type: "Point", coordinates: finish } });
  return { type: "FeatureCollection", features };
}

/**
 * Karte der Verbindung: jeder Abschnitt in der Farbe seiner Art (Fußwege gepunktet), Haltestellen
 * als Punkte; ein Klick auf einen Punkt zeigt den Namen. Beim Wechsel hell/dunkel neu aufgebaut.
 */
export default function JourneyMap({ legs, others = NONE, theme, stops = [], step = null, onError }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const badge = useRef<HTMLDivElement>(null);
  const [loaded, setLoaded] = useState(false);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  const latest = useRef({ legs, others, onError });
  latest.current = { legs, others, onError };

  // Rechts mehr Rand, damit Start und Ziel nicht unter den Zoomknöpfen liegen.
  const fit = () => {
    const points = [latest.current.legs, ...latest.current.others].flat().flatMap((leg) => leg.path);
    if (map.current && points.length > 1)
      map.current.fitBounds(boundsOf(points), { padding: { top: 32, bottom: 32, left: 32, right: 64 }, maxZoom: 15.5, duration: 0 });
  };

  useEffect(() => {
    const first = latest.current.legs[0]?.path[0] ?? [0, 0];
    const created = createMap(box.current!, theme, first, 14);
    map.current = created;
    created.on("error", () => {
      if (!ready.current) latest.current.onError(OFFLINE);
    });
    created.on("load", () => {
      const font = prepare(created, box.current);
      const background = token("--bg");
      const text = token("--text");
      // Farbe je Art als Ausdruck: ["match", Art, "walk", Blau, "tram", Lila, …, Ersatz]
      const color = [
        "match",
        ["get", "mode"],
        ...Object.entries(COLOR_TOKEN).flatMap(([mode, name]) => [mode, token(name)]),
        token("--sub"),
      ] as unknown as maplibregl.ExpressionSpecification;
      const line: maplibregl.ExpressionSpecification = ["==", ["geometry-type"], "LineString"];
      const other: maplibregl.ExpressionSpecification = ["==", ["get", "other"], true];
      const chosen: maplibregl.ExpressionSpecification = ["!=", ["get", "other"], true];
      const isWalk: maplibregl.ExpressionSpecification = ["==", ["get", "mode"], "walk"];
      const ride: maplibregl.FilterSpecification = ["all", line, chosen, ["!", isWalk]];
      created.addSource("journey", { type: "geojson", data: mapData(latest.current.legs, latest.current.others) });
      const round = { "line-cap": "round", "line-join": "round" } as const;
      // Die anderen Verbindungen zuerst, damit die gewählte obenauf liegt.
      const grey = { "line-color": token("--sub"), "line-opacity": 0.4 };
      created.addLayer({ id: "other-ride", type: "line", source: "journey", layout: round,
        filter: ["all", line, other, ["!", isWalk]], paint: { ...grey, "line-width": 4 } });
      created.addLayer({ id: "other-walk", type: "line", source: "journey", layout: round,
        filter: ["all", line, other, isWalk], paint: { ...grey, "line-width": 3, "line-dasharray": [0.1, 2] } });
      created.addLayer({ id: "ride-edge", type: "line", source: "journey", layout: round,
        filter: ride, paint: { "line-color": background, "line-width": 9 } });
      created.addLayer({ id: "ride", type: "line", source: "journey", layout: round,
        filter: ride, paint: { "line-color": color, "line-width": 5 } });
      // Fußwege als Punkte: ganz kurze Striche mit runden Enden
      created.addLayer({ id: "walk", type: "line", source: "journey", layout: round,
        filter: ["all", line, chosen, isWalk], paint: { "line-color": color, "line-width": 4, "line-dasharray": [0.1, 2] } });
      // Haltestellen: in der Hintergrundfarbe gefüllt, mit Rand in der Farbe der Linie
      created.addLayer({ id: "halt", type: "circle", source: "journey", filter: ["has", "halt"],
        paint: {
          "circle-radius": ["match", ["get", "halt"], "end", 5, 3],
          "circle-color": background,
          "circle-stroke-color": color,
          "circle-stroke-width": ["match", ["get", "halt"], "end", 2.5, 1.5],
        } });
      created.addLayer({ id: "ends", type: "circle", source: "journey", filter: ["has", "point"],
        paint: { "circle-radius": 6, "circle-color": ["match", ["get", "point"], "start", token("--accent"), text],
          "circle-stroke-color": background, "circle-stroke-width": 2.5 } });
      created.addLayer({
        id: "names",
        type: "symbol",
        source: "journey",
        filter: ["any", ["==", ["get", "halt"], "end"], ["has", "point"]],
        layout: { "text-field": ["get", "name"], "text-font": font, "text-size": 12, "text-anchor": "left",
          "text-offset": [0.9, 0], "text-optional": true },
        paint: { "text-color": text, "text-halo-color": background, "text-halo-width": 1.5 },
      });
      // Halte dazwischen: kleiner und grau beschriftet; wo es zu eng wird, fallen Namen weg
      created.addLayer({
        id: "between-names",
        type: "symbol",
        source: "journey",
        filter: ["==", ["get", "halt"], "between"],
        layout: { "text-field": ["get", "name"], "text-font": font, "text-size": 11, "text-anchor": "left",
          "text-offset": [0.7, 0], "text-optional": true },
        paint: { "text-color": token("--sub"), "text-halo-color": background, "text-halo-width": 1.5 },
      }, "names");
      // Simulation: ein Punkt in der Farbe des Abschnitts, in dem man gerade ist
      created.addSource("sim", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
      created.addLayer({ id: "sim", type: "circle", source: "sim",
        paint: { "circle-radius": 8, "circle-color": color, "circle-stroke-color": background, "circle-stroke-width": 3 } });
      setLoaded(true);
      // Klick auf einen Halt: Name als kleines Fenster (auch für die Halte dazwischen)
      created.on("click", "halt", (event) => {
        const feature = event.features?.[0];
        if (!feature) return;
        new maplibregl.Popup({ closeButton: false, offset: 8 })
          .setLngLat(event.lngLat)
          .setText(String(feature.properties?.name ?? ""))
          .addTo(created);
      });
      created.on("mouseenter", "halt", () => (created.getCanvas().style.cursor = "pointer"));
      created.on("mouseleave", "halt", () => (created.getCanvas().style.cursor = ""));
      ready.current = true;
      fit();
    });
    // Breiter oder schmaler (Fenster, iPhone gedreht): die Verbindung wieder ganz zeigen
    let width = box.current!.clientWidth;
    created.on("resize", () => {
      const now = box.current?.clientWidth ?? width;
      if (ready.current && Math.abs(now - width) > 40) fit();
      width = now;
    });
    return () => {
      ready.current = false;
      setLoaded(false);
      created.remove();
      map.current = null;
    };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Andere Verbindung gewählt oder neue Zeiten: Linien ersetzen.
  useEffect(() => {
    if (!ready.current || !map.current) return;
    (map.current.getSource("journey") as maplibregl.GeoJSONSource).setData(mapData(legs, others));
    fit();
  }, [legs, others]); // eslint-disable-line react-hooks/exhaustive-deps

  // Simulation: Bei jedem Schritt fährt der Punkt vom vorigen Halt zum neuen (entlang der Linie).
  const previous = useRef<number | null>(null);
  useEffect(() => {
    const current = map.current;
    if (!loaded || !current) return;
    const source = current.getSource("sim") as maplibregl.GeoJSONSource;
    const to = step === null ? undefined : stops[step];
    const from = previous.current === null || step === null || step < previous.current ? to : stops[previous.current];
    previous.current = step;
    if (!to?.position || !from) {
      source.setData({ type: "FeatureCollection", features: [] });
      return;
    }
    const leg = legs[to.leg];
    const what = leg.line ? `${leg.line} → ${leg.to}` : leg.mode === "bike" ? "Rad" : "zu Fuß";
    if (badge.current) badge.current.textContent = `Simulation · ${to.time ? `${clock(to.time)} · ` : ""}${what} · ${to.name}`;
    const show = (point: LonLat) =>
      source.setData({ type: "FeatureCollection", features: [
        { type: "Feature", properties: { mode: leg.mode }, geometry: { type: "Point", coordinates: point } },
      ] });
    const path = from === to ? [] : route(legs, from, to);
    if (path.length < 2 || calm()) {
      show(to.position);
      return;
    }
    let frame = 0;
    const begin = performance.now();
    const tick = (stamp: number) => {
      const f = Math.min((stamp - begin) / SIM_MOVE, 1);
      show(along(path, f < 0.5 ? 2 * f * f : 1 - (-2 * f + 2) ** 2 / 2)); // sanft anfahren und bremsen
      if (f < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [step, stops, legs, loaded]);

  return (
    <div className="journey-map-box">
      <div ref={box} className="journey-map" role="region" aria-label="Karte der Verbindung" />
      {step !== null && <div ref={badge} className="sim-badge" role="status" aria-live="off" />}
    </div>
  );
}

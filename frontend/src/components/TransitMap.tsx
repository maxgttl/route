import { useEffect, useRef } from "react";
import type { FeatureCollection } from "geojson";
import type { MapResponse } from "../api";
import type { Theme } from "../theme";
import { OFFLINE, boundsOf, calm, createMap, maplibregl, prepare, token } from "./mapBase";

type Props = {
  data: MapResponse;
  selected: string | null;
  onSelect: (id: string | null) => void;
  onError: (message: string) => void;
  theme: Theme;
};

function linesData(data: MapResponse): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: data.lines.map((line) => ({
      type: "Feature",
      properties: { id: line.id },
      geometry: { type: "LineString", coordinates: line.path },
    })),
  };
}

function stopsData(data: MapResponse): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: data.stops.map((stop) => ({
      type: "Feature",
      properties: { id: stop.id, name: stop.name },
      geometry: { type: "Point", coordinates: stop.position },
    })),
  };
}

/**
 * Die Karte mit Linien und Haltestellen. MapLibre zeichnet sie mit WebGL; React gibt nur
 * den Platz vor und reicht Änderungen (Daten, Auswahl) an die Karte weiter.
 * Beim Wechsel zwischen hell und dunkel wird sie neu aufgebaut (`key` in der Ansicht).
 */
export default function TransitMap({ data, selected, onSelect, onError, theme }: Props) {
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<maplibregl.Map | null>(null);
  const ready = useRef(false);
  // Immer die neuesten Werte, auch in Ereignissen, die beim Aufbau registriert wurden.
  const latest = useRef({ data, selected, onSelect, onError });
  latest.current = { data, selected, onSelect, onError };

  // Zeigt die gewählte Linie (oder alle) und rückt sie ins Bild.
  const show = (animate: boolean) => {
    const current = map.current;
    if (!current || !ready.current) return;
    const { data, selected } = latest.current;
    const accent = token("--accent");
    current.setPaintProperty(
      "lines",
      "line-color",
      selected ? ["case", ["==", ["get", "id"], selected], accent, token("--sub")] : accent,
    );
    current.setPaintProperty("lines", "line-opacity", selected ? ["case", ["==", ["get", "id"], selected], 1, 0.35] : 1);
    const chosen = data.lines.find((line) => line.id === selected);
    const points = chosen ? chosen.path : data.lines.flatMap((line) => line.path);
    if (points.length > 1) {
      current.fitBounds(boundsOf(points), { padding: 48, maxZoom: 15, duration: animate && !calm() ? 600 : 0 });
    }
  };

  useEffect(() => {
    const created = createMap(box.current!, theme, data.center.position);
    map.current = created;

    created.on("error", () => {
      // Fehler vor dem ersten Bild: Stil oder Kacheln nicht erreichbar (z. B. offline).
      if (!ready.current) latest.current.onError(OFFLINE);
    });

    created.on("load", () => {
      const font = prepare(created, box.current);
      const background = token("--bg");

      created.addSource("lines", { type: "geojson", data: linesData(latest.current.data) });
      created.addSource("stops", { type: "geojson", data: stopsData(latest.current.data) });
      const round = { "line-cap": "round", "line-join": "round" } as const;
      // Ein heller bzw. dunkler Rand, damit die Linie auf jeder Straße lesbar bleibt.
      created.addLayer({ id: "lines-edge", type: "line", source: "lines", layout: round,
        paint: { "line-color": background, "line-width": 8 } });
      created.addLayer({ id: "lines", type: "line", source: "lines", layout: round,
        paint: { "line-color": token("--accent"), "line-width": 4.5 } });
      created.addLayer({ id: "stops", type: "circle", source: "stops",
        paint: { "circle-radius": 5, "circle-color": background, "circle-stroke-color": token("--text"), "circle-stroke-width": 2 } });
      created.addLayer({
        id: "stop-names",
        type: "symbol",
        source: "stops",
        minzoom: 11,
        layout: {
          "text-field": ["get", "name"],
          "text-font": font,
          "text-size": 12,
          "text-anchor": "top",
          "text-offset": [0, 0.8],
          "text-optional": true,
        },
        paint: { "text-color": token("--text"), "text-halo-color": background, "text-halo-width": 1.5 },
      });

      // Eine Linie auf der Karte antippen wählt sie aus.
      created.on("click", "lines", (event) => latest.current.onSelect(String(event.features?.[0]?.properties?.id ?? "")));
      created.on("mouseenter", "lines", () => (created.getCanvas().style.cursor = "pointer"));
      created.on("mouseleave", "lines", () => (created.getCanvas().style.cursor = ""));

      ready.current = true;
      show(false);
    });

    return () => {
      ready.current = false;
      created.remove();
      map.current = null;
    };
    // Die Karte entsteht einmal pro Thema; Daten und Auswahl folgen in den Effekten unten.
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  // Neue Daten (Aktualisieren) in die vorhandenen Quellen schreiben.
  useEffect(() => {
    if (!ready.current || !map.current) return;
    (map.current.getSource("lines") as maplibregl.GeoJSONSource).setData(linesData(data));
    (map.current.getSource("stops") as maplibregl.GeoJSONSource).setData(stopsData(data));
    show(false);
  }, [data]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => show(true), [selected]); // eslint-disable-line react-hooks/exhaustive-deps

  return <div ref={box} className="transit-map" role="region" aria-label="Karte mit Linien und Haltestellen" />;
}

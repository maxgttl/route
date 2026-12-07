// Gemeinsame Grundlagen für alle Karten (nur aus den nachgeladenen Kartenkomponenten importieren,
// damit MapLibre nicht im Hauptpaket landet).
import * as maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
// Vite kopiert den Worker (entpackt die Kacheln im Hintergrund) als eigene Datei.
import workerUrl from "maplibre-gl/dist/maplibre-gl-worker.mjs?url";
import type { LonLat } from "../api";
import type { Theme } from "../theme";

maplibregl.setWorkerUrl(workerUrl);

export { maplibregl };

// Kartenstile von OpenFreeMap (Kacheln aus OpenStreetMap, kostenlos, ohne Schlüssel).
const STYLES: Record<Theme, string> = {
  light: "https://tiles.openfreemap.org/styles/positron",
  dark: "https://tiles.openfreemap.org/styles/dark",
};

// Beschriftungen der Bedienelemente (Vorlesen, Tooltips) auf Deutsch.
const LOCALE = {
  "Map.Title": "Karte",
  "NavigationControl.ZoomIn": "Hineinzoomen",
  "NavigationControl.ZoomOut": "Herauszoomen",
  "AttributionControl.ToggleAttribution": "Quellen anzeigen",
};

export const OFFLINE = "Die Karte konnte nicht geladen werden. Ist das Internet erreichbar?";

/** Farbe aus tokens.css, passend zum aktuellen Thema. */
export const token = (name: string) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
export const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

export function boundsOf(points: LonLat[]) {
  const bounds = new maplibregl.LngLatBounds();
  for (const point of points) bounds.extend(point);
  return bounds;
}

/** Eine Karte im Stil der App: Thema, deutsche Bedienelemente, Zoomknöpfe, schmaler Quellenhinweis. */
export function createMap(container: HTMLElement, theme: Theme, center: LonLat, zoom = 13) {
  const map = new maplibregl.Map({
    container,
    style: STYLES[theme],
    center,
    zoom,
    attributionControl: { compact: true },
    locale: LOCALE,
  });
  map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");
  return map;
}

/**
 * Nach dem Laden des Stils: Ortsnamen auf Deutsch, Quellenhinweis eingeklappt.
 * Gibt eine normale (nicht kursive) Schrift zurück, die der Kachel-Server liefert.
 */
export function prepare(map: maplibregl.Map, container: HTMLElement | null): string[] {
  const fonts: string[][] = [];
  for (const layer of map.getStyle().layers) {
    if (layer.type !== "symbol") continue;
    const field = map.getLayoutProperty(layer.id, "text-field");
    if (field !== undefined && JSON.stringify(field).includes("name")) {
      map.setLayoutProperty(layer.id, "text-field", ["coalesce", ["get", "name:de"], ["get", "name"]]);
    }
    const font = layer.layout?.["text-font"];
    if (Array.isArray(font)) fonts.push(font as string[]);
  }
  const attribution = container?.querySelector(".maplibregl-ctrl-attrib");
  attribution?.removeAttribute("open");
  attribution?.classList.remove("maplibregl-compact-show");
  return fonts.find((names) => names.some((name) => name.includes("Regular"))) ?? fonts[0] ?? ["Noto Sans Regular"];
}

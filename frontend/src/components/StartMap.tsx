// Die Karte oben auf der Startseite: nur Überblick und der eigene Standort.
import { useEffect, useRef, useState } from "react";
import type { LonLat } from "../api";
import type { Theme } from "../theme";
import { OFFLINE, createMap, maplibregl, prepare } from "./mapBase";

const GERMANY: LonLat = [10.45, 51.16];

type Props = { theme: Theme; here: LonLat | null; around: LonLat | null };

export default function StartMap({ theme, here, around }: Props) {
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<maplibregl.Map | null>(null);
  const [offline, setOffline] = useState(false);
  const center = here ?? around;

  useEffect(() => {
    const next = createMap(container.current!, theme, center ?? GERMANY, center ? 14 : 4.5);
    let loaded = false;
    next.on("load", () => {
      loaded = true;
      prepare(next, container.current);
    });
    next.on("error", () => {
      if (!loaded) setOffline(true);
    });
    setMap(next);
    return () => next.remove();
  }, [theme]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (map && center) map.jumpTo({ center, zoom: 14 });
  }, [map, center?.[0], center?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!map || !here) return;
    const dot = document.createElement("div");
    dot.className = "here-dot";
    const marker = new maplibregl.Marker({ element: dot }).setLngLat(here).addTo(map);
    return () => void marker.remove();
  }, [map, here?.[0], here?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <>
      <div ref={container} className="start-canvas" />
      {offline && <p className="problem">{OFFLINE}</p>}
    </>
  );
}

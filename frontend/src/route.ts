import { useEffect, useState } from "react";

/** Die App hat eine Seite ("route") und das Liniennetz ("karte") als Unterseite. */
export type Page = "route" | "karte";

const current = (): Page => (window.location.hash === "#/karte" ? "karte" : "route");

/** Die Ansicht steht in der Adresse (#/karte), so funktionieren auch Zurück und Links. */
export function usePage(): Page {
  const [page, setPage] = useState<Page>(current);
  useEffect(() => {
    const update = () => setPage(current());
    window.addEventListener("hashchange", update);
    return () => window.removeEventListener("hashchange", update);
  }, []);
  return page;
}

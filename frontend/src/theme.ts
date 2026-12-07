import { useEffect, useState } from "react";

export type Theme = "light" | "dark";

const KEY = "route.theme";
const system = () => (matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light");

function stored(): Theme | null {
  try {
    const value = localStorage.getItem(KEY);
    return value === "light" || value === "dark" ? value : null;
  } catch {
    return null;
  }
}

/**
 * Hell oder dunkel. Ohne eigene Wahl folgt die App dem System; der Schalter merkt sich die Wahl.
 * Das Thema steht als `data-theme` am <html>-Element, die Farben dazu in tokens.css.
 */
export function useTheme(): [Theme, () => void] {
  const [choice, setChoice] = useState<Theme | null>(stored);
  const [fallback, setFallback] = useState<Theme>(system);
  const theme = choice ?? fallback;

  useEffect(() => {
    const query = matchMedia("(prefers-color-scheme: dark)");
    const update = () => setFallback(system());
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
  }, [theme]);

  const toggle = () => {
    const next = theme === "dark" ? "light" : "dark";
    setChoice(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* ohne Speicher gilt die Wahl nur bis zum Neuladen */
    }
  };
  return [theme, toggle];
}

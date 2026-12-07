import { useState } from "react";
import { loadStatus } from "./api";
import { MoonIcon, RefreshIcon, SunIcon } from "./components/icons";
import { usePage } from "./route";
import { useTheme } from "./theme";
import { useApi } from "./useApi";
import { MapView } from "./views/MapView";
import { TravelView } from "./views/TravelView";

export function App() {
  const page = usePage();
  const [theme, toggleTheme] = useTheme();
  // Jede Erhöhung lädt alles neu.
  const [reload, setReload] = useState(0);
  const status = useApi(loadStatus, 0);
  const demo = status.status === "ready" && status.data.demo;
  const themeLabel = theme === "dark" ? "Helles Design" : "Dunkles Design";

  return (
    <div className="app">
      <div className="topbar">
        {demo && <span className="badge">Demo-Daten</span>}
        <button className="round" onClick={() => setReload(reload + 1)} aria-label="Aktualisieren" title="Aktualisieren">
          <RefreshIcon size={16} />
        </button>
        <button className="round" onClick={toggleTheme} aria-label={themeLabel} title={themeLabel}>
          {theme === "dark" ? <SunIcon size={16} /> : <MoonIcon size={16} />}
        </button>
      </div>

      {/* Beide Ansichten bleiben eingehängt, so wird beim Wechseln nichts neu geladen. */}
      <main className="content">
        <section hidden={page !== "route"}>
          <TravelView reload={reload} theme={theme} active={page === "route"} />
        </section>
        <section hidden={page !== "karte"}>
          <MapView theme={theme} active={page === "karte"} reload={reload} />
        </section>
      </main>
    </div>
  );
}

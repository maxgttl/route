import { useState } from "react";
import { ApiError, loadStatus } from "./api";
import { Gate } from "./components/Gate";
import { Wordmark } from "./components/Logo";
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
  // Antwortet der Server mit 401, fehlt der Zugangscode; nach der Eingabe wird neu gefragt.
  const [session, setSession] = useState(0);
  const [locked, setLocked] = useState(false);
  const status = useApi(
    (signal) =>
      loadStatus(signal).then(
        (data) => {
          setLocked(false);
          return data;
        },
        (error) => {
          setLocked(error instanceof ApiError && error.status === 401);
          throw error;
        },
      ),
    session,
  );
  const demo = status.status === "ready" && status.data.demo;
  const themeLabel = theme === "dark" ? "Helles Design" : "Dunkles Design";

  if (locked) return <Gate onDone={() => setSession(session + 1)} />;
  if (status.status === "loading") return null;

  return (
    <div className="app">
      <div className="topbar">
        <a className="brand" href="#">
          <Wordmark height={22} />
        </a>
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
          <TravelView demoLocation={status.status === "ready" ? status.data.location : undefined} reload={reload} theme={theme} active={page === "route"} />
        </section>
        <section hidden={page !== "karte"}>
          <MapView theme={theme} active={page === "karte"} reload={reload} />
        </section>
      </main>
    </div>
  );
}

import { useState } from "react";
import { login } from "../api";
import { Mark, Wordmark } from "./Logo";

/** Vor der App: einmal den eigenen Zugangscode eingeben, danach merkt ihn sich ein Cookie. */
export function Gate({ onDone }: { onDone: () => void }) {
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      className="gate"
      onSubmit={(event) => {
        event.preventDefault();
        setBusy(true);
        setError(null);
        login(code)
          .then(onDone)
          .catch((problem: Error) => setError(problem.message))
          .finally(() => setBusy(false));
      }}
    >
      <Mark />
      <h1>
        <Wordmark height={44} />
      </h1>
      <p className="sub">Direkter als gedacht.</p>
      <div className="search" data-boxed>
        <input
          type="password"
          value={code}
          onChange={(event) => setCode(event.target.value)}
          aria-label="Zugangscode"
          placeholder="Zugangscode"
          autoComplete="current-password"
        />
      </div>
      <button className="button primary" disabled={!code || busy}>
        Öffnen
      </button>
      {error && <p className="problem">{error}</p>}
    </form>
  );
}

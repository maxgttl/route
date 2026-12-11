import { type ReactNode, useEffect, useRef, useState } from "react";
import { matches } from "../match";
import { ClearIcon, SearchIcon } from "./icons";

type Found<T> = { items: T[]; error: string | null };
type Result<T> = { status: "idle" } | { status: "loading" } | ({ status: "done" } & Found<T>);

type Props<T> = {
  label: string; // für Screenreader, z. B. "Stadt suchen"
  prefix?: string; // sichtbar vor dem Feld, z. B. "Von"
  placeholder: string;
  /** Was das Feld zeigt, solange niemand tippt (z. B. der gewählte Bahnhof). */
  value?: string;
  find: (query: string, signal: AbortSignal) => Promise<Found<T>>;
  keyOf: (item: T) => string;
  nameOf: (item: T) => string;
  detailOf?: (item: T) => string;
  /** Symbol vor jedem Treffer */
  iconOf?: (item: T) => ReactNode;
  onSelect: (item: T) => void;
  /** Eigene Orte: im leeren Feld alle, beim Tippen die passenden sofort oben; mit eigenem Text und Knopf */
  suggested?: T[];
  suggestedDetail?: (item: T) => string;
  suggestedAction?: (item: T) => { label: string; run: () => void } | null;
  /** Ab so vielen Zeichen wird gesucht, und so lange nach dem letzten Tastendruck (ms). */
  minLength?: number;
  delay?: number;
  /** Mit Rand statt Fläche und ohne Lupe (Von und Bis) */
  boxed?: boolean;
  /** Eigenes Icon vorn im Feld statt der Lupe */
  icon?: ReactNode;
};

/** Auf dem iPhone wird die Suche zur eigenen Ansicht über der ganzen Seite (wie in Apple Karten). */
const narrow = () => matchMedia("(max-width: 720px)").matches;

/** Suchfeld mit Vorschlägen; fragt erst nach einer kurzen Tipppause. */
export function Search<T>({ label, prefix, placeholder, value = "", find, keyOf, nameOf, detailOf, iconOf, onSelect, minLength = 2, delay = 300, boxed = false, icon, suggested = [], suggestedDetail, suggestedAction }: Props<T>) {
  const [focused, setFocused] = useState(false);
  const [full, setFull] = useState(false);
  const [query, setQuery] = useState(value);
  const [typing, setTyping] = useState(false);
  const [result, setResult] = useState<Result<T>>({ status: "idle" });
  const input = useRef<HTMLInputElement>(null);
  const host = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!typing) setQuery(value);
  }, [value, typing]);

  useEffect(() => {
    const text = query.trim();
    if (!typing || text.length < minLength) return setResult({ status: "idle" });
    const controller = new AbortController();
    const timer = setTimeout(() => {
      setResult({ status: "loading" });
      find(text, controller.signal)
        .then((found) => setResult({ status: "done", ...found }))
        .catch((error: Error) => {
          if (!controller.signal.aborted) setResult({ status: "done", items: [], error: error.message });
        });
    }, delay);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, typing]); // eslint-disable-line react-hooks/exhaustive-deps

  // Die Ansicht endet über der Tastatur: Höhe des sichtbaren Bereichs übernehmen.
  // Solange sie offen ist, tritt die Leiste oben zurück (sie läge sonst darüber).
  useEffect(() => {
    document.body.classList.toggle("search-open", full);
    const viewport = window.visualViewport;
    if (!full || !viewport) return () => document.body.classList.remove("search-open");
    const fit = () => {
      host.current?.style.setProperty("--visible", `${viewport.height}px`);
      host.current?.style.setProperty("--offset", `${viewport.offsetTop}px`);
    };
    fit();
    viewport.addEventListener("resize", fit);
    viewport.addEventListener("scroll", fit);
    return () => {
      viewport.removeEventListener("resize", fit);
      viewport.removeEventListener("scroll", fit);
      document.body.classList.remove("search-open");
    };
  }, [full]);

  const close = () => {
    setTyping(false);
    setFocused(false);
    setFull(false);
  };
  const choose = (item: T) => {
    setTyping(false);
    onSelect(item);
    // Fertig mit diesem Feld: Der nächste Klick hinein markiert wieder alles (iPhone: Tastatur zu).
    input.current?.blur();
    close();
  };

  const text = query.trim();
  const searching = typing && text.length > 0;
  // Eigene Orte zuerst: beim Tippen die passenden sofort, ohne auf die Suche zu warten.
  const own = searching
    ? suggested.filter((item) => matches(text, [nameOf(item), suggestedDetail?.(item) ?? ""]))
    : suggested;
  const ownKeys = new Set(own.map(keyOf));
  const found = result.status === "done" ? result.items.filter((item) => !ownKeys.has(keyOf(item))).slice(0, 8) : [];
  const open = focused && (own.length > 0 || result.status !== "idle");

  const entry = (item: T, detail: string | undefined) => (
    <button onMouseDown={(event) => event.preventDefault()} onClick={() => choose(item)}>
      {iconOf?.(item)}
      <span>{nameOf(item)}</span>
      {detail && <span className="sub">{detail}</span>}
    </button>
  );

  return (
    <div className="search-host" ref={host} data-full={full || undefined}>
      <div className="search-row">
        <div className="search" role="search" data-boxed={boxed || undefined}>
          {icon ?? (!boxed && <SearchIcon size={16} />)}
          {prefix && <span className="sub">{prefix}</span>}
          <input
            type="text"
            inputMode="search"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setTyping(true);
            }}
            ref={input}
            // Neu tippen ersetzt den gewählten Ort, statt an ihn anzuhängen ("Musterstadt HbBeispielburgf").
            onFocus={(event) => {
              setFocused(true);
              setFull(narrow());
              event.target.select();
            }}
            onClick={(event) => {
              if (!typing) event.currentTarget.select();
            }}
            onBlur={() =>
              setTimeout(() => {
                if (document.activeElement !== input.current) close();
              }, 200)
            }
            placeholder={placeholder}
            aria-label={label}
            autoComplete="off"
          />
          {focused && query && (
            // Wie auf dem iPhone: ein Tipp leert das Feld, die Tastatur bleibt offen.
            <button
              type="button"
              className="clear"
              aria-label="Text löschen"
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => {
                setQuery("");
                setTyping(true);
                input.current?.focus();
              }}
            >
              <ClearIcon size={20} />
            </button>
          )}
        </div>
        {full && (
          <button className="link" onMouseDown={(event) => event.preventDefault()} onClick={() => { input.current?.blur(); close(); }}>
            Abbrechen
          </button>
        )}
      </div>
      {open && (
        <div className="results">
          <ul>
            {own.map((item) => {
              const action = searching ? null : suggestedAction?.(item);
              return (
                <li key={keyOf(item)} className="suggestion">
                  {entry(item, suggestedDetail?.(item))}
                  {action && (
                    <button className="aside" onMouseDown={(event) => event.preventDefault()} onClick={action.run}>
                      {action.label}
                    </button>
                  )}
                </li>
              );
            })}
            {found.map((item) => (
              <li key={keyOf(item)}>{entry(item, detailOf?.(item))}</li>
            ))}
          </ul>
          {result.status === "loading" && <p className="sub">Suche läuft …</p>}
          {result.status === "done" && result.error && <p className="problem">{result.error}</p>}
          {result.status === "done" && !result.error && found.length === 0 && own.length === 0 && <p className="sub">Keine Treffer.</p>}
        </div>
      )}
    </div>
  );
}

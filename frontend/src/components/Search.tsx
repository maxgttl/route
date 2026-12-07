import { type ReactNode, useEffect, useRef, useState } from "react";
import { SearchIcon } from "./icons";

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
  /** Vorschläge, solange noch nichts getippt ist, mit eigenem Text und einem Knopf daneben */
  suggested?: T[];
  suggestedDetail?: (item: T) => string;
  suggestedAction?: (item: T) => { label: string; run: () => void };
  /** Ab so vielen Zeichen wird gesucht, und so lange nach dem letzten Tastendruck (ms). */
  minLength?: number;
  delay?: number;
  /** Mit Rand statt Fläche und ohne Lupe (Von und Bis) */
  boxed?: boolean;
  /** Eigenes Icon vorn im Feld statt der Lupe */
  icon?: ReactNode;
};

/** Suchfeld mit Vorschlägen; fragt erst nach einer kurzen Tipppause. */
export function Search<T>({ label, prefix, placeholder, value = "", find, keyOf, nameOf, detailOf, iconOf, onSelect, minLength = 2, delay = 300, boxed = false, icon, suggested = [], suggestedDetail, suggestedAction }: Props<T>) {
  const [focused, setFocused] = useState(false);
  const [query, setQuery] = useState(value);
  const [typing, setTyping] = useState(false);
  const [result, setResult] = useState<Result<T>>({ status: "idle" });
  const input = useRef<HTMLInputElement>(null);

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

  return (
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
          event.target.select();
        }}
        onClick={(event) => {
          if (!typing) event.currentTarget.select();
        }}
        onBlur={() =>
          setTimeout(() => {
            if (document.activeElement === input.current) return;
            setTyping(false);
            setFocused(false);
          }, 200)
        }
        placeholder={placeholder}
        aria-label={label}
        autoComplete="off"
      />
      {focused && suggested.length > 0 && result.status === "idle" && (!typing || !query.trim()) && (
        <div className="results">
          <ul>
            {suggested.map((item) => (
              <li key={keyOf(item)} className="suggestion">
                <button
                  onMouseDown={(event) => event.preventDefault()}
                  onClick={() => {
                    setTyping(false);
                    onSelect(item);
                    input.current?.blur();
                  }}
                >
                  {iconOf?.(item)}
                  <span>{nameOf(item)}</span>
                  {suggestedDetail && <span className="sub">{suggestedDetail(item)}</span>}
                </button>
                {suggestedAction && (
                  <button className="aside" onMouseDown={(event) => event.preventDefault()} onClick={suggestedAction(item).run}>
                    {suggestedAction(item).label}
                  </button>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}
      {result.status !== "idle" && (
        <div className="results">
          {result.status === "loading" && <p className="sub">Suche läuft …</p>}
          {result.status === "done" && result.error && <p className="problem">{result.error}</p>}
          {result.status === "done" && !result.error && result.items.length === 0 && <p className="sub">Keine Treffer.</p>}
          {result.status === "done" && result.items.length > 0 && (
            <ul>
              {result.items.slice(0, 8).map((item) => (
                <li key={keyOf(item)}>
                  <button
                    onMouseDown={(event) => event.preventDefault()}
                    onClick={() => {
                      setTyping(false);
                      onSelect(item);
                      // Fertig mit diesem Feld: Der nächste Klick hinein markiert wieder alles (iPhone: Tastatur zu).
                      input.current?.blur();
                    }}
                  >
                    {iconOf?.(item)}
                    <span>{nameOf(item)}</span>
                    {detailOf && <span className="sub">{detailOf(item)}</span>}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}

// Das Logo "umweg.": selbst gezeichnet als SVG, ohne zusätzliche Schrift.

/** Der Schriftzug; die Buchstaben in Textfarbe, der Punkt in der Markenfarbe. */
export function Wordmark({ height = 24 }: { height?: number }) {
  return (
    <svg className="wordmark" height={height} viewBox="740 200 1140 252" role="img" aria-label="umweg">
      <g fill="none" stroke="currentColor" strokeWidth="44" strokeLinecap="round" strokeLinejoin="round">
        <path d="M764 228V305C764 362 884 362 884 305M884 228V345" />
        <path d="M944 345V228M944 270C944 214 1048 214 1048 270V345M1048 270C1048 214 1152 214 1152 270V345" />
        <path d="M1202 228L1250 343L1300 232L1350 343L1398 228" />
        <path d="M1448 287H1564C1564 251 1540 227 1507 227C1472 227 1448 253 1448 287C1448 321 1472 346 1509 346C1531 346 1547 340 1559 330" />
        <circle cx="1690" cy="286" r="60" />
        <path d="M1760 228V362C1760 436 1666 446 1622 406" />
      </g>
      <circle cx="1838" cy="338" r="40" fill="var(--brand)" />
    </svg>
  );
}

/** Das App-Symbol: das "u" aus dem Schriftzug mit pinkem Punkt, auf Schwarz wie auf dem Home-Bildschirm. */
export function Mark({ size = 96 }: { size?: number }) {
  return <img className="mark" src="/favicon.svg" width={size} height={size} alt="" />;
}

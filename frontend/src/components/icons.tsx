import type { ReactNode } from "react";

// Schlichte Linien-Icons für die Oberfläche (24 x 24, Strichstärke 1.6).
function Svg({ children, size = 20, tone }: { children: ReactNode; size?: number; tone?: string }) {
  return (
    <svg
      className="ui-icon"
      data-tone={tone}
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.6"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

type IconProps = { size?: number; tone?: string };

export const RefreshIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M19.5 12a7.5 7.5 0 1 1-2.2-5.3" />
    <path d="M19.5 4.5v4h-4" />
  </Svg>
);

export const ChevronIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m9.5 6 6 6-6 6" />
  </Svg>
);

/** Gefaltete Karte */
export const MapIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M3.5 6.5 9 4.5l6 2 5.5-2v13L15 19.5l-6-2-5.5 2z" />
    <path d="M9 4.5v13M15 6.5v13" />
  </Svg>
);

export const SearchIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="11" cy="11" r="6.5" />
    <path d="m16 16 4.5 4.5" />
  </Svg>
);

export const ChevronDownIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m6 9.5 6 6 6-6" />
  </Svg>
);

export const ChevronLeftIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="m14.5 6-6 6 6 6" />
  </Svg>
);

/** Start einer Strecke: Ring mit Punkt (wie der Start auf der Karte) */
export const StartIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="7" />
    <circle cx="12" cy="12" r="2.6" fill="currentColor" stroke="none" />
  </Svg>
);

export const PinIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M12 21s6.5-5.7 6.5-11a6.5 6.5 0 0 0-13 0c0 5.3 6.5 11 6.5 11z" />
    <circle cx="12" cy="10" r="2.3" />
  </Svg>
);

export const SwapIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M7.5 4.5v15M4 8l3.5-3.5L11 8" />
    <path d="M16.5 19.5v-15M13 16l3.5 3.5L20 16" />
  </Svg>
);

export const SunIcon = (p: IconProps) => (
  <Svg {...p}>
    <circle cx="12" cy="12" r="4" />
    <path d="M12 2.5v2M12 19.5v2M2.5 12h2M19.5 12h2M5.3 5.3l1.4 1.4M17.3 17.3l1.4 1.4M5.3 18.7l1.4-1.4M17.3 6.7l1.4-1.4" />
  </Svg>
);

export const MoonIcon = (p: IconProps) => (
  <Svg {...p}>
    <path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z" />
  </Svg>
);

const icon = (children: ReactNode) => (p: IconProps) => <Svg {...p}>{children}</Svg>;

/** Voller Kreis mit X (Text löschen, wie auf dem iPhone) */
export const ClearIcon = icon(
  <>
    <circle cx="12" cy="12" r="10" fill="currentColor" stroke="none" />
    <path d="m9 9 6 6M15 9l-6 6" stroke="var(--bg)" strokeWidth="2" />
  </>,
);
export const HomeIcon = icon(<path d="M4 11 12 4.5l8 6.5M6 9.5V19h12V9.5M10 19v-5h4v5" />);
export const UniIcon = icon(<path d="m2.5 9.5 9.5-4.5 9.5 4.5-9.5 4.5zM6.5 11.5V16c3 2.5 8 2.5 11 0v-4.5M21.5 9.5V15" />);
export const SportIcon = icon(<path d="M6.5 7v10M17.5 7v10M3.5 9.5v5M20.5 9.5v5M6.5 12h11" />);
export const WorkIcon = icon(<path d="M4 8h16v11H4zM9 8V5.5h6V8M4 13h16" />);
export const HeartIcon = icon(<path d="M12 19.5S4 14.7 4 9.3A4.3 4.3 0 0 1 12 7a4.3 4.3 0 0 1 8 2.3c0 5.4-8 10.2-8 10.2z" />);
export const StarIcon = icon(<path d="m12 4 2.4 5 5.4.7-4 3.8 1 5.5-4.8-2.7-4.8 2.7 1-5.5-4-3.8 5.4-.7z" />);
export const ClockIcon = icon(<path d="M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zM12 8v4.5l3 2" />);
export const PlusIcon = icon(<path d="M12 6v12M6 12h12" />);
export const LocateIcon = icon(<path d="M20 4 4 11l7 2 2 7z" />);
export const CartIcon = icon(<path d="M3.5 5h2l2 10h10l2-7H6.5M9 19.5h.01M17 19.5h.01" />);
export const CafeIcon = icon(<path d="M5 9h11v5a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5zM16 10.5h1.5a2.5 2.5 0 0 1 0 5H16M8 4v2M12 4v2" />);
export const MusicIcon = icon(<path d="M9 17.5V6l10-2v11.5M9 17.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0zM19 15.5a2.5 2.5 0 1 1-5 0 2.5 2.5 0 0 1 5 0z" />);
/** Zug von vorn: für Bahnhöfe */
export const TrainIcon = icon(<path d="M8 3h8a3 3 0 0 1 3 3v8a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3V6a3 3 0 0 1 3-3zM5 10h14M8 21l2-4M16 21l-2-4M9 13.5h.01M15 13.5h.01" />);

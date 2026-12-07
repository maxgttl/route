// "Zuhause", Favoriten und zuletzt gesuchte Orte bleiben nur in diesem Browser (ADR 0001).
import type { JourneyPlace } from "./api";

export const FAVORITE_ICONS = ["home", "uni", "work", "sport", "cart", "cafe", "music", "heart", "star"] as const;
export type FavoriteIcon = (typeof FAVORITE_ICONS)[number];
/** Die Palette des E.V.-Kalenders; die Werte stehen als `--fav-*` in tokens.css. */
export const FAVORITE_COLORS = [
  "blue", "orange", "green", "red", "yellow", "mint", "teal", "indigo", "purple", "pink", "brown", "gray",
] as const;
export type FavoriteColor = (typeof FAVORITE_COLORS)[number];
export type Style = { icon: FavoriteIcon; color: FavoriteColor };
export type Favorite = Style & { label: string; place: JourneyPlace };

export const HOME_STYLE: Style = { icon: "home", color: "blue" };
/** Vorschlag, solange niemand selbst eine Farbe gewählt hat. */
export const DEFAULT_COLOR: Record<FavoriteIcon, FavoriteColor> = {
  home: "blue", uni: "orange", sport: "green", work: "indigo", cart: "teal", cafe: "brown", music: "purple",
  heart: "red", star: "yellow",
};

export type Saved = { home: JourneyPlace | null; recent: JourneyPlace[]; favorites: Favorite[]; homeStyle?: Style };

const KEY = "route.places";
export const MAX_RECENT = 5;
export const MAX_FAVORITES = 8;
const EMPTY: Saved = { home: null, recent: [], favorites: [] };

type Store = Pick<Storage, "getItem" | "setItem">;

const isPlace = (value: unknown): value is JourneyPlace => {
  const place = value as JourneyPlace | null;
  return (
    typeof place?.id === "string" && typeof place.name === "string" && typeof place.kind === "string" &&
    typeof place.latitude === "number" && typeof place.longitude === "number"
  );
};

const isStyle = (value: unknown): value is Style => {
  const style = value as Style | null;
  return !!style && FAVORITE_ICONS.includes(style.icon) && FAVORITE_COLORS.includes(style.color);
};

/** Ältere Einträge haben noch keine Farbe: dann die zum Icon. */
function toFavorite(value: unknown): Favorite | null {
  const favorite = value as Favorite | null;
  if (typeof favorite?.label !== "string" || !FAVORITE_ICONS.includes(favorite.icon) || !isPlace(favorite.place)) return null;
  return FAVORITE_COLORS.includes(favorite.color) ? favorite : { ...favorite, color: DEFAULT_COLOR[favorite.icon] };
}

/** Der Standort gilt nur für den Moment: Er wird nie gespeichert. */
export const isHere = (place: JourneyPlace) => place.id.startsWith("here:");

/** Ohne Speicher (privates Fenster) oder mit kaputtem Inhalt: nichts gespeichert. */
export function loadSaved(store?: Store): Saved {
  try {
    const data = JSON.parse((store ?? localStorage).getItem(KEY) ?? "null");
    return {
      home: isPlace(data?.home) ? data.home : null,
      recent: Array.isArray(data?.recent) ? data.recent.filter(isPlace).slice(0, MAX_RECENT) : [],
      favorites: Array.isArray(data?.favorites)
        ? (data.favorites as unknown[]).flatMap((entry) => toFavorite(entry) ?? []).slice(0, MAX_FAVORITES)
        : [],
      ...(isStyle(data?.homeStyle) ? { homeStyle: data.homeStyle } : {}),
    };
  } catch {
    return EMPTY;
  }
}

export function storeSaved(saved: Saved, store?: Store): void {
  try {
    (store ?? localStorage).setItem(KEY, JSON.stringify(saved));
  } catch {
    /* dann gilt es nur bis zum Neuladen */
  }
}

/** Der gewählte Ort steht vorn, jeder nur einmal. */
export const remember = (saved: Saved, place: JourneyPlace): Saved =>
  isHere(place)
    ? saved
    : { ...saved, recent: [place, ...saved.recent.filter((other) => other.id !== place.id)].slice(0, MAX_RECENT) };

/** Ein Ort ist höchstens einmal Favorit; ein neuer Eintrag ersetzt den alten an seiner Stelle. */
export function addFavorite(saved: Saved, favorite: Favorite): Saved {
  const known = saved.favorites.some((other) => other.place.id === favorite.place.id);
  const favorites = known
    ? saved.favorites.map((other) => (other.place.id === favorite.place.id ? favorite : other))
    : [...saved.favorites, favorite].slice(-MAX_FAVORITES);
  return { ...saved, favorites };
}

export const removeFavorite = (saved: Saved, placeId: string): Saved => ({
  ...saved,
  favorites: saved.favorites.filter((favorite) => favorite.place.id !== placeId),
});

/** "Zuletzt" auf der Startseite: ohne das, was schon als Favorit darüber steht. */
export const recentOnly = (saved: Saved): JourneyPlace[] =>
  saved.recent.filter((place) => place.id !== saved.home?.id && !saved.favorites.some((f) => f.place.id === place.id));

/** Die Vorschläge im leeren Feld: Zuhause zuerst, dann die letzten Orte ohne Zuhause. */
export const suggestions = (saved: Saved): JourneyPlace[] =>
  saved.home ? [saved.home, ...saved.recent.filter((place) => place.id !== saved.home!.id)] : saved.recent;

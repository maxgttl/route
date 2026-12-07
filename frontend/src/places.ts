// "Zuhause", Favoriten und zuletzt gesuchte Orte bleiben nur in diesem Browser (ADR 0001).
import type { JourneyPlace } from "./api";

export const FAVORITE_ICONS = ["home", "uni", "work", "train", "sport", "cart", "cafe", "music", "heart", "star"] as const;
export type FavoriteIcon = (typeof FAVORITE_ICONS)[number];
export type Favorite = { icon: FavoriteIcon; label: string; place: JourneyPlace };

export type Saved = { home: JourneyPlace | null; recent: JourneyPlace[]; favorites: Favorite[] };

// Alter Name bleibt, sonst wären gespeicherte Favoriten weg.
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

const isFavorite = (value: unknown): value is Favorite => {
  const favorite = value as Favorite | null;
  return typeof favorite?.label === "string" && FAVORITE_ICONS.includes(favorite.icon) && isPlace(favorite.place);
};

/** Der Standort gilt nur für den Moment: Er wird nie gespeichert. */
export const isHere = (place: JourneyPlace) => place.id.startsWith("here:");

/** Ohne Speicher (privates Fenster) oder mit kaputtem Inhalt: nichts gespeichert. */
export function loadSaved(store?: Store): Saved {
  try {
    const data = JSON.parse((store ?? localStorage).getItem(KEY) ?? "null");
    return {
      home: isPlace(data?.home) ? data.home : null,
      recent: Array.isArray(data?.recent) ? data.recent.filter(isPlace).slice(0, MAX_RECENT) : [],
      favorites: Array.isArray(data?.favorites) ? data.favorites.filter(isFavorite).slice(0, MAX_FAVORITES) : [],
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

/** Die eigenen Orte für Von und Bis: Zuhause, Favoriten, dann die letzten; jeder nur einmal. */
export function suggestions(saved: Saved): JourneyPlace[] {
  const all = [...(saved.home ? [saved.home] : []), ...saved.favorites.map((f) => f.place), ...saved.recent];
  return all.filter((place, index) => all.findIndex((other) => other.id === place.id) === index);
}

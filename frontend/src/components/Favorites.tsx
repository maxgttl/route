// Favoriten und zuletzt gesuchte Orte auf der Startseite. Alles bleibt in diesem Browser.
import { useState } from "react";
import type { JourneyPlace } from "../api";
import { loadJourneyPlaces } from "../api";
import {
  FAVORITE_COLORS, FAVORITE_ICONS, type Favorite, type FavoriteColor, type FavoriteIcon, HOME_STYLE,
  type Saved, addFavorite, recentOnly, removeFavorite,
} from "../places";
import { Search } from "./Search";
import {
  CafeIcon, CartIcon, ChevronIcon, ClockIcon, HeartIcon, HomeIcon, MusicIcon, PlusIcon, SportIcon, StarIcon, UniIcon, WorkIcon,
} from "./icons";

const ICONS = {
  home: HomeIcon, uni: UniIcon, work: WorkIcon, sport: SportIcon, cart: CartIcon, cafe: CafeIcon, music: MusicIcon,
  heart: HeartIcon, star: StarIcon,
};
const ICON_LABEL: Record<FavoriteIcon, string> = {
  home: "Haus", uni: "Uni", work: "Arbeit", sport: "Sport", cart: "Einkaufen", cafe: "Café", music: "Musik",
  heart: "Herz", star: "Stern",
};
const COLOR_LABEL: Record<FavoriteColor, string> = {
  blue: "Blau", orange: "Orange", green: "Grün", red: "Rot", yellow: "Gelb", mint: "Mint", teal: "Türkis",
  indigo: "Indigo", purple: "Violett", pink: "Pink", brown: "Braun", gray: "Grau",
};

const where = (place: JourneyPlace) => [place.name, place.area].filter(Boolean).join(" · ");

/** Ohne Farbe grau; ohne Symbol leer. */
function Tile({ icon, color }: { icon: FavoriteIcon | null; color?: FavoriteColor | null }) {
  const Icon = icon ? ICONS[icon] : PlusIcon;
  return (
    <span className="tile" data-color={color ?? undefined}>
      <Icon size={18} />
    </span>
  );
}

type Props = {
  saved: Saved;
  onSaved: (saved: Saved) => void;
  /** Ein Tipp auf eine Zeile: dorthin fahren */
  onGo: (place: JourneyPlace) => void;
};

export function Favorites({ saved, onSaved, onGo }: Props) {
  const [editing, setEditing] = useState(false);
  const [adding, setAdding] = useState<"home" | "favorite" | null>(null);
  // Ort des Eintrags, dessen Name, Symbol und Farbe gerade geändert werden ("home" = Zuhause)
  const [changing, setChanging] = useState<string | null>(null);
  const rows = [
    ...(saved.home
      ? [{ key: "home", ...(saved.homeStyle ?? HOME_STYLE), label: "Zuhause", place: saved.home, remove: () => onSaved({ ...saved, home: null }) }]
      : []),
    ...saved.favorites.map((f) => ({ ...f, key: f.place.id, remove: () => onSaved(removeFavorite(saved, f.place.id)) })),
  ];
  const recent = recentOnly(saved);
  const close = () => {
    setAdding(null);
    setChanging(null);
  };
  const done = (next: Saved) => {
    onSaved(next);
    close();
  };

  return (
    <>
      <div className="list-head">
        <h2>Favoriten</h2>
        {rows.length > 0 && (
          <button
            className="link"
            onClick={() => {
              setEditing(!editing);
              close();
            }}
          >
            {editing ? "Fertig" : "Bearbeiten"}
          </button>
        )}
      </div>
      <ul className="places">
        {rows.map((row) => (
          <li key={row.key}>
            <button
              className="place-row"
              aria-label={editing ? `${row.label} ändern` : undefined}
              onClick={() => (editing ? setChanging(row.key) : onGo(row.place))}
            >
              <Tile icon={row.icon} color={row.color} />
              <span className="what">
                <span>{row.label}</span>
                <span className="sub">{where(row.place)}</span>
              </span>
              {!editing && <ChevronIcon size={14} />}
            </button>
            {editing && (
              <button className="link" onClick={row.remove} aria-label={`${row.label} entfernen`}>
                Entfernen
              </button>
            )}
            {editing && changing === row.key && (
              <FavoriteForm
                initial={row}
                named={row.key !== "home"}
                near={saved.home}
                onCancel={close}
                onSave={({ label, icon, color }) =>
                  done(
                    row.key === "home"
                      ? { ...saved, homeStyle: { icon, color } }
                      : addFavorite(saved, { label, icon, color, place: row.place }),
                  )
                }
              />
            )}
          </li>
        ))}
        {!saved.home && adding !== "home" && (
          <li>
            <AddRow label="Zuhause festlegen" detail="Dann reicht ein Tipp" onClick={() => setAdding("home")} />
          </li>
        )}
        {rows.length > 0 && adding !== "favorite" && (
          <li>
            <AddRow label="Favorit hinzufügen" onClick={() => setAdding("favorite")} />
          </li>
        )}
      </ul>
      {adding === "home" && (
        <div className="add-form">
          <PlaceSearch home near={saved.home} onSelect={(place) => done({ ...saved, home: place })} />
          <div className="add-actions">
            <button className="link" onClick={close}>
              Abbrechen
            </button>
          </div>
        </div>
      )}
      {adding === "favorite" && (
        <FavoriteForm named near={saved.home} onCancel={close} onSave={(favorite) => done(addFavorite(saved, favorite))} />
      )}

      {recent.length > 0 && (
        <>
          <div className="list-head">
            <h2>Zuletzt</h2>
          </div>
          <ul className="places">
            {recent.map((place) => (
              <li key={place.id}>
                <button className="place-row" onClick={() => onGo(place)}>
                  <span className="tile">
                    <ClockIcon size={18} />
                  </span>
                  <span className="what">
                    <span>{place.name}</span>
                    {place.area && <span className="sub">{place.area}</span>}
                  </span>
                  <ChevronIcon size={14} />
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}

function AddRow({ label, detail, onClick }: { label: string; detail?: string; onClick: () => void }) {
  return (
    <button className="place-row" onClick={onClick}>
      <span className="tile" data-icon="add">
        <PlusIcon size={18} />
      </span>
      <span className="what">
        <span>{label}</span>
        {detail && <span className="sub">{detail}</span>}
      </span>
    </button>
  );
}

function PlaceSearch({ home, near, value, onSelect }: {
  home?: boolean;
  near: JourneyPlace | null;
  value?: string;
  onSelect: (place: JourneyPlace) => void;
}) {
  return (
    <Search
      label={home ? "Zuhause: Ort suchen" : "Favorit: Ort suchen"}
      placeholder={home ? "Adresse von Zuhause" : "Ort oder Adresse"}
      value={value}
      find={(query, signal) => loadJourneyPlaces(query, near, signal).then(({ places, error }) => ({ items: places, error }))}
      keyOf={(found) => found.id}
      nameOf={(found) => found.name}
      detailOf={(found) => found.area}
      onSelect={onSelect}
      minLength={3}
      delay={450}
      boxed
    />
  );
}

type FormProps = {
  /** Beim Ändern: der bisherige Eintrag (der Ort bleibt) */
  initial?: Favorite;
  /** Zuhause heißt immer "Zuhause". */
  named: boolean;
  near: JourneyPlace | null;
  onCancel: () => void;
  onSave: (favorite: Favorite) => void;
};

/** Neu: Ort, Name, Symbol und Farbe. Ändern: ohne den Ort. */
function FavoriteForm({ initial, named, near, onCancel, onSave }: FormProps) {
  const [place, setPlace] = useState<JourneyPlace | null>(initial?.place ?? null);
  const [label, setLabel] = useState(initial?.label ?? "");
  // Beim neuen Favoriten ist nichts vorgewählt; Symbol und Farbe ändern sich nur durch eigene Wahl.
  const [icon, setIcon] = useState<FavoriteIcon | null>(initial?.icon ?? null);
  const [color, setColor] = useState<FavoriteColor | null>(initial?.color ?? null);
  // Welche Auswahl gerade aufgeklappt ist
  const [open, setOpen] = useState<"icon" | "color" | null>(null);
  const toggle = (what: "icon" | "color") => setOpen(open === what ? null : what);
  return (
    <form
      className="add-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (place && icon && color) onSave({ label: label.trim() || place.name, icon, color, place });
      }}
    >
      {!initial && <PlaceSearch near={near} value={place?.name} onSelect={setPlace} />}
      {named && (
        <input
          className="text-field"
          value={label}
          onChange={(event) => setLabel(event.target.value)}
          placeholder="Name, z. B. Training"
          aria-label="Name des Favoriten"
          maxLength={30}
        />
      )}
      {/* Zu sehen ist nur das Gewählte; ein Tipp darauf klappt die Auswahl auf. */}
      <div className="style-fields">
        <button type="button" className="style-field" aria-expanded={open === "icon"} onClick={() => toggle("icon")}>
          <Tile icon={icon} color={color} />
          {icon ? ICON_LABEL[icon] : "Symbol wählen"}
        </button>
        <button type="button" className="style-field" aria-expanded={open === "color"} onClick={() => toggle("color")}>
          <span className="swatch" data-color={color ?? undefined} />
          {color ? COLOR_LABEL[color] : "Farbe wählen"}
        </button>
      </div>
      {open === "icon" && (
        <div className="icon-choice" role="group" aria-label="Symbol">
          {FAVORITE_ICONS.map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={name === icon}
              aria-label={ICON_LABEL[name]}
              onClick={() => {
                setIcon(name);
                setOpen(null);
              }}
            >
              <Tile icon={name} />
            </button>
          ))}
        </div>
      )}
      {open === "color" && (
        <div className="icon-choice" role="group" aria-label="Farbe">
          {FAVORITE_COLORS.map((name) => (
            <button
              type="button"
              key={name}
              aria-pressed={name === color}
              aria-label={COLOR_LABEL[name]}
              onClick={() => {
                setColor(name);
                setOpen(null);
              }}
            >
              <span className="swatch" data-color={name} />
            </button>
          ))}
        </div>
      )}
      <div className="add-actions">
        <button type="button" className="link" onClick={onCancel}>
          Abbrechen
        </button>
        <button type="submit" className="pill-button" disabled={!place || !icon || !color}>
          Sichern
        </button>
      </div>
    </form>
  );
}

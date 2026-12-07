// Favoriten und zuletzt gesuchte Orte auf der Startseite. Alles bleibt in diesem Browser.
import { useState } from "react";
import type { JourneyPlace } from "../api";
import { loadJourneyPlaces } from "../api";
import { FAVORITE_ICONS, type Favorite, type FavoriteIcon, type Saved, addFavorite, recentOnly, removeFavorite } from "../places";
import { placeIcon } from "./PlaceIcon";
import { Search } from "./Search";
import {
  CafeIcon, CartIcon, ChevronIcon, ClockIcon, HeartIcon, HomeIcon, MusicIcon, PlusIcon, SportIcon, StarIcon, TrainIcon, UniIcon, WorkIcon,
} from "./icons";

const ICONS = {
  home: HomeIcon, uni: UniIcon, work: WorkIcon, train: TrainIcon, sport: SportIcon, cart: CartIcon, cafe: CafeIcon, music: MusicIcon,
  heart: HeartIcon, star: StarIcon,
};
const ICON_LABEL: Record<FavoriteIcon, string> = {
  home: "Haus", uni: "Uni", work: "Arbeit", train: "Bahnhof", sport: "Sport", cart: "Einkaufen", cafe: "Café", music: "Musik",
  heart: "Herz", star: "Stern",
};
const where = (place: JourneyPlace) => [place.name, place.area].filter(Boolean).join(" · ");

/** Nur die Linien des Symbols, ohne Kachel und Farbe. */
function Tile({ icon }: { icon: FavoriteIcon }) {
  const Icon = ICONS[icon];
  return (
    <span className="tile">
      <Icon size={20} />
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
      ? [{ key: "home", icon: "home" as const, label: "Zuhause", place: saved.home, remove: () => onSaved({ ...saved, home: null }) }]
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
              disabled={editing && row.key === "home"}
              onClick={() => (editing ? setChanging(row.key) : onGo(row.place))}
            >
              <Tile icon={row.icon} />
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
                near={saved.home}
                onCancel={close}
                onSave={({ label, icon }) => done(addFavorite(saved, { label, icon, place: row.place }))}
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
        <FavoriteForm near={saved.home} onCancel={close} onSave={(favorite) => done(addFavorite(saved, favorite))} />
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
      <span className="tile add">
        <PlusIcon size={20} />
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
      iconOf={placeIcon}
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
  near: JourneyPlace | null;
  onCancel: () => void;
  onSave: (favorite: Favorite) => void;
};

/** Neu: Ort, Name und Symbol. Ändern: ohne den Ort. */
function FavoriteForm({ initial, near, onCancel, onSave }: FormProps) {
  const [place, setPlace] = useState<JourneyPlace | null>(initial?.place ?? null);
  const [label, setLabel] = useState(initial?.label ?? "");
  const [icon, setIcon] = useState<FavoriteIcon>(initial?.icon ?? "star");
  return (
    <form
      className="add-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (place) onSave({ label: label.trim() || place.name, icon, place });
      }}
    >
      {!initial && <PlaceSearch near={near} value={place?.name} onSelect={setPlace} />}
      <input
        className="text-field"
        value={label}
        onChange={(event) => setLabel(event.target.value)}
        placeholder="Name, z. B. Training"
        aria-label="Name des Favoriten"
        maxLength={30}
      />
      <div className="icon-choice" role="group" aria-label="Symbol">
        {FAVORITE_ICONS.map((name) => (
          <button type="button" key={name} aria-pressed={name === icon} aria-label={ICON_LABEL[name]} onClick={() => setIcon(name)}>
            <Tile icon={name} />
          </button>
        ))}
      </div>
      <div className="add-actions">
        <button type="button" className="link" onClick={onCancel}>
          Abbrechen
        </button>
        <button type="submit" className="pill-button" disabled={!place}>
          Sichern
        </button>
      </div>
    </form>
  );
}

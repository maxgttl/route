// Favoriten und zuletzt gesuchte Orte auf der Startseite. Alles bleibt in diesem Browser.
import { useState } from "react";
import type { JourneyPlace } from "../api";
import { loadJourneyPlaces } from "../api";
import { FAVORITE_ICONS, type FavoriteIcon, type Saved, addFavorite, recentOnly, removeFavorite } from "../places";
import { Search } from "./Search";
import { ChevronIcon, ClockIcon, HeartIcon, HomeIcon, PlusIcon, SportIcon, StarIcon, UniIcon, WorkIcon } from "./icons";

const ICONS = { home: HomeIcon, uni: UniIcon, sport: SportIcon, work: WorkIcon, heart: HeartIcon, star: StarIcon };
const ICON_LABEL: Record<FavoriteIcon, string> = { uni: "Uni", sport: "Sport", work: "Arbeit", heart: "Herz", star: "Stern" };

const where = (place: JourneyPlace) => [place.name, place.area].filter(Boolean).join(" · ");

function Tile({ icon }: { icon: keyof typeof ICONS }) {
  const Icon = ICONS[icon];
  return (
    <span className="tile" data-icon={icon}>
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
  const rows = [
    ...(saved.home ? [{ icon: "home" as const, label: "Zuhause", place: saved.home, remove: () => onSaved({ ...saved, home: null }) }] : []),
    ...saved.favorites.map((f) => ({ ...f, remove: () => onSaved(removeFavorite(saved, f.place.id)) })),
  ];
  const recent = recentOnly(saved);
  const done = (next: Saved) => {
    onSaved(next);
    setAdding(null);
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
              setAdding(null);
            }}
          >
            {editing ? "Fertig" : "Bearbeiten"}
          </button>
        )}
      </div>
      <ul className="places">
        {rows.map((row) => (
          <li key={`${row.icon}|${row.place.id}`}>
            <button className="place-row" disabled={editing} onClick={() => onGo(row.place)}>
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
      {adding && (
        <AddForm
          key={adding}
          home={adding === "home"}
          near={saved.home}
          onCancel={() => setAdding(null)}
          onHome={(place) => done({ ...saved, home: place })}
          onFavorite={(favorite) => done(addFavorite(saved, favorite))}
        />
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

type AddProps = {
  home: boolean;
  near: JourneyPlace | null;
  onCancel: () => void;
  onHome: (place: JourneyPlace) => void;
  onFavorite: (favorite: Saved["favorites"][number]) => void;
};

/** Erst der Ort; bei Favoriten danach Name und Symbol. */
function AddForm({ home, near, onCancel, onHome, onFavorite }: AddProps) {
  const [place, setPlace] = useState<JourneyPlace | null>(null);
  const [label, setLabel] = useState("");
  const [icon, setIcon] = useState<FavoriteIcon>("star");
  return (
    <form
      className="add-form"
      onSubmit={(event) => {
        event.preventDefault();
        if (place) onFavorite({ label: label.trim() || place.name, icon, place });
      }}
    >
      <Search
        label={home ? "Zuhause: Ort suchen" : "Favorit: Ort suchen"}
        placeholder={home ? "Adresse von Zuhause" : "Ort oder Adresse"}
        value={place?.name}
        find={(query, signal) => loadJourneyPlaces(query, near, signal).then(({ places, error }) => ({ items: places, error }))}
        keyOf={(found) => found.id}
        nameOf={(found) => found.name}
        detailOf={(found) => found.area}
        onSelect={(found) => (home ? onHome(found) : setPlace(found))}
        minLength={3}
        delay={450}
        boxed
      />
      {!home && (
        <>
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
        </>
      )}
      <div className="add-actions">
        <button type="button" className="link" onClick={onCancel}>
          Abbrechen
        </button>
        {!home && (
          <button type="submit" className="pill-button" disabled={!place}>
            Sichern
          </button>
        )}
      </div>
    </form>
  );
}

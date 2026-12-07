import type { JourneyPlace } from "../api";
import { PinIcon, TrainIcon } from "./icons";

/** Bahnhöfe mit Zug, alles andere mit Stecknadel. */
export const placeIcon = (place: JourneyPlace) => (place.kind === "station" ? <TrainIcon size={18} /> : <PinIcon size={18} />);

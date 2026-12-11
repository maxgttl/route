// Eigene Uhrzeit: ein Blatt von unten wie bei iOS. Abfahrt oder Ankunft, Tag, Uhrzeit, Fertig.
// Die Uhrzeit ist ein <input type="time">: Auf dem iPhone öffnet Safari dafür das Rad des Systems.
import { useEffect, useRef, useState } from "react";
import { type When, dayName, lastDay, quickDays, timeOf } from "../when";
import { ChevronIcon } from "./icons";

type Props = {
  when: When;
  now: Date;
  onDone: (when: When) => void;
  onClose: () => void;
};

export function TimeSheet({ when, now, onDone, onClose }: Props) {
  const [arrive, setArrive] = useState(when.arrive);
  // null = jetzt
  const [day, setDay] = useState<string | null>(when.at ? when.at.slice(0, 10) : null);
  const [time, setTime] = useState(when.at ? when.at.slice(11, 16) : timeOf(now));
  const sheet = useRef<HTMLDivElement>(null);

  useEffect(() => {
    sheet.current?.focus();
    const close = (event: KeyboardEvent) => event.key === "Escape" && onClose();
    document.addEventListener("keydown", close);
    return () => document.removeEventListener("keydown", close);
  }, [onClose]);

  const days = quickDays(now);
  const today = days[0];
  const otherDay = day !== null && !days.includes(day);
  // Ankunft "jetzt" ergibt keinen Sinn: dann gilt heute.
  const chooseArrive = (value: boolean) => {
    setArrive(value);
    if (value && day === null) setDay(today);
  };
  const chooseNow = () => {
    setDay(null);
    setArrive(false);
    setTime(timeOf(now));
  };
  const done = () => onDone(day === null ? { at: null, arrive: false } : { at: `${day}T${time}`, arrive });

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div
        className="time-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Uhrzeit wählen"
        tabIndex={-1}
        ref={sheet}
        onClick={(event) => event.stopPropagation()}
      >
        <span className="grabber" aria-hidden="true" />
        <div className="segments wide" role="group" aria-label="Abfahrt oder Ankunft">
          <button aria-pressed={!arrive} onClick={() => chooseArrive(false)}>
            Abfahrt
          </button>
          <button aria-pressed={arrive} onClick={() => chooseArrive(true)}>
            Ankunft
          </button>
        </div>
        <input
          className="big-time"
          type="time"
          aria-label="Uhrzeit"
          value={time}
          required
          onChange={(event) => {
            if (!event.target.value) return;
            setTime(event.target.value);
            if (day === null) setDay(today);
          }}
        />
        <div className="days" role="group" aria-label="Tag">
          <button aria-pressed={day === null} onClick={chooseNow}>
            Jetzt
          </button>
          {days.map((value) => (
            <button key={value} aria-pressed={day === value} onClick={() => setDay(value)}>
              {/* "Heute", "Morgen", dann nur der Wochentag ("Do") */}
              {capital(dayName(value, now).split(" ")[0])}
            </button>
          ))}
          {/* Jeder andere Tag: das Datumsfeld liegt unsichtbar über dem Winkel */}
          <label className="other-day" data-on={otherDay || undefined}>
            {otherDay ? dayName(day, now) : <ChevronIcon size={14} />}
            <input
              type="date"
              aria-label="Anderer Tag"
              min={today}
              max={lastDay(now)}
              value={day ?? today}
              onChange={(event) => event.target.value && setDay(event.target.value)}
            />
          </label>
        </div>
        <button className="button primary done" onClick={done}>
          Fertig
        </button>
      </div>
    </div>
  );
}

const capital = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);

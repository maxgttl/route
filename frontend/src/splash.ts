// Die Startanimation aus index.html wieder ausblenden. Die App lädt währenddessen schon darunter.

/** So lange braucht die Zeichnung, samt kurzem Moment zum Ansehen (ms seit dem Öffnen). */
export const SHOWN_MS = 1600;

/** Wie lange noch? Wer weniger Bewegung möchte, wartet gar nicht. */
export const remaining = (since: number, calm: boolean) => (calm ? 0 : Math.max(0, SHOWN_MS - since));

export function hideSplash() {
  const splash = document.getElementById("splash");
  if (!splash) return;
  const hide = () => {
    splash.classList.add("gone");
    setTimeout(() => splash.remove(), 300);
  };
  splash.addEventListener("click", hide); // Antippen überspringt
  setTimeout(hide, remaining(performance.now(), matchMedia("(prefers-reduced-motion: reduce)").matches));
}

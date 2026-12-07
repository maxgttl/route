/** Passt der Suchtext zu einem der Texte? Ohne Groß- und Kleinschreibung, jedes Wort für sich. */
export function matches(query: string, texts: string[]): boolean {
  const words = query.toLocaleLowerCase("de").split(/\s+/).filter(Boolean);
  const haystack = texts.join(" ").toLocaleLowerCase("de");
  return words.length > 0 && words.every((word) => haystack.includes(word));
}

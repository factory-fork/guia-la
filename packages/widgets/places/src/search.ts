/** What the search reads of a place. */
export interface SearchablePlace {
  name: string;
  summary: string;
  category: string;
}

/** Small letters without accents, so "agua" and "Água" are the same. */
const plain = (text: string) =>
  text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/**
 * The places that hold every word of the query in their name or summary, of
 * one category or of any, in the order given (issue #194).
 */
export function filterPlaces<T extends SearchablePlace>(
  places: readonly T[],
  { query, category }: { query: string; category?: string },
): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  return places.filter((place) => {
    if (category !== undefined && place.category !== category) return false;
    const text = plain(`${place.name} ${place.summary}`);
    return words.every((word) => text.includes(word));
  });
}

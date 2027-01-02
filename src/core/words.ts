/** Compares names and words that people spell in different ways. */

/** Lowercase words without accents and signs, where "R&B" and "hip-hop" are one word each. */
export function wordsOf(text: string): readonly string[] {
  return text
    .normalize("NFD")
    .replaceAll(/\p{M}|['’]/gu, "")
    .toLowerCase()
    .replaceAll(/\br\s*(&|and|n)\s*b\b/g, "rnb")
    .replaceAll(/\bhip[\s-]*hop\b/g, "hiphop")
    .replaceAll("&", " and ")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
}

/** A name in words, without "the" in front. */
export const nameOf = (text: string): string =>
  wordsOf(text)
    .join(" ")
    .replace(/^the (?=.)/, "");

/** The first artist of several, so that one with a band or a guest is still the same. */
export function mainArtist(name: string): string {
  const [first = name] = name.split(/\s+(?:&|and|with|feat\.?|ft\.?|featuring)\s+|[,;]/i);
  return nameOf(first) || name.toLowerCase();
}

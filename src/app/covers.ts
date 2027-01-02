/** Pictures of songs, and a color from them that fits a dark page. */
import type { Song } from "../core/song.ts";

/** From 0 to 359, and always the same for an artist. */
const hueOf = ({ artist }: Pick<Song, "artist">): number => {
  let hash = 0;
  for (const letter of artist) hash = (hash * 31 + (letter.codePointAt(0) ?? 0)) % 360;
  return hash;
};
/** What is shown when a song has no picture. The same artist always gets the same color. */
export function drawnCover(song: Pick<Song, "artist">): string {
  const hash = hueOf(song);
  const color = (light: number, turn: number): string =>
    `hsl(${(hash + turn) % 360} 45% ${light}%)`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path fill="${color(20, 0)}" d="M0 0h100v100H0z"/><circle cx="50" cy="50" r="34" fill="${color(38, 30)}"/><circle cx="50" cy="50" r="12" fill="${color(75, 60)}"/></svg>`;
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

const linear = (value: number): number =>
  value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
/** Red, green and blue as OKLab: how light it is, and where it is between colors. */
const oklab = (r: number, g: number, b: number): readonly [number, number, number] => {
  const [lr, lg, lb] = [linear(r / 255), linear(g / 255), linear(b / 255)];
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb);
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb);
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb);
  return [
    0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
    1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
    0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
  ];
};

/** The strongest color of a picture, always light enough to read on a dark page. */
export function accentOf(pixels: Uint8ClampedArray): string {
  const STEPS = 24;
  const bins = Array.from({ length: STEPS }, () => ({ weight: 0, a: 0, b: 0 }));
  for (let at = 0; at < pixels.length; at += 4) {
    const [light, a, b] = oklab(pixels[at] ?? 0, pixels[at + 1] ?? 0, pixels[at + 2] ?? 0);
    const strong = Math.hypot(a, b);
    // Nearly black and nearly white have no color that anybody sees.
    if (strong < 0.03 || light < 0.15 || light > 0.97) continue;
    const turn = (Math.atan2(b, a) / (2 * Math.PI) + 1) % 1;
    const bin = bins[Math.floor(turn * STEPS) % STEPS];
    if (!bin) continue;
    bin.weight += strong;
    bin.a += a * strong;
    bin.b += b * strong;
  }
  const best = bins.reduce((most, bin) => (bin.weight > most.weight ? bin : most));
  // Less than about one in fifty pixels is not the color of a picture.
  if (best.weight < (pixels.length / 4) * 0.002) return "oklch(0.85 0.03 240)";
  const [a, b] = [best.a / best.weight, best.b / best.weight];
  const hue = ((Math.atan2(b, a) * 180) / Math.PI + 360) % 360;
  const strength = Math.min(0.13, Math.max(0.06, Math.hypot(a, b)));
  return `oklch(0.83 ${strength.toFixed(3)} ${hue.toFixed(0)})`;
}

/** The color of a picture that was drawn here. */
export const drawnAccent = (song: Pick<Song, "artist">): string =>
  `hsl(${(hueOf(song) + 45) % 360} 50% 76%)`;

export interface Cover {
  readonly address: string;
  readonly accent: string;
}
const SMALL = 32;
/** Gets a picture once, for the page, the lock screen and the color. */
export async function loadCover(address: string): Promise<Cover> {
  const response = await fetch(address);
  if (!response.ok) throw new Error(`There is no picture (${response.status}).`);
  const blob = await response.blob();
  const picture = await createImageBitmap(blob, { resizeWidth: SMALL, resizeHeight: SMALL });
  const context = new OffscreenCanvas(SMALL, SMALL).getContext("2d");
  if (!context) throw new Error("There is no canvas.");
  context.drawImage(picture, 0, 0);
  const { data } = context.getImageData(0, 0, SMALL, SMALL);
  return { address: URL.createObjectURL(blob), accent: accentOf(data) };
}

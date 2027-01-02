/** What the model heard in each song, as 512 numbers, and how close songs are to each other. */

/** How many numbers the model gives for a sound or a text. */
export const SIZE = 512;

/** The same direction, with length 1. */
export function unit(vector: Float32Array): Float32Array<ArrayBuffer> {
  const length = Math.hypot(...vector);
  return Float32Array.from(vector, (value) => (length ? value / length : 0));
}

/** One direction for a whole song, out of its parts. */
export function average(vectors: Float32Array): Float32Array<ArrayBuffer> {
  const sum = new Float32Array(SIZE);
  for (let at = 0; at + SIZE <= vectors.length; at += SIZE) {
    const part = unit(vectors.subarray(at, at + SIZE));
    for (let i = 0; i < SIZE; i++) sum[i] = (sum[i] ?? 0) + (part[i] ?? 0);
  }
  return unit(sum);
}

/** How much two directions of length 1 agree. */
export function closeness(one: Float32Array, other: Float32Array): number {
  let sum = 0;
  for (let i = 0; i < one.length; i++) sum += (one[i] ?? 0) * (other[i] ?? 0);
  return sum;
}

/** One byte for each number, which is enough to compare songs, and a quarter of the size. */
export function pack(vector: Float32Array): Int8Array<ArrayBuffer> {
  const most = vector.reduce((max, value) => Math.max(max, Math.abs(value)), 0) || 1;
  return Int8Array.from(vector, (value) => Math.round((value / most) * 127));
}

/** How close all songs are to one point. */
interface Scores {
  readonly point: Float32Array;
  values: Float32Array;
  rows: number;
  /** The range of the numbers, and how many songs it was made from. */
  mean: number;
  spread: number;
  ranged: number;
}
/** How many points are kept. One has 120 KB for 30,000 songs. */
const KEPT = 150;
/** With only a few songs, being closer than the others does not mean much yet. */
const FEW = 20;

/** The index: all songs that were listened to. */
export class Sounds {
  readonly #rows = new Map<string, number>();
  #numbers = new Int8Array(0);
  #lengths = new Float32Array(0);
  readonly #scores = new Map<string, Scores>();

  get size(): number {
    return this.#rows.size;
  }
  get ids(): IterableIterator<string> {
    return this.#rows.keys();
  }
  has(id: string): boolean {
    return this.#rows.has(id);
  }
  add(id: string, packed: Int8Array): void {
    const known = this.#rows.get(id);
    const row = known ?? this.#rows.size;
    if (known !== undefined) this.#scores.clear();
    this.reserve(row + 1);
    this.#rows.set(id, row);
    this.#numbers.set(packed.subarray(0, SIZE), row * SIZE);
    this.#lengths[row] = Math.hypot(...packed) || 1;
  }
  /** Makes room for songs, so that many can be added fast. */
  reserve(rows: number): void {
    if (rows <= this.#lengths.length) return;
    const room = Math.max(rows, this.#lengths.length * 2, 64);
    const numbers = new Int8Array(room * SIZE);
    numbers.set(this.#numbers);
    const lengths = new Float32Array(room);
    lengths.set(this.#lengths);
    this.#numbers = numbers;
    this.#lengths = lengths;
  }
  packed(id: string): Int8Array<ArrayBuffer> | undefined {
    const row = this.#rows.get(id);
    return row === undefined ? undefined : this.#numbers.slice(row * SIZE, (row + 1) * SIZE);
  }
  vector(id: string): Float32Array<ArrayBuffer> | undefined {
    const packed = this.packed(id);
    return packed && unit(Float32Array.from(packed));
  }

  /**
   * Gives a function that says how close a song is to a point, compared with the other songs:
   * 0 is like most, and 2 is clearly closer. Nothing for songs that were not listened to.
   * `key` names the point, so that it is only compared once with each song.
   */
  closeTo(key: string, point: () => Float32Array): (id: string) => number | undefined {
    const scores = this.#scoresOf(key, point);
    const trust = this.size / (this.size + FEW);
    return (id) => {
      const row = this.#rows.get(id);
      if (row === undefined) return undefined;
      return (((scores.values[row] ?? 0) - scores.mean) / scores.spread) * trust;
    };
  }
  /** The same for a song that is in the index. */
  closeToSong(id: string): ((other: string) => number | undefined) | undefined {
    if (!this.has(id)) return undefined;
    return this.closeTo(`song ${id}`, () => this.vector(id) ?? new Float32Array(SIZE));
  }

  /** The same for several songs taken together, which is faster than one by one, and less exact. */
  closeToAll(
    songs: ReadonlyMap<string, number>,
  ): ((other: string) => number | undefined) | undefined {
    const known = [...songs].filter(([id, weight]) => weight > 0 && this.has(id));
    if (!known.length) return undefined;
    return this.closeTo(`all ${known.join(" ")}`, () => {
      const sum = new Float32Array(SIZE);
      for (const [id, weight] of known) {
        this.vector(id)?.forEach((value, i) => {
          sum[i] = (sum[i] ?? 0) + value * weight;
        });
      }
      return sum;
    });
  }

  #scoresOf(key: string, point: () => Float32Array): Scores {
    const known = this.#scores.get(key);
    const scores: Scores = known ?? {
      point: unit(point()),
      values: new Float32Array(0),
      rows: 0,
      mean: 0,
      spread: 1,
      ranged: 0,
    };
    // The one that was used last goes to the end, and the oldest are forgotten.
    this.#scores.delete(key);
    this.#scores.set(key, scores);
    for (const old of this.#scores.keys()) {
      if (this.#scores.size <= KEPT) break;
      this.#scores.delete(old);
    }
    this.#extend(scores);
    return scores;
  }
  #extend(scores: Scores): void {
    const { point } = scores;
    const { size } = this;
    if (scores.rows < size) {
      if (scores.values.length < size) {
        const values = new Float32Array(this.#lengths.length);
        values.set(scores.values);
        scores.values = values;
      }
      const numbers = this.#numbers;
      for (let row = scores.rows; row < size; row++) {
        let sum = 0;
        for (let i = 0, at = row * SIZE; i < SIZE; i++, at++) {
          sum += (point[i] as number) * (numbers[at] as number);
        }
        scores.values[row] = sum / (this.#lengths[row] as number);
      }
      scores.rows = size;
    }
    if (size > scores.ranged * 1.05) {
      let sum = 0;
      for (let row = 0; row < size; row++) sum += scores.values[row] as number;
      scores.mean = sum / size;
      let squares = 0;
      for (let row = 0; row < size; row++) {
        squares += ((scores.values[row] as number) - scores.mean) ** 2;
      }
      scores.spread = Math.sqrt(squares / size) || 1;
      scores.ranged = size;
    }
  }
}

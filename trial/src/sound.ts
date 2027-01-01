/** Turns songs into the short pieces of sound that the model listens to. */

/** What the model expects: 48,000 samples in a second, and 10 seconds at a time. */
export const RATE = 48_000;
export const PART_SECONDS = 10;

/** Where the parts of a song begin, in seconds: not its start and end, which are often quiet. */
export function partStarts(seconds: number): readonly number[] {
  if (seconds < 3 * PART_SECONDS) return [Math.max(0, (seconds - PART_SECONDS) / 2)];
  return [0.2, 0.5, 0.8].map((at) => at * (seconds - PART_SECONDS));
}

/** Decodes a file, and converts it to the rate that the model expects. */
export function decode(file: ArrayBuffer): Promise<AudioBuffer> {
  return new OfflineAudioContext(1, 1, RATE).decodeAudioData(file);
}

/** One part of decoded sound, with all channels mixed into one. */
export function mono(
  sound: Pick<AudioBuffer, "length" | "numberOfChannels" | "getChannelData">,
  start = 0,
): Float32Array<ArrayBuffer> {
  const from = Math.min(Math.round(start * RATE), sound.length);
  const mixed = new Float32Array(Math.min(PART_SECONDS * RATE, sound.length - from));
  for (let channel = 0; channel < sound.numberOfChannels; channel++) {
    const samples = sound.getChannelData(channel);
    for (let i = 0; i < mixed.length; i++) {
      mixed[i] = (mixed[i] ?? 0) + (samples[from + i] ?? 0) / sound.numberOfChannels;
    }
  }
  return mixed;
}

/** Whether two parts are the same sound, which means that the server ignored where they start. */
export function sameSound(one: Float32Array, other: Float32Array): boolean {
  const length = Math.min(one.length, other.length);
  let loud = false;
  for (let i = 0; i < length; i++) {
    if (one[i] !== other[i]) return false;
    if (one[i] !== 0) loud = true;
  }
  return loud;
}

/** A few notes that are always the same, to check a graphics card against a known result. */
export function checkSound(): Float32Array<ArrayBuffer> {
  const notes = [261.6, 329.6, 392, 523.3, 392, 329.6];
  return Float32Array.from({ length: PART_SECONDS * RATE }, (_, i) => {
    const time = i / RATE;
    const note = Math.floor(time / 0.6);
    const since = time - note * 0.6;
    const pitch = notes[note % notes.length] ?? 0;
    let value = 0;
    for (let tone = 1; tone < 7; tone++) {
      const loudness = Math.exp(-since * (2 + tone)) / tone ** 1.5;
      value += Math.sin(2 * Math.PI * pitch * tone * since) * loudness;
    }
    return value * 0.3;
  });
}

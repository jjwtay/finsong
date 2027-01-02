/**
 * The side of the page for the workers with the model. Each half has its own, which only starts
 * when it is needed, so that words do not wait for songs.
 */
import type { Half, Reply, Request } from "./clap.worker.ts";

export type Download = { readonly half: Half; readonly loaded: number; readonly total: number };

let onDownload: (download: Download) => void = () => {};

const makeHalf = () => {
  const waiting = new Map<number, PromiseWithResolvers<unknown>>();
  let worker: Worker | undefined;
  let next = 0;
  const start = (): Worker => {
    const made = new Worker(new URL("./clap.worker.ts", import.meta.url), { type: "module" });
    made.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
      if ("half" in data) return onDownload(data);
      const { resolve, reject } = waiting.get(data.id) ?? {};
      waiting.delete(data.id);
      if ("error" in data) reject?.(new Error(data.error));
      else resolve?.(data.value);
    });
    made.addEventListener("error", (event) => {
      for (const { reject } of waiting.values()) {
        reject(new Error(event.message || "The model failed."));
      }
      waiting.clear();
      made.terminate();
      worker = undefined;
    });
    return made;
  };
  return <T>(request: Request, transfer: Transferable[] = []): Promise<T> => {
    const id = next++;
    const promise = Promise.withResolvers<unknown>();
    waiting.set(id, promise);
    (worker ??= start()).postMessage({ ...request, id }, transfer);
    return promise.promise as Promise<T>;
  };
};
const sound = makeHalf();
const text = makeHalf();

/** Says how far the download of a half of the model is. */
export const whenDownloading = (tell: typeof onDownload): void => {
  onDownload = tell;
};
/** Loads the half for sounds, and says what it runs on. */
export const loadSound = (): Promise<"webgpu" | "wasm"> => sound({ type: "load" });
/** The numbers of all parts of a song, one after the other. */
export const ofSound = (parts: readonly Float32Array<ArrayBuffer>[]): Promise<Float32Array> =>
  sound(
    { type: "sound", parts },
    parts.map(({ buffer }) => buffer),
  );
/** The numbers of a text. */
export const ofText = (words: string): Promise<Float32Array> => text({ type: "text", text: words });

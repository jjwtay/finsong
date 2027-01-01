/** The side of the page for the worker with the model. */
import type { Reply, Request } from "./clap.worker.ts";

const worker = new Worker(new URL("./clap.worker.ts", import.meta.url), { type: "module" });
const waiting = new Map<number, PromiseWithResolvers<unknown>>();
let next = 0;
let onDownload: (loaded: number, total: number) => void = () => {};

worker.addEventListener("message", ({ data }: MessageEvent<Reply>) => {
  if ("loaded" in data) return onDownload(data.loaded, data.total);
  const { resolve, reject } = waiting.get(data.id) ?? {};
  waiting.delete(data.id);
  if ("error" in data) reject?.(new Error(data.error));
  else resolve?.(data.value);
});
worker.addEventListener("error", (event) => {
  for (const { reject } of waiting.values())
    reject(new Error(event.message || "The model failed."));
  waiting.clear();
});

const ask = <T>(request: Request, transfer: Transferable[] = []): Promise<T> => {
  const id = next++;
  const promise = Promise.withResolvers<unknown>();
  waiting.set(id, promise);
  worker.postMessage({ ...request, id }, transfer);
  return promise.promise as Promise<T>;
};

/** Says how far the download of a model is. */
export const whenDownloading = (tell: typeof onDownload): void => {
  onDownload = tell;
};
/** Loads the half for sounds, and says what it runs on. */
export const loadSound = (): Promise<"webgpu" | "wasm"> => ask({ type: "load" });
/** The numbers of all parts of a song, one after the other. */
export const ofSound = (parts: readonly Float32Array<ArrayBuffer>[]): Promise<Float32Array> =>
  ask(
    { type: "sound", parts },
    parts.map(({ buffer }) => buffer),
  );
/** The numbers of a theme. The half for texts is downloaded the first time. */
export const ofText = (text: string): Promise<Float32Array> => ask({ type: "text", text });

/** Runs CLAP in a thread of its own: sounds and texts in, 512 numbers for each out. */
import {
  AutoProcessor,
  AutoTokenizer,
  ClapAudioModelWithProjection,
  ClapTextModelWithProjection,
  env,
} from "@huggingface/transformers";
import runtimeModule from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.mjs?url";
import runtime from "onnxruntime-web/ort-wasm-simd-threaded.asyncify.wasm?url";

import checkVector from "./check-vector.json" with { type: "json" };
import { checkSound } from "./sound.ts";
import { closeness, SIZE, unit } from "./vectors.ts";

// From our own site, and not from a CDN: the app holds a login.
if (env.backends.onnx.wasm) {
  env.backends.onnx.wasm.wasmPaths = { mjs: runtimeModule, wasm: runtime };
}

// The browser keeps our own files already, so they are not saved a second time.
env.useWasmCache = false;

const MODEL = "Xenova/larger_clap_music_and_speech";

/** The model has a half for sounds and one for texts, which are downloaded when they are needed. */
export type Half = "sound" | "text";
export type Request =
  | { readonly type: "load" }
  | { readonly type: "sound"; readonly parts: readonly Float32Array<ArrayBuffer>[] }
  | { readonly type: "text"; readonly text: string };
export type Reply =
  | { readonly id: number; readonly value: unknown }
  | { readonly id: number; readonly error: string }
  | { readonly half: Half; readonly loaded: number; readonly total: number };

type Where = { readonly device: "webgpu" | "wasm"; readonly dtype: "fp32" | "fp16" | "q8" };

const reply = (message: Reply): void => postMessage(message);

/** Adds up the downloads of all files of a model. */
const progress = (half: Half) => {
  const files = new Map<string, { loaded: number; total: number }>();
  return (info: { status: string; file?: string; loaded?: number; total?: number }): void => {
    if (info.status !== "progress" || !info.file) return;
    files.set(info.file, { loaded: info.loaded ?? 0, total: info.total ?? 0 });
    const all = [...files.values()];
    reply({
      half,
      loaded: all.reduce((sum, file) => sum + file.loaded, 0),
      total: all.reduce((sum, file) => sum + file.total, 0),
    });
  };
};

const loadSound = async (where: Where) => {
  const options = { ...where, progress_callback: progress("sound") };
  const [processor, model] = await Promise.all([
    AutoProcessor.from_pretrained(MODEL),
    ClapAudioModelWithProjection.from_pretrained(MODEL, options),
  ]);
  const listen = async (part: Float32Array): Promise<Float32Array> => {
    const { audio_embeds } = await model(await processor(part));
    return unit(audio_embeds.data as Float32Array);
  };
  return { listen, dispose: () => model.dispose() };
};

const graphicsCard = async (): Promise<Where | undefined> => {
  const adapter = await navigator.gpu?.requestAdapter();
  if (!adapter) return undefined;
  return { device: "webgpu", dtype: adapter.features.has("shader-f16") ? "fp16" : "fp32" };
};

/** Uses the graphics card when there is one and it gives the right numbers, or else the processor. */
const chooseSound = async () => {
  const known = unit(Float32Array.from(checkVector));
  const card = await graphicsCard();
  for (const where of [card, { device: "wasm", dtype: "q8" } as const]) {
    if (!where) continue;
    try {
      const loaded = await loadSound(where);
      const agrees = closeness(known, await loaded.listen(checkSound()));
      if (agrees > 0.97) return { ...loaded, where };
      console.warn(`${where.device} gives other numbers (${agrees.toFixed(3)})`);
      await loaded.dispose();
    } catch (error) {
      console.warn(`${where.device} does not work`, error);
    }
  }
  throw new Error("The model does not run in this browser.");
};

let sound: ReturnType<typeof chooseSound> | undefined;
let text: Promise<(words: string) => Promise<Float32Array>> | undefined;

const loadText = async () => {
  const options = { device: "wasm", dtype: "q8", progress_callback: progress("text") } as const;
  const [tokenizer, model] = await Promise.all([
    AutoTokenizer.from_pretrained(MODEL),
    ClapTextModelWithProjection.from_pretrained(MODEL, options),
  ]);
  return async (words: string): Promise<Float32Array> => {
    const { text_embeds } = await model(tokenizer(words, { padding: true, truncation: true }));
    return unit(text_embeds.data as Float32Array);
  };
};

const answer = async (request: Request): Promise<unknown> => {
  if (request.type === "text") return (await (text ??= loadText()))(request.text);
  const { listen, where } = await (sound ??= chooseSound());
  if (request.type === "load") return where.device;
  const vectors = new Float32Array(request.parts.length * SIZE);
  for (const [i, part] of request.parts.entries()) vectors.set(await listen(part), i * SIZE);
  return vectors;
};

// One at a time: the model cannot do two things at once.
let last: Promise<unknown> = Promise.resolve();
addEventListener("message", ({ data }: MessageEvent<Request & { readonly id: number }>) => {
  last = last
    .then(() => answer(data))
    .then(
      (value) => reply({ id: data.id, value }),
      (error: unknown) => {
        if (data.type === "text") text = undefined;
        else sound = undefined;
        reply({ id: data.id, error: error instanceof Error ? error.message : String(error) });
      },
    );
});

/** Writes the known result for the check sound, calculated with the full model on the processor. */
import { writeFileSync } from "node:fs";

import { AutoProcessor, ClapAudioModelWithProjection } from "@huggingface/transformers";

import { unit } from "../src/ranking.ts";
import { checkSound } from "../src/sound.ts";

const id = "Xenova/larger_clap_music_and_speech";
const processor = await AutoProcessor.from_pretrained(id);
const model = await ClapAudioModelWithProjection.from_pretrained(id, { dtype: "fp32" });
const { audio_embeds } = await model(await processor(checkSound()));
const numbers = Array.from(unit(audio_embeds.data as Float32Array), (n) => Number(n.toFixed(4)));
writeFileSync(new URL("../src/check-vector.json", import.meta.url), `${JSON.stringify(numbers)}\n`);

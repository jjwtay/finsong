import { defineConfig } from "vite";

export default defineConfig({
  worker: { format: "es" },
  // It finds its own files next to itself, which bundling in advance breaks.
  optimizeDeps: { exclude: ["@huggingface/transformers", "onnxruntime-web"] },
});

import { defineConfig, type Plugin } from "vite";

/**
 * The app holds a login, so no code from anywhere else may run in it. Jellyfin can be at any
 * address, so it may ask all servers. Only in the build, since the one for development differs.
 */
const RULES = [
  "default-src 'self'",
  "script-src 'self' 'wasm-unsafe-eval' blob:",
  "worker-src 'self' blob:",
  "style-src 'self' 'unsafe-inline'",
  "font-src 'self'",
  "connect-src 'self' http: https: blob: data:",
  "img-src 'self' http: https: blob: data:",
  "media-src 'self' http: https: blob:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
];
const onlyOurCode: Plugin = {
  name: "only-our-code",
  apply: "build",
  transformIndexHtml: () => [
    {
      tag: "meta",
      attrs: { "http-equiv": "Content-Security-Policy", content: RULES.join("; ") },
      injectTo: "head-prepend",
    },
  ],
};

export default defineConfig({
  base: "./",
  plugins: [onlyOurCode],
  build: { outDir: "dist/app", emptyOutDir: true },
  worker: { format: "es" },
  server: { port: 5183, strictPort: true },
  // It finds its own files next to itself, which bundling in advance breaks.
  optimizeDeps: { exclude: ["@huggingface/transformers", "onnxruntime-web"] },
});

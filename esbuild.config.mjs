import esbuild from "esbuild";
import { readFileSync } from "node:fs";

const read = path => readFileSync(new URL(path, import.meta.url), "utf8");
const licenses = ["preact/LICENSE", "pdf-lib/LICENSE.md", "@pdf-lib/standard-fonts/LICENSE.md",
  "@pdf-lib/upng/LICENSE", "pdf-lib/node_modules/pako/LICENSE", "pdf-lib/node_modules/tslib/LICENSE.txt"]
  .map(path => path + "\n" + read("./node_modules/" + path).trim())
  .join("\n\n");

const options = {
  entryPoints: ["src/obsidian/main.tsx"],
  outfile: "main.js",
  bundle: true,
  platform: "browser",
  format: "cjs",
  target: "es2020",
  // TensorFlow's browser build also contains optional branches for Node.
  external: ["obsidian", "fs", "util", "node-fetch", "crypto", "string_decoder"],
  alias: {
    "@tensorflow/tfjs": "@tensorflow/tfjs/dist/tf.fesm.min.js",
    "@tonejs/midi": "@tonejs/midi/build/Midi.js",
  },
  // Workers get their JS from this build. Only model data and hash-pinned
  // WebAssembly binaries are downloaded when users opt into these features.
  define: {
    process: "undefined",
    "process.env.NODE_ENV": '"production"',
    DEMUCS_LOADER_JS: JSON.stringify(read("./vendor/demucs_onnx_simd.js")),
    ORT_WORKER_JS: JSON.stringify(read("./node_modules/onnxruntime-web/dist/ort.wasm.min.js")),
    ORT_WASM_MODULE_JS: JSON.stringify(read("./node_modules/onnxruntime-web/dist/ort-wasm-simd-threaded.mjs")),
  },
  footer: { js: `/*!\n${licenses}\n*/` },
  loader: { ".bin": "binary", ".png": "dataurl" },
  minify: true,
  logLevel: "info",
};

if (process.argv.includes("--watch")) {
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
  // Dependencies can introduce script loaders even when the plugin never calls them.
  const bundle = read("./" + options.outfile);
  if (/\bcreateElement\s*\(\s*["'`]script["'`]|<script\b|\bimportScripts\s*\(/i.test(bundle)) {
    throw new Error("The plugin bundle contains runtime script creation or loading.");
  }
}

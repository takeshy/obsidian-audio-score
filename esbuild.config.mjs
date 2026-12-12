import esbuild from "esbuild";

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
  define: { process: "undefined", "process.env.NODE_ENV": '"production"' },
  loader: { ".bin": "binary", ".png": "dataurl" },
  minify: true,
  logLevel: "info",
};

if (process.argv.includes("--watch")) {
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
}

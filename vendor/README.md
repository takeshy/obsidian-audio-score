# Demucs worker runtime

`demucs_onnx_simd.js` is the unmodified Emscripten loader for the Demucs WebAssembly engine used by Audio Score. It is bundled into the worker at build time so the plugin never fetches JavaScript from the storage bucket at runtime.

- [Original generated loader](https://storage.googleapis.com/takeshy-work-public-files/1772580414285-demucs_onnx_simd.js)
- SHA-256 `76be593e934473bc00162b11d6d6d697a64b428ab397483b35ad6730e9d12f22`

When replacing a runtime, verify the matching WASM binary and update the digest in `src/core/wasmAsset.ts`. The piano worker uses the version of ONNX Runtime Web pinned in package.json.

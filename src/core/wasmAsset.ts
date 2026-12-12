import { getTemporary, saveTemporary } from "../storage/idb";

const runtimes = {
  "demucs_onnx_simd.wasm": "f9ea6e2ce14c8e535813ecc6e4106ed7e3d423a1351fc89e1251af6a9f4c78e3",
  "ort-wasm-simd-threaded.wasm": "06b3f98e5aa2fffec1e3ac57a48bf1073828c6624e14d210750bc596c2e35d65",
};

async function matches(bytes: ArrayBuffer, expected: string) {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, "0")).join("") === expected;
}

/** Verify cached and downloaded WASM before handing it to a worker. */
export async function loadWasm(
  name: keyof typeof runtimes,
  fetchAsset: (name: string) => Promise<ArrayBuffer>,
): Promise<ArrayBuffer> {
  const hash = runtimes[name];
  const key = "wasm:" + hash;
  const cached = await getTemporary(key).catch(() => null);
  if (cached instanceof Blob) {
    const bytes = await cached.arrayBuffer();
    if (await matches(bytes, hash)) return bytes;
  }
  const bytes = await fetchAsset(name);
  if (!await matches(bytes, hash)) throw new Error("Unexpected WASM content for " + name);
  void saveTemporary(key, new Blob([bytes])).catch(() => {});
  return bytes;
}

import { requestUrl } from "obsidian";
import { getTemporary, saveTemporary } from "../storage/idb";
import { matchesSha256 } from "../core/sha256";
import samples from "./piano-samples.json";

// Salamander Grand Piano by Alexander Holm (CC BY 3.0), MP3s hosted by Tone.js.
const baseUrl = "https://tonejs.github.io/audio/salamander/";
type Sample = typeof samples[number];

async function valid(bytes: ArrayBuffer, sample: Sample) {
  if (bytes.byteLength !== sample.bytes) return false;
  // Some mobile WebViews do not expose SubtleCrypto.
  return !window.crypto?.subtle || matchesSha256(bytes, sample.sha256);
}

async function loadSample(sample: Sample) {
  const key = "piano:" + sample.sha256;
  const cached = await getTemporary(key).catch(() => null);
  if (cached instanceof Blob) {
    const bytes = await cached.arrayBuffer().catch(() => null);
    if (bytes && await valid(bytes, sample)) return { bytes, saved: true };
  }

  let timer: number | undefined;
  try {
    const response = await Promise.race([
      requestUrl(baseUrl + sample.name),
      new Promise<never>((_, reject) => {
        timer = window.setTimeout(() => reject(new Error("Piano download timed out")), 10000);
      }),
    ]);
    const bytes = response.arrayBuffer;
    if (!await valid(bytes, sample)) throw new Error("Unexpected piano sample: " + sample.name);
    const saved = await saveTemporary(key, new Blob([bytes], { type: "audio/mpeg" }))
      .then(() => true, () => false);
    return { bytes, saved };
  } finally {
    window.clearTimeout(timer);
  }
}

async function loadBank() {
  const files = new Map<number, ArrayBuffer>();
  let saved = true;
  // Fetch the entire keyboard once so a different score also works offline.
  // Store each file separately so an interrupted download can resume.
  for (let i = 0; i < samples.length; i += 4) {
    const batch = samples.slice(i, i + 4);
    const results = await Promise.all(batch.map(loadSample));
    results.forEach((result, index) => {
      files.set(batch[index].midi, result.bytes);
      if (!result.saved) saved = false;
    });
  }
  return { files, saved };
}

let bank: ReturnType<typeof loadBank> | undefined;

// Share compressed samples and in-flight requests across score tabs.
export function loadPianoSamples() {
  bank ??= loadBank().catch(error => {
    bank = undefined;
    throw error;
  });
  return bank;
}

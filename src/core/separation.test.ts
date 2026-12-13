import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { separateSelected } from "./demucsService";

const chunks = new Map<string, Blob>();
const asset = () => Promise.resolve(Uint8Array.of(0, 97, 115, 109, 1, 0, 0, 0).buffer);
vi.mock("../storage/idb", () => ({
  getTemporary: (key: string) => Promise.resolve(chunks.get(key)),
  saveTemporary: (key: string, value: Blob) => {
    if (key.startsWith("demucs_chunk_")) chunks.set(key, value);
    return Promise.resolve();
  },
  deleteTemporary: (key: string) => Promise.resolve(chunks.delete(key)),
}));
vi.mock("./wasmAsset", () => ({ loadWasm: () => asset() }));

// Return one stereo pair per requested index. Vary each chunk so an
// incorrect read offset or a missing crossfade is visible at the seam.
let processed = 0;
vi.mock("./workerRequest", () => ({
  workerRequest: (_worker: Worker, request: { msg: string; indices: number[]; leftChannel: ArrayBuffer }) => {
    if (request.msg !== "PROCESS") return Promise.resolve();
    const offset = processed++ * 2;
    const channels = request.indices.flatMap(index => [1, -1].map(sign =>
      new Float32Array(request.leftChannel.byteLength / 4).fill((index + offset) * sign).buffer));
    return Promise.resolve({ msg: "SEPARATED", channels });
  },
}));

class BufferMock {
  readonly sampleRate = 44100;
  readonly numberOfChannels = 2;
  readonly length: number;
  private data: Float32Array[];
  constructor({ length }: { length: number }) {
    this.length = length;
    this.data = [new Float32Array(length), new Float32Array(length)];
  }
  getChannelData(i: number) { return this.data[i]; }
}
const terminate = vi.fn();
beforeEach(() => {
  chunks.clear();
  processed = 0;
  terminate.mockClear();
  vi.stubGlobal("DEMUCS_LOADER_JS", "");
  vi.stubGlobal("Worker", class { terminate = terminate; });
  vi.stubGlobal("AudioBuffer", BufferMock);
});
afterEach(() => vi.unstubAllGlobals());

const input = () => new BufferMock({ length: 31 * 44100 }) as unknown as AudioBuffer;

it("assembles only the chosen tracks in order and blends both stereo channels", async () => {
  const audio = input();
  const progress: number[] = [];
  const out = await separateSelected(audio, ["piano", "bass"], asset, p => {
    if (p.stage === "separating") progress.push(p.percent);
  }, 1);
  expect(processed).toBe(2);
  expect(Object.keys(out)).toEqual(["piano", "bass"]);
  for (const [track, start] of [[out.piano!, 5], [out.bass!, 1]] as const) {
    expect(track.length).toBe(audio.length);
    const mid = audio.length / 2;
    for (const [i, sign] of [1, -1].entries()) {
      const data = track.getChannelData(i);
      expect(data[0]).toBe(sign * start);
      expect(data[mid]).toBeCloseTo(sign * (start + 1));
      expect(data[audio.length - 1]).toBe(sign * (start + 2));
    }
  }
  expect(progress[progress.length - 1]).toBe(100);
  expect(chunks.size).toBe(0);
  expect(terminate).toHaveBeenCalledTimes(1);
});

it("discards intermediate tracks and stops workers when cancelled", async () => {
  const job = new AbortController();
  await expect(separateSelected(input(), ["piano"], asset, p => {
    if (p.stage === "separating" && p.percent > 0) job.abort();
  }, 1, job.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(processed).toBe(1);
  expect(chunks.size).toBe(0);
  expect(terminate).toHaveBeenCalledTimes(1);
});

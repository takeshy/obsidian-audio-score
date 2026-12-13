import { afterEach, beforeEach, expect, it, vi } from "vitest";
import samples from "./piano-samples.json";

const { cache, request, save } = vi.hoisted(() => {
  const cache = new Map<string, Blob>();
  return {
    cache,
    request: vi.fn<(url: string) => Promise<{ arrayBuffer: ArrayBuffer }>>(),
    save: vi.fn(async (key: string, blob: Blob) => { cache.set(key, blob); }),
  };
});
vi.mock("obsidian", () => ({ requestUrl: request }));
vi.mock("../storage/idb", () => ({
  getTemporary: async (key: string) => cache.get(key),
  saveTemporary: save,
}));

beforeEach(() => {
  vi.resetModules();
  vi.clearAllMocks();
  cache.clear();
  vi.stubGlobal("window", { setTimeout, clearTimeout });
  request.mockImplementation(async url => {
    const sample = samples.find(s => url === "https://tonejs.github.io/audio/salamander/" + s.name);
    if (!sample) throw new Error("Unknown sample");
    return { arrayBuffer: new ArrayBuffer(sample.bytes) };
  });
});
afterEach(() => vi.unstubAllGlobals());

it("shares one download and loads the complete keyboard offline after restart", async () => {
  const first = await import("./pianoSamples");
  expect(request).not.toHaveBeenCalled();
  const bank = first.loadPianoSamples();
  expect(first.loadPianoSamples()).toBe(bank);
  expect((await bank).saved).toBe(true);
  expect(request).toHaveBeenCalledTimes(30);
  expect(cache.size).toBe(30);

  vi.resetModules();
  request.mockRejectedValue(new Error("offline"));
  const next = await import("./pianoSamples");
  const { files } = await next.loadPianoSamples();
  expect([...files.keys()]).toEqual(Array.from({ length: 30 }, (_, i) => 21 + 3 * i));
  expect(request).toHaveBeenCalledTimes(30);
});

it("retries missing files after failure and replaces damaged cache entries", async () => {
  const { loadPianoSamples } = await import("./pianoSamples");
  request.mockRejectedValueOnce(new Error("offline"));
  await expect(loadPianoSamples()).rejects.toThrow("offline");
  const key = "piano:" + samples[0].sha256;
  cache.set(key, new Blob(["truncated"]));
  await loadPianoSamples();
  expect(cache.get(key)?.size).toBe(samples[0].bytes);
  expect(cache.size).toBe(30);
});

it("still supplies samples for this session when storage is full", async () => {
  const { loadPianoSamples } = await import("./pianoSamples");
  save.mockRejectedValueOnce(new Error("quota"));
  const bank = await loadPianoSamples();
  expect(bank.saved).toBe(false);
  expect(bank.files.size).toBe(30);
});

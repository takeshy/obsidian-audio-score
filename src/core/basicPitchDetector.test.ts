import { afterEach, expect, it, vi } from "vitest";
import * as tf from "@tensorflow/tfjs";
import { BasicPitch, outputToNotesPoly } from "@spotify/basic-pitch";
import { loadBundledBasicPitch } from "../obsidian/basicPitch";
import { detectPitchBasicPitch } from "./basicPitchDetector";

vi.mock("../obsidian/basicPitch", () => ({ loadBundledBasicPitch: vi.fn() }));
vi.mock("@spotify/basic-pitch", async importOriginal => ({
  ...await importOriginal<typeof import("@spotify/basic-pitch")>(),
  outputToNotesPoly: vi.fn(() => []),
}));

afterEach(() => vi.unstubAllGlobals());

it("processes long recordings one segment at a time with continuous progress and absolute note times", async () => {
  vi.stubGlobal("window", { setTimeout });
  const duration = 61;
  const samples = new Float32Array(duration * 22050);
  vi.stubGlobal("OfflineAudioContext", class {
    createBufferSource() { return { connect() {}, start() {} }; }
    async startRendering() { return { getChannelData: () => samples }; }
  });

  // Use the real tensor slicing and disposal paths without loading model weights.
  await tf.ready();
  const model = new BasicPitch(Promise.resolve({
    execute: () => [tf.zeros([1, 172, 88]), tf.zeros([1, 172, 88])],
  } as unknown as tf.GraphModel));
  vi.mocked(loadBundledBasicPitch).mockResolvedValue(model);
  const sizes: number[] = [];
  vi.mocked(outputToNotesPoly).mockImplementation(frames => {
    sizes.push(frames.length);
    // The same hold spans the decode boundary. The next attack is distinct.
    const event = { pitchMidi: 60, amplitude: 0.5, startFrame: 5000, durationFrames: 250 };
    return sizes.length === 1 ? [event] : [
      { ...event, startFrame: 30 }, { ...event, startFrame: 295, durationFrames: 15 },
    ];
  });
  const before = tf.memory().numTensors;
  const progress: number[] = [];
  const input = { duration } as AudioBuffer;
  const notes = await detectPitchBasicPitch(input, percent => progress.push(percent));
  expect(sizes).toEqual([37 * 142, Math.ceil(61 * 22050 * 142 / 36164) - 35 * 142]);
  expect(progress).toEqual([...progress].sort((a, b) => a - b));
  expect(progress.some(value => value > 45 && value < 55)).toBe(true);
  expect(progress[progress.length - 1]).toBe(100);
  expect(notes).toHaveLength(2);
  expect(notes[0].startTime).toBeCloseTo(57.75, 1);
  expect(notes[1].startTime).toBeGreaterThan(60);
  expect(tf.memory().numTensors).toBe(before);

  const job = new AbortController();
  await expect(detectPitchBasicPitch(input, () => job.abort(), 0.5, 0.3, 5, job.signal))
    .rejects.toMatchObject({ name: "AbortError" });
  expect(tf.memory().numTensors).toBe(before);
});

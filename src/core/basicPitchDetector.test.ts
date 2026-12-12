import { afterEach, expect, it, vi } from "vitest";
import * as tf from "@tensorflow/tfjs";
import { BasicPitch, outputToNotesPoly } from "@spotify/basic-pitch";
import { loadBundledBasicPitch } from "../obsidian/basicPitch";
import { detectPitchBasicPitch } from "./basicPitchDetector";

vi.mock("../obsidian/basicPitch", () => ({ loadBundledBasicPitch: vi.fn() }));
vi.mock("@spotify/basic-pitch", async importOriginal => ({
  ...await importOriginal<typeof import("@spotify/basic-pitch")>(),
  outputToNotesPoly: vi.fn(() => []),
  noteFramesToTime: () => [{ pitchMidi: 60, startTimeSeconds: 0, durationSeconds: 0.5, amplitude: 1 }],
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
  const before = tf.memory().numTensors;
  const progress: number[] = [];
  const input = { duration } as AudioBuffer;
  const notes = await detectPitchBasicPitch(input, percent => progress.push(percent));
  expect(vi.mocked(outputToNotesPoly).mock.calls.map(([frames]) => frames.length)).toEqual([60 * 86, 86]);
  expect(progress).toEqual([...progress].sort((a, b) => a - b));
  expect(progress).toContain(50);
  expect(progress[progress.length - 1]).toBe(100);
  expect(notes.map(note => note.startTime)).toEqual([0, 60]);
  expect(tf.memory().numTensors).toBe(before);

  const job = new AbortController();
  await expect(detectPitchBasicPitch(input, () => job.abort(), 0.5, 0.3, 5, job.signal))
    .rejects.toMatchObject({ name: "AbortError" });
  expect(tf.memory().numTensors).toBe(before);
});

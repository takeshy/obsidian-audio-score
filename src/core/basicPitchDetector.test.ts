import { afterEach, expect, it, vi } from "vitest";
import { loadBundledBasicPitch } from "../obsidian/basicPitch";
import { detectPitchBasicPitch } from "./basicPitchDetector";

vi.mock("../obsidian/basicPitch", () => ({ loadBundledBasicPitch: vi.fn() }));
vi.mock("@spotify/basic-pitch", () => ({
  outputToNotesPoly: () => [],
  addPitchBendsToNoteEvents: () => [],
  noteFramesToTime: () => [{ pitchMidi: 60, startTimeSeconds: 0, durationSeconds: 0.5, amplitude: 1 }],
}));

afterEach(() => vi.unstubAllGlobals());

it("processes long recordings one segment at a time with continuous progress and absolute note times", async () => {
  const duration = 61;
  const samples = new Float32Array(duration * 22050);
  vi.stubGlobal("OfflineAudioContext", class {
    createBufferSource() { return { connect() {}, start() {} }; }
    async startRendering() { return { getChannelData: () => samples }; }
  });

  let inFlight = 0;
  const segmentSizes: number[] = [];
  const model = {
    model: Promise.resolve(),
    evaluateSingleFrame: vi.fn(),
    async evaluateModel(audio: Float32Array, _: unknown, progress: (fraction: number) => void) {
      expect(++inFlight).toBe(1);
      segmentSizes.push(audio.length);
      progress(0);
      await Promise.resolve();
      progress(0.5);
      progress(1);
      inFlight--;
    },
  };
  vi.mocked(loadBundledBasicPitch).mockResolvedValue(model as unknown as Awaited<ReturnType<typeof loadBundledBasicPitch>>);
  const progress: number[] = [];
  const notes = await detectPitchBasicPitch({ duration } as AudioBuffer, percent => progress.push(percent));
  expect(segmentSizes).toEqual([60 * 22050, 22050]);
  expect(progress).toEqual([0, 25, 50, 50, 75, 100]);
  expect(notes.map(note => note.startTime)).toEqual([0, 60]);
});

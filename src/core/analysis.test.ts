import { describe, expect, it, vi } from "vitest";
import { buildScoreFromNotes } from "./noteSegmenter";
import { parseAudioScore } from "./scoreParser";
import { pianoDecoder } from "./pianoTranscriptionService";
import { workerRequest } from "./workerRequest";
import { DEFAULT_SETTINGS } from "../types";

const note = {
  name: "C4", midi: 60, duration: 1, startTime: 0, amplitude: 1,
  durationType: "half" as const, frequency: 261.6, dotted: false,
};
const settings = { ...DEFAULT_SETTINGS, bpmOverride: 120 };

describe("score construction and validation", () => {
  it("keeps the bar occupied during a tie, including after saving and loading", () => {
    const result = buildScoreFromNotes([
      { ...note, duration: 0.5 }, { ...note, startTime: 1.5 }, { ...note, startTime: 2.5 },
    ], settings);
    expect(result.measures[1].notes[0]).toMatchObject({ continuation: true, duration: 0.5 });
    expect(result.measures[1].notes[1].startTime).toBe(2.5);
    expect(parseAudioScore(JSON.stringify(result))).toEqual(result);
  });

  it("applies the configured pitch range", () => {
    expect(buildScoreFromNotes([{ ...note, midi: 45 }], { ...settings, pitchRange: "melody" }).measures).toEqual([]);
  });

  it("rejects invalid annotations, inconsistent bar positions and negative durations", () => {
    const score = buildScoreFromNotes([note], settings);
    for (const chordAnnotations of ["C", [null], [{ chordName: "C", beatIndex: -1, measureNumber: 1 }]]) {
      expect(() => parseAudioScore(JSON.stringify({ ...score, chordAnnotations }))).toThrow();
    }
    for (const invalid of [{ duration: -1 }, { startTime: 200 }, { channel: 16 }]) {
      score.measures[0].notes = [{ ...note, ...invalid }];
      expect(() => parseAudioScore(JSON.stringify(score))).toThrow();
    }
    expect(() => buildScoreFromNotes([{ ...note, duration: 1e7 }], settings)).toThrow("Too many measures");
  });
});

it("joins the piano frame stream across windows and excludes padded audio", () => {
  const decoder = pianoDecoder(12);
  for (let i = 0; i < 2; i++) {
    const field = (value: (t: number) => boolean) =>
      Float32Array.from({ length: 1001 }, (_, t) => Number(value(t + i * 500))).buffer;
    decoder.append({
      msg: "INFER_DONE", numClasses: 1, numFrames: 1001,
      onset: field(t => t === 700 || t === 1250), offset: field(t => t === 1100),
      velocity: field(() => true), frame: field(t => t >= 700 && t < 1100),
    }, i, i === 1);
  }
  expect(decoder.finish()).toMatchObject([{ startTime: 7, duration: 4 }]);
});

it("aborts pending worker requests and skips work after cancellation", async () => {
  const postMessage = vi.fn();
  const worker = Object.assign(new EventTarget(), { postMessage }) as unknown as Worker;
  const controller = new AbortController();
  const request = () => workerRequest(worker, {}, [], "DONE", controller.signal);
  const pending = request();
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await expect(request()).rejects.toMatchObject({ name: "AbortError" });
  expect(postMessage).toHaveBeenCalledTimes(1);
});

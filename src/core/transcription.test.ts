import { expect, it } from "vitest";
import { DEFAULT_SETTINGS } from "../types";
import { DetectionCache, workerLimit } from "./analysisOptions";
import { pianoDecoder } from "./pianoTranscriptionService";
import { buildScoreFromNotes } from "./noteSegmenter";
import { detectBPM, detectKey, tempoLabel } from "./musicTheory";
import { parseAudioScore } from "./scoreParser";
import { exportScoreToMidi } from "./midiExport";
import { parseMidi } from "./midiImport";
import { getSystemLayouts } from "../ui/scoreLayout";

const note = {
  midi: 60, name: "C4", frequency: 261.63, startTime: 0, amplitude: 0.8, duration: 0.25,
  durationType: "quarter" as const, dotted: false,
};

it("separates fresh strikes under sustain without splitting a broad peak", () => {
  const field = (fn: (t: number) => number) => Float32Array.from({ length: 100 }, (_, i) => fn(i)).buffer;
  const frames = {
    msg: "INFER_DONE" as const, numClasses: 1, numFrames: 100,
    onset: field(t => t >= 10 && t < 15 ? 0.7 : t === 50 ? 0.4 : 0),
    frame: field(t => t >= 13 && t < 90 ? 0.75 : 0),
    velocity: field(t => t < 50 ? 0.5 : 1), offset: field(() => 0),
  };
  const decode = (threshold: number) => {
    const decoder = pianoDecoder(1, threshold);
    decoder.append(frames, 0, true);
    return decoder.finish();
  };
  expect(decode(0.3)).toMatchObject([
    { startTime: 0.1, duration: 0.4, amplitude: 0.5 }, { startTime: 0.5, duration: 0.4, amplitude: 1 },
  ]);
  expect(decode(0.6)).toMatchObject([{ startTime: 0.1, duration: 0.8 }]);
});

it("keeps sounding notes through offset peaks and terminates actual releases", () => {
  const field = (fn: (t: number) => number) => Float32Array.from({ length: 100 }, (_, t) => fn(t)).buffer;
  const decode = (pedal?: ArrayBuffer) => {
    const decoder = pianoDecoder(1);
    decoder.append({
      msg: "INFER_DONE", numClasses: 1, numFrames: 100,
      onset: field(t => t === 0 || t === 50 ? 0.8 : 0),
      // The Scriabin recording has a 0.38 offset while the frame is still near 1.
      offset: field(t => t === 13 || t === 25 ? 0.38 : 0),
      frame: field(t => t === 18 || (t >= 75 && t < 90) ? 0 : t === 25 ? 0.35 : 0.99),
      velocity: field(() => 0.5), pedal,
    }, 0, true);
    return decoder.finish().map(n => [n.startTime, n.duration]);
  };
  expect(decode()).toEqual([[0, 0.25], [0.5, 0.25]]);
  expect(decode(field(() => 0))).toEqual(decode());
  expect(decode(field(() => 1))).toEqual([[0, 0.5], [0.5, 0.25]]);
});

it("bridges a brief pedal dip across windows and preserves a final release", () => {
  const decoder = pianoDecoder(8);
  for (const index of [0, 1]) {
    const field = (fn: (t: number) => number) =>
      Float32Array.from({ length: 1001 }, (_, i) => fn(index * 500 + i)).buffer;
    decoder.append({
      msg: "INFER_DONE", numClasses: 1, numFrames: 1001,
      onset: field(t => t === 700 ? 1 : 0), velocity: field(() => 0.5),
      offset: field(t => t === 748 ? 1 : 0), pedal: field(() => 1),
      frame: field(t => (t >= 748 && t < 753) || t >= 799 ? 0 : 1),
    }, index, index === 1);
  }
  const notes = decoder.finish();
  expect(notes).toHaveLength(1);
  expect(notes[0].duration).toBeCloseTo(0.99);
});

it("recognizes fast subdivisions and uses durations to distinguish major and minor", () => {
  expect(detectBPM(Array.from({ length: 32 }, (_, i) => i * 0.3))).toBe(100);
  const pitches = [61, 64, 68, 65, 65, 65];
  expect(detectKey(pitches, [3, 2, 2, 0.05, 0.05, 0.05])).toMatchObject({ root: "C#", mode: "minor" });
});

it("applies timing and key edits without changing cached detections", () => {
  const notes = [{ ...note }, { ...note, midi: 61, startTime: 0.507 }];
  const original = JSON.stringify(notes);
  const cache = new DetectionCache();
  const input = {} as AudioBuffer;
  cache.set(input, DEFAULT_SETTINGS, notes);
  const settings = { ...DEFAULT_SETTINGS, keyOverride: 13, subdivisions: 0 as const, bpmOverride: 70 };
  expect(cache.get(input, settings)).toBe(notes);
  expect(cache.get(input, { ...settings, frameThreshold: 0.6 })).toBeUndefined();
  expect(cache.get(input, { ...settings, detectorType: "piano_transcription" })).toBeUndefined();
  expect(cache.get({} as AudioBuffer, settings)).toBeUndefined();
  const score = buildScoreFromNotes(notes, settings);
  expect(score.key).toEqual({ root: "C#", mode: "minor", accidentals: 4 });
  expect(score.measures[0].notes.filter(n => n.midi >= 0).map(n => n.startTime)).toEqual([0, 0.507]);
  expect(JSON.stringify(notes)).toBe(original);
});

it("keeps local tempos and holds through score and MIDI round trips, unless BPM is locked", () => {
  const times = Array.from({ length: 20 }, (_, n) => n < 12 ? n * 0.5 : 6 + (n - 12) * 0.6);
  const notes = times.map(startTime => ({ ...note, startTime }));
  notes.push({ ...note, midi: 48, startTime: 5.5, duration: 1.7 });
  const settings = { ...DEFAULT_SETTINGS, adaptiveTempo: true };
  const score = buildScoreFromNotes(notes, settings);
  expect(tempoLabel(score)).toBe("100–120");
  expect(score.measures.map(m => m.bpm)).toEqual([120, 120, 120, 100, 100]);
  const restored = parseAudioScore(JSON.stringify(score));
  const layout = getSystemLayouts(restored, { width: 330 });
  const bar = layout.systems.flatMap(row => row.bars)[3];
  expect(bar.staves[0].filter(e => e.heads.length).map(e => e.tick)).toEqual([0, 8, 16, 24]);
  const midi = parseMidi(exportScoreToMidi(restored));
  expect(midi.measures[3].endTime).toBeCloseTo(8.4);
  expect(midi.measures[2].notes.find(n => n.midi === 48)?.duration).toBeCloseTo(1.7);
  restored.measures[3].bpm = 0;
  expect(() => parseAudioScore(JSON.stringify(restored))).toThrow();
  const fixed = buildScoreFromNotes(notes, { ...settings, bpmOverride: 90 });
  expect(fixed.measures.every(bar => bar.bpm == null)).toBe(true);
  expect(fixed.bpm).toBe(90);
});

it("limits worker count on memory-constrained devices", () => {
  expect(workerLimit(4, { hardwareConcurrency: 8, deviceMemory: 4 })).toBe(1);
  expect(workerLimit(4, { hardwareConcurrency: 8, deviceMemory: 16 })).toBe(4);
  expect(workerLimit(2, { hardwareConcurrency: 8 })).toBe(2);
});

it("prevents overlapping same-pitch MIDI events after snapping", () => {
  const score = buildScoreFromNotes([note, { ...note, startTime: 0.01 }, { ...note, startTime: 0.13 }],
    { ...DEFAULT_SETTINGS, subdivisions: 4, bpmOverride: 120 });
  const attacks = score.measures[0].notes.filter(n => n.midi === note.midi);
  expect(attacks).toHaveLength(2);
  expect(attacks[0].startTime + attacks[0].duration).toBeCloseTo(attacks[1].startTime);
  const midi = parseMidi(exportScoreToMidi(score));
  expect(midi.measures[0].notes.filter(n => n.midi === note.midi)).toHaveLength(2);
});

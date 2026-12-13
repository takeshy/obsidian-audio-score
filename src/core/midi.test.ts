import { midiTiming } from "./musicTheory";
import { describe, it, expect } from "vitest";
import { exportScoreToMidi } from "./midiExport";
import { withChordNames } from "./chordNames";
import { parseMidi } from "./midiImport";
import { ScoreData } from "../types";

function makeScore(overrides: Partial<ScoreData> = {}): ScoreData {
  return {
    bpm: 120,
    beatsPerMeasure: 4,
    beatUnit: 4,
    key: { root: "C", mode: "major", accidentals: 0 },
    clef: "treble",
    measures: [
      {
        number: 1,
        totalBeats: 4,
        notes: [
          { midi: 60, name: "C4", startTime: 0, duration: 0.5, durationType: "quarter", dotted: false, frequency: 261.63, amplitude: 0.8 },
          { midi: 62, name: "D4", startTime: 0.5, duration: 0.5, durationType: "quarter", dotted: false, frequency: 293.66, amplitude: 0.7 },
          { midi: 64, name: "E4", startTime: 1.0, duration: 0.5, durationType: "quarter", dotted: false, frequency: 329.63, amplitude: 0.75 },
          { midi: 65, name: "F4", startTime: 1.5, duration: 0.5, durationType: "quarter", dotted: false, frequency: 349.23, amplitude: 0.6 },
        ],
      },
    ],
    totalDuration: 2.0,
    ...overrides,
  };
}

describe("MIDI export", () => {
  it("produces a valid MIDI file header", () => {
    const score = makeScore();
    const midi = exportScoreToMidi(score);

    // MThd header
    expect(String.fromCharCode(midi[0], midi[1], midi[2], midi[3])).toBe("MThd");
    // Header length = 6
    expect((midi[4] << 24) | (midi[5] << 16) | (midi[6] << 8) | midi[7]).toBe(6);
    // Format 0
    expect((midi[8] << 8) | midi[9]).toBe(0);
    // 1 track
    expect((midi[10] << 8) | midi[11]).toBe(1);
    // 480 ticks per quarter
    expect((midi[12] << 8) | midi[13]).toBe(480);
    // MTrk header
    expect(String.fromCharCode(midi[14], midi[15], midi[16], midi[17])).toBe("MTrk");
  });

  it("skips rest notes", () => {
    const score = makeScore({
      measures: [
        {
          number: 1,
          totalBeats: 4,
          notes: [
            { midi: -1, name: "rest", startTime: 0, duration: 0.5, durationType: "quarter", dotted: false, frequency: 0, amplitude: 0 },
            { midi: 60, name: "C4", startTime: 0.5, duration: 0.5, durationType: "quarter", dotted: false, frequency: 261.63, amplitude: 0.8 },
          ],
        },
      ],
    });
    const midi = exportScoreToMidi(score);
    // Should contain exactly 1 note on and 1 note off (not 2)
    let noteOnCount = 0;
    for (let i = 14; i < midi.length; i++) {
      if (midi[i] === 0x90) noteOnCount++;
    }
    expect(noteOnCount).toBe(1);
  });
});

describe("MIDI import", () => {
  it("round-trips export then import preserving notes", () => {
    const original = makeScore();
    const midiData = exportScoreToMidi(original);
    const imported = parseMidi(midiData);

    expect(imported.bpm).toBe(120);
    expect(imported.beatsPerMeasure).toBe(4);
    expect(imported.beatUnit).toBe(4);
    expect(imported.key.accidentals).toBe(0);
    expect(imported.key.mode).toBe("major");

    // Count non-rest notes
    const importedNotes = imported.measures
      .flatMap((m) => m.notes)
      .filter((n) => n.midi >= 0);
    expect(importedNotes.length).toBe(4);

    // Check MIDI note numbers are preserved
    const midiNumbers = importedNotes.map((n) => n.midi).sort();
    expect(midiNumbers).toEqual([60, 62, 64, 65]);
  });

  it("rejects invalid data", () => {
    expect(() => parseMidi(new Uint8Array([0, 0, 0, 0]))).toThrow("Not a valid MIDI file");
  });

  it("handles empty score", () => {
    const score = makeScore({ measures: [] });
    const midiData = exportScoreToMidi(score);
    const imported = parseMidi(midiData);
    expect(imported.measures.length).toBe(0);
  });

  it("preserves key signature with sharps", () => {
    const score = makeScore({
      key: { root: "G", mode: "major", accidentals: 1 },
    });
    const midiData = exportScoreToMidi(score);
    const imported = parseMidi(midiData);
    expect(imported.key.accidentals).toBe(1);
    expect(imported.key.mode).toBe("major");
  });

  it("preserves key signature with flats", () => {
    const score = makeScore({
      key: { root: "F", mode: "major", accidentals: -1 },
    });
    const midiData = exportScoreToMidi(score);
    const imported = parseMidi(midiData);
    expect(imported.key.accidentals).toBe(-1);
    expect(imported.key.mode).toBe("major");
  });

  it("preserves minor key", () => {
    const score = makeScore({
      key: { root: "A", mode: "minor", accidentals: 0 },
    });
    const midiData = exportScoreToMidi(score);
    const imported = parseMidi(midiData);
    expect(imported.key.accidentals).toBe(0);
    expect(imported.key.mode).toBe("minor");
  });

  it("preserves time signature", () => {
    const score = makeScore({
      beatsPerMeasure: 3,
      beatUnit: 8,
      measures: [
        {
          number: 1,
          totalBeats: 3,
          notes: [
            { midi: 60, name: "C4", startTime: 0, duration: 0.25, durationType: "eighth", dotted: false, frequency: 261.63, amplitude: 0.8 },
          ],
        },
      ],
    });
    const midiData = exportScoreToMidi(score);
    const imported = parseMidi(midiData);
    expect(imported.beatsPerMeasure).toBe(3);
    expect(imported.beatUnit).toBe(8);
  });
});


function trackFile(events: number[]): Uint8Array {
  const track = [...events, 0, 0xff, 0x2f, 0];
  return Uint8Array.from([
    77, 84, 104, 100, 0, 0, 0, 6, 0, 0, 0, 1, 0, 96,
    77, 84, 114, 107, 0, 0, 0, track.length, ...track,
  ]);
}

describe("MIDI timing and channel regressions", () => {
  it("starts bar two after six eighths in 6/8", () => {
    const score = parseMidi(trackFile([
      0, 0xff, 0x58, 4, 6, 3, 24, 8,
      0, 0x90, 60, 64, 96, 0x80, 60, 0,
      0x81, 64, 0x90, 62, 64, 48, 0x80, 62, 0,
    ]));
    expect(score.measures.map(m => m.notes.filter(n => n.midi >= 0).map(n => n.name)))
      .toEqual([["C4"], ["D4"]]);
  });

  it("preserves simultaneous same-pitch notes on separate channels and opening rests", () => {
    const original = parseMidi(trackFile([
      96, 0x90, 60, 70, 48, 0x91, 60, 90,
      48, 0x80, 60, 0, 48, 0x91, 60, 0,
    ]));
    for (const score of [original, parseMidi(exportScoreToMidi(original))]) {
      const notes = score.measures.flatMap(m => m.notes).filter(n => n.midi >= 0);
      expect(notes.map(n => [n.channel, n.startTime, n.duration]))
        .toEqual([[0, 0.5, 0.5], [1, 0.75, 0.5]]);
      expect(score.measures[0].notes[0].midi).toBe(-1);
    }
  });

  it("exports tracks larger than the function argument limit", () => {
    const score = makeScore();
    const note = score.measures[0].notes[0];
    score.measures[0].notes = Array.from({ length: 20000 }, (_, i) => ({ ...note, startTime: i / 2 }));
    const bytes = exportScoreToMidi(score);
    expect(new DataView(bytes.buffer).getUint32(18)).toBe(bytes.length - 22);
    expect(bytes.length).toBeGreaterThan(160000);
  });
});

describe("MIDI performance and written time", () => {
  const on = [0x90, 60, 96], off = [0x80, 60, 0];

  it("keeps all 13 downbeats in their own bars at 100 BPM", () => {
    const score = parseMidi(trackFile([
      0, 255, 81, 3, 9, 39, 192,
      ...Array.from({ length: 13 }, (_, i) =>
        [...(i ? [130, 32] : [0]), ...on, 96, ...off]).flat(),
    ]));
    expect(score.measures.map(m => m.notes.filter(n => n.midi >= 0).length)).toEqual(Array(13).fill(1));
  });

  it("preserves program, pedal, pitch bend, exact ticks and long notes", () => {
    const bytes = trackFile([0, 192, 5, 0, 176, 64, 127, 0, 224, 0, 69, 0, ...on, 134, 0, ...off]);
    const score = parseMidi(bytes);
    expect(exportScoreToMidi(score)).toEqual(bytes);
    expect(score.totalDuration).toBe(4);
    expect(score.measures).toHaveLength(2);
    expect(score.measures[0].notes[0]).toMatchObject({ tieToNext: true, duration: 4, durationType: "whole" });
    expect(score.measures[1].notes).toMatchObject([{ continuation: true, duration: 2 }]);
    expect(JSON.stringify(score)).not.toContain("sourceMidi");
  });

  it("preserves the original MIDI after assigning offline chord names", () => {
    const bytes = trackFile([
      0, 192, 5, 0, 176, 64, 127, 0, ...on, 0, 144, 64, 96, 0, 144, 67, 96,
      96, ...off, 0, 128, 64, 0, 0, 128, 67, 0,
    ]);
    const score = withChordNames(parseMidi(bytes));
    expect(score.chordAnnotations?.[0].chordName).toBe("C");
    expect(exportScoreToMidi(score)).toEqual(bytes);
    expect(JSON.stringify(score)).not.toContain("sourceMidi");
  });

  it("uses actual durations when generating MIDI, without retriggering ties", () => {
    const score = makeScore();
    score.measures[0].notes = [{ ...score.measures[0].notes[0], duration: 4.125 }];
    const result = parseMidi(exportScoreToMidi(score));
    expect(result.totalDuration).toBe(4.125);
    expect(result.measures).toHaveLength(3);
    const again = parseMidi(exportScoreToMidi({ ...result }));
    expect(again.measures[0].notes[0].duration).toBe(4.125);
    expect(again.measures[2].notes[0].continuation).toBe(true);
  });

  it("does not turn a zero-length note into a whole note", () => {
    expect(parseMidi(trackFile([0, ...on, 0, ...off])).measures).toHaveLength(0);
  });

  it("keeps written beats evenly spaced in musical time when the tempo changes mid-bar", () => {
    const bytes = trackFile([
      0, ...on, 96, ...off,
      0, 255, 81, 3, 15, 66, 64,
      0, ...on, 96, ...off, 0, ...on, 96, ...off, 0, ...on, 96, ...off,
    ]);
    const score = parseMidi(bytes);
    const notes = score.measures[0].notes;
    expect(notes.map(n => n.startTime)).toEqual([0, 0.5, 1.5, 2.5]);
    expect(notes.map(n => midiTiming.get(n)?.offset)).toEqual([0, 1, 2, 3]);
    expect(notes.map(n => midiTiming.get(n)?.duration)).toEqual([1, 1, 1, 1]);
    expect(exportScoreToMidi(score)).toEqual(bytes);
  });

  it("uses ticks for meter and the full tempo map for the playback clock", () => {
    const score = parseMidi(trackFile([
      0, ...on, 131, 0, ...off,
      0, 255, 81, 3, 15, 66, 64,
      0, ...on, 131, 0, ...off,
      0, 255, 88, 4, 3, 3, 24, 8,
      0, ...on, 129, 16, ...off,
    ]));
    expect(score.bpm).toBe(120);
    expect(score.measures.map(m => [m.startTime, m.endTime, m.totalBeats, m.beatUnit]))
      .toEqual([[0, 2, 4, 4], [2, 6, 4, 4], [6, 7.5, 3, 8]]);
    expect(score.measures[1].notes[0]).toMatchObject({ durationType: "whole", duration: 4 });
  });

  it("rejects invalid timing and truncated events before drawing", () => {
    expect(() => parseMidi(trackFile([0, 255, 88, 4, 4, 33, 24, 8]))).toThrow();
    expect(() => parseMidi(trackFile([0, 255, 81, 3, 0, 0, 0]))).toThrow();
    expect(() => parseMidi(trackFile([0, 255, 1, 64]))).toThrow();
  });
});

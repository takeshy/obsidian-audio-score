import { describe, expect, it } from "vitest";
import { withChordNames } from "./chordNames";
import { parseScoreText } from "./scoreParser";

function score(notes: string) {
  return parseScoreText(`BPM: 120\nTime: 4/4\nKey: F major\nM1: ${notes}`)!;
}

describe("offline chord names", () => {
  it("places inverted, doubled and seventh chords at their displayed groups", () => {
    const input = score("rest(quarter) [E3,G3,C4,C5](quarter) [C4,E4,G4](quarter) [D4,F4,G4,B4](quarter)");
    expect(withChordNames(input).chordAnnotations).toEqual([
      { measureNumber: 1, beatIndex: 1, chordName: "C" },
      { measureNumber: 1, beatIndex: 3, chordName: "G7" },
    ]);
  });

  it("includes sustained pitches across onsets and excludes percussion", () => {
    const input = score("[Bb3,Db4](quarter) F4(quarter)");
    const [bass, third, fifth] = input.measures[0].notes;
    bass.duration = third.duration = 1;
    input.measures[0].notes.push({ ...fifth, midi: 42, channel: 9 });
    expect(withChordNames(input).chordAnnotations).toEqual([
      { measureNumber: 1, beatIndex: 1, chordName: "Bbm" },
    ]);
  });

  it("leaves monophonic melodies and unrecognized clusters unlabeled", () => {
    expect(withChordNames(score("C4(quarter) E4(quarter) G4(quarter) [C4,Db4,D4](quarter)")).chordAnnotations).toBeUndefined();
  });

  it("retains existing annotations when opening a saved score", () => {
    const input = score("[C4,E4,G4](whole)");
    input.chordAnnotations = [{ measureNumber: 1, beatIndex: 0, chordName: "C/E" }];
    expect(withChordNames(input)).toBe(input);
    expect(input.chordAnnotations[0].chordName).toBe("C/E");
  });
});

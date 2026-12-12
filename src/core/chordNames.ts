import type { ChordAnnotation, ScoreData } from "../types";
import { midiToNoteName } from "./musicTheory";
import { fillRests } from "./noteSegmenter";
import { groupBeats } from "./scoreParser";

const shapes: [string, number[]][] = [
  ["", [0, 4, 7]], ["m", [0, 3, 7]], ["dim", [0, 3, 6]], ["aug", [0, 4, 8]],
  ["sus2", [0, 2, 7]], ["sus4", [0, 5, 7]],
  ["7", [0, 4, 7, 10]], ["maj7", [0, 4, 7, 11]], ["m7", [0, 3, 7, 10]],
  ["m7b5", [0, 3, 6, 10]], ["dim7", [0, 3, 6, 9]],
];

function identifyChord(pitches: Iterable<number>, useFlats: boolean): string | undefined {
  // Try the lowest sounding note first for ambiguous voicings such as sus chords.
  const classes = new Set(Array.from(pitches).sort((a, b) => a - b).map(midi => midi % 12));
  if (classes.size < 3 || classes.size > 4) return;
  for (const root of classes) {
    for (const [suffix, intervals] of shapes) {
      if (intervals.length === classes.size && intervals.every(i => classes.has((root + i) % 12))) {
        return midiToNoteName(60 + root, useFlats).slice(0, -1) + suffix;
      }
    }
  }
}

/** Assign chord changes to the same note/rest groups used by the staff and PDF. */
export function withChordNames(score: ScoreData): ScoreData {
  if (score.chordAnnotations?.length) return score;
  if (!score.sourceMidi) fillRests(score.measures, score.bpm, score.beatsPerMeasure, score.downbeatOffset ?? 0, score.beatUnit);
  const annotations: ChordAnnotation[] = [];
  const ends = new Map<number, number>();
  for (const measure of score.measures) {
    let previous: string | undefined;
    const beats = groupBeats(measure.notes);
    for (const [beatIndex, group] of beats.entries()) {
      const time = group.notes[group.notes.length - 1].startTime;
      for (const [midi, end] of ends) {
        if (end <= time + 1e-6) ends.delete(midi);
      }
      for (const note of group.notes) {
        if (note.midi < 0 || note.channel === 9 || note.startTime + note.duration <= time) continue;
        ends.set(note.midi, Math.max(ends.get(note.midi) ?? 0, note.startTime + note.duration));
      }
      const name = identifyChord(ends.keys(), score.key.accidentals < 0);
      if (name && name !== previous) annotations.push({ measureNumber: measure.number, beatIndex, chordName: name });
      previous = name;
    }
  }
  // Spreading the score drops its non-enumerable original MIDI bytes.
  if (annotations.length) score.chordAnnotations = annotations;
  return score;
}

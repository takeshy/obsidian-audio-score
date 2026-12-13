/**
 * Parse a score text (as produced by scoreToText) back into ScoreData.
 *
 * Format:
 *   BPM: 120
 *   Key: C major
 *   Time: 4/4
 *   Clef: treble
 *   Measures: 10
 *   Duration: 30.0s
 *
 *   M1: C4(quarter) D4.(eighth) rest(quarter)
 *   M2: ...
 */

import {
  ChordAnnotation,
  ScoreData,
  DetectedNote,
  Measure,
  DurationType,
  DURATION_BEATS,
  KeySignature,
  ClefType,
} from "../types";
import { fillRests } from "./noteSegmenter";
import { MAX_MEASURES, MAX_NOTES, measureSeconds, midiToFrequency, splitIntoMeasures } from "./musicTheory";

/** A beat position: one or more notes sharing the same startTime. */
export interface BeatGroup {
  notes: DetectedNote[];
  durationType: string;
  dotted: boolean;
}

/** Tolerance for grouping simultaneous notes (seconds). */
export const CHORD_TOLERANCE = 0.02;

/** Group measure notes into beat positions (chords share startTime). */
export function groupBeats(notes: DetectedNote[]): BeatGroup[] {
  if (notes.length === 0) return [];
  const sorted = [...notes].sort((a, b) => a.startTime - b.startTime);
  const groups: BeatGroup[] = [];
  let cur: DetectedNote[] = [sorted[0]];

  for (let i = 1; i < sorted.length; i++) {
    if (Math.abs(sorted[i].startTime - cur[0].startTime) <= CHORD_TOLERANCE) {
      cur.push(sorted[i]);
    } else {
      groups.push({
        notes: cur,
        durationType: cur[0].durationType,
        dotted: cur[0].dotted,
      });
      cur = [sorted[i]];
    }
  }
  groups.push({
    notes: cur,
    durationType: cur[0].durationType,
    dotted: cur[0].dotted,
  });
  return groups;
}

/** Convert measures to text format (M1: ... M2: ...). */
export function measuresToText(measures: Measure[]): string {
  const lines: string[] = [];
  for (const measure of measures) {
    const beats = groupBeats(measure.notes);
    const tokens = beats.map((bg) => {
      const dot = bg.dotted ? "." : "";
      if (bg.notes.length === 1) {
        return `${bg.notes[0].name}${dot}(${bg.durationType})`;
      }
      const names = bg.notes.map((n) => n.name).join(",");
      return `[${names}]${dot}(${bg.durationType})`;
    });
    lines.push(`M${measure.number}: ${tokens.join(" ")}`);
  }
  return lines.join("\n");
}

const NOTE_NAME_TO_PC: Record<string, number> = {
  "C": 0, "C#": 1, "Db": 1,
  "D": 2, "D#": 3, "Eb": 3,
  "E": 4,
  "F": 5, "F#": 6, "Gb": 6,
  "G": 7, "G#": 8, "Ab": 8,
  "A": 9, "A#": 10, "Bb": 10,
  "B": 11,
};

/** Parse note name like "C#4", "Db5", "rest" into MIDI number. */
function noteNameToMidi(name: string): number {
  if (name === "rest") return -1;
  // Match: optional accidental + octave digit at end
  const m = name.match(/^([A-G][#b]?)(-?\d+)$/);
  if (!m) return -1;
  const pc = NOTE_NAME_TO_PC[m[1]];
  if (pc == null) return -1;
  const octave = parseInt(m[2], 10);
  return (octave + 1) * 12 + pc;
}

const VALID_DURATIONS = new Set<string>([
  "whole", "half", "quarter", "eighth", "sixteenth", "thirty_second",
]);

/**
 * Parse a single note token like "C4(quarter)", "D#5.(eighth)",
 * or chord "[C4,E4,G4](quarter)".
 * Returns an array of notes (1 for single, multiple for chord).
 */
function parseNoteToken(
  token: string,
  startTime: number,
  bpm: number,
): DetectedNote[] | null {
  // Try chord format: [C4,E4,G4][.](durationType)
  const chordMatch = token.match(/^\[([^\]]+)\](\.)?\((\w+)\)$/);
  if (chordMatch) {
    const names = chordMatch[1].split(",").map((s) => s.trim());
    const dotted = chordMatch[2] === ".";
    const durationType = chordMatch[3];
    if (!VALID_DURATIONS.has(durationType)) return null;

    const beatDuration = 60 / bpm;
    const beats = DURATION_BEATS[durationType as DurationType] * (dotted ? 1.5 : 1);
    const duration = beats * beatDuration;

    return names.map((name) => {
      const midi = noteNameToMidi(name);
      return {
        midi,
        name,
        startTime,
        duration,
        durationType: durationType as DurationType,
        dotted,
        frequency: midi >= 0 ? midiToFrequency(midi) : 0,
        amplitude: 0.5,
      };
    });
  }

  // Single note format: NoteName[.](durationType)
  const m = token.match(/^(.+?)(\.)?\((\w+)\)$/);
  if (!m) return null;

  const name = m[1];
  const dotted = m[2] === ".";
  const durationType = m[3];

  if (!VALID_DURATIONS.has(durationType)) return null;

  const midi = noteNameToMidi(name);
  const beatDuration = 60 / bpm;
  const beats = DURATION_BEATS[durationType as DurationType] * (dotted ? 1.5 : 1);
  const duration = beats * beatDuration;

  return [{
    midi,
    name,
    startTime,
    duration,
    durationType: durationType as DurationType,
    dotted,
    frequency: midi >= 0 ? midiToFrequency(midi) : 0,
    amplitude: 0.5,
  }];
}

/** Parse key line like "D major" or "Ab minor". */
function parseKey(str: string): KeySignature {
  const parts = str.trim().split(/\s+/);
  const root = parts[0] || "C";
  const mode = parts[1] === "minor" ? "minor" : "major";

  const accidentalMap: Record<string, number> = {
    "C": 0, "G": 1, "D": 2, "A": 3, "E": 4, "B": 5,
    "F#": 6, "Gb": -6,
    "F": -1, "Bb": -2, "Eb": -3, "Ab": -4, "Db": -5,
  };
  let accidentals = accidentalMap[root] ?? 0;
  if (mode === "minor") {
    // Relative major
    const minorRootPc = NOTE_NAME_TO_PC[root] ?? 0;
    const majorRootPc = (minorRootPc + 3) % 12;
    const majorNames = ["C", "Db", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];
    accidentals = accidentalMap[majorNames[majorRootPc]] ?? 0;
  }

  return { root, mode, accidentals };
}

/**
 * Parse score text into ScoreData. Returns null if the text is not valid.
 */
export function parseScoreText(text: string): ScoreData | null {
  const lines = text.split("\n").map((l) => l.trim());

  // Parse header
  let bpm = 120;
  let beatsPerMeasure = 4;
  let beatUnit = 4;
  let clef: ClefType = "treble";
  let totalDuration = 0;
  let key: KeySignature = { root: "C", mode: "major", accidentals: 0 };

  for (const line of lines) {
    if (line.startsWith("BPM:")) {
      bpm = parseInt(line.slice(4).trim(), 10) || 120;
    } else if (line.startsWith("Key:")) {
      key = parseKey(line.slice(4));
    } else if (line.startsWith("Time:")) {
      const tm = line.slice(5).trim().match(/^(\d+)\/(\d+)$/);
      if (tm) {
        beatsPerMeasure = parseInt(tm[1], 10);
        beatUnit = parseInt(tm[2], 10);
      }
    } else if (line.startsWith("Clef:")) {
      const c = line.slice(5).trim().toLowerCase();
      clef = c === "bass" ? "bass" : "treble";
    } else if (line.startsWith("Duration:")) {
      totalDuration = parseFloat(line.slice(9).trim()) || 0;
    }
  }

  // Parse measures
  const measures: Measure[] = [];
  if (bpm <= 0 || beatsPerMeasure <= 0 || beatUnit <= 0) return null;
  const measureDuration = measureSeconds(bpm, beatsPerMeasure, beatUnit);
  let hasMeasures = false;

  for (const line of lines) {
    const mm = line.match(/^M(\d+):\s*(.*)$/);
    if (!mm) continue;
    hasMeasures = true;

    const measureNum = parseInt(mm[1], 10);
    const measureStartTime = (measureNum - 1) * measureDuration;
    // Tokenize: split on whitespace but keep [...] groups intact
    const tokens: string[] = [];
    const raw = mm[2].trim();
    const tokenRe = /\[[^\]]*\]\S*|\S+/g;
    let tm;
    while ((tm = tokenRe.exec(raw)) !== null) {
      tokens.push(tm[0]);
    }

    const notes: DetectedNote[] = [];
    let offset = measureStartTime;

    for (const tok of tokens) {
      const parsed = parseNoteToken(tok, offset, bpm);
      if (parsed) {
        notes.push(...parsed);
        // Advance offset by the first note's duration (chord notes share duration)
        offset += parsed[0].duration;
      }
    }

    measures.push({ number: measureNum, notes, totalBeats: beatsPerMeasure });
  }

  if (!hasMeasures) return null;

  return { bpm, beatsPerMeasure, beatUnit, key, clef, measures, totalDuration };
}

export function validAnnotation(item: unknown): item is ChordAnnotation {
  if (!item || typeof item !== "object") return false;
  const a = item as ChordAnnotation;
  return Number.isInteger(a.measureNumber) && a.measureNumber >= 1 &&
    Number.isInteger(a.beatIndex) && a.beatIndex >= 0 &&
    typeof a.chordName === "string" && a.chordName.length > 0 && a.chordName.length <= 128;
}

/** Validate before rendering or generating rests. Never trust serialized binary data. */
export function parseAudioScore(text: string): ScoreData {
  const score = JSON.parse(text) as ScoreData;
  // Early .audioscore files implicitly used quarter-note beats.
  if (score && typeof score === "object") score.beatUnit ??= 4;
  const invalid = () => { throw new Error("Invalid Audio Score file."); };
  const validUnit = (n: number) => Number.isInteger(n) && n >= 1 && n <= 128 && !(n & (n - 1));
  const validTime = (n: number) => Number.isFinite(n) && n >= 0 && n <= 86400 * 7;
  if (!score || !Number.isFinite(score.bpm) || score.bpm < 1 || score.bpm > 1000 ||
      !Number.isInteger(score.beatsPerMeasure) || score.beatsPerMeasure < 1 ||
      score.beatsPerMeasure > 255 || !validUnit(score.beatUnit) || !validTime(score.totalDuration) ||
      !score.key || typeof score.key.root !== "string" || !["major", "minor"].includes(score.key.mode) ||
      !["treble", "bass"].includes(score.clef) ||
      !Number.isInteger(score.key.accidentals) || Math.abs(score.key.accidentals) > 7 ||
      "sourceMidi" in score || !Array.isArray(score.measures) || score.measures.length > MAX_MEASURES ||
      (score.downbeatOffset != null && (!Number.isFinite(score.downbeatOffset) ||
        score.downbeatOffset < -1 || score.downbeatOffset > 86400 * 7)) ||
      (score.chordAnnotations != null && (!Array.isArray(score.chordAnnotations) ||
        score.chordAnnotations.length > MAX_NOTES || !score.chordAnnotations.every(validAnnotation)))) invalid();

  const variable = score.measures.some(m => m?.bpm != null);
  const origin = score.downbeatOffset ?? 0;
  let count = 0;
  let legacyTies = false;
  const fixedBar = measureSeconds(score.bpm, score.beatsPerMeasure, score.beatUnit);
  let nextBar = origin;
  for (const [index, m] of score.measures.entries()) {
    if (variable && (!m || m.bpm == null || !Number.isFinite(m.bpm) || m.bpm < 40 || m.bpm > 220 ||
        m.startTime == null || m.endTime == null)) invalid();
    const start = variable ? nextBar : origin + index * fixedBar;
    const end = start + measureSeconds(m?.bpm ?? score.bpm, score.beatsPerMeasure, score.beatUnit);
    nextBar = end;
    if (!m || m.number !== index + 1 || !Array.isArray(m.notes) ||
        (count += m.notes.length) > MAX_NOTES ||
        (m.startTime != null && (!Number.isFinite(m.startTime) || Math.abs(m.startTime - start) > 1e-6)) ||
        (m.endTime != null && (!Number.isFinite(m.endTime) || Math.abs(m.endTime - end) > 1e-6)) ||
        (m.beatUnit != null && m.beatUnit !== score.beatUnit)) invalid();
    m.totalBeats = score.beatsPerMeasure;
    for (const n of m.notes) {
      if (!n || !Number.isInteger(n.midi) || n.midi < -1 || n.midi > 127 ||
          !Number.isFinite(n.startTime) || n.startTime < start - 1e-6 || n.startTime > end + 1e-6 ||
          !validTime(n.duration) || n.duration <= 0 || !VALID_DURATIONS.has(n.durationType) ||
          (n.channel != null && (!Number.isInteger(n.channel) || n.channel < 0 || n.channel > 15)) ||
          (n.amplitude != null && !Number.isFinite(n.amplitude)) ||
          (n.name != null && typeof n.name !== "string") ||
          (n.continuation != null && typeof n.continuation !== "boolean") ||
          (n.tieToNext != null && typeof n.tieToNext !== "boolean")) invalid();
      if (m.startTime == null && n.midi >= 0 && n.startTime + n.duration > end + 1e-8) legacyTies = true;
    }
  }
  if (legacyTies) {
    // In older scores, a rest may disappear when a tie is inserted. Preserve
    // saved chord labels by locating their original onsets in the new groups.
    const original = score.measures;
    const notes = score.measures.flatMap(m => m.notes.filter(n => n.midi >= 0 && !n.continuation));
    score.measures = splitIntoMeasures(notes.sort((a, b) => a.startTime - b.startTime),
      score.bpm, score.beatsPerMeasure, origin, score.beatUnit);
    fillRests(score.measures, score.bpm, score.beatsPerMeasure, origin, score.beatUnit);
    if (score.chordAnnotations?.length) {
      const oldBeats = original.map(m => groupBeats(m.notes));
      const newBeats = score.measures.map(m => groupBeats(m.notes));
      for (const chord of score.chordAnnotations) {
        const barIndex = chord.measureNumber - 1;
        const time = oldBeats[barIndex]?.[chord.beatIndex]?.notes[0].startTime;
        if (time == null) continue;
        const index = newBeats[barIndex]?.findIndex(b => Math.abs(b.notes[0].startTime - time) <= CHORD_TOLERANCE);
        if (index >= 0) chord.beatIndex = index;
      }
    }
    return score;
  }
  fillRests(score.measures, score.bpm, score.beatsPerMeasure, origin, score.beatUnit);
  return score;
}

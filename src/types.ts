/** Demucs stem names (htdemucs_6s order) */
export type StemName = "drums" | "bass" | "other" | "vocals" | "guitar" | "piano";

/** Pitch detector type */
export type DetectorType = "basic_pitch" | "piano_transcription";

/** A detected note after segmentation */
export interface DetectedNote {
  /** MIDI note number (0-127, -1 = rest) */
  midi: number;
  /** MIDI channel for imported notes (0–15). */
  channel?: number;
  /** Continuations are displayed in later bars, without a new attack. */
  continuation?: boolean;
  tieToNext?: boolean;
  /** Note name (e.g. "C4", "F#5") */
  name: string;
  /** Start time in seconds */
  startTime: number;
  /** Duration in seconds */
  duration: number;
  /** Quantized duration type */
  durationType: DurationType;
  /** Whether the note is dotted */
  dotted: boolean;
  /** Average frequency in Hz */
  frequency: number;
  /** Average amplitude */
  amplitude: number;
}

/** Musical duration types */
export type DurationType =
  | "whole"
  | "half"
  | "quarter"
  | "eighth"
  | "sixteenth"
  | "thirty_second";

/** Duration type to beat ratio (in quarter-note beats) */
export const DURATION_BEATS: Record<DurationType, number> = {
  whole: 4,
  half: 2,
  quarter: 1,
  eighth: 0.5,
  sixteenth: 0.25,
  thirty_second: 0.125,
};

/** A measure containing notes */
export interface Measure {
  /** Local quarter-note tempo for adaptive transcription. */
  bpm?: number;
  /** Optional explicit timeline for tempo and meter changes. */
  startTime?: number;
  endTime?: number;
  beatUnit?: number;
  /** Measure number (1-based) */
  number: number;
  /** Notes in this measure */
  notes: DetectedNote[];
  /** Total beats in this measure */
  totalBeats: number;
}

/** Clef type */
export type ClefType = "treble" | "bass";

/** Key signature */
export interface KeySignature {
  /** Root note name (e.g. "C", "G", "F") */
  root: string;
  /** Major or minor */
  mode: "major" | "minor";
  /** Number of sharps (positive) or flats (negative) */
  accidentals: number;
}

/** Chord symbol at a rendered beat group */
export interface ChordAnnotation {
  measureNumber: number;
  beatIndex: number;
  chordName: string;
}

/** Complete score data */
export interface ScoreData {
  /** Keep the original MIDI events for lossless re-export. */
  readonly sourceMidi?: Uint8Array;
  /** Detected BPM */
  bpm: number;
  /** Beats per measure (time signature numerator) */
  beatsPerMeasure: number;
  /** Beat unit (time signature denominator) */
  beatUnit: number;
  /** Key signature */
  key: KeySignature;
  /** Which clef to use */
  clef: ClefType;
  /** Measures with notes */
  measures: Measure[];
  /** Total duration in seconds */
  totalDuration: number;
  /** Chord annotations (optional) */
  chordAnnotations?: ChordAnnotation[];
  /** Downbeat offset in seconds (time of the first beat) */
  downbeatOffset?: number;
  /** Pitch range filter used during analysis */
  pitchRange?: PitchRange;
}

/** Pitch range filter presets */
export type PitchRange = "all" | "cut_bass" | "melody";

/** MIDI note ranges for each preset */
export const PITCH_RANGES: Record<PitchRange, { min: number; max: number }> = {
  all: { min: 0, max: 127 },
  cut_bass: { min: 48, max: 127 },   // C3+ — removes bass & kick drum
  melody: { min: 60, max: 96 },       // C4–C7 — vocal / lead range
};

/** Analysis settings */
export interface AnalysisSettings {
  pianoOnset: number;
  pianoFrame: number;
  /** 0–11 major, 12–23 minor, -1 automatic. */
  keyOverride: number;
  subdivisions: 0 | 4 | 8;
  adaptiveTempo: boolean;
  /** Onset detection threshold (0-1) */
  onsetThreshold: number;
  /** Frame activation threshold (0-1) */
  frameThreshold: number;
  /** Minimum note duration in seconds */
  minNoteDuration: number;
  /** Beats per measure */
  beatsPerMeasure: number;
  /** Beat unit (4 = quarter note) */
  beatUnit: number;
  /** Manual BPM override (0 = auto-detect) */
  bpmOverride: number;
  /** Pitch range filter */
  pitchRange: PitchRange;
  /** Minimum amplitude threshold (0 = off) */
  minAmplitude: number;
  /** Pitch detector type */
  detectorType: DetectorType;
}

/** Default analysis settings */
export const DEFAULT_SETTINGS: AnalysisSettings = {
  pianoOnset: 0.3,
  pianoFrame: 0.1,
  keyOverride: -1,
  subdivisions: 8,
  adaptiveTempo: false,
  onsetThreshold: 0.5,
  frameThreshold: 0.3,
  minNoteDuration: 0.03,
  beatsPerMeasure: 4,
  beatUnit: 4,
  bpmOverride: 0,
  pitchRange: "all",
  minAmplitude: 0,
  detectorType: "basic_pitch",
};

/** Analysis pipeline progress */
export interface AnalysisProgress {
  stage: "decoding" | "loading_demucs" | "separating" | "loading_model" | "loading_ort" | "pitch" | "quantizing" | "done";
  percent: number;
}

/**
 * Build a ScoreData from DetectedNote[] produced by basic-pitch.
 * Handles BPM detection, quantization, key detection, and measure splitting.
 */

import {
  DetectedNote,
  AnalysisSettings,
  ScoreData,
  Measure,
  DurationType,
  DURATION_BEATS,
  PITCH_RANGES,
} from "../types";
import {
  detectBPM,
  MAX_NOTES,
  midiToNoteName,
  detectKey,
  chooseClef,
  splitIntoMeasures,
  measureSeconds,
  detectDownbeatOffset,
  keySignature,
  MAX_MEASURES,
} from "./musicTheory";

/** Create a rest DetectedNote. */
function makeRest(startTime: number, durationSec: number, durationType: DurationType, dotted: boolean): DetectedNote {
  return {
    midi: -1,
    name: "rest",
    startTime,
    duration: durationSec,
    durationType,
    dotted,
    frequency: 0,
    amplitude: 0,
  };
}

/** Rest duration types, largest first. */
const REST_TYPES: DurationType[] = ["whole", "half", "quarter", "eighth", "sixteenth", "thirty_second"];

/**
 * Fill gaps between notes (and at measure start/end) with rest notes.
 * Mutates measure.notes in place.
 */
export function fillRests(measures: Measure[], bpm: number, beatsPerMeasure: number, downbeatOffset: number, beatUnit: number): void {
  const measureDur = measureSeconds(bpm, beatsPerMeasure, beatUnit);

  let count = 0;
  for (const measure of measures) {
    const beatDur = 60 / (measure.bpm ?? bpm);
    const measureStart = measure.startTime ?? downbeatOffset + (measure.number - 1) * measureDur;
    const measureEnd = measure.endTime ?? measureStart + measureDur;
    if (measure.notes.some(n => n.midi < 0)) continue;
    const filled: DetectedNote[] = [];
    let cursor = measureStart;

    // Sort notes by startTime
    const sorted = [...measure.notes].sort((a, b) => a.startTime - b.startTime);

    for (const note of sorted) {
      if (note.startTime > cursor + beatDur * 0.06) {
        emitRests(filled, cursor, Math.min(note.startTime, measureEnd), beatDur);
      }
      filled.push(note);
      cursor = Math.max(cursor, note.startTime + note.duration);
    }

    // Fill gap at end of measure
    if (measureEnd > cursor + beatDur * 0.06) {
      emitRests(filled, cursor, measureEnd, beatDur);
    }

    count += filled.length;
    if (count > MAX_NOTES) throw new Error("Too many rests");
    measure.notes = filled;
  }
}

/** Emit rest notes to fill the gap from `from` to `to` (in seconds). */
function emitRests(out: DetectedNote[], from: number, to: number, beatDur: number): void {
  let cursor = from;
  const tolerance = beatDur * 0.06;
  for (const rt of REST_TYPES) {
    const beats = DURATION_BEATS[rt];
    const dur = beats * beatDur;
    const count = Math.floor((to + tolerance - cursor) / dur);
    if (!Number.isFinite(count) || count > 256) throw new Error("Invalid rest length");
    for (let i = 0; i < count; i++) {
      out.push(makeRest(cursor, dur, rt, false));
      cursor += dur;
    }
  }
}

/** Estimate local tempo only when several neighboring intervals agree.
 * Silence and isolated ornaments keep the last stable pulse. */
function barTempos(times: number[], bpm: number, start: number, quarters: number): number[] {
  const tempos: number[] = [];
  let cursor = 0, current = bpm;
  while (start <= times[times.length - 1] + 60 * quarters / current) {
    if (tempos.length >= MAX_MEASURES) throw new Error("Too many measures");
    while (cursor < times.length && times[cursor] < start - 0.04) cursor++;
    const candidates: number[] = [];
    for (let j = cursor; j + 1 < times.length && times[j] < start + 60 * quarters / current; j++) {
      const delta = times[j + 1] - times[j];
      const beats = Math.round(delta * current / 30) / 2;
      if (beats < 0.5 || beats > 2) continue;
      const local = 60 * beats / delta;
      if (local >= 40 && local <= 220 && Math.abs(local / current - 1) < 0.22 &&
          Math.abs(local / bpm - 1) < 0.4) candidates.push(local);
    }
    if (candidates.length >= 3) {
      candidates.sort((a, b) => a - b);
      const median = candidates[Math.floor(candidates.length / 2)];
      const close = candidates.filter(value => Math.abs(value - median) < median * 0.06);
      if (close.length >= Math.max(3, candidates.length * 0.65)) {
        current = Math.round(close.reduce((sum, v) => sum + v, 0) / close.length);
      }
    }
    tempos.push(current);
    start += 60 * quarters / current;
  }
  return tempos;
}

/**
 * Convert DetectedNote[] from basic-pitch into a complete ScoreData.
 */
export function buildScoreFromNotes(
  notes: DetectedNote[],
  settings: AnalysisSettings,
): ScoreData {
  // Filter by pitch range, minimum duration, and sort by startTime
  const range = PITCH_RANGES[settings.pitchRange] ?? PITCH_RANGES.all;
  let filtered = notes
    .filter((n) => n.midi >= range.min && n.midi <= range.max)
    .filter((n) => n.duration >= settings.minNoteDuration)
    .filter((n) => settings.minAmplitude <= 0 || n.amplitude >= settings.minAmplitude)
    .sort((a, b) => a.startTime - b.startTime);

  if (filtered.length === 0) {
    return {
      bpm: 120,
      beatsPerMeasure: settings.beatsPerMeasure,
      beatUnit: settings.beatUnit,
      key: { root: "C", mode: "major", accidentals: 0 },
      clef: "treble",
      measures: [],
      totalDuration: 0,
      pitchRange: settings.pitchRange,
    };
  }

  // Deduplicate onsets: group notes within 30ms and use one onset per group.
  // Without this, polyphonic chord notes flood the histogram with tiny intervals.
  const ONSET_TOLERANCE = 0.03;
  const deduped: number[] = [];
  const strengths: number[] = [];
  let lastOnset = -Infinity;
  for (const n of filtered) {
    if (n.startTime - lastOnset > ONSET_TOLERANCE) {
      deduped.push(n.startTime);
      strengths.push(0.2);
      lastOnset = n.startTime;
    }
    const index = strengths.length - 1;
    strengths[index] = Math.min(2, strengths[index] + n.amplitude);
  }

  const bpm = settings.bpmOverride > 0 ? settings.bpmOverride : detectBPM(deduped, 40, 220, strengths);
  const grid = settings.subdivisions ?? 8;
  const downbeatOffset = grid ? detectDownbeatOffset(deduped, bpm, grid) : deduped[0];
  const quarters = settings.beatsPerMeasure * 4 / settings.beatUnit;
  const tempos = settings.adaptiveTempo && !settings.bpmOverride
    ? barTempos(deduped, bpm, downbeatOffset, quarters) : undefined;

  // Preserve the model output for repeated edits. A held note spanning bars
  // contributes to key detection once, weighted by duration and dynamics.
  const midiNotes = filtered.map(n => n.midi);
  const last = filtered[filtered.length - 1].startTime;
  const choice = settings.keyOverride ?? -1;
  const key = Number.isInteger(choice) && choice >= 0 && choice < 24
    ? keySignature(choice % 12, choice < 12 ? "major" : "minor")
    : detectKey(midiNotes, filtered.map(n => Math.min(n.duration, 8) *
        (0.8 + 0.2 * n.amplitude) * (last - n.startTime < 2 ? 1.25 : 1)));

  let barIndex = 0, origin = downbeatOffset;
  const lastStrike = new Map<number, DetectedNote>();
  const aligned: DetectedNote[] = [];
  for (const note of filtered) {
    while (tempos && barIndex + 1 < tempos.length && note.startTime >= origin + 60 * quarters / tempos[barIndex]) {
      origin += 60 * quarters / tempos[barIndex++];
    }
    const step = 60 / (tempos?.[barIndex] ?? bpm) / (grid || 1);
    const startTime = grid ? origin + Math.max(0, Math.round((note.startTime - origin) / step)) * step : note.startTime;
    // Snapping two strikes closer together must not let the earlier MIDI
    // note-off silence its successor. Combine strikes on exactly the same tick.
    const prior = lastStrike.get(note.midi);
    if (prior && startTime - prior.startTime < 1e-8) {
      prior.duration = Math.max(prior.duration, note.duration);
      prior.amplitude = Math.max(prior.amplitude, note.amplitude);
      continue;
    }
    if (prior) prior.duration = Math.min(prior.duration, startTime - prior.startTime);
    const strike = { ...note, startTime, name: midiToNoteName(note.midi, key.accidentals < 0) };
    aligned.push(strike);
    lastStrike.set(note.midi, strike);
  }
  filtered = aligned;

  // Choose clef
  const clef = chooseClef(midiNotes);

  // Split into measures and fill gaps with rests
  const measures = splitIntoMeasures(filtered, bpm, settings.beatsPerMeasure, downbeatOffset, settings.beatUnit, [], tempos);
  fillRests(measures, bpm, settings.beatsPerMeasure, downbeatOffset, settings.beatUnit);

  // Total duration
  const totalDuration = filtered.reduce((end, note) => Math.max(end, note.startTime + note.duration), 0);

  return {
    bpm,
    beatsPerMeasure: settings.beatsPerMeasure,
    beatUnit: settings.beatUnit,
    key,
    clef,
    measures,
    totalDuration,
    downbeatOffset,
    pitchRange: settings.pitchRange,
  };
}

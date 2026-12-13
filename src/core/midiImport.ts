/**
 * Import Standard MIDI File (SMF Format 0/1) to ScoreData.
 * Pure TypeScript, no external dependencies.
 */

import {
  ScoreData,
  DetectedNote,
} from "../types";
import { fillRests } from "./noteSegmenter";
import {
  midiTiming,
  midiToNoteName,
  midiToFrequency,
  detectKey,
  chooseClef,
  MAX_NOTES,
  splitIntoMeasures,
} from "./musicTheory";

/** Read a variable-length quantity. Returns [value, bytesConsumed]. */
function readVLQ(data: Uint8Array, offset: number): [number, number] {
  let value = 0;
  let bytesRead = 0;
  let b: number;
  do {
    if (bytesRead >= 4 || offset + bytesRead >= data.length) throw new Error("Invalid MIDI length");
    b = data[offset + bytesRead];
    value = (value << 7) | (b & 0x7f);
    bytesRead++;
  } while (b & 0x80);
  return [value, bytesRead];
}

/** Read a 16-bit big-endian value. */
function read16(data: Uint8Array, offset: number): number {
  return (data[offset] << 8) | data[offset + 1];
}

/** Read a 32-bit big-endian value. */
function read32(data: Uint8Array, offset: number): number {
  return (
    ((data[offset] << 24) >>> 0) |
    (data[offset + 1] << 16) |
    (data[offset + 2] << 8) |
    data[offset + 3]
  ) >>> 0;
}

/** Read a 24-bit big-endian value. */
function read24(data: Uint8Array, offset: number): number {
  return (data[offset] << 16) | (data[offset + 1] << 8) | data[offset + 2];
}

interface RawNote {
  channel: number;
  midi: number;
  startTick: number;
  endTick: number;
  velocity: number;
}

interface TempoEvent {
  tick: number;
  usPerQuarter: number;
}

interface TimeSigEvent {
  tick: number;
  numerator: number;
  denominator: number;
}

interface KeySigEvent {
  tick: number;
  sf: number; // -7..7
  mi: number; // 0=major, 1=minor
}

interface ParsedTrack {
  notes: RawNote[];
  tempos: TempoEvent[];
  timeSigs: TimeSigEvent[];
  keySigs: KeySigEvent[];
}

/** Parse a single MIDI track chunk. */
function parseTrack(data: Uint8Array, start: number, length: number): ParsedTrack {
  const notes: RawNote[] = [];
  const tempos: TempoEvent[] = [];
  const timeSigs: TimeSigEvent[] = [];
  const keySigs: KeySigEvent[] = [];

  // Track active notes for pairing Note On/Off
  const activeNotes = new Map<number, { tick: number; velocity: number }>();

  let offset = start;
  const end = start + length;
  let absoluteTick = 0;
  let runningStatus = 0;

  while (offset < end) {
    // Read delta time
    const [delta, vlqLen] = readVLQ(data, offset);
    offset += vlqLen;
    absoluteTick += delta;

    // Read event
    let statusByte = data[offset];

    if (statusByte < 0x80) {
      // Running status: reuse previous status byte
      if (!runningStatus) throw new Error("Missing MIDI running status");
      statusByte = runningStatus;
    } else {
      offset++;
      if (statusByte < 0xf0) {
        runningStatus = statusByte;
      }
    }

    const eventType = statusByte & 0xf0;

    if (eventType >= 0x80 && eventType < 0xf0) {
      const width = eventType === 0xc0 || eventType === 0xd0 ? 1 : 2;
      if (offset + width > end || data[offset] > 127 || (width === 2 && data[offset + 1] > 127)) {
        throw new Error("Invalid MIDI event");
      }
    }
    if (statusByte === 0xff) {
      // Meta event
      const metaType = data[offset++];
      const [metaLen, metaVlqLen] = readVLQ(data, offset);
      offset += metaVlqLen;

      if (offset + metaLen > end) throw new Error("Truncated MIDI meta event");
      if (metaType === 0x51 && metaLen === 3) {
        // Set Tempo
        tempos.push({ tick: absoluteTick, usPerQuarter: read24(data, offset) });
      } else if (metaType === 0x58 && metaLen >= 2) {
        // Time Signature
        if (!data[offset] || data[offset + 1] > 7) throw new Error("Invalid MIDI time signature");
        timeSigs.push({
          tick: absoluteTick,
          numerator: data[offset],
          denominator: 1 << data[offset + 1],
        });
      } else if (metaType === 0x59 && metaLen === 2) {
        // Key Signature
        const sf = data[offset] > 127 ? data[offset] - 256 : data[offset]; // signed
        keySigs.push({ tick: absoluteTick, sf, mi: data[offset + 1] });
      }

      offset += metaLen;
    } else if (statusByte === 0xf0 || statusByte === 0xf7) {
      // SysEx event
      const [sysexLen, sysexVlqLen] = readVLQ(data, offset);
      offset += sysexVlqLen + sysexLen;
    } else if (eventType === 0x90) {
      // Note On
      const note = data[offset++];
      const key = ((statusByte & 15) << 7) | note;
      const velocity = data[offset++];
      if (velocity === 0) {
        // Note On with velocity 0 = Note Off
        const active = activeNotes.get(key);
        if (active) {
          notes.push({
            midi: note,
            channel: statusByte & 15,
            startTick: active.tick,
            endTick: absoluteTick,
            velocity: active.velocity,
          });
          activeNotes.delete(key);
        }
      } else {
        // Close any existing note on same pitch (re-trigger)
        const existing = activeNotes.get(key);
        if (existing) {
          notes.push({
            midi: note,
            channel: statusByte & 15,
            startTick: existing.tick,
            endTick: absoluteTick,
            velocity: existing.velocity,
          });
        }
        activeNotes.set(key, { tick: absoluteTick, velocity });
      }
    } else if (eventType === 0x80) {
      // Note Off
      const note = data[offset++];
      const key = ((statusByte & 15) << 7) | note;
      offset++; // velocity (ignored)
      const active = activeNotes.get(key);
      if (active) {
        notes.push({
          midi: note,
          channel: statusByte & 15,
          startTick: active.tick,
          endTick: absoluteTick,
          velocity: active.velocity,
        });
        activeNotes.delete(key);
      }
    } else if (
      eventType === 0xa0 || // Aftertouch
      eventType === 0xb0 || // Control Change
      eventType === 0xe0    // Pitch Bend
    ) {
      offset += 2;
    } else if (
      eventType === 0xc0 || // Program Change
      eventType === 0xd0    // Channel Pressure
    ) {
      offset += 1;
    } else {
      throw new Error("Invalid MIDI status");
    }
    if (offset > end || notes.length > MAX_NOTES) throw new Error("Invalid MIDI track");
  }

  return { notes, tempos, timeSigs, keySigs };
}

/** Prefix sums make conversion logarithmic even with dense tempo automation. */
function tempoClock(tempos: TempoEvent[], ppq: number) {
  const points = [{ beat: 0, seconds: 0, rate: 0.5 }];
  for (const tempo of tempos) {
    if (tempo.usPerQuarter <= 0) throw new Error("Invalid MIDI tempo");
    const last = points[points.length - 1];
    const beat = tempo.tick / ppq;
    points.push({ beat, seconds: last.seconds + (beat - last.beat) * last.rate,
      rate: tempo.usPerQuarter / 1_000_000 });
  }
  return (beat: number) => {
    let lo = 0, hi = points.length;
    while (lo + 1 < hi) {
      const mid = Math.floor((lo + hi) / 2);
      if (points[mid].beat <= beat) lo = mid;
      else hi = mid;
    }
    const point = points[lo];
    return point.seconds + (beat - point.beat) * point.rate;
  };
}

/**
 * Parse a Standard MIDI File (Format 0 or 1) into ScoreData.
 */
export function parseMidi(data: Uint8Array): ScoreData {
  // Validate header
  if (
    data[0] !== 0x4d || data[1] !== 0x54 ||
    data[2] !== 0x68 || data[3] !== 0x64
  ) {
    throw new Error("Not a valid MIDI file (missing MThd header)");
  }

  const headerLen = read32(data, 4);
  const format = read16(data, 8);
  const numTracks = read16(data, 10);
  const ticksPerQuarter = read16(data, 12);

  if (headerLen < 6 || !numTracks) throw new Error("Invalid MIDI header");
  if (!ticksPerQuarter || ticksPerQuarter & 0x8000) throw new Error("Unsupported MIDI time division");
  if (format > 1) {
    throw new Error(`Unsupported MIDI format ${format} (only 0 and 1 supported)`);
  }

  // Parse all tracks
  let offset = 8 + headerLen;
  const allNotes: RawNote[] = [];
  const allTempos: TempoEvent[] = [];
  const allTimeSigs: TimeSigEvent[] = [];
  const allKeySigs: KeySigEvent[] = [];

  for (let t = 0; t < numTracks; t++) {
    if (
      data[offset] !== 0x4d || data[offset + 1] !== 0x54 ||
      data[offset + 2] !== 0x72 || data[offset + 3] !== 0x6b
    ) {
      throw new Error(`Invalid track chunk at offset ${offset}`);
    }
    const trackLen = read32(data, offset + 4);
    if (trackLen > data.length - offset - 8) throw new Error("Truncated MIDI track");
    const track = parseTrack(data, offset + 8, trackLen);

    for (const note of track.notes) if (note.endTick > note.startTick) allNotes.push(note);
    if (allNotes.length > MAX_NOTES) throw new Error("Too many MIDI notes");
    for (const tempo of track.tempos) allTempos.push(tempo);
    for (const meter of track.timeSigs) allTimeSigs.push(meter);
    for (const key of track.keySigs) allKeySigs.push(key);
    offset += 8 + trackLen;
  }

  allTempos.sort((a, b) => a.tick - b.tick);
  allTimeSigs.sort((a, b) => a.tick - b.tick);
  const seconds = tempoClock(allTempos, ticksPerQuarter);
  let bpm = 120, beatsPerMeasure = 4, beatUnit = 4;
  for (const tempo of allTempos) {
    if (tempo.tick === 0) bpm = Math.round(60_000_000 / tempo.usPerQuarter);
  }
  for (const meter of allTimeSigs) {
    if (meter.tick === 0) {
      beatsPerMeasure = meter.numerator;
      beatUnit = meter.denominator;
    }
  }

  // Determine key signature
  let key: ScoreData["key"];
  if (allKeySigs.length > 0) {
    const ks = allKeySigs[0];
    const sfToRoot: Record<number, string> = {
      "-7": "Cb", "-6": "Gb", "-5": "Db", "-4": "Ab", "-3": "Eb",
      "-2": "Bb", "-1": "F", "0": "C", "1": "G", "2": "D",
      "3": "A", "4": "E", "5": "B", "6": "F#", "7": "C#",
    };
    const sfToMinorRoot: Record<number, string> = {
      "-7": "Ab", "-6": "Eb", "-5": "Bb", "-4": "F", "-3": "C",
      "-2": "G", "-1": "D", "0": "A", "1": "E", "2": "B",
      "3": "F#", "4": "C#", "5": "G#", "6": "D#", "7": "A#",
    };
    const root = ks.mi === 1 ? sfToMinorRoot[ks.sf] : sfToRoot[ks.sf];
    key = {
      root: root ?? "C",
      mode: ks.mi === 1 ? "minor" : "major",
      accidentals: ks.sf,
    };
  } else {
    key = detectKey(allNotes.map((n) => n.midi));
  }

  // Lay out in quarter-note units before converting to real time. A tempo
  // change may even occur inside a sustained sound or a rest.
  const notes: DetectedNote[] = allNotes
    .sort((a, b) => a.startTick - b.startTick || a.midi - b.midi)
    .map(raw => ({
      midi: raw.midi, channel: raw.channel, name: midiToNoteName(raw.midi, key.accidentals < 0),
      startTime: raw.startTick / ticksPerQuarter,
      duration: (raw.endTick - raw.startTick) / ticksPerQuarter,
      durationType: "quarter", dotted: false,
      frequency: midiToFrequency(raw.midi), amplitude: raw.velocity / 127,
    }));
  const measures = splitIntoMeasures(notes, 60, beatsPerMeasure, 0, beatUnit,
    allTimeSigs.map(m => ({ ...m, time: m.tick / ticksPerQuarter })));
  fillRests(measures, 60, beatsPerMeasure, 0, beatUnit);
  let totalDuration = 0;
  for (const measure of measures) {
    const barStart = measure.startTime!;
    measure.startTime = seconds(barStart);
    measure.endTime = seconds(measure.endTime!);
    for (const note of measure.notes) {
      midiTiming.set(note, { offset: note.startTime - barStart, duration: note.duration });
      const end = seconds(note.startTime + note.duration);
      note.startTime = seconds(note.startTime);
      note.duration = end - note.startTime;
      if (note.midi >= 0) totalDuration = Math.max(totalDuration, end);
    }
  }
  const score: ScoreData = {
    bpm, beatsPerMeasure, beatUnit, key, measures, totalDuration,
    clef: chooseClef(notes.map(n => n.midi)), downbeatOffset: 0,
  };
  Object.defineProperty(score, "sourceMidi", { value: data.slice() });
  return score;
}

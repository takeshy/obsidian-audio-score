import type { ChordAnnotation, ClefType, DetectedNote, DurationType, Measure, ScoreData } from "../types";
import { getAccidental, measureSeconds, midiTiming, midiToStaffPosition } from "../core/musicTheory";
import { groupBeats } from "../core/scoreParser";

export interface LayoutOptions {
  width: number;
  chordAnnotations?: ChordAnnotation[];
  simplify?: boolean;
}

export interface Head {
  midi: number;
  y: number;
  sign: string;
  signColumn: number;
  shift: number;
  incoming: boolean;
  outgoing: boolean;
  hollow: boolean;
}

export interface EventGroup {
  tick: number;
  x: number;
  heads: Head[];
  type: DurationType;
  dotted: boolean;
  flags: number;
  up: boolean;
  beam?: number;
}

interface Column {
  tick: number;
  x: number;
  label: string;
  labelWidth: number;
  left: number;
  right: number;
  events: EventGroup[];
}

export interface BarLayout {
  number: number;
  columns: Column[];
  staves: EventGroup[][];
  width: number;
  x: number;
}

export interface SystemLayout {
  measures: Measure[];
  bars: BarLayout[];
  clefs: ClefType[];
  meter: boolean;
  top: number;
  y: number;
  height: number;
  width: number;
  scaleX: number;
  labelY: number;
  lower: number;
}

// One tick is a written 32nd note. Never replace the source notes or their
// timing: playback, MIDI export and saved chord indices all use the originals.
const values: [number, DurationType, number][] = [
  [32, "whole", 0], [16, "half", 0], [8, "quarter", 0], [4, "eighth", 1],
  [2, "sixteenth", 2], [1, "thirty_second", 3],
];

function rhythm(ticks: number) {
  let best = values[0];
  let dotted = false;
  let distance = Infinity;
  for (const value of values) {
    for (const dot of [false, true]) {
      const delta = Math.abs(ticks - value[0] * (dot ? 1.5 : 1));
      if (delta < distance) {
        best = value;
        distance = delta;
        dotted = dot;
      }
    }
  }
  return { type: best[1], dotted, flags: best[2] };
}

export function scoreClefs(score: ScoreData): ClefType[] {
  let low = 128, high = -1;
  for (const bar of score.measures) {
    for (const note of bar.notes) {
      if (note.midi < 0) continue;
      low = Math.min(low, note.midi);
      high = Math.max(high, note.midi);
    }
  }
  return low < 55 && high >= 60 && high - low >= 12 ? ["treble", "bass"] : [score.clef];
}

function groupBeams(events: EventGroup[], pulse: number) {
  for (let i = 0; i < events.length;) {
    const first = events[i];
    if (!first.flags || !first.heads.length) { i++; continue; }
    const beat = Math.floor(first.tick / pulse);
    let j = i + 1;
    while (j < events.length && events[j].flags && events[j].heads.length &&
           Math.floor(events[j].tick / pulse) === beat) j++;
    if (j > i + 1) {
      const notes = events.slice(i, j).flatMap(e => e.heads);
      const up = notes.reduce((sum, head) => sum + head.y - 20, 0) > 0;
      for (let k = i; k < j; k++) {
        events[k].up = up;
        events[k].beam = beat;
      }
    }
    i = j;
  }
}

function barLayout(
  score: ScoreData, bar: Measure, clefs: ClefType[], labels: Map<string, string>,
  simplify: boolean, carried: Set<number>,
): BarLayout {
  const unit = bar.beatUnit ?? score.beatUnit;
  const length = Math.max(1, Math.round(bar.totalBeats * 32 / unit));
  const pulse = unit === 8 && bar.totalBeats >= 6 && bar.totalBeats % 3 === 0 ? 12 : Math.max(1, 32 / unit);
  const start = bar.startTime ?? (score.downbeatOffset ?? 0) +
    (bar.number - 1) * measureSeconds(score.bpm, score.beatsPerMeasure, score.beatUnit);
  const columns = new Map<number, Column>();
  function column(tick: number) {
    let col = columns.get(tick);
    if (!col) {
      col = { tick, x: 0, label: "", labelWidth: 0, left: 7, right: 8, events: [] };
      columns.set(tick, col);
    }
    return col;
  }

  const parts = clefs.map(() => new Map<number, Map<number, DetectedNote>>());
  const groups = groupBeats(bar.notes);
  const offsets = groups.map(group => {
    const first = group.notes[0];
    const offset = midiTiming.get(first)?.offset ?? (first.startTime - start) * (bar.bpm ?? score.bpm) / 60;
    return Math.max(0, Math.min(length - 1, offset * 8));
  });
  for (const [index, group] of groups.entries()) {
    // Round loose attacks to sixteenths, but keep exact subdivisions and
    // avoid collapsing neighboring attacks into a single chord.
    const offset = offsets[index];
    const coarse = Math.round(offset / 2) * 2;
    const tick = simplify && Math.abs(offset - Math.round(offset)) > 0.05 &&
      coarse < length && coarse > Math.round(offsets[index - 1] ?? -1) &&
      coarse < Math.round(offsets[index + 1] ?? length)
      ? coarse : Math.round(offset);
    const label = labels.get(bar.number + "/" + index);
    if (label) {
      const col = column(tick);
      col.label = col.label ? col.label + " · " + label : label;
      col.labelWidth = Math.min(140, 9 * col.label.length + 6);
    }
    for (const note of group.notes) {
      if (note.midi < 0 || (note.continuation && simplify && !carried.has(note.midi))) continue;
      const part = parts[clefs.length === 2 && note.midi < 60 ? 1 : 0];
      let notes = part.get(tick);
      if (!notes) { notes = new Map(); part.set(tick, notes); }
      if (!note.continuation || !notes.has(note.midi)) notes.set(note.midi, note);
    }
  }
  carried.clear();

  const staves = parts.map((part, staff) => {
    const events: EventGroup[] = [];
    const accidentals = new Map<number, number>();
    const times = [...part.keys()].sort((a, b) => a - b);
    function rest(from: number, until: number) {
      if (from === 0 && until === length) {
        events.push({ tick: 0, x: 0, heads: [], type: "whole", flags: 0, up: false, dotted: false });
        return;
      }
      while (from < until) {
        const [ticks, type] = values.find(([n]) => n <= until - from)!;
        const dotted = ticks >= 2 && ticks * 1.5 <= until - from;
        events.push({ tick: from, x: 0, heads: [], type, flags: 0, up: false, dotted });
        from += ticks * (dotted ? 1.5 : 1);
      }
    }
    rest(0, times[0] ?? length);
    for (const [i, tick] of times.entries()) {
      const next = times[i + 1] ?? length;
      const notes = [...part.get(tick)!.values()].sort((a, b) => a.midi - b.midi);
      let longest = 1;
      const heads: Head[] = [];
      const signs: number[] = [];
      for (const note of notes) {
        const duration = midiTiming.get(note)?.duration ?? note.duration * (bar.bpm ?? score.bpm) / 60;
        // In the simplified view the next attack on this staff releases
        // overlapping pedal tails. Only show a tie if it actually continues.
        const release = tick + Math.max(1, Math.round(duration * 8));
        const end = simplify && next - release <= 1 ? next : Math.min(length, release);
        const outgoing = !!note.tieToNext && (!simplify || (next === length && tick + duration * 8 >= length + 1));
        if (outgoing) carried.add(note.midi);
        longest = Math.max(longest, end - tick);
        const pos = midiToStaffPosition(note.midi, score.key.accidentals < 0);
        const y = ((clefs[staff] === "treble" ? 10 : -2) - pos) * 5;
        const previous = accidentals.get(pos);
        let sign = getAccidental(note.midi, score.key);
        if (previous === note.midi) sign = "";
        else if (previous != null) {
          sign = [1, 3, 6, 8, 10].includes(note.midi % 12) ? (score.key.accidentals < 0 ? "b" : "#") : "n";
        }
        accidentals.set(pos, note.midi);
        let signColumn = 0;
        if (sign) {
          while (signs[signColumn] != null && Math.abs(signs[signColumn] - y) < 20) signColumn++;
          signs[signColumn] = y;
        }
        const type = simplify ? rhythm(end - tick).type : note.durationType;
        heads.push({ midi: note.midi, y, sign, signColumn, shift: 0, incoming: !!note.continuation,
          outgoing, hollow: type === "half" || type === "whole" });
      }
      const up = heads[0].y + heads[heads.length - 1].y > 40;
      // Preserve the written value in the detailed view, including dots.
      const written = notes.reduce((a, b) => a.duration >= b.duration ? a : b);
      const value = simplify ? rhythm(longest) : {
        type: written.durationType, dotted: written.dotted,
        flags: values.find(v => v[1] === written.durationType)![2],
      };
      events.push({ tick, x: 0, heads, up, ...value });
      rest(tick + longest, next);
    }
    groupBeams(events, pulse);
    for (const event of events) {
      const col = column(event.tick);
      col.events.push(event);
      const heads = event.up ? event.heads : [...event.heads].reverse();
      for (const [index, head] of heads.entries()) {
        const prev = heads[index - 1];
        if (prev && Math.abs(head.y - prev.y) <= 5 && !prev.shift) head.shift = event.up ? 10 : -10;
      }
      const leftShift = Math.min(0, ...heads.map(h => h.shift));
      for (const head of heads) {
        col.left = Math.max(col.left, 7 - leftShift + (head.sign ? (head.signColumn + 1) * 11 : 0));
        col.right = Math.max(col.right, 8 + head.shift + (event.dotted ? 6 : 0));
      }
      if (event.dotted && !heads.length) col.right = Math.max(col.right, 12);
      if (event.flags && event.beam == null) col.right = Math.max(col.right, 16);
    }
    return events;
  });

  const ordered = [...columns.values()].sort((a, b) => a.tick - b.tick);
  const result = { number: bar.number, staves, columns: ordered, width: 0, x: 0 };
  spaceColumns(result, length, 1);
  result.width = Math.max(152, result.width);
  return result;
}

// Chord names occupy a separate lane and can span multiple note columns.
// At narrow widths remove optional rhythmic padding before reducing glyph width.
function spaceColumns(bar: BarLayout, length: number, padding: number) {
  let cursor = 4 + padding * 6;
  let labelEnd = 0;
  for (const [index, col] of bar.columns.entries()) {
    col.x = Math.max(cursor + col.left, col.label ? labelEnd + 5 : 0);
    if (col.label) labelEnd = col.x + col.labelWidth;
    const gap = (bar.columns[index + 1]?.tick ?? length) - col.tick;
    cursor = col.x + col.right + 2 + padding * (2 + Math.sqrt(gap) * 3);
  }
  // Leave room for the following measure number on the same baseline.
  bar.width = Math.max(cursor, labelEnd + 17) + 5;
}

export const STAFF_LEFT = 20;
export const KEY_STEP = 10;
export const METER_WIDTH = 26;

function meterChanged(score: ScoreData, index: number) {
  const prev = score.measures[index - 1], bar = score.measures[index];
  return !prev || prev.totalBeats !== bar.totalBeats || prev.beatUnit !== bar.beatUnit;
}

/** The screen, bar hit testing and PDF pagination share these exact bounds. */
export function getSystemLayouts(score: ScoreData, opts: LayoutOptions) {
  const clefs = scoreClefs(score);
  const labels = new Map<string, string>();
  for (const c of opts.chordAnnotations ?? score.chordAnnotations ?? []) labels.set(c.measureNumber + "/" + c.beatIndex, c.chordName);
  const carried = new Set<number>();
  const bars = score.measures.map(m => barLayout(score, m, clefs, labels, opts.simplify !== false, carried));
  const systems: SystemLayout[] = [];
  let top = 0;
  let canvasWidth = opts.width;
  for (let i = 0; i < bars.length;) {
    const meter = meterChanged(score, i);
    const prefix = STAFF_LEFT + 37 + Math.abs(score.key.accidentals) * KEY_STEP + (meter ? METER_WIDTH : 0);
    const available = opts.width - prefix - 12;
    const first = bars[i];
    if (first.width > available) {
      const preferred = first.width;
      const m = score.measures[i];
      const length = Math.round(m.totalBeats * 32 / (m.beatUnit ?? score.beatUnit));
      spaceColumns(first, length, 0);
      if (first.width < available) spaceColumns(first, length, (available - first.width) / (preferred - first.width));
    }
    let needed = first.width;
    let end = i + 1;
    while (end < bars.length && end - i < 4 && !meterChanged(score, end) && needed + bars[end].width <= available) {
      needed += bars[end++].width;
    }
    const row = bars.slice(i, end);
    const extra = Math.max(0, available - needed);
    let x = prefix;
    let above = 0, below = 40;
    for (const bar of row) {
      bar.x = x;
      const stretch = extra * bar.width / needed;
      for (const col of bar.columns) {
        col.x += x + stretch * col.x / bar.width;
        for (const event of col.events) event.x = col.x;
      }
      bar.width += stretch;
      for (const [index, events] of bar.staves.entries()) {
        if (events.length === 1 && !events[0].heads.length) events[0].x = x + bar.width / 2;
        for (const event of events) {
          for (const head of event.heads) {
            if (!index) above = Math.min(above, head.y - (event.up ? 30 : 6));
            if (index === clefs.length - 1) below = Math.max(below, head.y + (event.up ? 6 : 30));
          }
        }
      }
      x += bar.width;
    }
    const labelY = (i === 0 ? 42 : 16);
    const y = top + labelY + 21 - above;
    const lower = clefs.length === 2 ? 104 : 0;
    const height = y - top + lower + below + 24;
    const width = x + 12;
    const scaleX = Math.min(1, Math.max(0.8, opts.width / width));
    systems.push({ scaleX, measures: score.measures.slice(i, end), bars: row, clefs, meter,
      top, y, height, width, labelY, lower });
    canvasWidth = Math.max(canvasWidth, width * scaleX);
    top += height;
    i = end;
  }
  return { systems, canvasWidth, height: top, topMargin: systems[0]?.y ?? 0 };
}

/** Pages are complete systems. Count the lowest ledger lines in the page budget. */
export function pageSystems(systems: SystemLayout[], first: number, available: number) {
  const page: SystemLayout[] = [];
  const offset = systems[first].top;
  for (let i = first; i < systems.length; i++) {
    const row = systems[i];
    if (page.length && row.top + row.height - offset > available) break;
    page.push({ ...row, top: row.top - offset, y: row.y - offset });
  }
  return page;
}

export function measureAt(row: SystemLayout, x: number) {
  x /= row.scaleX;
  return row.bars.find(bar => x >= bar.x && x < bar.x + bar.width)?.number ?? null;
}

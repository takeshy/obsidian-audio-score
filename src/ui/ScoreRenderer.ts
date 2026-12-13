import { tempoLabel } from "../core/musicTheory";
import type { ScoreData, ClefType } from "../types";
import { measuresToText } from "../core/scoreParser";
import {
  getSystemLayouts, measureAt, STAFF_LEFT, METER_WIDTH, KEY_STEP,
  type EventGroup, type SystemLayout, type LayoutOptions,
} from "./scoreLayout";

export { getSystemLayouts, type SystemLayout } from "./scoreLayout";

const STAFF_LINE_SPACING = 10;
const STAFF_HEIGHT = 40;
const NOTE_HEAD_RX = 5.5;
const NOTE_HEAD_RY = 4;

export interface RenderOptions extends LayoutOptions {
  backgroundColor?: string;
  staffColor?: string;
  noteColor?: string;
  accentColor?: string;
  highlightMeasure?: number;
}

export function calculateSize(score: ScoreData, options: RenderOptions) {
  const { canvasWidth, height } = getSystemLayouts(score, options);
  return { width: canvasWidth, height };
}

export function hitTestMeasure(score: ScoreData, options: RenderOptions, x: number, y: number) {
  const row = getSystemLayouts(score, options).systems.find(s => y >= s.top && y < s.top + s.height);
  return row ? measureAt(row, x) : null;
}

export function renderScore(ctx: CanvasRenderingContext2D, score: ScoreData, options: RenderOptions) {
  const layout = getSystemLayouts(score, options);
  renderSystems(ctx, score, layout.systems, { ...options, width: layout.canvasWidth });
}

function line(ctx: CanvasRenderingContext2D, x: number, y: number, endX: number, endY: number, width = 1) {
  ctx.lineWidth = width;
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.lineTo(endX, endY);
  ctx.stroke();
}

export function renderSystems(
  ctx: CanvasRenderingContext2D, score: ScoreData, systems: SystemLayout[], opts: RenderOptions,
) {
  const ink = opts.noteColor ?? "#15171a";
  const staff = opts.staffColor ?? "#666";
  const accent = opts.accentColor ?? "#2563eb";
  ctx.fillStyle = opts.backgroundColor ?? "#fff";
  ctx.fillRect(0, 0, opts.width, ctx.canvas.height / ctx.getTransform().d);
  for (const row of systems) {
    ctx.save();
    // Extremely dense systems can scroll on screen. Fit them to paper on export.
    ctx.scale(Math.min(row.scaleX, opts.width / row.width), 1);
    const left = STAFF_LEFT;
    const right = row.width - 12;
    const bottom = row.y + row.lower + STAFF_HEIGHT;
    if (row.measures[0].number === 1) {
      ctx.fillStyle = ink;
      ctx.font = "600 13px sans-serif";
      ctx.textAlign = "left";
      ctx.fillText("♩ = " + tempoLabel(score), left, 18);
      ctx.textAlign = "right";
      ctx.fillText(score.key.root + " " + score.key.mode, right, 18);
    }
    for (const bar of row.bars) {
      const active = bar.number === opts.highlightMeasure;
      if (active) {
        ctx.save();
        ctx.fillStyle = accent;
        ctx.globalAlpha = 0.12;
        ctx.fillRect(bar.x, row.top + row.labelY - 13, bar.width, row.height - row.labelY + 5);
        ctx.restore();
      }
      ctx.textAlign = "right";
      ctx.textBaseline = "alphabetic";
      ctx.fillStyle = active ? accent : staff;
      ctx.font = "600 11px sans-serif";
      ctx.fillText(String(bar.number), bar.x + 3, row.top + row.labelY);
      ctx.textAlign = "left";
      ctx.fillStyle = active ? accent : ink;
      ctx.font = "bold 14px sans-serif";
      for (const col of bar.columns) {
        if (col.label) ctx.fillText(col.label, col.x - 5, row.top + row.labelY, col.labelWidth);
      }
    }
    for (const [index, clef] of row.clefs.entries()) {
      const y = row.y + index * row.lower;
      ctx.strokeStyle = staff;
      for (let i = 0; i < 5; i++) line(ctx, left, y + i * 10, right, y + i * 10, 0.9);
      ctx.fillStyle = ink;
      ctx.strokeStyle = ink;
      if (clef === "treble") drawTreble(ctx, left + 16, y);
      else drawBass(ctx, left + 12, y);
      const keyEnd = drawKeySignature(ctx, left + 32, y, score.key.accidentals, clef, ink);
      const first = row.measures[0];
      if (row.meter) drawTimeSignature(ctx, keyEnd, y, first.totalBeats, first.beatUnit ?? score.beatUnit, ink);
      const ties = new Map<number, number>();
      for (const [i, bar] of row.bars.entries()) {
        drawEvents(ctx, bar.staves[index], y, bar.x, bar.x + bar.width, ink, ties, i === row.bars.length - 1);
      }
    }
    ctx.strokeStyle = ink;
    ctx.fillStyle = ink;
    if (row.lower) {
      line(ctx, left, row.y, left, bottom);
      drawBrace(ctx, left - 4, row.y, bottom);
    }
    for (const bar of row.bars) {
      const x = bar.x + bar.width;
      const final = bar.number === score.measures.length;
      if (final) line(ctx, x - 5, row.y, x - 5, bottom);
      line(ctx, x, row.y, x, bottom, final ? 3.5 : 1.1);
    }
    ctx.restore();
  }
}

function drawBrace(ctx: CanvasRenderingContext2D, x: number, top: number, bottom: number) {
  const mid = (top + bottom) / 2;
  ctx.beginPath();
  ctx.moveTo(x, top);
  for (const end of [top, bottom]) {
    const d = (mid - end) / 4;
    ctx.moveTo(x, end);
    ctx.bezierCurveTo(x - 17, end + d, x + 5, mid - d, x - 10, mid);
    ctx.bezierCurveTo(x + 10, mid - d, x - 13, end + d, x, end);
  }
  ctx.fill();
}

// Draw clefs as paths so webviews without music fonts use the same glyphs.
function drawTreble(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.save();
  ctx.translate(x, y + 30);
  ctx.beginPath();
  ctx.moveTo(-3, 6);
  ctx.bezierCurveTo(-15, -3, 3, -16, 9, -4);
  ctx.bezierCurveTo(16, 12, -9, 20, -13, 2);
  ctx.bezierCurveTo(-17, -13, 12, -22, 2, -41);
  ctx.bezierCurveTo(-13, -29, 12, 11, 4, 21);
  ctx.bezierCurveTo(0, 27, -10, 23, -8, 17);
  ctx.lineWidth = 1.65;
  ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(-12, 6);
  ctx.bezierCurveTo(-19, -15, 12, -25, 2, -41);
  ctx.bezierCurveTo(19, -21, -13, -12, -12, 6);
  ctx.moveTo(-4, 5);
  ctx.bezierCurveTo(-9, -3, 5, -10, 9, -2);
  ctx.bezierCurveTo(3, -16, -14, -4, -4, 5);
  ctx.fill();
  ctx.beginPath();
  ctx.arc(-5, 18, 3.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawBass(ctx: CanvasRenderingContext2D, x: number, y: number) {
  ctx.beginPath();
  ctx.moveTo(x - 8, y + 11);
  ctx.bezierCurveTo(x - 9, y - 6, x + 28, y - 4, x - 9, y + 33);
  ctx.bezierCurveTo(x + 19, y + 9, x + 1, y - 10, x - 8, y + 11);
  ctx.fill();
  for (const [dx, dy, r] of [[-5, 11, 4], [14, 5, 1.8], [14, 15, 1.8]]) {
    ctx.beginPath();
    ctx.arc(x + dx, y + dy, r, 0, Math.PI * 2);
    ctx.fill();
  }
}

function drawEvents(ctx: CanvasRenderingContext2D, events: EventGroup[], y: number,
  left: number, right: number, ink: string, ties: Map<number, number>, lastBar: boolean) {
  ctx.fillStyle = ctx.strokeStyle = ink;
  for (const event of events) {
    if (!event.heads.length) {
      drawRest(ctx, event.x, y, event.type, ink);
      if (event.dotted) {
        ctx.beginPath();
        ctx.arc(event.x + 9, y + 15, 1.6, 0, 2 * Math.PI);
        ctx.fill();
      }
      continue;
    }
    const leftShift = Math.min(0, ...event.heads.map(h => h.shift));
    const rightShift = Math.max(0, ...event.heads.map(h => h.shift));
    for (const head of event.heads) {
      const x = event.x + head.shift;
      const cy = y + head.y;
      drawLedgerLines(ctx, x, cy, y, ink);
      if (head.sign) drawAccidental(ctx, event.x + leftShift - 17 - 11 * head.signColumn, cy, head.sign, ink);
      drawNoteHead(ctx, x, cy, !head.hollow, ink);
      if (event.dotted) {
        ctx.beginPath();
        ctx.arc(event.x + rightShift + 10, cy - (head.y % 10 === 0 ? 5 : 0), 1.65, 0, 2 * Math.PI);
        ctx.fill();
      }
      if (head.incoming || head.outgoing) {
        const sign = event.up ? 1 : -1;
        const ty = cy + sign * 5;
        const arc = (a: number, b: number) => {
          if (b <= a) return;
          const rise = sign * Math.min(12, (b - a) / 2);
          ctx.beginPath();
          ctx.moveTo(a, ty);
          ctx.quadraticCurveTo((a + b) / 2, ty + rise, b, ty);
          ctx.quadraticCurveTo((a + b) / 2, ty + rise + sign * 3, a, ty);
          ctx.fill();
        };
        // Draw one continuous curve across a bar line. Only split it
        // when the continuation is on the next system or PDF page.
        if (head.incoming) {
          arc(ties.get(head.midi) ?? left + 1, x - 4);
          ties.delete(head.midi);
        }
        if (head.outgoing) {
          if (lastBar) arc(x + 5, right - 1);
          else ties.set(head.midi, x + 5);
        }
      }
    }
  }

  // A beam connects the outside stems. Shorter secondary beams and hooks
  // distinguish mixed eighths, sixteenths and thirty-seconds.
  for (let i = 0; i < events.length;) {
    const first = events[i];
    if (!first.heads.length || first.type === "whole") { i++; continue; }
    let end = i + 1;
    while (first.beam != null && end < events.length && events[end].beam === first.beam) end++;
    const direction = first.up ? -1 : 1;
    const stemX = (event: EventGroup) => event.x - direction * 4.9;
    const tip = (event: EventGroup) => y + (first.up ? event.heads[event.heads.length - 1] : event.heads[0]).y + direction * 30;
    const last = events[end - 1];
    const slope = Math.max(-0.12, Math.min(0.12, (tip(last) - tip(first)) / (last.x - first.x || 1)));
    let intercept = tip(first);
    for (let j = i + 1; j < end; j++) {
      const limit = tip(events[j]) - slope * (events[j].x - first.x);
      intercept = first.up ? Math.min(intercept, limit) : Math.max(intercept, limit);
    }
    for (let j = i; j < end; j++) {
      const event = events[j];
      const x = stemX(event);
      const base = first.up ? event.heads[0] : event.heads[event.heads.length - 1];
      const sy = intercept + slope * (event.x - first.x);
      line(ctx, x, y + base.y, x, sy, 1.35);
      for (let level = 0; level < event.flags; level++) {
        const by = sy - direction * level * 6;
        if (first.beam == null) {
          ctx.beginPath();
          ctx.moveTo(x, by);
          ctx.bezierCurveTo(x + 3, by - direction * 7, x + 14, by - direction * 8, x + 6, by - direction * 19);
          ctx.quadraticCurveTo(x + 10, by - direction * 10, x, by - direction * 5);
          ctx.fill();
        } else {
          const next = j + 1 < end ? events[j + 1] : undefined;
          if (!next || next.flags <= level) {
            if (j > i && events[j - 1].flags > level) continue;
          }
          const span = next && next.flags > level ? next.x - event.x : j === i ? 8 : -8;
          line(ctx, x, by, x + span, by + slope * span, 4);
        }
      }
    }
    i = end;
  }
}

function drawKeySignature(
  ctx: CanvasRenderingContext2D,
  x: number,
  staffTop: number,
  accidentals: number,
  clef: ClefType,
  color: string
): number {
  if (accidentals === 0) return x;

  ctx.fillStyle = color;
  ctx.font = "bold 22px serif";
  ctx.textBaseline = "middle";

  // Sharp positions on treble clef (line/space from top, 0-indexed)
  const sharpPositions = clef === "treble"
    ? [0, 1.5, -0.5, 1, 2.5, 0.5, 2]  // F C G D A E B
    : [1, 2.5, 0.5, 2, 3.5, 1.5, 3];   // Bass clef positions

  // Flat positions on treble clef
  const flatPositions = clef === "treble"
    ? [2, 0.5, 2.5, 1, 3, 1.5, 3.5]    // B E A D G C F
    : [3, 1.5, 3.5, 2, 4, 2.5, 4.5];

  const count = Math.abs(accidentals);
  const isSharp = accidentals > 0;
  const positions = isSharp ? sharpPositions : flatPositions;
  const symbol = isSharp ? "\u266F" : "\u266D"; // ♯ or ♭

  for (let i = 0; i < count && i < positions.length; i++) {
    const y = staffTop + positions[i] * STAFF_LINE_SPACING;
    ctx.fillText(symbol, x, y);
    x += KEY_STEP;
  }

  return x + 5;
}

function drawTimeSignature(
  ctx: CanvasRenderingContext2D,
  x: number,
  staffTop: number,
  numerator: number,
  denominator: number,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.font = "bold 20px serif";
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";

  const centerX = x + METER_WIDTH / 2;
  ctx.fillText(String(numerator), centerX, staffTop + STAFF_HEIGHT * 0.25);
  ctx.fillText(String(denominator), centerX, staffTop + STAFF_HEIGHT * 0.75);
  ctx.textAlign = "left";
}

/** Draw a rest symbol at the staff center for the given duration type. */
function drawRest(
  ctx: CanvasRenderingContext2D,
  x: number,
  staffTop: number,
  durationType: string,
  color: string,
): void {
  const midY = staffTop + STAFF_HEIGHT / 2; // between lines 2 and 3
  ctx.save();
  ctx.fillStyle = color;
  ctx.strokeStyle = color;
  ctx.lineWidth = 1.5;
  ctx.lineCap = "round";

  switch (durationType) {
    case "whole": {
      // Filled rectangle hanging from line 2
      const y = staffTop + STAFF_LINE_SPACING; // line 2
      ctx.fillRect(x - 5, y, 10, STAFF_LINE_SPACING / 2);
      break;
    }
    case "half": {
      // Filled rectangle sitting on line 3
      const y = midY - STAFF_LINE_SPACING / 2;
      ctx.fillRect(x - 5, y, 10, STAFF_LINE_SPACING / 2);
      break;
    }
    case "quarter": {
      // Zigzag shape approximation
      const s = STAFF_LINE_SPACING * 0.45;
      ctx.beginPath();
      ctx.moveTo(x + s, midY - s * 2);
      ctx.lineTo(x - s * 0.5, midY - s * 0.5);
      ctx.lineTo(x + s * 0.5, midY + s * 0.5);
      ctx.lineTo(x - s, midY + s * 2);
      ctx.stroke();
      // Small diamonds at the bends
      ctx.beginPath();
      ctx.arc(x - s * 0.5, midY - s * 0.5, 2, 0, 2 * Math.PI);
      ctx.fill();
      ctx.beginPath();
      ctx.arc(x + s * 0.5, midY + s * 0.5, 2, 0, 2 * Math.PI);
      ctx.fill();
      break;
    }
    case "eighth":
    case "sixteenth":
    case "thirty_second": {
      const count = durationType === "eighth" ? 1 : durationType === "sixteenth" ? 2 : 3;
      const top = midY - (count === 3 ? 14 : 5);
      line(ctx, x + 5, top - 1, x + 1 - 2 * count, top + 6 + 8 * count, 1.5);
      for (let i = 0; i < count; i++) {
        const cx = x - 2 * i, cy = top + 8 * i;
        ctx.beginPath();
        ctx.arc(cx - 2, cy, 2.5, 0, 2 * Math.PI);
        ctx.fill();
        ctx.beginPath();
        ctx.moveTo(cx - 2, cy + 2);
        ctx.quadraticCurveTo(cx + 2, cy + 3, cx + 5, cy);
        ctx.stroke();
      }
      break;
    }
  }

  ctx.restore();
}

function drawNoteHead(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  filled: boolean,
  color: string
): void {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(-0.2); // slight tilt

  ctx.beginPath();
  ctx.ellipse(0, 0, NOTE_HEAD_RX, NOTE_HEAD_RY, 0, 0, 2 * Math.PI);

  if (filled) {
    ctx.fillStyle = color;
    ctx.fill();
  } else {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.5;
    ctx.stroke();
  }

  ctx.restore();
}

function drawAccidental(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  type: string,
  color: string
): void {
  ctx.fillStyle = color;
  ctx.font = "bold 20px serif";
  ctx.textBaseline = "middle";

  let symbol = "";
  if (type === "#") symbol = "\u266F"; // ♯
  else if (type === "b") symbol = "\u266D"; // ♭
  else if (type === "n") symbol = "\u266E"; // ♮

  ctx.fillText(symbol, x, y);
}

function drawLedgerLines(
  ctx: CanvasRenderingContext2D,
  x: number,
  noteY: number,
  staffTop: number,
  color: string
): void {
  ctx.strokeStyle = color;
  ctx.lineWidth = 1;
  const staffBottom = staffTop + STAFF_HEIGHT;
  const lineLen = NOTE_HEAD_RX * 2 + 4;

  // Ledger lines above staff
  if (noteY < staffTop) {
    for (let ly = staffTop - STAFF_LINE_SPACING; ly >= noteY - 1; ly -= STAFF_LINE_SPACING) {
      ctx.beginPath();
      ctx.moveTo(x - lineLen / 2, ly);
      ctx.lineTo(x + lineLen / 2, ly);
      ctx.stroke();
    }
  }

  // Ledger lines below staff
  if (noteY > staffBottom) {
    for (let ly = staffBottom + STAFF_LINE_SPACING; ly <= noteY + 1; ly += STAFF_LINE_SPACING) {
      ctx.beginPath();
      ctx.moveTo(x - lineLen / 2, ly);
      ctx.lineTo(x + lineLen / 2, ly);
      ctx.stroke();
    }
  }

}

/**
 * Generate a text summary of the score for export.
 */
export function scoreToText(score: ScoreData): string {
  const header = [
    `BPM: ${tempoLabel(score)}`,
    `Key: ${score.key.root} ${score.key.mode}`,
    `Time: ${score.beatsPerMeasure}/${score.beatUnit}`,
    `Clef: ${score.clef}`,
    `Measures: ${score.measures.length}`,
    `Duration: ${score.totalDuration.toFixed(1)}s`,
    "",
  ].join("\n");

  return header + "\n" + measuresToText(score.measures);
}

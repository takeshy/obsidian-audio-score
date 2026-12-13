import { expect, it, vi } from "vitest";
import { splitIntoMeasures } from "../core/musicTheory";
import { pageSystems } from "./scoreLayout";
import { parseScoreText } from "../core/scoreParser";
import { getSystemLayouts, hitTestMeasure, renderScore } from "./ScoreRenderer";

function recordingCanvas() {
  const fillText = vi.fn<CanvasRenderingContext2D["fillText"]>();
  const ctx = new Proxy({
    canvas: { height: 400 }, fillText, measureText: () => ({ width: 6 }), getTransform: () => ({ d: 1 }),
  }, {
    get(target, key): unknown { return Reflect.get(target, key) ?? (() => {}); },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, fillText };
}

it("places F sharp on the second bass line from the top and restores it after F natural", () => {
  const score = parseScoreText("Key: G major\nClef: bass\nM1: F#3(quarter) F3(quarter) F#3(half)")!;
  const { ctx, fillText } = recordingCanvas();
  const options = { width: 800 };
  renderScore(ctx, score, options);
  const signs = fillText.mock.calls.filter(([symbol]) => ["♯", "♮"].includes(symbol));
  expect(signs.map(([symbol]) => symbol)).toEqual(["♯", "♮", "♯"]);
  expect(signs.map(([, , y]) => y)).toEqual(Array(3).fill(getSystemLayouts(score, options).topMargin + 10));
});

it("resets accidentals at bar lines and uses the same narrow layout for clicks", () => {
  const score = parseScoreText("Key: C major\nM1: C#4(quarter) C4(quarter) C#4(half)\nM2: C4(whole)")!;
  const { ctx, fillText } = recordingCanvas();
  const options = { width: 320 };
  renderScore(ctx, score, options);
  const symbols = fillText.mock.calls.map(([s]) => s).filter(s => ["♯", "♮"].includes(s));
  expect(symbols).toEqual(["♯", "♮", "♯"]);
  const { systems } = getSystemLayouts(score, options);
  expect(systems).toHaveLength(2);
  expect(hitTestMeasure(score, options, 200, systems[1].y)).toBe(2);
});

it("aligns simultaneous attacks and chord names across both staves and accepts bass clicks", () => {
  const score = parseScoreText("M1: [C2,C4,D4](half) [E2,E4](half)\nM2: G4(whole)")!;
  const options = { width: 900, chordAnnotations: [{ measureNumber: 1, beatIndex: 1, chordName: "Em" }] };
  const [row] = getSystemLayouts(score, options).systems;
  expect(row.clefs).toEqual(["treble", "bass"]);
  const [upper, lower] = row.bars[0].staves;
  expect(upper[0].heads.map(h => h.shift)).toEqual([0, 10]);
  expect(lower[0].heads.map(h => h.midi)).toEqual([36]);
  expect(upper[1].x).toEqual(lower[1].x);
  expect(row.bars[0].columns[1]).toMatchObject({ x: upper[1].x, label: "Em" });
  expect(row.bars[1].staves[1][0]).toMatchObject({ heads: [], type: "whole" });
  expect(hitTestMeasure(score, options, lower[1].x, row.y + row.lower + 30)).toBe(1);
});

it("shortens overlapping tails only in the simplified notation and keeps unbroken holds", () => {
  const score = parseScoreText("BPM: 120\nM1: [C2,C4](half) E4(half)")!;
  const notes = score.measures[0].notes;
  notes[0].duration = notes[1].duration = 3;
  score.measures = splitIntoMeasures(notes, 120, 4);
  const original = JSON.stringify(score);
  const simple = getSystemLayouts(score, { width: 800 }).systems[0].bars;
  const full = getSystemLayouts(score, { width: 800, simplify: false }).systems[0].bars;
  expect(simple[0].staves[0][0]).toMatchObject({ type: "half", heads: [{ outgoing: false }] });
  expect(simple[1].staves[0][0].heads).toHaveLength(0);
  expect(simple[1].staves[1][0].heads[0].incoming).toBe(true);
  expect(full[0].staves[0][0]).toMatchObject({ type: "whole", heads: [{ outgoing: true }] });
  expect(full[1].staves[0][0].heads[0].incoming).toBe(true);
  expect(JSON.stringify(score)).toBe(original);
});

it("groups eighth notes in threes in 6/8 and separates beams at rests", () => {
  const score = parseScoreText("Time: 6/8\nM1: C4(eighth) D4(eighth) E4(eighth) F4(eighth) rest(eighth) G4(eighth)")!;
  const [row] = getSystemLayouts(score, { width: 600 }).systems;
  expect(row.clefs).toEqual(["treble"]);
  expect(row.bars[0].staves[0].map(e => e.beam)).toEqual([0, 0, 0, undefined, undefined, undefined]);
});

it("gives dense bars more room, keeps clicks aligned when compressed and paginates whole systems", () => {
  const run = Array(16).fill("E4(sixteenth)").join(" ");
  const score = parseScoreText("M1: C4(whole)\nM2: " + run + "\nM3: C6(whole)")!;
  const [wide] = getSystemLayouts(score, { width: 1100 }).systems;
  expect(wide.bars[1].width).toBeGreaterThan(wide.bars[0].width);
  const options = { width: 320 };
  const { systems, canvasWidth } = getSystemLayouts(score, options);
  expect(canvasWidth).toBe(320);
  expect(systems[1].scaleX).toBeLessThan(1);
  expect(hitTestMeasure(score, options, 315, systems[1].y)).toBeNull();
  expect(hitTestMeasure(score, options, 296, systems[1].y)).toBe(2);
  const page = pageSystems(systems, 1, systems[1].height + systems[2].height - 1);
  expect(page).toHaveLength(1);
  expect(page[0].top).toBe(0);
  expect(page[0].y).toBe(systems[1].y - systems[1].top);
  expect(systems[1].top).toBeGreaterThan(0);
});

it("rounds loose attacks in the simplified view while keeping exact thirty-seconds", () => {
  const score = parseScoreText("BPM: 120\nM1: C4(quarter) D4(quarter) E4(thirty_second) F4(thirty_second)")!;
  score.measures[0].notes[1].startTime = 0.54;
  const attacks = (simplify: boolean) => getSystemLayouts(score, { width: 700, simplify })
    .systems[0].bars[0].staves[0].filter(e => e.heads.length).map(e => e.tick);
  expect(attacks(true)).toEqual([0, 8, 16, 17]);
  expect(attacks(false)).toEqual([0, 9, 16, 17]);
});

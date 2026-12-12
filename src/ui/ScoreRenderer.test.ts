import { expect, it, vi } from "vitest";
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

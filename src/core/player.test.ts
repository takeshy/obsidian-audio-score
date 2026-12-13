import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadPianoSamples } from "../obsidian/pianoSamples";
import { parseScoreText } from "./scoreParser";
import { playScore } from "./player";

vi.mock("../obsidian/pianoSamples", () => ({ loadPianoSamples: vi.fn() }));

const bank = { files: new Map([[60, new ArrayBuffer(1)]]), saved: true };
const source = () => ({
  connect: vi.fn(), start: vi.fn(), stop: vi.fn(), playbackRate: { value: 1 }, frequency: { value: 0 },
});
const piano = vi.fn(source);
const synth = vi.fn(source);
const decode = vi.fn(async () => ({
  duration: 2, sampleRate: 44100, length: 88200, numberOfChannels: 1,
  getChannelData: () => new Float32Array(88200),
}));
const close = vi.fn(async () => {});
let now = 0;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers();
  vi.stubGlobal("window", { setTimeout, clearTimeout, setInterval, clearInterval });
  vi.stubGlobal("AudioContext", class {
    get currentTime() { return now; }
    state = "running";
    createBufferSource = piano;
    createBuffer(channels: number, frames: number, rate: number) {
      return { duration: frames / rate, getChannelData: () => new Float32Array(frames) };
    }
    createOscillator = synth;
    decodeAudioData = decode;
    close = close;
    createGain() {
      return { connect: vi.fn(), gain: {
        setValueAtTime: vi.fn(), linearRampToValueAtTime: vi.fn(), setTargetAtTime: vi.fn(),
      } };
    }
    createDynamicsCompressor() {
      return { connect: vi.fn(), threshold: {}, knee: {}, ratio: {} };
    }
  });
  now = 0;
  vi.mocked(loadPianoSamples).mockResolvedValue(bank);
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("waits for preparation, shifts the nearest sample and reuses it on replay", async () => {
  const score = parseScoreText("M1: C#4(quarter)")!;
  const handle = playScore(score);
  expect(handle.getElapsed()).toBeNull();
  now = 5;
  await vi.advanceTimersByTimeAsync(0);
  const note = piano.mock.results[0].value as ReturnType<typeof source>;
  expect(note.start).toHaveBeenCalledWith(5.1);
  expect(note.playbackRate.value).toBeCloseTo(2 ** (1 / 12));
  expect(note.stop).toHaveBeenCalledWith(5.1 + 0.5 + 0.36);
  await vi.advanceTimersByTimeAsync(1100);
  await handle.finished;
  expect(close).toHaveBeenCalledOnce();
  const replay = playScore(score, 1);
  await vi.advanceTimersByTimeAsync(0);
  expect(piano).toHaveBeenCalledTimes(2);
  expect(decode).toHaveBeenCalledOnce();
  replay.stop();
});

it("does not restart playback if stopped while loading", async () => {
  const ready = vi.fn();
  const handle = playScore(parseScoreText("M1: C4(quarter)")!, undefined, ready);
  handle.stop();
  await handle.finished;
  await vi.advanceTimersByTimeAsync(3000);
  expect(ready).not.toHaveBeenCalled();
  expect(decode).not.toHaveBeenCalled();
  expect(piano).not.toHaveBeenCalled();
  expect(synth).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});

it("falls back to synthesis if the piano is unavailable", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  vi.mocked(loadPianoSamples).mockRejectedValueOnce(new Error("offline"));
  const ready = vi.fn();
  const handle = playScore(parseScoreText("M1: C4(quarter)")!, undefined, ready);
  await vi.advanceTimersByTimeAsync(0);
  expect(ready).toHaveBeenCalledWith("synth");
  expect(synth).toHaveBeenCalledOnce();
  handle.stop();
});

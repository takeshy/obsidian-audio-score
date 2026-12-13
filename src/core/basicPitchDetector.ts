/**
 * Pitch detection using Spotify's basic-pitch ML model.
 * The browser runtime and model are bundled with the plugin.
 */

import * as tf from "@tensorflow/tfjs";
import { BasicPitch, outputToNotesPoly } from "@spotify/basic-pitch";
import { DetectedNote } from "../types";
import { midiToNoteName, midiToFrequency } from "./musicTheory";

import { loadBundledBasicPitch } from "../obsidian/basicPitch";

let cachedModel: Promise<BasicPitch> | null = null;

async function createModel() {
  const model = await loadBundledBasicPitch();
  await model.model;
  return model;
}

/** basic-pitch requires 22050 Hz mono input */
const TARGET_SR = 22050;

// Each model window yields 172 frames, 15 discarded on either side.
// Derive timestamps from the actual hop. Rounding to 86 fps loses ~400 ms/min.
const WINDOW = 2 * TARGET_SR - 256;
const MARGIN = 15 * 256;
const HOP = WINDOW - 2 * MARGIN;
const FRAMES = 142;
const FRAME_SECONDS = HOP / (FRAMES * TARGET_SR);
const BATCH = 36 * FRAMES; // about one minute, plus one window of context per side

/**
 * Resample and downmix an AudioBuffer to 22050 Hz mono Float32Array
 * using OfflineAudioContext.
 */
async function resampleToMono(buf: AudioBuffer): Promise<Float32Array> {
  const numSamples = Math.ceil(buf.duration * TARGET_SR);
  const offCtx = new OfflineAudioContext(1, numSamples, TARGET_SR);
  const src = offCtx.createBufferSource();
  src.buffer = buf;
  src.connect(offCtx.destination);
  src.start();
  const rendered = await offCtx.startRendering();
  return rendered.getChannelData(0);
}

/**
 * Run pitch detection using basic-pitch ML model.
 * Returns all detected notes (polyphonic).
 */
export async function detectPitchBasicPitch(
  audioBuffer: AudioBuffer,
  onProgress?: (percent: number) => void,
  onsetThreshold: number = 0.5,
  frameThreshold: number = 0.3,
  minNoteLength: number = 5,
  signal?: AbortSignal,
): Promise<DetectedNote[]> {
  signal?.throwIfAborted();
  if (!cachedModel) {
    cachedModel = createModel().catch(error => {
      cachedModel = null;
      throw error;
    });
  }
  const model = await cachedModel;

  const graph = await model.model;
  signal?.throwIfAborted();
  // basic-pitch requires 22050 Hz mono; resample if needed
  const mono = await resampleToMono(audioBuffer);

  const count = Math.ceil(mono.length * FRAMES / HOP);
  const frames: number[][] = [];
  const onsets: number[][] = [];
  const notes: DetectedNote[] = [];
  const previous = new Map<number, DetectedNote>();
  let base = 0;
  let next = 0;

  // Decode overlapping ranges of the same stream. Own attacks in [next, end)
  // and extend sustained notes found again in the left context.
  function decode(end: number) {
    if (frames.length > minNoteLength) {
      const events = outputToNotesPoly(frames, onsets, onsetThreshold, frameThreshold, minNoteLength);
      for (const event of events.sort((a, b) => a.startFrame - b.startFrame)) {
        const frame = base + event.startFrame;
        if (frame >= end) continue;
        const startTime = frame * FRAME_SECONDS;
        const finish = Math.min(audioBuffer.duration, (frame + event.durationFrames) * FRAME_SECONDS);
        const midi = event.pitchMidi;
        const prior = previous.get(midi);
        if (frame < next) {
          if (prior && prior.startTime + prior.duration >= next * FRAME_SECONDS && finish > next * FRAME_SECONDS) {
            prior.duration = finish - prior.startTime;
          }
          continue;
        }
        if (prior && prior.startTime + prior.duration > startTime) {
          if (startTime - prior.startTime < 2 * FRAME_SECONDS) {
            prior.duration = Math.max(prior.duration, finish - prior.startTime);
            continue;
          }
          prior.duration = startTime - prior.startTime;
        }
        const note: DetectedNote = {
          midi, name: midiToNoteName(midi), startTime, duration: finish - startTime,
          durationType: "quarter", dotted: false, frequency: midiToFrequency(midi), amplitude: event.amplitude,
        };
        previous.set(midi, note);
        notes.push(note);
      }
    }
    const discard = Math.max(0, end - FRAMES - base);
    frames.splice(0, discard);
    onsets.splice(0, discard);
    base += discard;
    next = end;
  }

  // Keep each synchronous graph execution in its own tidy scope.
  const inputSamples = new Float32Array(WINDOW);
  for (let offset = 0; offset < count; offset += FRAMES) {
    signal?.throwIfAborted();
    const start = offset / FRAMES * HOP - MARGIN;
    inputSamples.fill(0);
    inputSamples.set(mono.subarray(Math.max(0, start), start + WINDOW), Math.max(0, -start));
    const result = tf.tidy(() => {
      const input = tf.tensor3d(inputSamples, [1, WINDOW, 1]);
      const outputs = graph.execute(input, ["Identity_1", "Identity_2"]) as tf.Tensor3D[];
      return outputs.map(output => model.unwrapOutput(output));
    });
    try {
      const [f, o] = await Promise.all(result.map(tensor => tensor.array()));
      if (f.length !== FRAMES || o.length !== FRAMES) throw new Error("Unexpected Basic Pitch output");
      const take = Math.min(count - offset, FRAMES);
      frames.push(...f.slice(0, take));
      onsets.push(...o.slice(0, take));
    } finally {
      tf.dispose(result);
    }
    if (base + frames.length >= next + BATCH + FRAMES) decode(next + BATCH);
    onProgress?.(Math.min(99, (offset + FRAMES) / count * 100));
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
  }
  signal?.throwIfAborted();
  if (next < count) decode(count);
  onProgress?.(100);
  return notes;
}

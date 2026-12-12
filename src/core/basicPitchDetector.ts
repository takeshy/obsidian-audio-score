/**
 * Pitch detection using Spotify's basic-pitch ML model.
 * The browser runtime and model are bundled with the plugin.
 */

import * as tf from "@tensorflow/tfjs";
import { BasicPitch, noteFramesToTime, outputToNotesPoly } from "@spotify/basic-pitch";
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

/** Limit the frame and onset arrays to one minute at a time */
const MAX_SEGMENT_SECS = 60;
const SEGMENT_SAMPLES = MAX_SEGMENT_SECS * TARGET_SR; // 1,323,000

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

  const numSegments = Math.ceil(mono.length / SEGMENT_SAMPLES);

  const notes: DetectedNote[] = [];
  for (let seg = 0; seg < numSegments; seg++) {
    const start = seg * SEGMENT_SAMPLES;
    const chunk = mono.subarray(start, start + SEGMENT_SAMPLES);
    const timeOffsetSec = start / TARGET_SR;

    const frames: number[][] = [];
    const onsets: number[][] = [];
    await evaluateFrames(model, graph, chunk, frames, onsets, fraction => {
      onProgress?.((seg + fraction) / numSegments * 100);
    }, signal);

    signal?.throwIfAborted();
    if (frames.length <= minNoteLength) continue;
    const notesPoly = outputToNotesPoly(frames, onsets, onsetThreshold, frameThreshold, minNoteLength);
    for (const n of noteFramesToTime(notesPoly)) notes.push({
      midi: n.pitchMidi,
      name: midiToNoteName(n.pitchMidi),
      startTime: n.startTimeSeconds + timeOffsetSec,
      duration: n.durationSeconds,
      durationType: "quarter" as const,
      dotted: false,
      frequency: midiToFrequency(n.pitchMidi),
      amplitude: n.amplitude,
    });
  }
  onProgress?.(100);
  return notes;
}

// Match @spotify/basic-pitch 1.0.1 framing. Its asynchronous evaluateModel
// retains intermediate tensors. Keep each synchronous graph execution in a
// separate tidy scope, never spanning an await or another plugin's TF work.
async function evaluateFrames(
  model: BasicPitch, graph: tf.GraphModel, samples: Float32Array,
  frames: number[][], onsets: number[][], progress: (fraction: number) => void,
  signal?: AbortSignal,
) {
  const windowSize = 2 * TARGET_SR - 256;
  const overlap = 30 * 256;
  const hop = windowSize - overlap;
  const count = Math.floor(samples.length * Math.floor(TARGET_SR / 256) / TARGET_SR);
  const padded = new Float32Array(samples.length + overlap / 2 + windowSize);
  padded.set(samples, overlap / 2);
  for (let start = 0; frames.length < count; start += hop) {
    signal?.throwIfAborted();
    const result = tf.tidy(() => {
      const input = tf.tensor3d(padded.subarray(start, start + windowSize), [1, windowSize, 1]);
      const outputs = graph.execute(input, ["Identity_1", "Identity_2"]) as tf.Tensor3D[];
      return outputs.map(output => model.unwrapOutput(output));
    });
    try {
      const [f, o] = await Promise.all(result.map(tensor => tensor.array()));
      const take = Math.min(count - frames.length, f.length);
      if (!take) throw new Error("No frames returned by Basic Pitch");
      frames.push(...f.slice(0, take));
      onsets.push(...o.slice(0, take));
    } finally {
      tf.dispose(result);
    }
    progress(frames.length / count);
    await new Promise<void>(resolve => window.setTimeout(resolve, 0));
  }
}

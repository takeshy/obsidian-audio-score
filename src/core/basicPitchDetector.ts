/**
 * Pitch detection using Spotify's basic-pitch ML model.
 * The browser runtime and model are bundled with the plugin.
 */

import { BasicPitch, noteFramesToTime, outputToNotesPoly, addPitchBendsToNoteEvents } from "@spotify/basic-pitch";
import { DetectedNote } from "../types";
import { midiToNoteName, midiToFrequency } from "./musicTheory";

import { loadBundledBasicPitch } from "../obsidian/basicPitch";

let cachedModel: Promise<BasicPitch> | null = null;

async function createModel() {
  const model = await loadBundledBasicPitch();
  await model.model;
  // Yield between frames to keep the UI responsive during inference.
  const evaluateFrame = model.evaluateSingleFrame.bind(model);
  model.evaluateSingleFrame = async (input, batch) => {
    const result = await evaluateFrame(input, batch);
    await new Promise<void>(resolve => setTimeout(resolve, 0));
    return result;
  };
  return model;
}

/** basic-pitch requires 22050 Hz mono input */
const TARGET_SR = 22050;

/** Process at most this many seconds per evaluateModel call to avoid OOM */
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
): Promise<DetectedNote[]> {
  if (!cachedModel) {
    cachedModel = createModel().catch(error => {
      cachedModel = null;
      throw error;
    });
  }
  const model = await cachedModel;

  // basic-pitch requires 22050 Hz mono; resample if needed
  const mono = await resampleToMono(audioBuffer);

  const numSegments = Math.ceil(mono.length / SEGMENT_SAMPLES);

  const segmentPromises = Array.from({ length: numSegments }, async (_, seg) => {
    const start = seg * SEGMENT_SAMPLES;
    const chunk = mono.slice(start, start + SEGMENT_SAMPLES);
    const timeOffsetSec = start / TARGET_SR;

    const frames: number[][] = [];
    const onsets: number[][] = [];
    const contours: number[][] = [];

    await model.evaluateModel(
      chunk,
      (f: number[][], o: number[][], c: number[][]) => {
        frames.push(...f);
        onsets.push(...o);
        contours.push(...c);
      },
      (percent: number) => {
        onProgress?.((seg + percent / 100) / numSegments * 100);
      },
    );

    const notesPoly = addPitchBendsToNoteEvents(
      contours,
      outputToNotesPoly(frames, onsets, onsetThreshold, frameThreshold, minNoteLength),
    );

    return noteFramesToTime(notesPoly).map((n) => ({
      midi: n.pitchMidi,
      name: midiToNoteName(n.pitchMidi),
      startTime: n.startTimeSeconds + timeOffsetSec,
      duration: n.durationSeconds,
      durationType: "quarter" as const,
      dotted: false,
      frequency: midiToFrequency(n.pitchMidi),
      amplitude: n.amplitude,
    }));
  });

  const segmentResults = await Promise.all(segmentPromises);
  return segmentResults.flat();
}

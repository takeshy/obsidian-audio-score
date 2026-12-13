import type { AnalysisSettings, DetectedNote } from "../types";

/** Leave room for the host and the other decoded audio buffers. */
export function workerLimit(max: number,
  device: { hardwareConcurrency?: number; deviceMemory?: number } = typeof navigator === "undefined" ? {} : navigator,
) {
  const cores = device?.hardwareConcurrency || 2;
  const memory = device?.deviceMemory;
  const budget = memory == null ? 2 : memory <= 4 ? 1 : memory <= 8 ? 2 : 4;
  return Math.max(1, Math.min(max, budget, Math.floor(cores / 2)));
}

// Buffer identity distinguishes the original, every separated stem and
// different files with the same name. Weak keys release data on source change.
export class DetectionCache {
  private results = new WeakMap<AudioBuffer, { key: string; notes: DetectedNote[] }>();

  private key(s: AnalysisSettings) {
    return s.detectorType === "piano_transcription"
      ? `piano/${s.pianoOnset}/${s.pianoFrame}`
      : `basic/${s.onsetThreshold}/${s.frameThreshold}`;
  }

  get(audio: AudioBuffer | null, settings: AnalysisSettings) {
    const hit = audio && this.results.get(audio);
    return hit?.key === this.key(settings) ? hit.notes : undefined;
  }

  set(audio: AudioBuffer, settings: AnalysisSettings, notes: DetectedNote[]) {
    this.results.set(audio, { key: this.key(settings), notes });
  }
}

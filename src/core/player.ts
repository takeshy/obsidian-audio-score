import type { DetectedNote, ScoreData } from "../types";
import { loadPianoSamples } from "../obsidian/pianoSamples";
import { midiToFrequency } from "./musicTheory";

export type PlaybackSound = "piano" | "unsaved" | "synth";

export interface PlaybackHandle {
  stop(): void;
  finished: Promise<void>;
  /** Absolute score time, or null while the instrument is loading. */
  getElapsed(): number | null;
  readonly timeOffset: number;
}

// The recordings span A0–C8 in minor thirds.
function samplePitch(midi: number) {
  return Math.max(21, Math.min(108, Math.round(midi / 3) * 3));
}

function playbackRate(midi: number) {
  return 2 ** ((midi - samplePitch(midi)) / 12);
}

const RELEASE = 0.36;

// Reuse clips when jumping between measures. Closing the score releases them.
const scoreBuffers = new WeakMap<ScoreData, Map<number, AudioBuffer>>();

async function preparePiano(
  ctx: AudioContext,
  score: ScoreData,
  notes: DetectedNote[],
  isStopped: () => boolean,
) {
  const { files, saved } = await loadPianoSamples();
  if (isStopped()) return;
  // Decode only the pitches in this score. A complete uncompressed bank
  // would take over 100 MB, most of it long decays after key release.
  const lengths = new Map<number, number>();
  for (const note of notes) {
    const pitch = samplePitch(note.midi);
    const seconds = (note.duration + RELEASE) * playbackRate(note.midi);
    lengths.set(pitch, Math.max(seconds, lengths.get(pitch) ?? 0));
  }
  const buffers = scoreBuffers.get(score) ?? new Map<number, AudioBuffer>();
  scoreBuffers.set(score, buffers);
  for (const [pitch, seconds] of lengths) {
    if ((buffers.get(pitch)?.duration ?? 0) >= seconds) continue;
    // decodeAudioData takes ownership of its input. Keep the shared MP3 intact.
    const decoded = await ctx.decodeAudioData(files.get(pitch)!.slice(0));
    if (isStopped()) return;
    const frames = Math.ceil(seconds * decoded.sampleRate);
    if (frames >= decoded.length) {
      buffers.set(pitch, decoded);
    } else {
      const clip = ctx.createBuffer(decoded.numberOfChannels, frames, decoded.sampleRate);
      for (let ch = 0; ch < decoded.numberOfChannels; ch++) {
        clip.getChannelData(ch).set(decoded.getChannelData(ch).subarray(0, frames));
      }
      buffers.set(pitch, clip);
    }
  }
  return { buffers, saved };
}

export function playScore(
  score: ScoreData,
  startMeasure?: number,
  onReady?: (sound: PlaybackSound) => void,
): PlaybackHandle {
  // Create and resume during the tap, before any IndexedDB or network awaits.
  const ctx = new AudioContext();
  if (ctx.state === "suspended") {
    void ctx.resume().catch((error) => {
      console.error("[Audio Score] AudioContext resume failed", error);
    });
  }
  const output = ctx.createDynamicsCompressor();
  output.threshold.value = -9;
  output.knee.value = 6;
  output.ratio.value = 12;
  output.connect(ctx.destination);

  const allNotes = score.measures
    .filter(m => startMeasure == null || m.number >= startMeasure)
    .flatMap(m => m.notes.filter(n => !n.continuation || m.number === startMeasure))
    .filter(n => n.midi >= 0 && n.duration > 0)
    .sort((a, b) => a.startTime - b.startTime);
  const timeOffset = allNotes[0]?.startTime ?? 0;
  let baseTime: number | null = null;
  let nextIndex = 0;
  let lastEnd = 0;
  let stopped = false;
  let intervalId: number | undefined;
  let timeoutId: number | undefined;
  let resolveFinished: () => void;
  const finished = new Promise<void>(resolve => { resolveFinished = resolve; });

  function stop() {
    if (stopped) return;
    stopped = true;
    window.clearInterval(intervalId);
    window.clearTimeout(timeoutId);
    void ctx.close().catch(() => {});
    resolveFinished();
  }

  function scheduleNote(note: DetectedNote, start: number, buffer?: AudioBuffer) {
    const end = start + note.duration;
    const gain = ctx.createGain();
    gain.connect(output);
    if (buffer) {
      const src = ctx.createBufferSource();
      src.buffer = buffer;
      src.playbackRate.value = playbackRate(note.midi);
      const velocity = Math.max(0, Math.min(1, note.amplitude ?? 0.7));
      gain.gain.setValueAtTime(0.2 + 0.8 * velocity, start);
      gain.gain.setTargetAtTime(0, end, RELEASE / 6);
      src.connect(gain);
      src.start(start);
      src.stop(end + RELEASE);
      return end + RELEASE;
    }

    // First use without a connection, or an unsupported MP3 decoder.
    const osc = ctx.createOscillator();
    osc.type = "triangle";
    osc.frequency.value = midiToFrequency(note.midi);
    const fade = Math.min(0.02, note.duration * 0.1);
    gain.gain.setValueAtTime(0, start);
    gain.gain.linearRampToValueAtTime(0.3, start + fade);
    gain.gain.setValueAtTime(0.3, end - fade);
    gain.gain.linearRampToValueAtTime(0, end);
    osc.connect(gain);
    osc.start(start);
    osc.stop(end);
    return end;
  }

  async function start() {
    if (!allNotes.length) return stop();
    let piano: Awaited<ReturnType<typeof preparePiano>> | undefined;
    try {
      piano = await preparePiano(ctx, score, allNotes, () => stopped);
    } catch (error) {
      if (!stopped) console.warn("[Audio Score] Piano unavailable, using synth", error);
    }
    if (stopped) return;
    onReady?.(piano ? (piano.saved ? "piano" : "unsaved") : "synth");
    // Start the clock only after preparation, skipping leading source silence.
    const origin = ctx.currentTime + 0.1 - timeOffset;
    baseTime = origin;

    function scheduleAhead() {
      if (stopped) return;
      const horizon = ctx.currentTime + 1;
      while (nextIndex < allNotes.length) {
        const note = allNotes[nextIndex];
        const start = origin + note.startTime;
        if (start > horizon) break;
        const buffer = piano?.buffers.get(samplePitch(note.midi));
        lastEnd = Math.max(lastEnd, scheduleNote(note, start, buffer));
        nextIndex++;
      }
      if (nextIndex === allNotes.length) {
        window.clearInterval(intervalId);
        timeoutId = window.setTimeout(stop, Math.max(0, lastEnd - ctx.currentTime) * 1000 + 100);
      }
    }
    intervalId = window.setInterval(scheduleAhead, 200);
    scheduleAhead();
  }

  void start().catch(error => {
    console.error("[Audio Score] Playback failed", error);
    stop();
  });

  function getElapsed() {
    return stopped || baseTime === null ? null : Math.max(0, ctx.currentTime - baseTime);
  }

  return { stop, finished, getElapsed, timeOffset };
}

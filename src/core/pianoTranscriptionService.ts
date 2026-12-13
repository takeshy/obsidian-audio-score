/**
 * Piano transcription using ByteDance's CRNN model via ONNX Runtime Web (WASM).
 *
 * Architecture: Regress_onset_offset_frame_velocity_CRNN
 * Input: raw waveform 16kHz mono → internal Conv1d STFT + mel filterbank
 * Output: onset, offset, frame, velocity (T, 88) and optional pedal signals (T, 1)
 * frames_per_second=100, classes_num=88, begin_note=21 (MIDI A0)
 */

import { loadWasm } from "./wasmAsset";
import { workerLimit } from "./analysisOptions";
import { workerRequest } from "./workerRequest";
import { DetectedNote } from "../types";
import { midiToNoteName, midiToFrequency } from "./musicTheory";
import { getTemporary, saveTemporary } from "../storage/idb";

declare const ORT_WORKER_JS: string;
declare const ORT_WASM_MODULE_JS: string;
const MODEL_CACHE_KEY = "piano_transcription_model_v1";

/** Model parameters */
const SAMPLE_RATE = 16000;
const SEGMENT_SECONDS = 10.0;
const HOP_SECONDS = 5.0;
const FRAMES_PER_SECOND = 100;
const BEGIN_NOTE = 21; // MIDI A0

/** Post-processing thresholds */
const ONSET_THRESHOLD = 0.3;
const OFFSET_THRESHOLD = 0.3;
const FRAME_THRESHOLD = 0.1;
// At 100 Hz, tolerate brief confidence dips, especially during pedal changes.
const RELEASE_FRAMES = 3;
const PEDAL_RELEASE_FRAMES = 8;

/** Default number of parallel ORT workers. */
export const DEFAULT_PT_WORKERS = workerLimit(4);

/** Inline Web Worker code for ORT inference */
const WORKER_CODE = `
(function () {
  var session = null;

  async function handle(e) {
    var msg = e.data.msg;

    if (msg === 'INIT') {
      ort.env.wasm.wasmPaths = { mjs: e.data.moduleUrl, wasm: e.data.wasmUrl };
      ort.env.wasm.numThreads = 1;
      postMessage({ msg: 'INIT_DONE' });

    } else if (msg === 'LOAD_MODEL') {
      // Decompress gzip if needed (model is stored as .ort.gz)
      var raw = new Uint8Array(e.data.modelBuffer);
      var isGzip = raw.length >= 2 && raw[0] === 0x1f && raw[1] === 0x8b;
      var modelBuf;
      if (isGzip) {
        var ds = new DecompressionStream('gzip');
        var writer = ds.writable.getWriter();
        writer.write(raw);
        writer.close();
        var reader = ds.readable.getReader();
        var chunks = [];
        while (true) {
          var r = await reader.read();
          if (r.done) break;
          chunks.push(r.value);
        }
        var totalLen = 0;
        for (var ci = 0; ci < chunks.length; ci++) totalLen += chunks[ci].byteLength;
        var merged = new Uint8Array(totalLen);
        var off = 0;
        for (var ci = 0; ci < chunks.length; ci++) {
          merged.set(chunks[ci], off);
          off += chunks[ci].byteLength;
        }
        modelBuf = merged.buffer;
      } else {
        modelBuf = raw.buffer;
      }
      session = await ort.InferenceSession.create(modelBuf, {
        executionProviders: ['wasm'],
        graphOptimizationLevel: 'all',
      });
      postMessage({ msg: 'MODEL_LOADED' });

    } else if (msg === 'INFER') {
      var waveform = new Float32Array(e.data.waveformBuffer);
      var len = waveform.length;
      var tensor = new ort.Tensor('float32', waveform, [1, len]);
      var feeds = {};

      // Determine input name from session
      var inputName = session.inputNames[0];
      feeds[inputName] = tensor;

      var results = await session.run(feeds);
      var outputNames = session.outputNames;

      // The seven-output model appends pedal onset, offset and frame, in that order.
      var onset = results[outputNames[0]].data;
      var offset = results[outputNames[1]].data;
      var frame = results[outputNames[2]].data;
      var velocity = results[outputNames[3]].data;

      var onsetBuf = new Float32Array(onset).buffer;
      var offsetBuf = new Float32Array(offset).buffer;
      var frameBuf = new Float32Array(frame).buffer;
      var velocityBuf = new Float32Array(velocity).buffer;
      var dims = results[outputNames[0]].dims;
      var pedal = outputNames.length === 7 && results[outputNames[6]].data;
      var pedalBuf = pedal && pedal.length === dims[1] ? new Float32Array(pedal).buffer : undefined;
      var transfers = [onsetBuf, offsetBuf, frameBuf, velocityBuf];
      if (pedalBuf) transfers.push(pedalBuf);

      postMessage(
        {
          msg: 'INFER_DONE',
          onset: onsetBuf,
          offset: offsetBuf,
          frame: frameBuf,
          velocity: velocityBuf,
          pedal: pedalBuf,
          numFrames: dims[1],
          numClasses: dims[2],
        },
        transfers,
      );
    }
  }

  onmessage = function (e) {
    handle(e).catch(function (err) {
      postMessage({ msg: 'ERROR', error: String(err) });
    });
  };
})();
`;

type WorkerMsg =
  | { msg: "INIT_DONE" }
  | { msg: "MODEL_LOADED" }
  | {
      msg: "INFER_DONE";
      onset: ArrayBuffer;
      offset: ArrayBuffer;
      frame: ArrayBuffer;
      velocity: ArrayBuffer;
      pedal?: ArrayBuffer;
      numFrames: number;
      numClasses: number;
    }
  | { msg: "ERROR"; error: string };

/**
 * Resample and downmix an AudioBuffer to 16kHz mono Float32Array.
 */
async function resampleToMono16k(buf: AudioBuffer): Promise<Float32Array> {
  const numSamples = Math.ceil(buf.duration * SAMPLE_RATE);
  const offCtx = new OfflineAudioContext(1, numSamples, SAMPLE_RATE);
  const src = offCtx.createBufferSource();
  src.buffer = buf;
  src.connect(offCtx.destination);
  src.start();
  const rendered = await offCtx.startRendering();
  return rendered.getChannelData(0);
}

/** Fetch model with IndexedDB cache */
async function fetchModelCached(
  fetchAsset: (name: string) => Promise<ArrayBuffer>,
): Promise<ArrayBuffer> {
  try {
    const cached = await getTemporary(MODEL_CACHE_KEY);
    if (cached instanceof Blob) {
      return await cached.arrayBuffer();
    }
  } catch {
    // cache miss
  }
  const buffer = await fetchAsset("piano_transcription.ort.gz");
  saveTemporary(MODEL_CACHE_KEY, new Blob([buffer])).catch(() => {});
  return buffer;
}

type Inference = Extract<WorkerMsg, { msg: "INFER_DONE" }>;

/** Consume each frame once and keep each pitch active across worker boundaries. */
export function pianoDecoder(duration: number, onsetThreshold = ONSET_THRESHOLD, frameThreshold = FRAME_THRESHOLD) {
  // Latch each attack once. A fresh rise during sustain is another key strike.
  const latched = new Set<number>();
  const active = new Map<number, { startTime: number; amplitude: number; weakSince?: number }>();
  const notes: DetectedNote[] = [];
  function close(midi: number, end: number) {
    const note = active.get(midi);
    if (!note) return;
    active.delete(midi);
    // Backdate a confirmed release to the first weak frame. This also handles
    // pending releases immediately before a repeated attack or end of audio.
    if (note.weakSince != null) end = note.weakSince / FRAMES_PER_SECOND;
    if (end <= note.startTime) return;
    notes.push({
      startTime: note.startTime, amplitude: note.amplitude, midi,
      duration: end - note.startTime, name: midiToNoteName(midi),
      durationType: "quarter", dotted: false, frequency: midiToFrequency(midi),
    });
  }

  return {
    append(result: Inference, index: number, last: boolean) {
      const onset = new Float32Array(result.onset);
      const offset = new Float32Array(result.offset);
      const frame = new Float32Array(result.frame);
      const velocity = new Float32Array(result.velocity);
      const pedal = result.pedal && new Float32Array(result.pedal);
      const margin = (SEGMENT_SECONDS - HOP_SECONDS) / 2;
      const from = index === 0 ? 0 : margin * FRAMES_PER_SECOND;
      const to = last ? result.numFrames : (HOP_SECONDS + margin) * FRAMES_PER_SECOND;
      for (let t = from; t < Math.min(to, result.numFrames); t++) {
        const tick = index * HOP_SECONDS * FRAMES_PER_SECOND + t;
        const time = tick / FRAMES_PER_SECOND;
        if (time >= duration) break;
        const sustained = (pedal?.[t] ?? 0) >= 0.5;
        for (let pitch = 0; pitch < result.numClasses; pitch++) {
          const pos = t * result.numClasses + pitch;
          const midi = BEGIN_NOTE + pitch;
          const level = onset[pos];
          if (level < onsetThreshold * 0.6 || level === 0) latched.delete(midi);
          if (level > 0 && level >= onsetThreshold && !latched.has(midi)) {
            latched.add(midi);
            close(midi, time);
            active.set(midi, { startTime: time, amplitude: Math.min(1, velocity[pos]) });
            continue;
          }
          const note = active.get(midi);
          if (!note || latched.has(midi)) continue;
          // An offset peak can coincide with a loud, still-sounding note.
          // Only use it to shorten a fading note when the pedal is up.
          if (!sustained && offset[pos] >= OFFSET_THRESHOLD && frame[pos] < 0.5) {
            close(midi, time);
          } else if (frame[pos] < frameThreshold) {
            note.weakSince ??= tick;
            const required = sustained ? PEDAL_RELEASE_FRAMES : RELEASE_FRAMES;
            if (tick - note.weakSince + 1 >= required) close(midi, time);
          } else {
            note.weakSince = undefined;
          }
        }
      }
    },
    finish() {
      for (const midi of active.keys()) close(midi, duration);
      return notes.sort((a, b) => a.startTime - b.startTime);
    },
  };
}

/**
 * Run pitch detection using ByteDance's piano_transcription CRNN model.
 * Uses a pool of workers for parallel inference across segments.
 * Returns detected notes compatible with the existing pipeline.
 */
export async function detectPitchPianoTranscription(
  audioBuffer: AudioBuffer,
  fetchAsset: (name: string) => Promise<ArrayBuffer>,
  onProgress?: (percent: number) => void,
  numWorkersOpt?: number,
  signal?: AbortSignal,
  onsetThreshold = ONSET_THRESHOLD,
  frameThreshold = FRAME_THRESHOLD,
): Promise<DetectedNote[]> {
  signal?.throwIfAborted();
  onProgress?.(0);

  // --- 1. Resample & fetch model in parallel ---
  const [mono, modelBuffer, wasm] = await Promise.all([
    resampleToMono16k(audioBuffer),
    fetchModelCached(fetchAsset),
    loadWasm("ort-wasm-simd-threaded.wasm", fetchAsset),
  ]);
  signal?.throwIfAborted();
  onProgress?.(15);

  // --- 2. Build segments ---
  const segmentSamples = Math.round(SEGMENT_SECONDS * SAMPLE_RATE);
  const hopSamples = Math.round(HOP_SECONDS * SAMPLE_RATE);
  const segmentCount = 1 + Math.max(0, Math.ceil((mono.length - segmentSamples) / hopSamples));
  const numWorkers = Math.max(1, Math.min(numWorkersOpt ?? DEFAULT_PT_WORKERS, segmentCount));
  // Hide Electron's Node globals inside this worker before ORT chooses its backend.
  const browserOnly = `if (self.process?.versions?.electron) {
    Object.defineProperty(self, "process", { value: undefined });
  }\n`;
  const blob = new Blob([browserOnly, ORT_WORKER_JS, "\n", WORKER_CODE], { type: "application/javascript" });
  // Use absolute URLs for both assets. A blob module has no relative WASM path.
  const wasmUrl = URL.createObjectURL(new Blob([wasm], { type: "application/wasm" }));
  const moduleUrl = URL.createObjectURL(new Blob([ORT_WASM_MODULE_JS], { type: "application/javascript" }));
  const blobUrl = URL.createObjectURL(blob);
  const workers: Worker[] = [];
  try {
    for (let i = 0; i < numWorkers; i++) workers.push(new Worker(blobUrl));
    // Initialize the bundled runtime before loading the model.
    await Promise.all(
      workers.map((w) =>
        workerRequest<WorkerMsg>(w, { msg: "INIT", moduleUrl, wasmUrl }, [], "INIT_DONE", signal),
      ),
    );
    onProgress?.(20);

    // Load model sequentially to avoid N copies of 134MB in main thread
    for (const w of workers) {
      const copy = modelBuffer.slice(0);
      await workerRequest<WorkerMsg>(
        w,
        { msg: "LOAD_MODEL", modelBuffer: copy },
        [copy],
        "MODEL_LOADED", signal,
      );
    }
    onProgress?.(30);

    // Keep at most one batch of model outputs in memory. Decode in time order.
    const decoder = pianoDecoder(audioBuffer.duration, onsetThreshold, frameThreshold);
    for (let first = 0; first < segmentCount; first += workers.length) {
      signal?.throwIfAborted();
      const batch = await Promise.all(workers.slice(0, segmentCount - first).map((worker, i) => {
        const start = (first + i) * hopSamples;
        const data = new Float32Array(segmentSamples);
        data.set(mono.subarray(start, start + segmentSamples));
        return workerRequest<Inference>(worker,
          { msg: "INFER", waveformBuffer: data.buffer }, [data.buffer], "INFER_DONE", signal);
      }));
      batch.forEach((result, i) => decoder.append(result, first + i, first + i === segmentCount - 1));
      onProgress?.(30 + (first + batch.length) / segmentCount * 65);
    }
    onProgress?.(100);
    return decoder.finish();
  } finally {
    URL.revokeObjectURL(blobUrl);
    URL.revokeObjectURL(moduleUrl);
    URL.revokeObjectURL(wasmUrl);
    workers.forEach((w) => w.terminate());
  }
}

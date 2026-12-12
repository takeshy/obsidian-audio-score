/**
 * Main sidebar panel for Audio Score plugin.
 * Handles audio file loading, analysis pipeline, and score display.
 */

import type { TargetedDragEvent, TargetedEvent } from "preact";
import * as React from "preact/compat";
import { parseAudioScore } from "../core/scoreParser";
import { ScoreData, AnalysisSettings, AnalysisProgress, DEFAULT_SETTINGS, StemName } from "../types";
import { separateAll, STEM_NAMES, DEFAULT_NUM_WORKERS } from "../core/demucsService";
import { buildScoreFromNotes } from "../core/noteSegmenter";
import { t } from "../i18n";
import { withChordNames } from "../core/chordNames";
import { exportScoreToMidi } from "../core/midiExport";
import { scoreToText } from "./ScoreRenderer";
import { useStore } from "../store";

interface PluginAPI {
  openGuide(): void;
  language?: string;
  files: {
    createFile(name: string, content: string | ArrayBuffer): Promise<{ id: string; name: string }>;
    readBinary(fileId: string): Promise<ArrayBuffer>;
    readFile(fileId: string): Promise<string>;
  };
  storage: {
    get(key: string): Promise<unknown>;
    set(key: string, value: unknown): Promise<void>;
  };
  onSettingsChange?(listener: (settings: unknown) => void): () => void;
  assets: {
    fetch(name: string): Promise<ArrayBuffer>;
  };
}

interface ScorePanelProps {
  audioAnalysisEnabled: boolean;
  api: PluginAPI;
  language?: string;
  fileId?: string;
  fileName?: string;
}

type Phase = "idle" | "loading" | "loaded" | "analyzing" | "done" | "error";

const DEFAULT_ANALYSIS_STEM: StemName = "piano";

/** Encode an AudioBuffer to a 16-bit stereo WAV Blob. */
function audioBufferToWav(buf: AudioBuffer): Blob {
  const ch0 = buf.getChannelData(0);
  const ch1 = buf.numberOfChannels > 1 ? buf.getChannelData(1) : ch0;
  const n = buf.length;
  const ab = new ArrayBuffer(44 + n * 4);
  const v = new DataView(ab);
  const w = (p: number, s: string) => { for (let i = 0; i < s.length; i++) v.setUint8(p + i, s.charCodeAt(i)); };
  w(0, "RIFF"); v.setUint32(4, 36 + n * 4, true);
  w(8, "WAVE"); w(12, "fmt ");
  v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 2, true);
  v.setUint32(24, buf.sampleRate, true); v.setUint32(28, buf.sampleRate * 4, true);
  v.setUint16(32, 4, true); v.setUint16(34, 16, true);
  w(36, "data"); v.setUint32(40, n * 4, true);
  let off = 44;
  for (let i = 0; i < n; i++) {
    v.setInt16(off, Math.round(Math.max(-1, Math.min(1, ch0[i])) * 32767), true); off += 2;
    v.setInt16(off, Math.round(Math.max(-1, Math.min(1, ch1[i])) * 32767), true); off += 2;
  }
  return new Blob([ab], { type: "audio/wav" });
}

export function ScorePanel({ audioAnalysisEnabled, api, language, fileId: activeFileId, fileName: activeFileName }: ScorePanelProps) {
  const i = t(language ?? api.language);

  const [phase, setPhase] = React.useState<Phase>("idle");
  const [progress, setProgress] = React.useState<AnalysisProgress | null>(null);
  const [score, setScore] = React.useState<ScoreData | null>(null);
  const [error, setError] = React.useState<string>("");
  const [fileName, setFileName] = React.useState<string>("");
  const [settings, setSettings] = React.useState<AnalysisSettings>(DEFAULT_SETTINGS);
  const [bpmInput, setBpmInput] = React.useState("");

  const [exportMessage, setExportMessage] = React.useState("");
  const [exportError, setExportError] = React.useState("");


  const [hasDecodedAudio, setHasDecodedAudio] = React.useState(false);

  const job = React.useRef<AbortController | null>(null);
  React.useLayoutEffect(() => () => job.current?.abort(), []);
  const beginJob = React.useCallback(() => {
    job.current?.abort();
    job.current = new AbortController();
    return job.current.signal;
  }, []);

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  // Raw decoded audio (always the original file audio)
  const audioRef = React.useRef<AudioBuffer | null>(null);

  // Demucs state: all 6 stems cached after a single separateAll() run
  const demucsBufferRef = React.useRef<AudioBuffer | null>(null);
  const stemBuffers = React.useRef<Map<StemName, AudioBuffer>>(new Map());
  const [scoreStem, setScoreStem] = React.useState<StemName | null>(null);
  const [demucsStem, setDemucsStem] = React.useState<StemName | null>(null);
  const [demucsDone, setDemucsDone] = React.useState(false);
  const [demucsWorkers, setDemucsWorkers] = React.useState(DEFAULT_NUM_WORKERS);
  const [demucsRunning, setDemucsRunning] = React.useState(false);
  const [demucsProgress, setDemucsProgress] = React.useState(0);
  const [demucsError, setDemucsError] = React.useState("");
  const stemPlaybackRef = React.useRef<{ ctx: AudioContext; src: AudioBufferSourceNode } | null>(null);
  const [stemPlaying, setStemPlaying] = React.useState(false);

  const sourceBase = (fileName || activeFileName || "score").replace(/\.[^.]+$/, "") || "score";
  const exportBase = sourceBase + (scoreStem ? "_" + scoreStem : "");

  /** Use the stem selected at analysis time, even if the user later switches stems. */
  const saveScoreToVault = React.useCallback(async (data: ScoreData) => {
    const stemSuffix = demucsStem ? `_${demucsStem}` : "";
    await api.files.createFile(`${sourceBase}${stemSuffix}.audioscore`, JSON.stringify(data));
  }, [sourceBase, demucsStem, api.files]);

  // Load settings on mount
  React.useEffect(() => {
    let current = true;
    const apply = (saved: unknown) => {
      if (current && saved && typeof saved === "object") {
        setSettings({ ...DEFAULT_SETTINGS, ...saved });
      }
    };
    const unsubscribe = api.onSettingsChange?.(apply);
    void api.storage.get("analysisSettings").then(apply).catch(error => {
      if (current) console.warn("[Audio Score] Settings unavailable", error);
    });
    return () => { current = false; unsubscribe?.(); };
  }, [api]);

  const AUDIO_EXTS = /\.(mp3|wav|ogg|flac|aac|m4a|webm|wma)$/i;

  // Whether the currently open file is an audio file
  const isCurrentFileAudio = !!(activeFileId && activeFileName && AUDIO_EXTS.test(activeFileName));

  // Auto-load if the currently open file is a .audioscore or .mid
  React.useEffect(() => {
    if (!activeFileId || !activeFileName) return;
    const isMidi = /\.midi?$/i.test(activeFileName);
    if (!isMidi && !/\.audioscore$/i.test(activeFileName)) return;

    const request = new AbortController();
    const { signal } = request;
    setPhase("loading");
    setError("");
    void (async () => {
      try {
        let parsed: ScoreData;
        if (isMidi) {
          const { parseMidi } = await import("../core/midiImport");
          parsed = parseMidi(new Uint8Array(await api.files.readBinary(activeFileId)));
        } else {
          const text = await api.files.readFile(activeFileId);
          parsed = parseAudioScore(text);
        }
        if (signal.aborted) return;
        setScore(withChordNames(parsed));
        setScoreStem(null);
        setFileName(activeFileName);
        setPhase("done");
      } catch (err) {
        if (signal.aborted) return;
        setScore(null);
        setError(err instanceof Error ? err.message : String(err));
        setPhase("error");
      }
    })();
    return () => request.abort();
  }, [activeFileId, activeFileName, api]);

  const { setState } = useStore();

  // Stop stem playback when stem selection changes
  React.useEffect(() => {
    return () => {
      if (stemPlaybackRef.current) {
        stemPlaybackRef.current.src.onended = null;
        stemPlaybackRef.current.src.stop();
        void stemPlaybackRef.current.ctx.close();
        stemPlaybackRef.current = null;
        setStemPlaying(false);
      }
    };
  }, [demucsStem]);

  // Publish the score and its export name together to this tab.
  React.useEffect(() => {
    setState({ score, chordAnnotations: score?.chordAnnotations ?? [], exportBase });
  }, [score, exportBase, setState]);

  const progressLabel = (p: AnalysisProgress): string => {
    const labels: Record<AnalysisProgress["stage"], string> = {
      decoding: i.stageDecoding,
      loading_demucs: i.stageLoadingDemucs,
      separating: i.stageSeparating,
      loading_model: i.stageLoadingModel,
      loading_ort: i.stageLoadingOrt,
      pitch: i.stagePitch,
      quantizing: i.stageQuantizing,
      done: i.stageDone,
    };
    return labels[p.stage] ?? "";
  };

  /**
   * Ensure audio is decoded. For vault files, fetch and decode on demand.
   * Returns the AudioBuffer or null on failure.
   */
  const ensureAudioDecoded = React.useCallback(async (signal: AbortSignal): Promise<AudioBuffer | null> => {
    if (audioRef.current) return audioRef.current;
    if (!activeFileId || !activeFileName) return null;
    const buf = await api.files.readBinary(activeFileId);
    signal.throwIfAborted();
    const audioCtx = new AudioContext();
    try {
      const audioBuffer = await audioCtx.decodeAudioData(buf);
      signal.throwIfAborted();
      audioRef.current = audioBuffer;
      setHasDecodedAudio(true);
      setFileName(activeFileName);
      return audioBuffer;
    } finally {
      await audioCtx.close();
    }
  }, [activeFileId, activeFileName, api]);

  /**
   * Run pitch detection and build score.
   * Uses the Demucs-separated buffer if available, otherwise the raw audio.
   */
  const runAnalysis = React.useCallback(async () => {
    if (!audioAnalysisEnabled) return;
    const signal = beginJob();
    setExportError("");
    setPhase("analyzing");
    setError("");
    setScore(null);

    try {
      const bpmOverride = bpmInput ? Number(bpmInput) : settings.bpmOverride;
      if (!Number.isFinite(bpmOverride) || (bpmOverride !== 0 && bpmOverride < 4) || bpmOverride > 300) {
        throw new Error(i.bpmOverrideHint);
      }
      setProgress({ stage: "decoding", percent: 0 });
      const decoded = await ensureAudioDecoded(signal);
      signal.throwIfAborted();
      if (!decoded) { setPhase("error"); setError(i.errorNoAudio); return; }
      const analysisBuffer = demucsBufferRef.current ?? decoded;
      let notes;
      if (settings.detectorType === "piano_transcription") {
        setProgress({ stage: "loading_ort", percent: 5 });
        const { detectPitchPianoTranscription } = await import("../core/pianoTranscriptionService");
        notes = await detectPitchPianoTranscription(
          analysisBuffer,
          (assetName) => api.assets.fetch(assetName),
          (pct) => !signal.aborted && setProgress({ stage: "pitch", percent: 10 + pct * 0.75 }),
          undefined, signal,
        );
      } else {
        setProgress({ stage: "loading_model", percent: 10 });
        const { detectPitchBasicPitch } = await import("../core/basicPitchDetector");
        notes = await detectPitchBasicPitch(
          analysisBuffer,
          (pct) => !signal.aborted && setProgress({ stage: "pitch", percent: 10 + pct * 0.75 }),
          settings.onsetThreshold,
          settings.frameThreshold,
          undefined, signal,
        );
      }

      signal.throwIfAborted();
      setProgress({ stage: "quantizing", percent: 85 });
      await new Promise((r) => window.setTimeout(r, 0));

      signal.throwIfAborted();
      const scoreData = withChordNames(buildScoreFromNotes(notes, { ...settings, bpmOverride }));

      setProgress({ stage: "done", percent: 100 });
      setScore(scoreData);
      setScoreStem(demucsStem);
      setPhase("done");

      // Create a new file in the vault once analysis has completed.
      await saveScoreToVault(scoreData).catch(err => !signal.aborted && setExportError(`${i.exportError}: ${err instanceof Error ? err.message : String(err)}`));

    } catch (err) {
      if (signal.aborted) return;
      const msg = err instanceof Error ? err.message : String(err);
      setError(`${i.errorAnalysis}: ${msg}`);
      setPhase("error");
    }
  }, [beginJob, audioAnalysisEnabled, settings, bpmInput, i, api, demucsStem, saveScoreToVault, ensureAudioDecoded]);

  /**
   * Run Demucs separateAll to get all 6 stems at once.
   * Default analysis stem is "piano".
   */
  const handleDemucsRun = React.useCallback(async () => {
    if (!audioAnalysisEnabled || demucsRunning) return;
    const signal = beginJob();
    setDemucsRunning(true);
    setDemucsProgress(0);
    setDemucsError("");
    demucsBufferRef.current = null;
    stemBuffers.current.clear();
    setDemucsDone(false);
    setDemucsStem(null);

    try {
      const decoded = await ensureAudioDecoded(signal);
      signal.throwIfAborted();
      if (!decoded) { setDemucsRunning(false); setDemucsError(i.errorNoAudio); return; }
      const all = await separateAll(
        decoded,
        (assetName) => api.assets.fetch(assetName),
        (p) => {
          if (signal.aborted) return;
          if (p.stage === "downloading_wasm")       setDemucsProgress(p.percent * 0.1);
          else if (p.stage === "downloading_model") setDemucsProgress(10 + p.percent * 0.3);
          else if (p.stage === "initializing")      setDemucsProgress(40 + p.percent * 0.1);
          else                                      setDemucsProgress(50 + p.percent * 0.5);
        },
        demucsWorkers, signal,
      );
      signal.throwIfAborted();
      for (const [name, buf] of Object.entries(all)) {
        stemBuffers.current.set(name as StemName, buf);
      }
      setDemucsStem(DEFAULT_ANALYSIS_STEM);
      demucsBufferRef.current = all[DEFAULT_ANALYSIS_STEM];
      setDemucsDone(true);
      if (DEFAULT_ANALYSIS_STEM === "piano") {
        setSettings((prev) => ({ ...prev, detectorType: "piano_transcription" }));
      }
    } catch (err) {
      if (!signal.aborted) setDemucsError(err instanceof Error ? err.message : String(err));
    } finally {
      if (job.current?.signal === signal) {
        setDemucsRunning(false);
        setDemucsProgress(0);
      }
    }
  }, [beginJob, audioAnalysisEnabled, demucsRunning, api.assets, demucsWorkers, ensureAudioDecoded, i]);

  /**
   * Handle file input change — decode only, don't analyze yet.
   */
  const loadFile = React.useCallback(
    async (file: File) => {
      if (phase === "analyzing" || demucsRunning) return;
      const signal = beginJob();
      setPhase("loading");
      setExportError("");
      setExportMessage("");
      setError("");
      setScore(null);
      setScoreStem(null);
      setFileName(file.name);
      setBpmInput("");
      audioRef.current = null;
      demucsBufferRef.current = null;
      stemBuffers.current.clear();
      setHasDecodedAudio(false);
      setDemucsStem(null);
      setDemucsDone(false);
      setDemucsError("");

      const isMidi = /\.midi?$/i.test(file.name);
      const isScore = /\.audioscore$/i.test(file.name);
      try {
        if (isMidi || isScore) {
          const parsed = isMidi
            ? (await import("../core/midiImport")).parseMidi(new Uint8Array(await file.arrayBuffer()))
            : parseAudioScore(await file.text());
          signal.throwIfAborted();
          setScore(withChordNames(parsed));
          setPhase("done");
          return;
        }
        if (!audioAnalysisEnabled) throw new Error(i.mobileHint);
        const bytes = await file.arrayBuffer();
        signal.throwIfAborted();
        const ctx = new AudioContext();
        try {
          const audio = await ctx.decodeAudioData(bytes);
          signal.throwIfAborted();
          audioRef.current = audio;
          setHasDecodedAudio(true);
          setPhase("loaded");
        } finally {
          await ctx.close();
        }
      } catch (err) {
        if (signal.aborted) return;
        const message = err instanceof Error ? err.message : String(err);
        setError(isScore || isMidi || !audioAnalysisEnabled ? message : `${i.errorDecode}: ${message}`);
        setPhase("error");
      }
    },
    [audioAnalysisEnabled, beginJob, i, phase, demucsRunning]
  );

  const handleFileChange = React.useCallback(
    (e: TargetedEvent<HTMLInputElement>) => {
      const file = e.currentTarget.files?.[0];
      if (file) void loadFile(file);
      e.currentTarget.value = "";
    },
    [loadFile]
  );

  const handleDrop = React.useCallback(
    (e: TargetedDragEvent<HTMLDivElement>) => {
      e.preventDefault();
      e.stopPropagation();
      const file = e.dataTransfer?.files[0];
      if (file) void loadFile(file);
    },
    [loadFile]
  );

  const handleDragOver = React.useCallback((e: TargetedDragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // Show success message for 3 seconds
  const showExportSuccess = React.useCallback((msg: string) => {
    setExportMessage(msg);
    window.setTimeout(() => setExportMessage(""), 3000);
  }, []);

  // Show error message
  const showExportError = React.useCallback((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    setExportError(`${i.exportError}: ${msg}`);
    window.setTimeout(() => setExportError(""), 5000);
  }, [i]);

  /** Build MIDI data from current score. */
  const buildMidi = React.useCallback(() => {
    if (!score) return null;
    const midiData: Uint8Array = exportScoreToMidi(score);
    return { midiData, name: `${exportBase}.mid` };
  }, [score, exportBase]);

  const saveMidi = React.useCallback(async () => {
    try {
      const result = buildMidi();
      if (!result) return;
      showExportSuccess(i.midiSaving);
      const buf = result.midiData.buffer.slice(result.midiData.byteOffset, result.midiData.byteOffset + result.midiData.byteLength) as ArrayBuffer;
      await api.files.createFile(result.name, buf);
      showExportSuccess(i.midiExportSuccess);
    } catch (err) { showExportError(err); }
  }, [buildMidi, api.files, i, showExportSuccess, showExportError]);

  /**
   * Export the selected stem as a WAV file (from cached buffers).
   */
  const handleStemExport = React.useCallback(async () => {
    if (!demucsStem) return;
    const cached = stemBuffers.current.get(demucsStem);
    if (!cached) return;
    const baseName = fileName ? fileName.replace(/\.[^.]+$/, "") : "audio";
    const name = `${baseName}_${demucsStem}.wav`;
    try {
      const blob = audioBufferToWav(cached);
      await api.files.createFile(name, await blob.arrayBuffer());
    } catch (err) {
      showExportError(err);
    }
  }, [fileName, demucsStem, api.files, showExportError]);

  /**
   * Play/stop the selected stem audio directly.
   */
  const handleStemPlayStop = React.useCallback(() => {
    if (stemPlaying && stemPlaybackRef.current) {
      stemPlaybackRef.current.src.onended = null;
      stemPlaybackRef.current.src.stop();
      void stemPlaybackRef.current.ctx.close();
      stemPlaybackRef.current = null;
      setStemPlaying(false);
      return;
    }
    if (!demucsStem) return;
    const buf = stemBuffers.current.get(demucsStem);
    if (!buf) return;
    const ctx = new AudioContext();
    const src = ctx.createBufferSource();
    src.buffer = buf;
    src.connect(ctx.destination);
    src.start();
    stemPlaybackRef.current = { ctx, src };
    setStemPlaying(true);
    src.onended = () => {
      void ctx.close();
      stemPlaybackRef.current = null;
      setStemPlaying(false);
    };
  }, [stemPlaying, demucsStem]);

  // Count total notes
  const totalNotes = score
    ? score.measures.reduce((sum, m) => sum + m.notes.filter(n => n.midi >= 0 && !n.continuation).length, 0)
    : 0;

  // Whether we have an audio source to work with
  const hasAudioSource = phase === "loaded" || phase === "analyzing" || hasDecodedAudio || isCurrentFileAudio || demucsDone;


  const showFilePicker = audioAnalysisEnabled ? !hasAudioSource && !activeFileId : !activeFileId || isCurrentFileAudio;

  return (
    <div
      className="audio-score-container"
      onDrop={activeFileId ? undefined : handleDrop}
      onDragOver={activeFileId ? undefined : handleDragOver}
    >
      <div className="audio-score-panel">
        {/* Header */}
        <div className="audio-score-header">
          <h2>{i.pluginName}</h2>
          <button type="button" className="audio-score-btn audio-score-btn-sm"
            onClick={() => api.openGuide()} aria-haspopup="dialog">
            {i.guide}
          </button>
        </div>

        {/* Hidden file input (always present) */}
        <input
          ref={fileInputRef}
          type="file"
          accept={audioAnalysisEnabled ? "audio/*,.mid,.midi,.audioscore" : ".mid,.midi,.audioscore"}
          onChange={handleFileChange}
          hidden
        />

        {/* File picker — shown when no audio source is available */}
        {showFilePicker && (
          <div className="audio-score-input-section">
            <button
              className="audio-score-btn mod-cta audio-score-load-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={demucsRunning}
            >
              {audioAnalysisEnabled ? i.loadFile : i.openScore}
            </button>
            <p className="audio-score-hint">{audioAnalysisEnabled ? i.orDragDrop : i.mobileHint}</p>
          </div>
        )}

        {/* Audio source card — unified UI for vault file or loaded file */}
        {audioAnalysisEnabled && hasAudioSource && (
          <div className="audio-score-source-card">
            {/* File name */}
            <div className="audio-score-source-header">
              <span className="audio-score-source-name">{isCurrentFileAudio ? activeFileName : fileName}</span>
              {!activeFileId && <button
                className="audio-score-btn audio-score-btn-sm"
                onClick={() => fileInputRef.current?.click()}
                disabled={phase === "analyzing" || demucsRunning}
              >
                {i.loadFile}
              </button>}
            </div>

            {/* BPM override */}
            <div className="audio-score-bpm-row">
              <label className="audio-score-bpm-label">{i.bpmOverride}</label>
              <input
                type="number"
                className="audio-score-bpm-input"
                placeholder={i.bpmOverrideHint}
                value={bpmInput}
                min={0}
                max={300}
                onChange={(e) => setBpmInput(e.currentTarget.value)}
                disabled={phase === "analyzing" || demucsRunning}
              />
            </div>

            {/* Source separation */}
            {!demucsDone && (
              <div className="audio-score-sep-row">
                <div className="audio-score-workers-row">
                  <label className="audio-score-workers-label">Workers</label>
                  <select
                    className="audio-score-workers-select"
                    value={demucsWorkers}
                    onChange={(e) => setDemucsWorkers(Number(e.currentTarget.value))}
                    disabled={demucsRunning}
                  >
                    {[1, 2].map((n) => (
                      <option key={n} value={n}>{n}</option>
                    ))}
                  </select>
                </div>
                <button
                  className={`audio-score-btn mod-cta audio-score-load-btn${demucsRunning ? " is-loading" : ""}`}
                  onClick={() => void handleDemucsRun()}
                  disabled={demucsRunning || phase === "analyzing"}
                >
                  {demucsRunning ? i.stageSeparating : i.sourceSeparation}
                </button>
              </div>
            )}
            {demucsRunning && (
              <div className="audio-score-progress">
                <div className="audio-score-progress-bar">
                  <div className="audio-score-progress-fill" style={{ width: `${demucsProgress}%` }} />
                </div>
              </div>
            )}
            {demucsError && <div className="audio-score-error">{demucsError}</div>}

            {/* After separation: stem selector + Download / Play */}
            {demucsDone && (
              <>
                <div className="audio-score-stem-grid">
                  {STEM_NAMES.map((stem) => (
                    <button
                      key={stem}
                      className={`audio-score-stem-btn${demucsStem === stem ? " is-selected" : ""}`}
                      disabled={phase === "analyzing"}
                      onClick={() => {
                        setDemucsStem(stem);
                        demucsBufferRef.current = stemBuffers.current.get(stem) ?? null;
                        if (stem === "piano") {
                          setSettings((prev) => ({ ...prev, detectorType: "piano_transcription" }));
                        } else if (settings.detectorType === "piano_transcription") {
                          setSettings((prev) => ({ ...prev, detectorType: "basic_pitch" }));
                        }
                      }}
                    >
                      <span className="audio-score-stem-name">{stem}</span>
                    </button>
                  ))}
                </div>
                <div className="audio-score-demucs-actions">
                  <button
                    className="audio-score-btn"
                    onClick={() => void handleStemExport()}
                    disabled={!demucsStem}
                  >
                    {i.midiSaveVault}
                  </button>
                  <button
                    className="audio-score-btn"
                    onClick={handleStemPlayStop}
                    disabled={!demucsStem}
                  >
                    {stemPlaying ? i.stop : i.play}
                  </button>
                </div>
                <p className="audio-score-hint">{i.stemVaultHint}</p>
              </>
            )}

            {/* Detector + Analyze */}
            <div className="audio-score-analyze-section">
              <label className="audio-score-model-label">{i.detectorType}</label>
              <select
                className="audio-score-model-select"
                value={settings.detectorType}
                onChange={(e) => {
                  const detectorType = e.currentTarget.value as AnalysisSettings["detectorType"];
                  setSettings(prev => ({ ...prev, detectorType }));
                }}
                disabled={phase === "analyzing" || demucsRunning}
              >
                <option value="basic_pitch">{i.detectorBasicPitch}</option>
                <option value="piano_transcription">{i.detectorPianoTranscription}</option>
              </select>
              <button
                className="audio-score-btn mod-cta audio-score-load-btn"
                onClick={() => void runAnalysis()}
                disabled={phase === "analyzing" || demucsRunning}
              >
                {phase === "analyzing" ? i.analyzing : i.analyze}
              </button>
            </div>
          </div>
        )}

        {(phase === "analyzing" || demucsRunning) && (
          <button className="audio-score-btn" onClick={() => {
            job.current?.abort();
            setDemucsRunning(false);
            if (phase === "analyzing") setPhase(audioRef.current ? "loaded" : "idle");
          }}>{i.abort}</button>
        )}

        {/* Progress */}
        {phase === "analyzing" && progress && (
          <div className="audio-score-progress">
            <div className="audio-score-progress-bar">
              <div
                className="audio-score-progress-fill"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
            <span className="audio-score-progress-label">
              {progressLabel(progress)}
            </span>
          </div>
        )}

        {/* Error */}
        {exportError && <div className="audio-score-ai-error">{exportError}</div>}
        {phase === "error" && error && (
          <div className="audio-score-error">{error}</div>
        )}

        {/* Score info */}
        {score && phase === "done" && (
          <>
            <div className="audio-score-info">
              <div className="audio-score-info-grid">
                <span className="audio-score-info-label">{i.bpm}:</span>
                <span>{score.bpm}</span>
                <span className="audio-score-info-label">{i.key}:</span>
                <span>
                  {score.key.root} {score.key.mode}
                </span>
                <span className="audio-score-info-label">{i.clef}:</span>
                <span>{score.clef === "treble" ? i.treble : i.bass}</span>
                <span className="audio-score-info-label">{i.totalNotes}:</span>
                <span>{totalNotes}</span>
                <span className="audio-score-info-label">{i.measures}:</span>
                <span>{score.measures.length}</span>
                <span className="audio-score-info-label">{i.duration}:</span>
                <span>{score.totalDuration.toFixed(1)}s</span>
              </div>
            </div>

            {totalNotes === 0 && (
              <div className="audio-score-no-notes">{i.noNotes}</div>
            )}

            {/* Actions */}
            {totalNotes > 0 && (
              <>
                <div className="audio-score-actions">
                  <button className="audio-score-btn" onClick={() => void saveMidi()}>
                    {i.saveVaultMidi}
                  </button>
                  <button className="audio-score-btn" onClick={() => {
                    void api.files.createFile(`${exportBase}.txt`, scoreToText(score)).catch(showExportError);
                  }}>{i.textExport}</button>
                </div>
                {exportMessage && <div className="audio-score-ai-msg">{exportMessage}</div>}
              </>
            )}

          </>
        )}

      </div>

    </div>
  );
}

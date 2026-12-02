/**
 * Main sidebar panel for Audio Score plugin.
 * Handles audio file loading, analysis pipeline, and score display.
 */

import * as React from "react";
import { parseAudioScore } from "../core/scoreParser";
import { ScoreData, AnalysisSettings, AnalysisProgress, DEFAULT_SETTINGS, StemName } from "../types";
import { detectPitchBasicPitch } from "../core/basicPitchDetector";
import { separateAll, STEM_NAMES, DEFAULT_NUM_WORKERS } from "../core/demucsService";
import { buildScoreFromNotes } from "../core/noteSegmenter";
import { t } from "../i18n";
import type { ChordAnnotation } from "../types";
import { useStore } from "../store";

interface PluginAPI {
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

export function ScorePanel({ api, language, fileId: activeFileId, fileName: activeFileName }: ScorePanelProps) {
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
  const [chordAnnotations, setChordAnnotations] = React.useState<ChordAnnotation[]>([]);


  const [hasDecodedAudio, setHasDecodedAudio] = React.useState(false);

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

  /** Save the analysis using the active host’s file API. */
  const saveScoreToVault = React.useCallback(async (data: ScoreData) => {
    const sourceName = fileName || activeFileName || "score";
    const baseName = sourceName.replace(/\.[^.]+$/, "");
    const stemSuffix = demucsStem ? `_${demucsStem}` : "";
    const json = JSON.stringify(data);
    await api.files.createFile(`${baseName}${stemSuffix}.audioscore`, json);
  }, [fileName, activeFileName, demucsStem, api.files]);

  // Load settings on mount
  React.useEffect(() => {
    let current = true;
    const apply = (saved: unknown) => {
      if (current && saved && typeof saved === "object") {
        setSettings({ ...DEFAULT_SETTINGS, ...saved });
      }
    };
    const unsubscribe = api.onSettingsChange?.(apply);
    void api.storage.get("analysisSettings").then(apply);
    return () => { current = false; unsubscribe?.(); };
  }, [api]);

  const AUDIO_EXTS = /\.(mp3|wav|ogg|flac|aac|m4a|webm|wma)$/i;

  // Whether the currently open file is an audio file
  const isCurrentFileAudio = !!(activeFileId && activeFileName && AUDIO_EXTS.test(activeFileName));

  // Reset when a non-target file is opened (e.g. .md, .txt)
  React.useEffect(() => {
    if (!activeFileId || !activeFileName) return;
    const isAudioScore = activeFileName.endsWith(".audioscore");
    const isMidi = activeFileName.endsWith(".mid") || activeFileName.endsWith(".midi");
    const isAudio = AUDIO_EXTS.test(activeFileName);
    if (!isAudioScore && !isMidi && !isAudio) {
      setScore(null);
      setChordAnnotations([]);
      setPhase("idle");
      setError("");
    }
  }, [activeFileId, activeFileName]);

  // Auto-load if the currently open file is a .audioscore or .mid
  React.useEffect(() => {
    if (!activeFileId || !activeFileName) return;
    const isMidi = /\.midi?$/i.test(activeFileName);
    if (!isMidi && !/\.audioscore$/i.test(activeFileName)) return;

    let cancelled = false;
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
        if (cancelled) return;
        setScore(parsed);
        setScoreStem(null);
        setChordAnnotations(parsed.chordAnnotations ?? []);
        setFileName(activeFileName);
        setPhase("done");
      } catch (err) {
        if (cancelled) return;
        setScore(null);
        setError(err instanceof Error ? err.message : String(err));
        setPhase("error");
      }
    })();
    return () => { cancelled = true; };
  }, [activeFileId, activeFileName, api]);

  const { setState } = useStore();

  // Stop stem playback when stem selection changes
  React.useEffect(() => {
    return () => {
      if (stemPlaybackRef.current) {
        stemPlaybackRef.current.src.onended = null;
        stemPlaybackRef.current.src.stop();
        stemPlaybackRef.current.ctx.close();
        stemPlaybackRef.current = null;
        setStemPlaying(false);
      }
    };
  }, [demucsStem]);

  // Sync score, chordAnnotations, and fileName to shared store for main view
  React.useEffect(() => { setState({ score }); }, [score]);
  React.useEffect(() => { setState({ chordAnnotations }); }, [chordAnnotations]);
  React.useEffect(() => { setState({ fileName }); }, [fileName]);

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
   * Decode an ArrayBuffer to AudioBuffer and enter "loaded" state.
   * Does NOT run analysis — user triggers that separately.
   */
  const decodeAudio = React.useCallback(
    async (arrayBuffer: ArrayBuffer, name: string) => {
      setPhase("loading");
      setError("");
      setFileName(name);
      setScore(null);
      setChordAnnotations([]);
      audioRef.current = null;
      setHasDecodedAudio(false);
      demucsBufferRef.current = null;
      stemBuffers.current.clear();
      setDemucsStem(null);
      setDemucsDone(false);
      setDemucsError("");

      const audioCtx = new AudioContext();
      try {
        const audioBuffer = await audioCtx.decodeAudioData(arrayBuffer);
        audioRef.current = audioBuffer;
        setHasDecodedAudio(true);
        setPhase("loaded");
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        setError(`${i.errorDecode}: ${msg}`);
        setPhase("error");
      } finally {
        await audioCtx.close();
      }
    },
    [i],
  );

  /**
   * Ensure audio is decoded. For vault files, fetch and decode on demand.
   * Returns the AudioBuffer or null on failure.
   */
  const ensureAudioDecoded = React.useCallback(async (): Promise<AudioBuffer | null> => {
    if (audioRef.current) return audioRef.current;
    if (!activeFileId || !activeFileName) return null;
    const buf = await api.files.readBinary(activeFileId);
    const audioCtx = new AudioContext();
    try {
      const audioBuffer = await audioCtx.decodeAudioData(buf);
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
    setPhase("analyzing");
    setError("");
    setScore(null);

    try {
      setProgress({ stage: "decoding", percent: 0 });
      const decoded = await ensureAudioDecoded();
      if (!decoded) { setPhase("error"); setError(i.errorNoAudio); return; }
      const analysisBuffer = demucsBufferRef.current ?? decoded;
      let notes;
      if (settings.detectorType === "piano_transcription") {
        setProgress({ stage: "loading_ort", percent: 5 });
        const { detectPitchPianoTranscription } = await import("../core/pianoTranscriptionService");
        notes = await detectPitchPianoTranscription(
          analysisBuffer,
          (assetName) => api.assets.fetch(assetName),
          (pct) => setProgress({ stage: "pitch", percent: 10 + pct * 0.75 }),
        );
      } else {
        setProgress({ stage: "loading_model", percent: 10 });
        notes = await detectPitchBasicPitch(
          analysisBuffer,
          (pct) => setProgress({ stage: "pitch", percent: 10 + pct * 0.75 }),
          settings.onsetThreshold,
          settings.frameThreshold,
        );
      }

      setProgress({ stage: "quantizing", percent: 85 });
      await new Promise((r) => setTimeout(r, 0));

      const bpmOverride = bpmInput ? parseInt(bpmInput, 10) || 0 : 0;
      const scoreData = buildScoreFromNotes(notes, { ...settings, bpmOverride });

      setProgress({ stage: "done", percent: 100 });
      setScore(scoreData);
      setScoreStem(demucsStem);
      setChordAnnotations([]);
      setPhase("done");

      // Save immediately so file appears in FileTree
      await saveScoreToVault(scoreData).catch(err => setExportError(`${i.exportError}: ${err instanceof Error ? err.message : String(err)}`));

    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setError(`${i.errorAnalysis}: ${msg}`);
      setPhase("error");
    }
  }, [settings, bpmInput, i, api, demucsStem, saveScoreToVault, ensureAudioDecoded]);

  /**
   * Run Demucs separateAll to get all 6 stems at once.
   * Default analysis stem is "piano".
   */
  const handleDemucsRun = React.useCallback(async () => {
    if (demucsRunning) return;
    setDemucsRunning(true);
    setDemucsProgress(0);
    setDemucsError("");
    demucsBufferRef.current = null;
    stemBuffers.current.clear();
    setDemucsDone(false);
    setDemucsStem(null);

    try {
      const decoded = await ensureAudioDecoded();
      if (!decoded) { setDemucsRunning(false); setDemucsError(i.errorNoAudio); return; }
      const all = await separateAll(
        decoded,
        (assetName) => api.assets.fetch(assetName),
        (p) => {
          if (p.stage === "downloading_wasm")       setDemucsProgress(p.percent * 0.1);
          else if (p.stage === "downloading_model") setDemucsProgress(10 + p.percent * 0.3);
          else if (p.stage === "initializing")      setDemucsProgress(40 + p.percent * 0.1);
          else                                      setDemucsProgress(50 + p.percent * 0.5);
        },
        demucsWorkers,
      );
      for (const [name, buf] of Object.entries(all)) {
        stemBuffers.current.set(name as StemName, buf);
      }
      setDemucsStem(DEFAULT_ANALYSIS_STEM);
      demucsBufferRef.current = all[DEFAULT_ANALYSIS_STEM];
      setDemucsDone(true);
      if (DEFAULT_ANALYSIS_STEM === "piano") {
        setSettings((prev) => ({ ...prev, detectorType: "piano_transcription" as any }));
      }
    } catch (err) {
      setDemucsError(err instanceof Error ? err.message : String(err));
    } finally {
      setDemucsRunning(false);
      setDemucsProgress(0);
    }
  }, [demucsRunning, api.assets, demucsWorkers, ensureAudioDecoded, i]);

  /**
   * Handle file input change — decode only, don't analyze yet.
   */
  const loadFile = React.useCallback(
    (file: File) => {
      if (phase === "analyzing" || demucsRunning) return;
      setExportError("");
      setError("");
      if (/\.midi?$/i.test(file.name)) {
        file.arrayBuffer().then(
          async (buf) => {
            try {
              audioRef.current = null;
              demucsBufferRef.current = null;
              stemBuffers.current.clear();
              setHasDecodedAudio(false);
              setDemucsStem(null);
              setDemucsDone(false);
              const { parseMidi } = await import("../core/midiImport");
              const parsed = parseMidi(new Uint8Array(buf));
              setScore(parsed);
              setScoreStem(null);
              setChordAnnotations([]);
              setFileName(file.name);
              setPhase("done");
            } catch (err) {
              setError(err instanceof Error ? err.message : String(err));
              setPhase("error");
            }
          },
          (err) => {
            setError(err instanceof Error ? err.message : String(err));
            setPhase("error");
          }
        );
        return;
      }
      file.arrayBuffer().then(
        (buf) => decodeAudio(buf, file.name),
        (err) => {
          setError(`${i.errorDecode}: ${err instanceof Error ? err.message : String(err)}`);
          setPhase("error");
        }
      );
    },
    [decodeAudio, i, phase, demucsRunning]
  );

  const handleFileChange = React.useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) loadFile(file);
    },
    [loadFile]
  );

  const handleDrop = React.useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const file = e.dataTransfer.files[0];
      if (file) loadFile(file);
    },
    [loadFile]
  );

  const handleDragOver = React.useCallback((e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
  }, []);

  // Show success message for 3 seconds
  const showExportSuccess = React.useCallback((msg: string) => {
    setExportMessage(msg);
    setTimeout(() => setExportMessage(""), 3000);
  }, []);

  // Show error message
  const showExportError = React.useCallback((err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    setExportError(`${i.exportError}: ${msg}`);
    setTimeout(() => setExportError(""), 5000);
  }, [i]);

  /** Build MIDI data from current score. */
  const buildMidi = React.useCallback(() => {
    if (!score) return null;
    const { exportScoreToMidi } = require("../core/midiExport");
    const midiData: Uint8Array = exportScoreToMidi(score);
    const baseName = fileName ? fileName.replace(/\.[^.]+$/, "") : "score";
    const stemSuffix = scoreStem ? `_${scoreStem}` : "";
    return { midiData, name: `${baseName}${stemSuffix}.mid` };
  }, [score, fileName, scoreStem]);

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
    const blob = audioBufferToWav(cached);
    try { await api.files.createFile(name, await blob.arrayBuffer()); }
    catch (err) { showExportError(err); }
  }, [fileName, demucsStem, api.files, showExportError]);

  /**
   * Play/stop the selected stem audio directly.
   */
  const handleStemPlayStop = React.useCallback(() => {
    if (stemPlaying && stemPlaybackRef.current) {
      stemPlaybackRef.current.src.onended = null;
      stemPlaybackRef.current.src.stop();
      stemPlaybackRef.current.ctx.close();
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
      ctx.close();
      stemPlaybackRef.current = null;
      setStemPlaying(false);
    };
  }, [stemPlaying, demucsStem]);

  // Count total notes
  const totalNotes = score
    ? score.measures.reduce((sum, m) => sum + m.notes.length, 0)
    : 0;

  // Whether we have an audio source to work with
  const hasAudioSource = phase === "loaded" || phase === "analyzing" || hasDecodedAudio || isCurrentFileAudio || demucsDone;

  // Hide Demucs on mobile (WASM OOM)
  const isMobile = /Android|iPhone|iPad|iPod/i.test(navigator.userAgent);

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
        </div>

        {/* Hidden file input (always present) */}
        <input
          ref={fileInputRef}
          type="file"
          accept="audio/*,.mid,.midi"
          onChange={handleFileChange}
          style={{ display: "none" }}
        />

        {/* File picker — shown when no audio source is available */}
        {!hasAudioSource && !activeFileId && (
          <div className="audio-score-input-section">
            <button
              className="audio-score-btn mod-cta audio-score-load-btn"
              onClick={() => fileInputRef.current?.click()}
              disabled={demucsRunning}
            >
              {i.loadFile}
            </button>
            <p className="audio-score-hint">{i.orDragDrop}</p>
          </div>
        )}

        {/* Audio source card — unified UI for vault file or loaded file */}
        {hasAudioSource && (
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
                onChange={(e) => setBpmInput(e.target.value)}
                disabled={phase === "analyzing" || demucsRunning}
              />
            </div>

            {/* Source separation (hidden on mobile) */}
            {!isMobile && (
              <>
                {!demucsDone && (
                  <div className="audio-score-sep-row">
                    <div className="audio-score-workers-row">
                      <label className="audio-score-workers-label">Workers</label>
                      <select
                        className="audio-score-workers-select"
                        value={demucsWorkers}
                        onChange={(e) => setDemucsWorkers(Number(e.target.value))}
                        disabled={demucsRunning}
                      >
                        {[1, 2].map((n) => (
                          <option key={n} value={n}>{n}</option>
                        ))}
                      </select>
                    </div>
                    <button
                      className={`audio-score-btn mod-cta audio-score-load-btn${demucsRunning ? " is-loading" : ""}`}
                      onClick={handleDemucsRun}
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
                              setSettings((prev) => ({ ...prev, detectorType: "piano_transcription" as any }));
                            } else if (settings.detectorType === "piano_transcription") {
                              setSettings((prev) => ({ ...prev, detectorType: "basic_pitch" as any }));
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
                        onClick={handleStemExport}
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
              </>
            )}

            {/* Detector + Analyze */}
            <div className="audio-score-analyze-section">
              <label className="audio-score-model-label">{i.detectorType}</label>
              <select
                className="audio-score-model-select"
                value={settings.detectorType}
                onChange={(e) => setSettings((prev) => ({ ...prev, detectorType: e.target.value as any }))}
                disabled={phase === "analyzing" || demucsRunning}
              >
                <option value="basic_pitch">{i.detectorBasicPitch}</option>
                <option value="piano_transcription">{i.detectorPianoTranscription}</option>
              </select>
              <button
                className="audio-score-btn mod-cta audio-score-load-btn"
                onClick={runAnalysis}
                disabled={phase === "analyzing" || demucsRunning}
              >
                {phase === "analyzing" ? i.analyzing : i.analyze}
              </button>
            </div>
          </div>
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
                  <button className="audio-score-btn" onClick={saveMidi}>
                    {i.saveVaultMidi}
                  </button>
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

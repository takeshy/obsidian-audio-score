/**
 * Main view for Audio Score plugin.
 * Displays score canvas.
 */

import type { TargetedMouseEvent } from "preact";
import * as React from "preact/compat";
import { useStore } from "../store";
import { renderScore, calculateSize, hitTestMeasure, RenderOptions } from "./ScoreRenderer";
import { exportScorePdf } from "./pdfExport";
import { t } from "../i18n";
import { measureSeconds } from "../core/musicTheory";
import { playScore, type PlaybackSound } from "../core/player";

interface MainViewProps {
  language?: string;
  savePdf: (name: string, content: ArrayBuffer) => Promise<unknown>;
}

export function MainView({ language, savePdf }: MainViewProps) {
  const i = t(language);
  const {
    setState, getState,
    score,
    chordAnnotations,
    exportBase,
    playbackHandle,
  } = useStore();

  const [saveMsg, setSaveMsg] = React.useState("");
  const [sound, setSound] = React.useState<PlaybackSound | "loading">("loading");
  const [pdfExporting, setPdfExporting] = React.useState(false);
  const containerRef = React.useRef<HTMLDivElement>(null);
  const canvasAreaRef = React.useRef<HTMLDivElement>(null);
  const canvasRef = React.useRef<HTMLCanvasElement>(null);
  const ownedPlaybackRef = React.useRef<ReturnType<typeof playScore> | null>(null);
  const [canvasWidth, setCanvasWidth] = React.useState(800);
  const [highlightMeasure, setHighlightMeasure] = React.useState(0);
  React.useEffect(() => () => {
    const handle = ownedPlaybackRef.current;
    handle?.stop();
    if (handle && getState().playbackHandle === handle) setState({ playbackHandle: null });
    ownedPlaybackRef.current = null;
  }, [score, getState, setState]);

  // Highlight current measure during playback
  React.useEffect(() => {
    if (!playbackHandle || !score || sound === "loading") {
      if (highlightMeasure !== 0) setHighlightMeasure(0);
      return;
    }
    const measureDuration = measureSeconds(score.bpm, score.beatsPerMeasure, score.beatUnit);
    const downbeat = score.downbeatOffset ?? 0;
    const starts = score.measures.map((m, index) => m.startTime ?? downbeat + index * measureDuration);
    let prevMeasure = -1;
    let rafId = 0;

    function tick() {
      if (!playbackHandle) return;
      const absTime = playbackHandle.getElapsed();
      if (absTime === null) return;
      let m = Math.max(1, prevMeasure);
      while (m < starts.length && starts[m] <= absTime + 1e-8) m++;
      if (m !== prevMeasure) {
        prevMeasure = m;
        setHighlightMeasure(m);
      }
      rafId = window.requestAnimationFrame(tick);
    }
    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, [playbackHandle, score, sound]);

  // Track canvas area width (excluding padding) via ResizeObserver
  React.useEffect(() => {
    const el = canvasAreaRef.current;
    if (!el) return;
    const ro = new ResizeObserver((entries) => {
      for (const entry of entries) {
        const w = entry.contentRect.width;
        if (w > 0) setCanvasWidth(w);
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, [!!score]);

  // Read CSS variables for dark mode colors
  const getColors = React.useCallback(() => {
    const style = getComputedStyle(containerRef.current ?? activeDocument.documentElement);
    return {
      bg: style.getPropertyValue("--as-bg-primary").trim() || "#ffffff",
      text: style.getPropertyValue("--as-text").trim() || "#1a1a1a",
      secondary: style.getPropertyValue("--as-text-secondary").trim() || "#666666",
      border: style.getPropertyValue("--as-border").trim() || "#d8d8da",
      accent: style.getPropertyValue("--as-accent").trim() || "#2563eb",
      muted: style.getPropertyValue("--as-text-muted").trim() || "#999999",
    };
  }, []);

  // Render score to canvas
  React.useEffect(() => {
    if (!score || !canvasRef.current) return;

    const canvas = canvasRef.current;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const colors = getColors();
    const dpr = window.devicePixelRatio || 1;

    // iOS Safari has a max canvas area of ~16.7 million pixels.
    // Reduce effective DPR when the canvas would exceed this limit.
    const MAX_CANVAS_AREA = 16_777_216;

    const opts: RenderOptions = {
      width: canvasWidth,
      backgroundColor: colors.bg,
      staffColor: colors.secondary,
      noteColor: colors.text,
      accentColor: colors.accent,
      chordAnnotations,
      highlightMeasure,
    };
    const size = calculateSize(score, opts);

    let effectiveDpr = dpr;
    if (size.width * dpr * size.height * dpr > MAX_CANVAS_AREA) {
      effectiveDpr = Math.sqrt(MAX_CANVAS_AREA / (size.width * size.height));
    }
    effectiveDpr = Math.min(effectiveDpr, 32760 / size.height);
    canvas.width = Math.floor(size.width * effectiveDpr);
    canvas.height = Math.floor(size.height * effectiveDpr);
    canvas.style.width = `${size.width}px`;
    canvas.style.height = `${size.height}px`;
    ctx.setTransform(effectiveDpr, 0, 0, effectiveDpr, 0, 0);

    renderScore(ctx, score, opts);
  }, [score, chordAnnotations, canvasWidth, getColors, highlightMeasure]);

  const startPlayback = React.useCallback((startMeasure?: number) => {
    playbackHandle?.stop();
    setSound("loading");
    const handle = playScore(score!, startMeasure, setSound);
    ownedPlaybackRef.current = handle;
    setState({ playbackHandle: handle });
    void handle.finished.then(() => {
      if (ownedPlaybackRef.current !== handle) return;
      ownedPlaybackRef.current = null;
      if (getState().playbackHandle === handle) {
        setState({ playbackHandle: null });
      }
    });
  }, [playbackHandle, score]);

  const handlePlayStop = React.useCallback(() => {
    if (playbackHandle) {
      playbackHandle.stop();
      ownedPlaybackRef.current = null;
      setState({ playbackHandle: null });
      return;
    }
    if (score) startPlayback();
  }, [playbackHandle, score, startPlayback]);

  // Canvas click → play from clicked measure
  const handleCanvasClick = React.useCallback(
    (e: TargetedMouseEvent<HTMLCanvasElement>) => {
      if (!score) return;
      const canvas = canvasRef.current;
      if (!canvas) return;
      const rect = canvas.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      const opts: RenderOptions = {
        width: canvasWidth,
        chordAnnotations,
      };
      const measure = hitTestMeasure(score, opts, x, y);
      if (measure != null) {
        startPlayback(measure);
      }
    },
    [score, canvasWidth, chordAnnotations, startPlayback],
  );

  // PDF export handler
  const handleSavePdf = React.useCallback(async () => {
    if (!score || pdfExporting) return;
    setPdfExporting(true);
    try {
      await exportScorePdf(score, exportBase, chordAnnotations, savePdf);
      setSaveMsg(i.savePdfSuccess);
      window.setTimeout(() => setSaveMsg(""), 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSaveMsg(`PDF export failed: ${msg}`);
      window.setTimeout(() => setSaveMsg(""), 5000);
    } finally {
      setPdfExporting(false);
    }
  }, [score, exportBase, chordAnnotations, i, pdfExporting, savePdf]);

  return (
    <div className="audio-score-main" ref={containerRef}>
      {!score ? (
        <div className="audio-score-main-empty">{i.mainViewEmpty}</div>
      ) : (
        <>
          {/* Toolbar */}
          <div className="audio-score-main-tabs">
            {playbackHandle && sound !== "piano" && (
              <span role="status" className="audio-score-playback-status">
                {sound === "loading" ? i.loadingPiano : sound === "unsaved" ? i.pianoUnsaved : i.pianoFallback}
              </span>
            )}
            <div className="audio-score-main-tab-spacer" />
            <button className="audio-score-btn" onClick={handlePlayStop}>
              {playbackHandle ? i.stop : i.play}
            </button>
            <button
              className="audio-score-btn"
              onClick={() => void handleSavePdf()}
              disabled={pdfExporting}
            >
              {i.savePdf}
            </button>
            {saveMsg && <span className="audio-score-export-msg">{saveMsg}</span>}
          </div>

          {/* Canvas area */}
          <div className="audio-score-main-canvas-area" ref={canvasAreaRef}>
            <canvas
              ref={canvasRef}
              className="audio-score-canvas"
              onClick={handleCanvasClick}
            />
          </div>
        </>
      )}
    </div>
  );
}

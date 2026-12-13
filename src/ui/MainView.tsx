/**
 * Main view for Audio Score plugin.
 * Displays score canvas.
 */

import * as React from "preact/compat";
import { useStore } from "../store";
import { defaultView, ScoreViewport, ViewControls } from "./ScoreViewport";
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
  const [view, setView] = React.useState(defaultView);
  const ownedPlaybackRef = React.useRef<ReturnType<typeof playScore> | null>(null);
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

  // PDF export handler
  const handleSavePdf = React.useCallback(async () => {
    if (!score || pdfExporting) return;
    setPdfExporting(true);
    try {
      await exportScorePdf(score, exportBase, chordAnnotations, savePdf, view.simplify);
      setSaveMsg(i.savePdfSuccess);
      window.setTimeout(() => setSaveMsg(""), 3000);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      setSaveMsg(`PDF export failed: ${msg}`);
      window.setTimeout(() => setSaveMsg(""), 5000);
    } finally {
      setPdfExporting(false);
    }
  }, [score, exportBase, chordAnnotations, i, pdfExporting, savePdf, view.simplify]);

  return (
    <div className="audio-score-main">
      {!score ? (
        <div className="audio-score-main-empty">{i.mainViewEmpty}</div>
      ) : (
        <>
          {/* Toolbar */}
          <div className="audio-score-main-tabs">
            <ViewControls i={i} view={view} change={setView} />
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

          <ScoreViewport score={score} view={view} chordAnnotations={chordAnnotations}
            highlight={highlightMeasure} play={startPlayback} />
        </>
      )}
    </div>
  );
}

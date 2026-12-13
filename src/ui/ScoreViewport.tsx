import * as React from "preact/compat";
import type { ScoreData, ChordAnnotation } from "../types";
import type { Translations } from "../i18n";
import { getSystemLayouts, measureAt } from "./scoreLayout";
import { renderSystems } from "./ScoreRenderer";

interface Settings {
  zoom: number;
  simplify: boolean;
  follow: boolean;
}

export const defaultView: Settings = { zoom: 100, simplify: true, follow: true };

export function ViewControls({ i, view, change }: {
  i: Translations; view: Settings; change: (next: Settings) => void;
}) {
  const { zoom, simplify, follow } = view;
  return (
    <div className="audio-score-view-controls">
      <div className="audio-score-zoom">
        <button aria-label={i.zoomOut} title={i.zoomOut} disabled={zoom <= 70}
          onClick={() => change({ ...view, zoom: zoom - 15 })}>−</button>
        <button aria-label={i.zoomReset} title={i.zoomReset}
          onClick={() => change({ ...view, zoom: 100 })}>{zoom}%</button>
        <button aria-label={i.zoomIn} title={i.zoomIn} disabled={zoom >= 175}
          onClick={() => change({ ...view, zoom: zoom + 15 })}>+</button>
      </div>
      <button aria-pressed={simplify} title={i.simplifyHint}
        onClick={() => change({ ...view, simplify: !simplify })}>{i.simplify}</button>
      <button aria-pressed={follow} title={i.followHint}
        onClick={() => change({ ...view, follow: !follow })}>{i.follow}</button>
    </div>
  );
}

interface ViewportProps {
  score: ScoreData;
  chordAnnotations?: ChordAnnotation[];
  view: Settings;
  highlight: number;
  play: (measure: number) => void;
}

// One viewport-sized backing store keeps long scores sharp even on mobile.
// The scrollable element represents the entire score in CSS pixels.
export function ScoreViewport({ score, chordAnnotations, view, highlight, play }: ViewportProps) {
  const area = React.useRef<HTMLDivElement>(null);
  const canvas = React.useRef<HTMLCanvasElement>(null);
  const [size, setSize] = React.useState({ width: 0, height: 0 });
  const scale = view.zoom / 100;
  React.useLayoutEffect(() => {
    const el = area.current!;
    const resize = () => setSize({ width: el.clientWidth, height: el.clientHeight });
    const observer = new ResizeObserver(resize);
    observer.observe(el);
    resize();
    return () => observer.disconnect();
  }, []);
  const layout = React.useMemo(() => {
    if (!size.width) return null;
    return getSystemLayouts(score, { width: size.width / scale, chordAnnotations, simplify: view.simplify });
  }, [score, chordAnnotations, size.width, scale, view.simplify]);

  const previous = React.useRef<{ layout: NonNullable<typeof layout>; scale: number; score: ScoreData } | null>(null);
  React.useLayoutEffect(() => {
    if (!layout) return;
    const el = area.current!;
    const old = previous.current;
    previous.current = { layout, scale, score };
    if (!old || score !== old.score) {
      el.scrollTop = el.scrollLeft = 0;
      return;
    }
    const anchor = old.layout.systems.find(row => (row.top + row.height) * old.scale > el.scrollTop + 1);
    const first = anchor?.bars[0].number;
    const target = layout.systems.find(row => row.bars.some(bar => bar.number === first));
    if (target) el.scrollTop = target.top * scale;
  }, [score, layout, scale]);

  React.useLayoutEffect(() => {
    if (!view.follow || !highlight || !layout) return;
    const el = area.current!;
    const row = layout.systems.find(s => s.bars.some(b => b.number === highlight));
    if (!row) return;
    const top = row.top * scale;
    if (top < el.scrollTop - 1 || top + row.height * scale > el.scrollTop + el.clientHeight + 1) {
      el.scrollTop = Math.max(0, top - Math.max(0, el.clientHeight - row.height * scale) * 0.2);
    }
    const bar = row.bars.find(b => b.number === highlight)!;
    const horizontal = scale * row.scaleX;
    if (bar.x * horizontal < el.scrollLeft || (bar.x + bar.width) * horizontal > el.scrollLeft + el.clientWidth) {
      el.scrollLeft = Math.max(0, (bar.x - 14) * horizontal);
    }
  }, [highlight, view.follow, layout, scale, size.height]);

  React.useLayoutEffect(() => {
    const el = area.current!;
    const surface = canvas.current!;
    const ctx = surface.getContext("2d");
    if (!ctx || !layout || !size.height) return;
    const dpr = Math.min(window.devicePixelRatio || 1, Math.sqrt(16_000_000 / (size.width * size.height)));
    const w = Math.floor(size.width * dpr), h = Math.floor(size.height * dpr);
    if (surface.width !== w) surface.width = w;
    if (surface.height !== h) surface.height = h;
    const style = getComputedStyle(el);
    const backgroundColor = style.getPropertyValue("--as-bg-primary").trim() || "#fff";
    const noteColor = style.getPropertyValue("--as-text").trim() || "#181a1f";
    const staffColor = style.getPropertyValue("--as-text-secondary").trim() || "#666";
    const accentColor = style.getPropertyValue("--as-accent").trim() || "#2563eb";
    const draw = () => {
      const top = el.scrollTop / scale;
      const bottom = top + size.height / scale;
      const rows = layout.systems.filter(row => row.top < bottom && row.top + row.height > top);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.fillStyle = backgroundColor;
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.translate(-el.scrollLeft, -el.scrollTop);
      ctx.scale(scale, scale);
      renderSystems(ctx, score, rows, {
        width: layout.canvasWidth, backgroundColor, noteColor, staffColor, accentColor, highlightMeasure: highlight,
      });
    };
    draw();
    el.addEventListener("scroll", draw, { passive: true });
    return () => el.removeEventListener("scroll", draw);
  }, [layout, scale, size, highlight, score]);

  return (
    <div className="audio-score-main-canvas-area" ref={area}>
      <div className="audio-score-page" style={{
        width: Math.round((layout?.canvasWidth ?? 0) * scale),
        height: Math.max(size.height, Math.ceil((layout?.height ?? 0) * scale)),
      }}>
        <canvas className="audio-score-canvas" ref={canvas} style={{ width: size.width, height: size.height }}
          onClick={event => {
            const el = area.current!;
            const rect = event.currentTarget.getBoundingClientRect();
            const x = (event.clientX - rect.left + el.scrollLeft) / scale;
            const y = (event.clientY - rect.top + el.scrollTop) / scale;
            const row = layout?.systems.find(s => y >= s.top && y < s.top + s.height);
            const measure = row && measureAt(row, x);
            if (measure != null) play(measure);
          }} />
      </div>
    </div>
  );
}

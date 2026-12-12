/**
 * PDF export for sheet music scores.
 * Renders one A4 page at a time, reusing a bounded canvas.
 */

import { PDFDocument, PDFPage } from "pdf-lib";
import { ScoreData } from "../types";
import { renderSystems, getSystemLayouts, RenderOptions } from "./ScoreRenderer";
import type { ChordAnnotation } from "../types";

/** A4 dimensions in mm */
const A4_W = 210;
const A4_H = 297;

/** Margins in mm */
const MARGIN_TOP = 15;
const MARGIN_BOTTOM = 15;
const MARGIN_LEFT = 10;
const MARGIN_RIGHT = 10;

/** Title area height in mm (first page only) */
const TITLE_HEIGHT = 12;

/** Target DPI for rendering */
const TARGET_DPI = 150;

/**
 * Render an A4 PDF and save it in the vault.
 */
export async function exportScorePdf(
  score: ScoreData,
  title: string,
  chordAnnotations: ChordAnnotation[],
  save: (name: string, content: ArrayBuffer) => Promise<unknown>,
): Promise<void> {
  // Printable area in mm
  const printW = A4_W - MARGIN_LEFT - MARGIN_RIGHT; // 190mm
  const printH = A4_H - MARGIN_TOP - MARGIN_BOTTOM; // 267mm

  // Convert mm to pixels at target DPI: px = mm / 25.4 * dpi
  const mmToPx = (mm: number) => (mm / 25.4) * TARGET_DPI;
  const canvasWidthPx = mmToPx(printW);

  // Get layout information at this width
  const renderOpts: RenderOptions = {
    width: canvasWidthPx,
    backgroundColor: "#ffffff",
    staffColor: "#333333",
    noteColor: "#000000",
    chordAnnotations: chordAnnotations ?? [],
  };

  const layout = getSystemLayouts(score, renderOpts);
  if (!layout.systems.length) throw new Error("Empty score");
  const canvas = createEl("canvas");
  canvas.width = Math.ceil(layout.canvasWidth);
  const ctx = canvas.getContext("2d");
  if (!ctx) throw new Error("Cannot create canvas context");

  const pdf = await PDFDocument.create();
  const points = (mm: number) => mm * 72 / 25.4;
  const pageSize: [number, number] = [points(A4_W), points(A4_H)];

  // Embed each raster immediately so decoded pixels need not stay in memory
  // until the entire document is serialized. PDF coordinates start at the bottom.
  async function addImage(page: PDFPage, image: HTMLCanvasElement, topMm: number) {
    const png = await pdf.embedPng(image.toDataURL("image/png"));
    await png.embed();
    const width = points(printW);
    const height = width * image.height / image.width;
    page.drawImage(png, {
      x: points(MARGIN_LEFT), y: page.getHeight() - points(topMm) - height, width, height,
    });
  }

  const step = layout.staffHeight + layout.systemGap;
  const top = Math.max(layout.topMargin, layout.systemGap / 2);
  const bottom = layout.staffHeight + layout.systemGap / 2;
  for (let first = 0; first < layout.systems.length;) {
    const sheet = pdf.addPage(pageSize);
    if (!first && title) {
      await addImage(sheet, renderTitleImage(title, canvas.width, TARGET_DPI), MARGIN_TOP);
    }
    const extra = !first && title ? TITLE_HEIGHT + 2 : 0;
    const available = mmToPx(printH - extra);
    const count = Math.max(1, 1 + Math.floor((available - top - bottom) / step));
    const page = layout.systems.slice(first, first + count)
      .map((system, i) => ({ ...system, y: top + i * step }));
    canvas.height = Math.ceil(page[page.length - 1].y + bottom);
    renderSystems(ctx, score, page, renderOpts);
    await addImage(sheet, canvas, MARGIN_TOP + extra);
    first += page.length;
  }
  canvas.width = canvas.height = 0;
  const bytes = await pdf.save();
  await save(`${title || "score"}.pdf`, bytes.slice().buffer);
}

/**
 * Render title text onto a small canvas so any Unicode (including CJK) is supported.
 */
function renderTitleImage(
  title: string,
  widthPx: number,
  dpi: number,
): HTMLCanvasElement {
  const fontSize = Math.round((14 / 72) * dpi); // 14pt at given DPI
  const padding = Math.round(fontSize * 0.5);
  const height = fontSize + padding * 2;

  const canvas = createEl("canvas");
  canvas.width = widthPx;
  canvas.height = height;
  const ctx = canvas.getContext("2d")!;

  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.fillStyle = "#000000";
  ctx.font = `bold ${fontSize}px sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  ctx.fillText(title, widthPx / 2, height / 2);

  return canvas;
}

import { exportToCanvas } from "@excalidraw/excalidraw";
import { rehydrateFilesForExport } from "./rehydrateFiles";

// Exports a drawing as PDF pages or PowerPoint slides: one per frame, in reading
// order (top to bottom, then left to right), or the whole drawing on one page
// when it has no frames. Pages are rendered as images, so the hand-drawn fonts
// look exactly as on the canvas.

type SceneElement = {
  id: string;
  type: string;
  x: number;
  y: number;
  width: number;
  height: number;
  isDeleted?: boolean;
  name?: string | null;
};

type ExportApi = {
  getSceneElements: () => readonly any[];
  getAppState: () => any;
  getFiles: () => Record<string, any> | null | undefined;
};

export type ExportPage = {
  name: string;
  canvas: HTMLCanvasElement;
  /** Size of the frame (or drawing) in canvas units, before scaling. */
  width: number;
  height: number;
};

export class ExportImagesError extends Error {
  name = "ExportImagesError";
}

// Browsers refuse canvases above roughly 16 megapixels, or wider or taller
// than 16,384 pixels, on some devices.
const MAX_CANVAS_PIXELS = 16_000_000;
const MAX_CANVAS_SIDE = 16_384;
const PREFERRED_SCALE = 2;
// jsPDF clamps page sides above 14,400 pt, which is 19,200 px with px_scaling.
const MAX_PDF_SIDE_PX = 19_200;

const isFrame = (element: SceneElement) =>
  !element.isDeleted &&
  (element.type === "frame" || element.type === "magicframe");

/** Frames in reading order: rows from top to bottom, each row left to right. */
export const getFramesInReadingOrder = <T extends SceneElement>(
  elements: readonly T[],
): T[] => {
  const frames = elements.filter(isFrame).sort((a, b) => a.y - b.y);
  const rows: T[][] = [];
  for (const frame of frames) {
    const row = rows[rows.length - 1];
    // A frame belongs to the current row when its top edge is within half the
    // row's shortest frame height of the row's first frame.
    if (
      row &&
      Math.abs(frame.y - row[0].y) <
        Math.min(...row.map((f) => f.height), frame.height) / 2
    ) {
      row.push(frame);
    } else {
      rows.push([frame]);
    }
  }
  return rows.flatMap((row) => row.sort((a, b) => a.x - b.x));
};

/** The axis-aligned box around an element rotated about its centre. */
export const rotatedBounds = (element: {
  x: number;
  y: number;
  width: number;
  height: number;
  angle?: number;
}): [number, number, number, number] => {
  const cx = element.x + element.width / 2;
  const cy = element.y + element.height / 2;
  const cos = Math.cos(element.angle ?? 0);
  const sin = Math.sin(element.angle ?? 0);
  const xs: number[] = [];
  const ys: number[] = [];
  for (const [px, py] of [
    [element.x, element.y],
    [element.x + element.width, element.y],
    [element.x, element.y + element.height],
    [element.x + element.width, element.y + element.height],
  ]) {
    xs.push(cx + (px - cx) * cos - (py - cy) * sin);
    ys.push(cy + (px - cx) * sin + (py - cy) * cos);
  }
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)];
};

/**
 * IDs of the image files the export can show: every image when the whole
 * drawing is one page, otherwise images inside a frame or overlapping one.
 */
export const fileIdsOnPages = (
  elements: readonly (SceneElement & {
    fileId?: string | null;
    frameId?: string | null;
    angle?: number;
  })[],
  frames: readonly SceneElement[],
): Set<string> => {
  const frameIds = new Set(frames.map((frame) => frame.id));
  const overlapsAFrame = (element: SceneElement & { angle?: number }) => {
    const [left, top, right, bottom] = rotatedBounds(element);
    return frames.some(
      (frame) =>
        left < frame.x + frame.width &&
        right > frame.x &&
        top < frame.y + frame.height &&
        bottom > frame.y,
    );
  };
  const ids = new Set<string>();
  for (const element of elements) {
    if (element.isDeleted || typeof element.fileId !== "string") continue;
    if (
      frames.length === 0 ||
      (element.frameId && frameIds.has(element.frameId)) ||
      overlapsAFrame(element)
    ) {
      ids.add(element.fileId);
    }
  }
  return ids;
};

/** Raster scale that keeps a canvas within the area and side limits. */
export const canvasScaleFor = (width: number, height: number) => {
  const w = Math.max(1, width);
  const h = Math.max(1, height);
  return Math.min(
    PREFERRED_SCALE,
    Math.sqrt(MAX_CANVAS_PIXELS / (w * h)),
    MAX_CANVAS_SIDE / w,
    MAX_CANVAS_SIDE / h,
  );
};

/** PDF page size for a page, shrunk to jsPDF's limit with the same shape. */
export const pdfPageSize = (width: number, height: number) => {
  const fit = Math.min(1, MAX_PDF_SIDE_PX / Math.max(width, height, 1));
  return { width: width * fit, height: height * fit };
};

/** Frees a canvas's pixel memory once its image has been encoded. */
const releaseCanvas = (canvas: HTMLCanvasElement) => {
  canvas.width = 0;
  canvas.height = 0;
};

/**
 * Renders the pages (each frame, or the whole drawing) one at a time, so only
 * one page's pixels are in memory while the document is built.
 */
async function* renderExportPages(
  api: ExportApi,
  drawingName: string,
  drawingId: string | undefined,
): AsyncGenerator<ExportPage> {
  const elements = api
    .getSceneElements()
    .filter((element: SceneElement) => !element.isDeleted);
  if (elements.length === 0) {
    throw new Error("The drawing is empty.");
  }
  const appState = api.getAppState();
  const frames = getFramesInReadingOrder(elements as SceneElement[]);
  // Only the images the exported pages can show; a deleted, unused or
  // off-page image must not block the export.
  const usedFileIds = fileIdsOnPages(elements as SceneElement[], frames);
  let files: Record<string, any> = Object.fromEntries(
    Object.entries(api.getFiles() || {}).filter(([fileId]) =>
      usedFileIds.has(fileId),
    ),
  );
  if (drawingId) {
    // Stored images must be inlined through the same-origin file endpoint, or
    // a cross-origin image (for example on S3) would taint the canvas.
    try {
      files = await rehydrateFilesForExport(files, drawingId);
    } catch (error) {
      throw new ExportImagesError(
        error instanceof Error
          ? error.message
          : "Could not load the drawing's images.",
      );
    }
  }
  const exportAppState = {
    ...appState,
    exportBackground: true,
    exportWithDarkMode: false,
    exportEmbedScene: false,
  };
  const targets: Array<SceneElement | null> =
    frames.length > 0 ? frames : [null];

  for (const [index, frame] of targets.entries()) {
    let logicalWidth = 0;
    let logicalHeight = 0;
    const canvas = await exportToCanvas({
      elements,
      appState: exportAppState,
      files,
      exportingFrame: frame as any,
      exportPadding: frame ? 0 : 16,
      getDimensions: (width: number, height: number) => {
        logicalWidth = width;
        logicalHeight = height;
        const scale = canvasScaleFor(width, height);
        return {
          width: Math.max(1, Math.round(width * scale)),
          height: Math.max(1, Math.round(height * scale)),
          scale,
        };
      },
    });
    yield {
      name: frame?.name?.trim() || (frame ? `Frame ${index + 1}` : drawingName),
      canvas,
      width: logicalWidth || canvas.width,
      height: logicalHeight || canvas.height,
    };
  }
}

/** A file name without characters that file systems reject. */
export const safeFileName = (name: string) =>
  Array.from(name || "Drawing")
    .map((char) => (char.charCodeAt(0) < 32 ? "-" : char))
    .join("")
    .replace(/[\\/:*?"<>|]+/g, "-")
    .replace(/-{2,}/g, "-")
    .trim() || "Drawing";

const backgroundHex = (color: unknown) => {
  if (typeof color === "string" && /^#[0-9a-f]{6}$/i.test(color)) {
    return color.slice(1).toUpperCase();
  }
  if (typeof color === "string" && /^#[0-9a-f]{3}$/i.test(color)) {
    return color
      .slice(1)
      .split("")
      .map((c) => c + c)
      .join("")
      .toUpperCase();
  }
  return "FFFFFF";
};

export const exportDrawingToPdf = async (
  api: ExportApi,
  drawingName: string,
  drawingId?: string,
) => {
  const { jsPDF } = await import("jspdf");
  let doc: InstanceType<typeof jsPDF> | null = null;
  let count = 0;
  for await (const page of renderExportPages(api, drawingName, drawingId)) {
    const size = pdfPageSize(page.width, page.height);
    const orientation = size.width >= size.height ? "landscape" : "portrait";
    if (!doc) {
      doc = new jsPDF({
        unit: "px",
        format: [size.width, size.height],
        orientation,
        hotfixes: ["px_scaling"],
        compress: true,
      });
    } else {
      doc.addPage([size.width, size.height], orientation);
    }
    doc.addImage(
      page.canvas,
      "PNG",
      0,
      0,
      size.width,
      size.height,
      undefined,
      "FAST",
    );
    releaseCanvas(page.canvas);
    count += 1;
  }
  if (!doc) throw new Error("The drawing is empty.");
  doc.setProperties({ title: drawingName });
  doc.save(`${safeFileName(drawingName)}.pdf`);
  return count;
};

// PowerPoint's 16:9 slide size in inches.
const SLIDE_WIDTH = 13.333;
const SLIDE_HEIGHT = 7.5;

export const exportDrawingToPptx = async (
  api: ExportApi,
  drawingName: string,
  drawingId?: string,
) => {
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = drawingName;
  const background = backgroundHex(api.getAppState()?.viewBackgroundColor);
  let count = 0;
  for await (const page of renderExportPages(api, drawingName, drawingId)) {
    const slide = pptx.addSlide();
    slide.background = { color: background };
    const fit = Math.min(SLIDE_WIDTH / page.width, SLIDE_HEIGHT / page.height);
    const w = page.width * fit;
    const h = page.height * fit;
    slide.addImage({
      data: page.canvas.toDataURL("image/png"),
      x: (SLIDE_WIDTH - w) / 2,
      y: (SLIDE_HEIGHT - h) / 2,
      w,
      h,
    });
    releaseCanvas(page.canvas);
    slide.addNotes(page.name);
    count += 1;
  }
  await pptx.writeFile({ fileName: `${safeFileName(drawingName)}.pptx` });
  return count;
};

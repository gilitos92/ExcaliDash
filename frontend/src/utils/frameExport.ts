import { exportToCanvas } from "@excalidraw/excalidraw";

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

// Browsers refuse canvases above roughly 16 megapixels on some devices.
const MAX_CANVAS_PIXELS = 16_000_000;
const PREFERRED_SCALE = 2;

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

const scaleFor = (width: number, height: number) =>
  Math.max(
    0.1,
    Math.min(PREFERRED_SCALE, Math.sqrt(MAX_CANVAS_PIXELS / Math.max(1, width * height))),
  );

/** Renders every page (each frame, or the whole drawing) to a canvas. */
export const renderExportPages = async (
  api: ExportApi,
  drawingName: string,
): Promise<ExportPage[]> => {
  const elements = api
    .getSceneElements()
    .filter((element: SceneElement) => !element.isDeleted);
  const appState = api.getAppState();
  const files = api.getFiles() || {};
  const exportAppState = {
    ...appState,
    exportBackground: true,
    exportWithDarkMode: false,
    exportEmbedScene: false,
  };
  const frames = getFramesInReadingOrder(elements as SceneElement[]);
  const targets: Array<SceneElement | null> = frames.length > 0 ? frames : [null];
  if (elements.length === 0) {
    throw new Error("The drawing is empty.");
  }

  const pages: ExportPage[] = [];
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
        const scale = scaleFor(width, height);
        return {
          width: Math.round(width * scale),
          height: Math.round(height * scale),
          scale,
        };
      },
    });
    pages.push({
      name: frame?.name?.trim() || (frame ? `Frame ${index + 1}` : drawingName),
      canvas,
      width: logicalWidth || canvas.width,
      height: logicalHeight || canvas.height,
    });
  }
  return pages;
};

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
) => {
  const pages = await renderExportPages(api, drawingName);
  const { jsPDF } = await import("jspdf");
  const orientation = (page: ExportPage) =>
    page.width >= page.height ? "landscape" : "portrait";
  const first = pages[0];
  const doc = new jsPDF({
    unit: "px",
    format: [first.width, first.height],
    orientation: orientation(first),
    hotfixes: ["px_scaling"],
    compress: true,
  });
  pages.forEach((page, index) => {
    if (index > 0) {
      doc.addPage([page.width, page.height], orientation(page));
    }
    doc.addImage(
      page.canvas,
      "PNG",
      0,
      0,
      page.width,
      page.height,
      undefined,
      "FAST",
    );
  });
  doc.setProperties({ title: drawingName });
  doc.save(`${safeFileName(drawingName)}.pdf`);
  return pages.length;
};

// PowerPoint's 16:9 slide size in inches.
const SLIDE_WIDTH = 13.333;
const SLIDE_HEIGHT = 7.5;

export const exportDrawingToPptx = async (
  api: ExportApi,
  drawingName: string,
) => {
  const pages = await renderExportPages(api, drawingName);
  const { default: PptxGenJS } = await import("pptxgenjs");
  const pptx = new PptxGenJS();
  pptx.layout = "LAYOUT_WIDE";
  pptx.title = drawingName;
  const background = backgroundHex(api.getAppState()?.viewBackgroundColor);
  for (const page of pages) {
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
    slide.addNotes(page.name);
  }
  await pptx.writeFile({ fileName: `${safeFileName(drawingName)}.pptx` });
  return pages.length;
};

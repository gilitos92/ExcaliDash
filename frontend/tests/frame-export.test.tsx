import { describe, expect, it, vi } from "vitest";

vi.mock("@excalidraw/excalidraw", () => ({ exportToCanvas: vi.fn() }));

import {
  canvasScaleFor,
  fileIdsOnPages,
  rotatedBounds,
  getFramesInReadingOrder,
  pdfPageSize,
  safeFileName,
} from "../src/utils/frameExport";

const frame = (id: string, x: number, y: number, extra: object = {}) => ({
  id,
  type: "frame",
  x,
  y,
  width: 960,
  height: 540,
  ...extra,
});

describe("getFramesInReadingOrder", () => {
  it("orders frames in rows from top to bottom, each row left to right", () => {
    const elements = [
      frame("third", 0, 700),
      frame("second", 1100, 20),
      { id: "shape", type: "rectangle", x: 0, y: 0, width: 5, height: 5 },
      frame("first", 0, 0),
      frame("fourth", 1100, 690),
    ];
    expect(getFramesInReadingOrder(elements).map((f) => f.id)).toEqual([
      "first",
      "second",
      "third",
      "fourth",
    ]);
  });

  it("includes magic frames and skips deleted frames", () => {
    const elements = [
      frame("deleted", 0, 0, { isDeleted: true }),
      frame("magic", 0, 600, { type: "magicframe" }),
      frame("kept", 0, 0),
    ];
    expect(getFramesInReadingOrder(elements).map((f) => f.id)).toEqual([
      "kept",
      "magic",
    ]);
  });

  it("returns no frames for a drawing without frames", () => {
    expect(
      getFramesInReadingOrder([
        { id: "a", type: "ellipse", x: 0, y: 0, width: 1, height: 1 },
      ]),
    ).toEqual([]);
  });
});

describe("safeFileName", () => {
  it("replaces characters that file systems reject", () => {
    expect(safeFileName('Plan: Q1/Q2 "draft"')).toBe("Plan- Q1-Q2 -draft-");
  });

  it("falls back to a default name", () => {
    expect(safeFileName("")).toBe("Drawing");
    expect(safeFileName("///")).toBe("-");
  });
});

describe("canvasScaleFor", () => {
  it("renders small pages at twice their size", () => {
    expect(canvasScaleFor(960, 540)).toBe(2);
  });

  it("keeps huge pages within 16 megapixels, with no minimum scale", () => {
    const scale = canvasScaleFor(100_000, 100_000);
    expect(100_000 * scale * 100_000 * scale).toBeLessThanOrEqual(16_000_000);
  });

  it("keeps long, thin pages within 16,384 pixels per side", () => {
    const scale = canvasScaleFor(20_000, 100);
    expect(20_000 * scale).toBeLessThanOrEqual(16_384);
  });
});

describe("pdfPageSize", () => {
  it("keeps ordinary pages unchanged", () => {
    expect(pdfPageSize(960, 540)).toEqual({ width: 960, height: 540 });
  });

  it("shrinks oversized pages to jsPDF's limit and keeps their shape", () => {
    const size = pdfPageSize(20_000, 10_000);
    expect(size.width).toBe(19_200);
    expect(size.height).toBe(9_600);
  });
});

describe("fileIdsOnPages", () => {
  const image = (id: string, x: number, y: number, extra: object = {}) => ({
    id,
    type: "image",
    x,
    y,
    width: 100,
    height: 100,
    fileId: `file-${id}`,
    ...extra,
  });

  it("keeps every image when the whole drawing is one page", () => {
    expect([...fileIdsOnPages([image("a", 5000, 5000)], [])]).toEqual([
      "file-a",
    ]);
  });

  it("keeps images inside or overlapping a frame and skips the rest", () => {
    const frames = [frame("f", 0, 0)];
    const ids = fileIdsOnPages(
      [
        image("child", 5000, 5000, { frameId: "f" }),
        image("overlap", 900, 500),
        image("outside", 3000, 3000),
        image("deleted", 10, 10, { isDeleted: true }),
      ],
      frames,
    );
    expect([...ids].sort()).toEqual(["file-child", "file-overlap"]);
  });
});

describe("rotatedBounds", () => {
  it("returns the box for unrotated and rotated elements", () => {
    expect(rotatedBounds({ x: 0, y: 0, width: 100, height: 50 })).toEqual([
      0, 0, 100, 50,
    ]);
    const [left, top, right, bottom] = rotatedBounds({
      x: 0,
      y: 0,
      width: 100,
      height: 50,
      angle: Math.PI / 2,
    });
    expect([left, top, right, bottom].map((v) => Math.round(v))).toEqual([
      25, -25, 75, 75,
    ]);
  });

  it("doesn't count a rotated image near, but outside, a frame", () => {
    const ids = fileIdsOnPages(
      [
        {
          id: "near",
          type: "image",
          x: 1000,
          y: 100,
          width: 100,
          height: 100,
          angle: Math.PI / 4,
          fileId: "file-near",
        },
      ],
      [frame("f", 0, 0)],
    );
    expect([...ids]).toEqual([]);
  });
});

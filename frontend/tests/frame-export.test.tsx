import { describe, expect, it, vi } from "vitest";

vi.mock("@excalidraw/excalidraw", () => ({ exportToCanvas: vi.fn() }));

import {
  getFramesInReadingOrder,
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

import { describe, expect, it } from "vitest";
import {
  COMMENTS_KEY,
  collectThreads,
  countOpenComments,
  getComments,
  getStoredComments,
  includesComments,
  mergeComments,
  nextRevision,
  rollbackFixes,
  withComments,
} from "../src/utils/comments";
import {
  reconcileElementWinners,
  reconcileElements,
  withMergedComments,
} from "../src/utils/sync";

const comment = (id: string, createdAt: number, extra: object = {}) => ({
  id,
  authorId: "u1",
  authorName: "Gil",
  text: `Comment ${id}`,
  createdAt,
  ...extra,
});

describe("getComments", () => {
  it("returns valid comments oldest first and drops malformed ones", () => {
    const element = {
      id: "a",
      type: "rectangle",
      customData: {
        [COMMENTS_KEY]: [
          comment("2", 20),
          { text: "no id" },
          comment("1", 10),
          null,
        ],
      },
    };
    expect(getComments(element).map((c) => c.id)).toEqual(["1", "2"]);
  });

  it("returns nothing for elements without comments", () => {
    expect(getComments({ id: "a", type: "ellipse" })).toEqual([]);
    expect(
      getComments({
        id: "a",
        type: "ellipse",
        customData: { [COMMENTS_KEY]: "x" },
      }),
    ).toEqual([]);
  });
});

describe("collectThreads", () => {
  it("labels threads by shape, text or frame name and skips deleted elements", () => {
    const elements = [
      {
        id: "box",
        type: "rectangle",
        boundElements: [{ id: "label", type: "text" }],
        customData: { [COMMENTS_KEY]: [comment("1", 1)] },
      },
      { id: "label", type: "text", text: "Login flow", containerId: "box" },
      {
        id: "frame",
        type: "frame",
        name: "Intro",
        customData: { [COMMENTS_KEY]: [comment("2", 2, { resolved: true })] },
      },
      {
        id: "gone",
        type: "ellipse",
        isDeleted: true,
        customData: { [COMMENTS_KEY]: [comment("3", 3)] },
      },
    ];
    const threads = collectThreads(elements);
    expect(threads.map((t) => [t.elementId, t.label])).toEqual([
      ["box", "Rectangle “Login flow”"],
      ["frame", "Frame “Intro”"],
    ]);
    expect(countOpenComments(threads)).toBe(1);
  });
});

describe("withComments", () => {
  it("keeps other custom data and removes the key when no comments remain", () => {
    const element = {
      id: "a",
      type: "rectangle",
      customData: { other: 1, [COMMENTS_KEY]: [comment("1", 1)] },
    };
    expect(withComments(element, [])).toEqual({ other: 1 });
    expect(withComments(element, [comment("2", 2)])).toEqual({
      other: 1,
      [COMMENTS_KEY]: [comment("2", 2)],
    });
  });
});

describe("mergeComments", () => {
  const stored = (id: string, updatedAt: number, extra: object = {}) =>
    getStoredComments({
      id: "a",
      type: "rectangle",
      customData: {
        [COMMENTS_KEY]: [comment(id, 1, { updatedAt, ...extra })],
      },
    });

  it("keeps two people's simultaneous comments", () => {
    const merged = mergeComments(stored("alice", 5), stored("bob", 5));
    expect(merged.map((c) => c.id).sort()).toEqual(["alice", "bob"]);
  });

  it("keeps the later change to one comment, and deletions over older copies", () => {
    expect(
      mergeComments(stored("x", 5), stored("x", 9, { resolved: true }))[0]
        .resolved,
    ).toBe(true);
    const tombstone = stored("x", 9, { deleted: true, text: "" });
    expect(mergeComments(stored("x", 5), tombstone)[0].deleted).toBe(true);
    expect(mergeComments(tombstone, stored("x", 5))[0].deleted).toBe(true);
  });

  it("tells whether pending changes already appear in the scene", () => {
    expect(includesComments(stored("x", 9), stored("x", 5))).toBe(true);
    expect(includesComments(stored("x", 5), stored("x", 9))).toBe(false);
    expect(includesComments([], stored("x", 5))).toBe(false);
  });
});

describe("malformed comments", () => {
  it("drops records with impossible timestamps and hides deleted ones", () => {
    const element = {
      id: "a",
      type: "rectangle",
      customData: {
        [COMMENTS_KEY]: [
          comment("bad", 1e20),
          comment("nan", Number.NaN),
          comment("gone", 2, { deleted: true }),
          comment("ok", 3),
        ],
      },
    };
    expect(getStoredComments(element).map((c) => c.id)).toEqual(["gone", "ok"]);
    expect(getComments(element).map((c) => c.id)).toEqual(["ok"]);
  });
});

describe("reconcileElements with comments", () => {
  const shape = (
    version: number,
    versionNonce: number,
    comments: object[],
  ) => ({
    id: "box",
    type: "rectangle",
    x: 0,
    y: 0,
    width: 10,
    height: 10,
    version,
    versionNonce,
    customData: { [COMMENTS_KEY]: comments },
  });

  it("keeps both people's comments whichever element version wins", () => {
    const alice = shape(5, 100, [comment("alice", 1, { updatedAt: 1 })]);
    const bob = shape(5, 200, [comment("bob", 2, { updatedAt: 2 })]);
    for (const [local, remote] of [
      [alice, bob],
      [bob, alice],
    ]) {
      const [merged] = reconcileElements([local], [remote]);
      expect(getComments(merged).map((c) => c.id)).toEqual(["alice", "bob"]);
    }
  });

  it("keeps a comment when a newer move of the shape arrives", () => {
    const local = shape(5, 1, [comment("mine", 1, { updatedAt: 1 })]);
    const moved = { ...shape(6, 2, []), x: 50 };
    const [merged] = reconcileElements([local], [moved]);
    expect(merged.x).toBe(50);
    expect(getComments(merged).map((c) => c.id)).toEqual(["mine"]);
  });
});

describe("nextRevision", () => {
  it("moves forward but stays within the date range, so it reads back unchanged", () => {
    expect(nextRevision(5)).toBeGreaterThan(5);
    const max = 8.64e15;
    expect(nextRevision(max)).toBe(max);
    const element = {
      id: "a",
      type: "rectangle",
      customData: {
        [COMMENTS_KEY]: [comment("x", 1, { updatedAt: nextRevision(max) })],
      },
    };
    expect(getStoredComments(element)[0].updatedAt).toBe(max);
  });
});

describe("winner selection stays separate from comment merging", () => {
  const box = (version: number, x: number, comments: object[]) => ({
    id: "box",
    type: "rectangle",
    x,
    y: 0,
    width: 10,
    height: 10,
    version,
    versionNonce: version,
    customData: { [COMMENTS_KEY]: comments },
  });

  it("reports the incoming copy as the winner when it is newer", () => {
    const live = box(2, 0, [comment("alice", 1, { updatedAt: 1 })]);
    const incoming = box(3, 80, [comment("bob", 2, { updatedAt: 2 })]);
    const [winner] = reconcileElementWinners([live], [incoming]);
    expect(winner).toBe(incoming);
    const merged = withMergedComments(winner, live, incoming);
    expect(merged.x).toBe(80);
    expect(getComments(merged).map((c) => c.id)).toEqual(["alice", "bob"]);
  });

  it("returns the winner itself when nothing needs merging", () => {
    const live = box(2, 0, [comment("alice", 1, { updatedAt: 1 })]);
    const incoming = box(3, 80, [comment("alice", 1, { updatedAt: 1 })]);
    const [winner] = reconcileElementWinners([live], [incoming]);
    expect(withMergedComments(winner, live, incoming)).toBe(winner);
  });
});

describe("rollbackFixes", () => {
  const record = (id: string, updatedAt: number, extra: object = {}) =>
    getStoredComments({
      id: "a",
      type: "rectangle",
      customData: {
        [COMMENTS_KEY]: [comment(id, 1, { updatedAt, ...extra })],
      },
    })[0];
  const map = (...records: ReturnType<typeof record>[]) =>
    new Map(records.map((r) => [r.id, r]));

  it("deletes this editor's own comment when its addition is undone", () => {
    const [fix] = rollbackFixes(
      map(record("mine", 5)),
      map(),
      new Map([["mine", 5]]),
    );
    expect(fix.deleted).toBe(true);
    expect(fix.updatedAt).toBeGreaterThan(5);
  });

  it("puts back a collaborator's comment that an undo removed or rolled back", () => {
    const theirs = record("theirs", 9, { resolved: true });
    expect(rollbackFixes(map(theirs), map(), new Map())).toEqual([theirs]);
    expect(
      rollbackFixes(map(theirs), map(record("theirs", 3)), new Map()),
    ).toEqual([theirs]);
  });

  it("re-issues this editor's undone resolution with a fresh revision", () => {
    const [fix] = rollbackFixes(
      map(record("mine", 9, { resolved: true })),
      map(record("mine", 3)),
      new Map([["mine", 9]]),
    );
    expect(fix.resolved).toBe(false);
    expect(fix.updatedAt).toBeGreaterThan(9);
  });

  it("keeps a collaborator's later change to a comment this editor changed earlier", () => {
    // This editor resolved it at revision 5; a collaborator deleted it at 9.
    const theirs = record("shared", 9, { deleted: true, text: "" });
    expect(
      rollbackFixes(
        map(theirs),
        map(record("shared", 1)),
        new Map([["shared", 5]]),
      ),
    ).toEqual([theirs]);
  });

  it("does nothing when no comment went back in time", () => {
    expect(
      rollbackFixes(
        map(record("a", 3)),
        map(record("a", 7)),
        new Map([["a", 3]]),
      ),
    ).toEqual([]);
  });
});

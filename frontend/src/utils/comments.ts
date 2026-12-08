// Comments are notes attached to a drawing element. They live in the
// element's customData, so they are saved, synced to collaborators, kept in
// version history and exported like any other change to the drawing.
//
// Excalidraw reconciles whole elements, so two people commenting on one shape
// at the same time would each overwrite the other's array. Every comment
// therefore carries its own `updatedAt`, deletions stay as tombstones, and
// `mergeComments` combines two arrays comment by comment; the editor re-applies
// its own unacknowledged changes until they appear in the scene.

export const COMMENTS_KEY = "excalidashComments";
export const MAX_COMMENT_LENGTH = 2000;
// The range JavaScript dates support.
const MAX_TIME = 8.64e15;

export type DrawingComment = {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  resolved: boolean;
  deleted: boolean;
};

export type CommentThread = {
  elementId: string;
  label: string;
  comments: DrawingComment[];
};

type CommentableElement = {
  id: string;
  type: string;
  isDeleted?: boolean;
  text?: string;
  name?: string | null;
  containerId?: string | null;
  boundElements?: ReadonlyArray<{ id: string; type: string }> | null;
  customData?: Record<string, unknown> | null;
};

/**
 * The revision time for a change to a comment: now, and always later than its
 * current revision, but never beyond the supported date range (so the record
 * reads back unchanged and its change is recognised as applied).
 */
export const nextRevision = (current: number) =>
  Math.min(MAX_TIME, Math.max(Date.now(), current + 1));

const isTime = (value: unknown): value is number =>
  typeof value === "number" &&
  Number.isFinite(value) &&
  Math.abs(value) <= MAX_TIME;

/** A stored comment record, or null when it is malformed. */
const parseComment = (value: unknown): DrawingComment | null => {
  if (!value || typeof value !== "object") return null;
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== "string" || !raw.id || !isTime(raw.createdAt)) {
    return null;
  }
  const deleted = raw.deleted === true;
  if (!deleted && typeof raw.text !== "string") return null;
  return {
    id: raw.id,
    authorId: typeof raw.authorId === "string" ? raw.authorId : "",
    authorName: typeof raw.authorName === "string" ? raw.authorName : "",
    text: deleted ? "" : String(raw.text).slice(0, MAX_COMMENT_LENGTH),
    createdAt: raw.createdAt,
    updatedAt: isTime(raw.updatedAt) ? raw.updatedAt : raw.createdAt,
    resolved: raw.resolved === true,
    deleted,
  };
};

/** Every valid stored record on an element, tombstones included, oldest first. */
export const getStoredComments = (
  element: CommentableElement,
): DrawingComment[] => {
  const stored = element.customData?.[COMMENTS_KEY];
  if (!Array.isArray(stored)) return [];
  return stored
    .map(parseComment)
    .filter((comment): comment is DrawingComment => comment !== null)
    .sort((a, b) => a.createdAt - b.createdAt);
};

/** The comments people see: stored records that aren't deleted. */
export const getComments = (element: CommentableElement): DrawingComment[] =>
  getStoredComments(element).filter((comment) => !comment.deleted);

/** Which of two versions of one comment wins: the later change, deletion first. */
const newer = (a: DrawingComment, b: DrawingComment) => {
  if (a.updatedAt !== b.updatedAt) return a.updatedAt > b.updatedAt ? a : b;
  if (a.deleted !== b.deleted) return a.deleted ? a : b;
  return JSON.stringify(a) >= JSON.stringify(b) ? a : b;
};

/** Combines two arrays of stored comments comment by comment. */
export const mergeComments = (
  a: readonly DrawingComment[],
  b: readonly DrawingComment[],
): DrawingComment[] => {
  const byId = new Map<string, DrawingComment>();
  for (const comment of [...a, ...b]) {
    const existing = byId.get(comment.id);
    byId.set(comment.id, existing ? newer(existing, comment) : comment);
  }
  return [...byId.values()].sort((x, y) => x.createdAt - y.createdAt);
};

/** True when `stored` already contains every record of `pending` unchanged or newer. */
export const includesComments = (
  stored: readonly DrawingComment[],
  pending: readonly DrawingComment[],
) => {
  const byId = new Map(stored.map((comment) => [comment.id, comment]));
  return pending.every((comment) => {
    const current = byId.get(comment.id);
    return current !== undefined && newer(current, comment) === current;
  });
};

/**
 * The records to write after a shape's comments went back in time, which only
 * undo, redo or a restore do (merges never lower a revision). Undo replaces the
 * shape's whole comment list, so it may only revert a comment whose latest
 * change was this editor's own (`ownRevisions` holds the revision this editor
 * last wrote per comment): that comment is re-issued with a fresh revision (a
 * tombstone for an undone addition) so collaborators accept it. Every other
 * comment — anyone else's, or one a collaborator changed after this editor —
 * is put back exactly as it was.
 */
export const rollbackFixes = (
  previous: ReadonlyMap<string, DrawingComment>,
  current: ReadonlyMap<string, DrawingComment>,
  ownRevisions: ReadonlyMap<string, number>,
): DrawingComment[] => {
  const fixes: DrawingComment[] = [];
  for (const [id, before] of previous) {
    const now = current.get(id);
    if (now && now.updatedAt >= before.updatedAt) continue;
    if (ownRevisions.get(id) !== before.updatedAt) {
      fixes.push(before);
    } else if (!now) {
      fixes.push({
        ...before,
        text: "",
        deleted: true,
        updatedAt: nextRevision(before.updatedAt),
      });
    } else {
      fixes.push({ ...now, updatedAt: nextRevision(before.updatedAt) });
    }
  }
  return fixes;
};

/** A short, human label for the element a thread belongs to. */
export const describeElement = (
  element: CommentableElement,
  byId: Map<string, CommentableElement>,
): string => {
  const clip = (text: string) => {
    const oneLine = text.replace(/\s+/g, " ").trim();
    return oneLine.length > 40 ? `${oneLine.slice(0, 39)}…` : oneLine;
  };
  if (element.type === "text" && element.text?.trim()) {
    return `“${clip(element.text)}”`;
  }
  if (
    (element.type === "frame" || element.type === "magicframe") &&
    element.name?.trim()
  ) {
    return `Frame “${clip(element.name)}”`;
  }
  const boundText = element.boundElements
    ?.filter((bound) => bound.type === "text")
    .map((bound) => byId.get(bound.id))
    .find((text) => text && !text.isDeleted && text.text?.trim());
  const kind = element.type.charAt(0).toUpperCase() + element.type.slice(1);
  if (boundText?.text) return `${kind} “${clip(boundText.text)}”`;
  return kind;
};

/** Every element with visible comments, in the order the elements were drawn. */
export const collectThreads = (
  elements: readonly CommentableElement[],
): CommentThread[] => {
  const byId = new Map(elements.map((element) => [element.id, element]));
  const threads: CommentThread[] = [];
  for (const element of elements) {
    if (element.isDeleted) continue;
    const comments = getComments(element);
    if (comments.length === 0) continue;
    threads.push({
      elementId: element.id,
      label: describeElement(element, byId),
      comments,
    });
  }
  return threads;
};

export const countOpenComments = (threads: readonly CommentThread[]) =>
  threads.reduce(
    (count, thread) =>
      count + thread.comments.filter((c) => !c.resolved).length,
    0,
  );

/** The element's customData with its stored comment records replaced. */
export const withComments = (
  element: CommentableElement,
  comments: DrawingComment[],
): Record<string, unknown> => {
  const customData = { ...(element.customData ?? {}) };
  if (comments.length > 0) {
    customData[COMMENTS_KEY] = comments;
  } else {
    delete customData[COMMENTS_KEY];
  }
  return customData;
};

export const newCommentId = () =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

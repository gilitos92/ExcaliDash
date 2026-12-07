// Comments are notes attached to a drawing element. They live in the
// element's customData, so they are saved, synced to collaborators, kept in
// version history and exported like any other change to the drawing.

export const COMMENTS_KEY = "excalidashComments";
export const MAX_COMMENT_LENGTH = 2000;

export type DrawingComment = {
  id: string;
  authorId: string;
  authorName: string;
  text: string;
  createdAt: number;
  resolved?: boolean;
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

const isComment = (value: unknown): value is DrawingComment => {
  if (!value || typeof value !== "object") return false;
  const comment = value as Record<string, unknown>;
  return (
    typeof comment.id === "string" &&
    typeof comment.text === "string" &&
    typeof comment.authorName === "string" &&
    typeof comment.createdAt === "number"
  );
};

/** The valid comments stored on an element, oldest first. */
export const getComments = (element: CommentableElement): DrawingComment[] => {
  const stored = element.customData?.[COMMENTS_KEY];
  if (!Array.isArray(stored)) return [];
  return stored
    .filter(isComment)
    .map((comment) => ({
      ...comment,
      authorId: typeof comment.authorId === "string" ? comment.authorId : "",
      text: comment.text.slice(0, MAX_COMMENT_LENGTH),
      resolved: comment.resolved === true,
    }))
    .sort((a, b) => a.createdAt - b.createdAt);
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

/** Every element with comments, in the order the elements were drawn. */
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

/** The element's customData with its comments replaced. */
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

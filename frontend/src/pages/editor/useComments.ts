import { useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import {
  CaptureUpdateAction,
  getCommonBounds,
  newElementWith,
  sceneCoordsToViewportCoords,
} from "@excalidraw/excalidraw";
import {
  collectThreads,
  describeElement,
  getStoredComments,
  includesComments,
  mergeComments,
  MAX_COMMENT_LENGTH,
  newCommentId,
  nextRevision,
  rollbackFixes,
  withComments,
  type CommentThread,
  type DrawingComment,
} from "../../utils/comments";
import type { UserIdentity } from "../../utils/identity";

export type CommentMarker = {
  elementId: string;
  /** Viewport (client) coordinates of the element's top-right corner. */
  x: number;
  y: number;
  openCount: number;
};

type Snapshot = {
  threads: CommentThread[];
  selectedElementId: string | null;
  selectedLabel: string;
  markers: CommentMarker[];
};

const MAX_REPAIRS = 5;

const EMPTY: Snapshot = {
  threads: [],
  selectedElementId: null,
  selectedLabel: "",
  markers: [],
};

const buildSnapshot = (elements: readonly any[], appState: any): Snapshot => {
  const threads = collectThreads(elements);
  const selectedIds = Object.keys(appState?.selectedElementIds ?? {}).filter(
    (id) => appState.selectedElementIds[id],
  );
  const byId = new Map(elements.map((element: any) => [element.id, element]));
  // Comment on the selected shape; a selected text inside a shape counts as the shape.
  let selected =
    selectedIds.length === 1 ? (byId.get(selectedIds[0]) as any) : undefined;
  if (selected?.containerId && byId.get(selected.containerId)) {
    selected = byId.get(selected.containerId);
  }
  if (selected?.isDeleted) selected = undefined;
  const selectedLabel = selected ? describeElement(selected, byId) : "";

  const markers: CommentMarker[] = [];
  for (const thread of threads) {
    const openCount = thread.comments.filter(
      (comment) => !comment.resolved,
    ).length;
    if (openCount === 0) continue;
    const element = byId.get(thread.elementId);
    if (!element) continue;
    const [, minY, maxX] = getCommonBounds([element]);
    const point = sceneCoordsToViewportCoords(
      { sceneX: maxX, sceneY: minY },
      appState,
    );
    markers.push({
      elementId: thread.elementId,
      x: point.x,
      y: point.y,
      openCount,
    });
  }
  return {
    threads,
    selectedElementId: selected?.id ?? null,
    selectedLabel,
    markers,
  };
};

export const useComments = ({
  excalidrawAPIRef,
  isReady,
  canEdit,
  me,
}: {
  excalidrawAPIRef: MutableRefObject<any>;
  isReady: boolean;
  canEdit: boolean;
  me: UserIdentity;
}) => {
  const [snapshot, setSnapshot] = useState<Snapshot>(EMPTY);

  // Changes this editor made that the scene doesn't show yet, by element.
  // reconcileElements merges comments from collaborators; as a safety net the
  // editor also merges its own records back in a few times if they vanish.
  const pendingRef = useRef(
    new Map<string, { records: DrawingComment[]; repairs: number }>(),
  );

  // The comment records last seen on each shape, to notice undo and redo:
  // they put back older records, which would lose every merge.
  const lastSeenRef = useRef(new Map<string, Map<string, DrawingComment>>());
  // The revision this editor last wrote for each comment it changed, per
  // shape (a duplicated shape copies its comment IDs): an undo may only revert
  // a comment whose latest change is still this one.
  const ownRevisionsRef = useRef(new Map<string, Map<string, number>>());
  const ownRevisionsFor = (elementId: string) => {
    let revisions = ownRevisionsRef.current.get(elementId);
    if (!revisions) {
      revisions = new Map();
      ownRevisionsRef.current.set(elementId, revisions);
    }
    return revisions;
  };
  const canEditRef = useRef(canEdit);
  useEffect(() => {
    canEditRef.current = canEdit;
  }, [canEdit]);

  const writeComments = (
    api: any,
    elementId: string,
    records: DrawingComment[],
    captureUpdate: unknown,
  ) => {
    let changed = false;
    const elements = api
      .getSceneElementsIncludingDeleted()
      .map((element: any) => {
        if (element.id !== elementId || element.isDeleted) return element;
        const merged = mergeComments(getStoredComments(element), records);
        if (includesComments(getStoredComments(element), records)) {
          return element;
        }
        changed = true;
        return newElementWith(element, {
          customData: withComments(element, merged),
        });
      });
    if (changed) api.updateScene({ elements, captureUpdate });
    return changed;
  };

  useEffect(() => {
    const api = excalidrawAPIRef.current;
    if (!isReady || !api?.onChange) return;
    let frame = 0;
    let lastKey = "";
    const reissueRollbacks = () => {
      const seen = lastSeenRef.current;
      const nextSeen = new Map<string, Map<string, DrawingComment>>();
      for (const element of api.getSceneElements()) {
        const stored = getStoredComments(element);
        const previous = seen.get(element.id);
        if (stored.length === 0 && !previous) continue;
        const current = new Map(stored.map((comment) => [comment.id, comment]));
        const fixes =
          previous && canEditRef.current
            ? rollbackFixes(previous, current, ownRevisionsFor(element.id))
            : [];
        for (const fix of fixes) {
          // A re-issued own change is still this editor's latest change.
          if (fix !== previous?.get(fix.id)) {
            ownRevisionsFor(element.id).set(fix.id, fix.updatedAt);
          }
        }
        if (fixes.length > 0) {
          writeComments(api, element.id, fixes, CaptureUpdateAction.NEVER);
          for (const fix of fixes) current.set(fix.id, fix);
        }
        nextSeen.set(element.id, current);
      }
      lastSeenRef.current = nextSeen;
    };
    const refresh = () => {
      frame = 0;
      reissueRollbacks();
      const pending = pendingRef.current;
      if (pending.size > 0) {
        const elements = api.getSceneElements();
        for (const [elementId, entry] of pending) {
          const { records } = entry;
          const element = elements.find(
            (candidate: any) => candidate.id === elementId,
          );
          if (!element) {
            pending.delete(elementId);
          } else if (includesComments(getStoredComments(element), records)) {
            pending.delete(elementId);
          } else if (entry.repairs >= MAX_REPAIRS) {
            // Never rewrite forever: give up and keep whatever the scene has.
            console.warn("Comment changes could not be applied", elementId);
            pending.delete(elementId);
          } else {
            entry.repairs += 1;
            writeComments(api, elementId, records, CaptureUpdateAction.NEVER);
          }
        }
      }
      const next = buildSnapshot(api.getSceneElements(), api.getAppState());
      const key = JSON.stringify(next);
      if (key !== lastKey) {
        lastKey = key;
        setSnapshot(next);
      }
    };
    refresh();
    const unsubscribe = api.onChange(() => {
      if (!frame) frame = window.requestAnimationFrame(refresh);
    });
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
      unsubscribe?.();
    };
  }, [excalidrawAPIRef, isReady]);

  /** Applies changed comment records to an element as a normal, undoable edit. */
  const applyChange = (elementId: string, records: DrawingComment[]) => {
    const api = excalidrawAPIRef.current;
    if (!api || !canEdit || records.length === 0) return false;
    for (const record of records) {
      ownRevisionsFor(elementId).set(record.id, record.updatedAt);
    }
    const pending = pendingRef.current;
    pending.set(elementId, {
      records: mergeComments(pending.get(elementId)?.records ?? [], records),
      repairs: 0,
    });
    return writeComments(
      api,
      elementId,
      records,
      CaptureUpdateAction.IMMEDIATELY,
    );
  };

  const findStored = (elementId: string, commentId: string) => {
    const element = excalidrawAPIRef.current
      ?.getSceneElements()
      .find((candidate: any) => candidate.id === elementId);
    return element
      ? getStoredComments(element).find((comment) => comment.id === commentId)
      : undefined;
  };

  const addComment = (elementId: string, text: string) => {
    const trimmed = text.trim().slice(0, MAX_COMMENT_LENGTH);
    if (!trimmed) return false;
    const now = Date.now();
    return applyChange(elementId, [
      {
        id: newCommentId(),
        authorId: me.id,
        authorName: me.name,
        text: trimmed,
        createdAt: now,
        updatedAt: now,
        resolved: false,
        deleted: false,
      },
    ]);
  };

  const setResolved = (
    elementId: string,
    commentId: string,
    resolved: boolean,
  ) => {
    const comment = findStored(elementId, commentId);
    if (!comment) return false;
    return applyChange(elementId, [
      {
        ...comment,
        resolved,
        updatedAt: nextRevision(comment.updatedAt),
      },
    ]);
  };

  const deleteComment = (elementId: string, commentId: string) => {
    const comment = findStored(elementId, commentId);
    if (!comment) return false;
    // A tombstone, so a collaborator's older copy can't bring it back.
    return applyChange(elementId, [
      {
        ...comment,
        text: "",
        deleted: true,
        updatedAt: nextRevision(comment.updatedAt),
      },
    ]);
  };

  const focusElement = (elementId: string) => {
    const api = excalidrawAPIRef.current;
    const element = api
      ?.getSceneElements()
      .find((candidate: any) => candidate.id === elementId);
    if (!api || !element) return;
    api.updateScene({
      appState: { selectedElementIds: { [elementId]: true } },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    api.scrollToContent(element, { animate: true, duration: 300 });
  };

  return {
    ...snapshot,
    canEdit,
    addComment,
    setResolved,
    deleteComment,
    focusElement,
  };
};

export type CommentsState = ReturnType<typeof useComments>;

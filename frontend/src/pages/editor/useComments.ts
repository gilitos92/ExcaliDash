import { useEffect, useState } from "react";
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
  getComments,
  MAX_COMMENT_LENGTH,
  newCommentId,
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

  useEffect(() => {
    const api = excalidrawAPIRef.current;
    if (!isReady || !api?.onChange) return;
    let frame = 0;
    let lastKey = "";
    const refresh = () => {
      frame = 0;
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

  const updateComments = (
    elementId: string,
    update: (comments: DrawingComment[]) => DrawingComment[],
  ) => {
    const api = excalidrawAPIRef.current;
    if (!api || !canEdit) return false;
    let changed = false;
    const elements = api
      .getSceneElementsIncludingDeleted()
      .map((element: any) => {
        if (element.id !== elementId || element.isDeleted) return element;
        changed = true;
        return newElementWith(element, {
          customData: withComments(element, update(getComments(element))),
        });
      });
    if (!changed) return false;
    // An ordinary scene change: saved, synced, and undoable like any edit.
    api.updateScene({
      elements,
      captureUpdate: CaptureUpdateAction.IMMEDIATELY,
    });
    return true;
  };

  const addComment = (elementId: string, text: string) => {
    const trimmed = text.trim().slice(0, MAX_COMMENT_LENGTH);
    if (!trimmed) return false;
    return updateComments(elementId, (comments) => [
      ...comments,
      {
        id: newCommentId(),
        authorId: me.id,
        authorName: me.name,
        text: trimmed,
        createdAt: Date.now(),
        resolved: false,
      },
    ]);
  };

  const setResolved = (
    elementId: string,
    commentId: string,
    resolved: boolean,
  ) =>
    updateComments(elementId, (comments) =>
      comments.map((comment) =>
        comment.id === commentId ? { ...comment, resolved } : comment,
      ),
    );

  const deleteComment = (elementId: string, commentId: string) =>
    updateComments(elementId, (comments) =>
      comments.filter((comment) => comment.id !== commentId),
    );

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

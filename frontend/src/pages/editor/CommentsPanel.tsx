import React, { useState } from "react";
import { formatDistanceToNow } from "date-fns";
import { Check, MessageSquare, RotateCcw, Trash2, X } from "lucide-react";
import clsx from "clsx";
import { MAX_COMMENT_LENGTH } from "../../utils/comments";
import type { CommentsState } from "./useComments";

type CommentsPanelProps = {
  comments: CommentsState;
  onClose: () => void;
  top: string;
};

export const CommentsPanel: React.FC<CommentsPanelProps> = ({
  comments,
  onClose,
  top,
}) => {
  const [draft, setDraft] = useState("");
  const [showResolved, setShowResolved] = useState(false);
  const {
    threads,
    selectedElementId,
    selectedLabel,
    canEdit,
    addComment,
    setResolved,
    deleteComment,
    focusElement,
  } = comments;

  const submit = () => {
    if (!selectedElementId) return;
    if (addComment(selectedElementId, draft)) setDraft("");
  };

  const visibleThreads = threads
    .map((thread) => ({
      ...thread,
      comments: showResolved
        ? thread.comments
        : thread.comments.filter((comment) => !comment.resolved),
    }))
    .filter((thread) => thread.comments.length > 0);
  const resolvedCount = threads.reduce(
    (count, thread) => count + thread.comments.filter((c) => c.resolved).length,
    0,
  );

  return (
    <aside
      className="fixed right-0 bottom-0 z-30 flex w-80 max-w-[90vw] flex-col border-l border-gray-200 bg-white shadow-xl dark:border-neutral-800 dark:bg-neutral-900"
      style={{ top }}
      aria-label="Comments"
      // Keep typing and clicks here away from Excalidraw's shortcuts.
      onKeyDown={(event) => event.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-gray-200 px-4 py-3 dark:border-neutral-800">
        <h2 className="flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100">
          <MessageSquare size={16} /> Comments
        </h2>
        <button
          type="button"
          onClick={onClose}
          className="rounded-md p-1 text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-neutral-800"
          aria-label="Close comments"
        >
          <X size={16} />
        </button>
      </div>

      <div className="border-b border-gray-200 px-4 py-3 dark:border-neutral-800">
        {!canEdit ? (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            You can read comments, but only people who can edit this drawing can
            add them.
          </p>
        ) : selectedElementId ? (
          <form
            onSubmit={(event) => {
              event.preventDefault();
              submit();
            }}
          >
            <label className="mb-1 block text-xs font-medium text-gray-500 dark:text-gray-400">
              Comment on {selectedLabel}
            </label>
            <textarea
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && (event.metaKey || event.ctrlKey)) {
                  event.preventDefault();
                  submit();
                }
              }}
              maxLength={MAX_COMMENT_LENGTH}
              rows={3}
              placeholder="Write a comment…"
              className="ui-input w-full resize-none text-sm"
            />
            <div className="mt-2 flex items-center justify-between">
              <span className="text-[11px] text-gray-400">
                ⌘/Ctrl + Enter to post
              </span>
              <button
                type="submit"
                disabled={!draft.trim()}
                className="ui-button-primary px-3 py-1.5 text-sm disabled:opacity-50"
              >
                Comment
              </button>
            </div>
          </form>
        ) : (
          <p className="text-xs text-gray-500 dark:text-gray-400">
            Select one shape to comment on it.
          </p>
        )}
      </div>

      <div className="flex-1 overflow-y-auto px-4 py-3 custom-scrollbar">
        {visibleThreads.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-400">
            {threads.length === 0 ? "No comments yet." : "No open comments."}
          </p>
        ) : (
          <ul className="space-y-4">
            {visibleThreads.map((thread) => (
              <li key={thread.elementId}>
                <button
                  type="button"
                  onClick={() => focusElement(thread.elementId)}
                  className={clsx(
                    "mb-1 w-full truncate text-left text-xs font-semibold text-indigo-600 hover:underline dark:text-indigo-300",
                    thread.elementId === selectedElementId && "underline",
                  )}
                  title="Show this shape"
                >
                  {thread.label}
                </button>
                <ul className="space-y-2">
                  {thread.comments.map((comment) => (
                    <li
                      key={comment.id}
                      className={clsx(
                        "rounded-lg border border-gray-200 p-2 text-sm dark:border-neutral-800",
                        comment.resolved && "opacity-60",
                      )}
                    >
                      <div className="mb-1 flex items-center justify-between gap-2">
                        <span className="truncate font-medium text-gray-900 dark:text-gray-100">
                          {comment.authorName || "Someone"}
                        </span>
                        <span
                          className="shrink-0 text-[11px] text-gray-400"
                          title={new Date(comment.createdAt).toLocaleString()}
                        >
                          {formatDistanceToNow(comment.createdAt, {
                            addSuffix: true,
                          })}
                        </span>
                      </div>
                      <p className="whitespace-pre-wrap break-words text-gray-700 dark:text-gray-300">
                        {comment.text}
                      </p>
                      {canEdit ? (
                        <div className="mt-1 flex justify-end gap-1">
                          <button
                            type="button"
                            onClick={() =>
                              setResolved(
                                thread.elementId,
                                comment.id,
                                !comment.resolved,
                              )
                            }
                            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-gray-500 hover:bg-gray-100 dark:text-gray-400 dark:hover:bg-neutral-800"
                          >
                            {comment.resolved ? (
                              <RotateCcw size={12} />
                            ) : (
                              <Check size={12} />
                            )}
                            {comment.resolved ? "Reopen" : "Resolve"}
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              deleteComment(thread.elementId, comment.id)
                            }
                            className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] text-rose-600 hover:bg-rose-50 dark:text-rose-400 dark:hover:bg-rose-950/30"
                          >
                            <Trash2 size={12} /> Delete
                          </button>
                        </div>
                      ) : null}
                    </li>
                  ))}
                </ul>
              </li>
            ))}
          </ul>
        )}
      </div>

      {resolvedCount > 0 ? (
        <label className="flex items-center gap-2 border-t border-gray-200 px-4 py-2 text-xs text-gray-500 dark:border-neutral-800 dark:text-gray-400">
          <input
            type="checkbox"
            checked={showResolved}
            onChange={(event) => setShowResolved(event.target.checked)}
          />
          Show resolved ({resolvedCount})
        </label>
      ) : null}
    </aside>
  );
};

type CommentMarkersProps = {
  comments: CommentsState;
  minY: number;
  onOpen: (elementId: string) => void;
};

/** A small badge at the top-right corner of each shape with open comments. */
export const CommentMarkers: React.FC<CommentMarkersProps> = ({
  comments,
  minY,
  onOpen,
}) => (
  <>
    {comments.markers
      .filter((marker) => marker.y >= minY)
      .map((marker) => (
        <button
          key={marker.elementId}
          type="button"
          onClick={() => onOpen(marker.elementId)}
          className="fixed z-20 flex h-6 min-w-6 -translate-x-1/2 -translate-y-1/2 items-center justify-center gap-0.5 rounded-full rounded-bl-none bg-amber-400 px-1.5 text-[11px] font-bold text-amber-950 shadow-md ring-2 ring-white hover:bg-amber-300 dark:ring-neutral-900"
          style={{ left: marker.x, top: marker.y }}
          title={`${marker.openCount} open comment${marker.openCount === 1 ? "" : "s"}`}
          aria-label={`Open ${marker.openCount} comment${marker.openCount === 1 ? "" : "s"}`}
        >
          <MessageSquare size={11} />
          {marker.openCount}
        </button>
      ))}
  </>
);

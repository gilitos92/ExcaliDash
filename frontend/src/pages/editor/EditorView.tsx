import React from "react";
import type { DrawingSnapshotFull } from "../../api";
import { HistoryPreviewCanvas } from "./HistoryPreviewCanvas";
import { Excalidraw, MainMenu } from "@excalidraw/excalidraw";
import {
  ArrowLeft,
  ChevronDown,
  ChevronUp,
  CloudOff,
  History,
  Loader2,
  MessageSquare,
  Play,
  Share2,
} from "lucide-react";
import clsx from "clsx";
import { Toaster } from "sonner";
import { LanguageSelector } from "../../components/LanguageSelector";
import { InlineEditInput } from "../../components/InlineEditInput";
import { GridStepSelector } from "../../components/GridStepSelector";
import { ShareModal } from "../../components/ShareModal";
import { UserAvatar as ProfileAvatar } from "../../components/UserAvatar";
import type { UserIdentity } from "../../utils/identity";
import { UIOptions, validateEmbeddableUrl } from "./shared";
import type { Peer } from "./useEditorCollaboration";
import { ExportMenu } from "./ExportMenu";
import { PresentationControls } from "./PresentationControls";
import type { SlideMask } from "./usePresentationMode";
import { CommentMarkers, CommentsPanel } from "./CommentsPanel";
import type { CommentsState } from "./useComments";
import { countOpenComments } from "../../utils/comments";

export type PresentationProps = {
  isPresenting: boolean;
  slideIndex: number;
  slideCount: number;
  slideName: string;
  slideMask?: SlideMask | null;
  startPresentation: () => void;
  stopPresentation: () => void;
  nextSlide: () => void;
  previousSlide: () => void;
};

const NOT_PRESENTING: PresentationProps = {
  isPresenting: false,
  slideIndex: 0,
  slideCount: 0,
  slideName: "",
  startPresentation: () => undefined,
  stopPresentation: () => undefined,
  nextSlide: () => undefined,
  previousSlide: () => undefined,
};

type EditorViewProps = {
  id?: string;
  accessLevel: "none" | "view" | "edit" | "owner";
  autoHideEnabled: boolean;
  autosaveFailing: boolean;
  canEdit: boolean;
  drawingName: string;
  editorContainerRef: React.RefObject<HTMLDivElement>;
  initialData: any;
  isHeaderVisible: boolean;
  isHistoryOpen: boolean;
  historyPreview: DrawingSnapshotFull | null;
  historyButtonRef: React.RefObject<HTMLButtonElement>;
  shareButtonRef: React.RefObject<HTMLButtonElement>;
  isRenaming: boolean;
  isSavingOnLeave: boolean;
  isSceneLoading: boolean;
  langCode: string;
  loadError: string | null;
  me: UserIdentity;
  newName: string;
  peers: Peer[];
  followedUserId: string | null;
  onToggleFollow: (peer: Peer) => void;
  theme: string;
  onBackClick: () => void;
  onBackIntent: () => void;
  onCanvasChange: (
    elements: readonly any[],
    appState: any,
    files?: Record<string, any>,
  ) => void;
  onCanvasDropCapture: (event: React.DragEvent<HTMLDivElement>) => void;
  onExportClick: () => void;
  onExportPdf: () => void;
  onExportPptx: () => void;
  onExportMenuOpenChange?: (isOpen: boolean) => void;
  presentation?: PresentationProps;
  comments?: CommentsState;
  isCommentsOpen?: boolean;
  onToggleComments?: () => void;
  onOpenCommentThread?: (elementId: string) => void;
  onLibraryChange: (items: readonly any[]) => void;
  onNavigateHome: () => void;
  onNewNameChange: (value: string) => void;
  onPointerUpdate: (payload: any) => void;
  onRenameCancel: () => void;
  onRenameStart: () => void;
  onRenameSubmit: () => void;
  onSetExcalidrawAPI: (api: any) => void;
  onSetLangCode: (langCode: string) => void;
  gridStep: number;
  onSetGridStep: (gridStep: number) => void;
  onShareOpen: () => void;
  isShareOpen: boolean;
  onCloseShare: () => void;
  onHistoryOpen: () => void;
  onToggleAutoHide: () => void;
  onToggleTheme: () => void;
};

const CollaboratorAvatar = ({
  user,
  label,
  inactive = false,
  followed = false,
  onClick,
}: {
  user: UserIdentity;
  label: string;
  inactive?: boolean;
  followed?: boolean;
  onClick?: () => void;
}) => {
  const title = onClick
    ? `${followed ? "Stop following" : "Follow"} ${label}`
    : label;
  const avatar = (
    <ProfileAvatar
      name={user.name}
      size="toolbar"
      className={clsx(
        "transition-all duration-300",
        inactive && "opacity-30 grayscale",
      )}
    />
  );
  return (
    <div className="relative group" data-testid="collaborator-avatar">
      {onClick ? (
        <button
          type="button"
          onClick={onClick}
          aria-pressed={followed}
          aria-label={title}
          className={clsx(
            "block rounded-[38%]",
            followed &&
              "ring-2 ring-indigo-500 ring-offset-2 dark:ring-offset-neutral-900",
          )}
        >
          {avatar}
        </button>
      ) : (
        avatar
      )}
      <div className="pointer-events-none absolute right-0 top-full z-50 mt-2 whitespace-nowrap rounded-lg bg-slate-900 px-2 py-1 text-xs text-white opacity-0 transition-opacity group-hover:opacity-100">
        {title}
      </div>
    </div>
  );
};

export const EditorView: React.FC<EditorViewProps> = ({
  id,
  accessLevel,
  autoHideEnabled,
  autosaveFailing,
  canEdit,
  drawingName,
  editorContainerRef,
  initialData,
  isHeaderVisible,
  isHistoryOpen,
  historyPreview,
  historyButtonRef,
  shareButtonRef,
  isRenaming,
  isSavingOnLeave,
  isSceneLoading,
  langCode,
  loadError,
  me,
  newName,
  peers,
  followedUserId,
  onToggleFollow,
  theme,
  onBackClick,
  onBackIntent,
  onCanvasChange,
  onCanvasDropCapture,
  onExportClick,
  onExportPdf,
  onExportPptx,
  onExportMenuOpenChange,
  presentation = NOT_PRESENTING,
  comments,
  isCommentsOpen = false,
  onToggleComments,
  onOpenCommentThread,
  onLibraryChange,
  onNavigateHome,
  onNewNameChange,
  onPointerUpdate,
  onRenameCancel,
  onRenameStart,
  onRenameSubmit,
  onSetExcalidrawAPI,
  onSetLangCode,
  gridStep,
  onSetGridStep,
  onShareOpen,
  isShareOpen,
  onCloseShare,
  onHistoryOpen,
  onToggleAutoHide,
  onToggleTheme,
}) => (
  <div
    className="h-screen flex flex-col bg-white dark:bg-neutral-950 overflow-hidden"
    onKeyDownCapture={(event) => {
      if (event.altKey && event.shiftKey && event.code === "KeyD") {
        event.preventDefault();
        event.stopPropagation();
        onToggleTheme();
      }
    }}
  >
    <header
      // Hidden while presenting: keep it out of keyboard focus too.
      {...(presentation.isPresenting ? { inert: "" } : {})}
      className={clsx(
        "h-16 bg-white dark:bg-neutral-900 border-b border-gray-200 dark:border-neutral-800 flex items-center px-4 justify-between z-10 fixed top-0 left-0 right-0 transition-all duration-300",
        (isHeaderVisible || isShareOpen) && !presentation.isPresenting
          ? "translate-y-0"
          : "-translate-y-full",
      )}
    >
      <div className="flex items-center gap-4">
        <button
          onClick={onBackClick}
          onPointerEnter={onBackIntent}
          onFocus={onBackIntent}
          disabled={isSavingOnLeave}
          className={`flex items-center gap-2 p-2 hover:bg-gray-100 dark:hover:bg-neutral-800 rounded-full text-gray-600 dark:text-gray-300 disabled:opacity-50 disabled:cursor-wait transition-all duration-200 ${isSavingOnLeave ? "pr-4" : ""}`}
        >
          {isSavingOnLeave ? (
            <>
              <Loader2 size={20} className="animate-spin" />
              <span className="text-sm font-medium">Saving changes...</span>
            </>
          ) : (
            <ArrowLeft size={20} />
          )}
        </button>
        {isRenaming ? (
          <InlineEditInput
            aria-label="Drawing name"
            value={newName}
            onChange={(e) => onNewNameChange(e.target.value)}
            onCommit={onRenameSubmit}
            onCancel={onRenameCancel}
            className="font-medium text-gray-900 dark:text-white bg-transparent px-2 py-1 border-2 border-indigo-500 rounded-md outline-none min-w-[200px]"
            style={{ width: `${Math.max(200, newName.length * 9 + 20)}px` }}
          />
        ) : (
          <h1
            className="font-medium text-gray-900 dark:text-white px-2 py-1 hover:bg-gray-100 dark:hover:bg-neutral-800 rounded cursor-text"
            onDoubleClick={onRenameStart}
          >
            {drawingName}
          </h1>
        )}
      </div>
      <div className="flex items-center gap-3">
        {canEdit && autosaveFailing ? (
          <span
            className="flex items-center gap-1.5 text-xs font-semibold px-2 py-1 rounded-full bg-red-100 text-red-800 dark:bg-red-900/30 dark:text-red-200 border border-red-200 dark:border-red-800"
            title="Your recent changes could not be saved. Check your connection and try again."
            role="status"
          >
            <CloudOff size={14} />
            Unsaved changes
          </span>
        ) : null}
        {!canEdit ? (
          <span className="text-xs font-semibold px-2 py-1 rounded-full bg-amber-100 text-amber-900 dark:bg-amber-900/30 dark:text-amber-200 border border-amber-200 dark:border-amber-800">
            Read-only
          </span>
        ) : null}
        {canEdit && id ? (
          <button
            ref={historyButtonRef}
            onClick={onHistoryOpen}
            className="ui-toolbar-button"
            title="Version History"
          >
            <History size={20} />
          </button>
        ) : null}
        {accessLevel === "owner" && id ? (
          <div className="relative inline-flex">
            <button
              ref={shareButtonRef}
              onClick={onShareOpen}
              className="ui-toolbar-button"
              title="Share"
            >
              <Share2 size={20} />
            </button>
          </div>
        ) : null}
        <button
          onClick={onToggleAutoHide}
          className="ui-toolbar-button"
          title={autoHideEnabled ? "Disable auto-hide" : "Enable auto-hide"}
        >
          {autoHideEnabled ? (
            <ChevronUp size={20} />
          ) : (
            <ChevronDown size={20} />
          )}
        </button>
        <div className="h-6 w-px bg-gray-300 dark:bg-gray-700" />
        {comments && onToggleComments ? (
          <button
            onClick={onToggleComments}
            className={clsx(
              "ui-toolbar-button relative",
              isCommentsOpen &&
                "bg-indigo-50 text-indigo-600 dark:bg-neutral-800 dark:text-indigo-300",
            )}
            title={
              isHistoryOpen
                ? "Comments are unavailable while previewing history"
                : "Comments"
            }
            aria-label="Comments"
            disabled={isHistoryOpen}
            aria-pressed={isCommentsOpen}
          >
            <MessageSquare size={20} />
            {countOpenComments(comments.threads) > 0 ? (
              <span className="absolute -right-0.5 -top-0.5 flex h-4 min-w-4 items-center justify-center rounded-full bg-amber-400 px-1 text-[10px] font-bold text-amber-950">
                {countOpenComments(comments.threads)}
              </span>
            ) : null}
          </button>
        ) : null}
        <button
          onClick={presentation.startPresentation}
          className="ui-toolbar-button"
          title={
            isHistoryOpen
              ? "Close version history to present"
              : "Present frames as slides"
          }
          aria-label="Present"
          disabled={!initialData || isHistoryOpen}
        >
          <Play size={20} />
        </button>
        <ExportMenu
          canExportFile={Boolean(id)}
          onExportExcalidraw={onExportClick}
          onExportPdf={onExportPdf}
          onExportPptx={onExportPptx}
          onOpenChange={onExportMenuOpenChange}
        />
        <div className="h-6 w-px bg-gray-300 dark:bg-gray-700" />
        <div className="flex items-center">
          <CollaboratorAvatar user={me} label={`${me.name} (You)`} />
          {peers.length > 0 ? (
            <>
              <div className="h-6 w-px bg-gray-300 dark:bg-gray-700 mx-2" />
              <div className="flex items-center gap-2">
                {peers.map((peer) => (
                  <CollaboratorAvatar
                    key={peer.id}
                    user={peer}
                    label={peer.name}
                    inactive={!peer.isActive}
                    followed={peer.id === followedUserId}
                    onClick={() => onToggleFollow(peer)}
                  />
                ))}
              </div>
            </>
          ) : null}
        </div>
      </div>
    </header>
    {accessLevel === "owner" && id ? (
      <ShareModal
        drawingId={id}
        drawingName={drawingName}
        isOpen={isShareOpen}
        onClose={onCloseShare}
        anchorRef={shareButtonRef}
      />
    ) : null}
    <div
      ref={editorContainerRef}
      className={clsx(
        "relative w-full flex-1",
        presentation.isPresenting && "excalidash-presenting",
      )}
      onDropCapture={(event) => {
        // Presenting is view only: dropped files must not reach the drawing.
        if (isHistoryOpen || presentation.isPresenting) {
          event.preventDefault();
          event.stopPropagation();
          return;
        }
        onCanvasDropCapture(event);
      }}
      style={{
        height:
          isHeaderVisible && !presentation.isPresenting
            ? "calc(100vh - 4rem)"
            : "100vh",
        marginTop: isHeaderVisible && !presentation.isPresenting ? "4rem" : "0",
      }}
    >
      {loadError ? (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-4 bg-white dark:bg-neutral-950 px-6">
          <div className="text-center">
            <h2 className="text-xl font-bold text-gray-900 dark:text-gray-100">
              Unable to open drawing
            </h2>
            <p className="mt-2 text-sm text-gray-600 dark:text-gray-400">
              {loadError}
            </p>
          </div>
          <button onClick={onNavigateHome} className="ui-button-secondary px-4">
            Back to dashboard
          </button>
        </div>
      ) : initialData ? (
        <Excalidraw
          key={id}
          theme={theme === "dark" ? "dark" : "light"}
          langCode={langCode}
          initialData={initialData}
          onChange={onCanvasChange}
          onPointerUpdate={onPointerUpdate}
          onLibraryChange={onLibraryChange}
          excalidrawAPI={onSetExcalidrawAPI}
          UIOptions={UIOptions}
          validateEmbeddable={validateEmbeddableUrl}
          viewModeEnabled={
            !canEdit || isHistoryOpen || presentation.isPresenting
          }
          // Only while presenting: a fixed false would block Excalidraw's own
          // Zen mode toggle (Alt+Z) in the editor.
          zenModeEnabled={presentation.isPresenting ? true : undefined}
        >
          <MainMenu>
            <MainMenu.Item onSelect={onToggleTheme} shortcut="Shift+Alt+D">
              {theme === "dark" ? "Light mode" : "Dark mode"}
            </MainMenu.Item>
            <MainMenu.DefaultItems.SaveAsImage />
            <MainMenu.DefaultItems.ClearCanvas />
            <MainMenu.DefaultItems.ChangeCanvasBackground />
            <MainMenu.DefaultItems.Help />
            <MainMenu.Separator />
            <MainMenu.ItemCustom>
              <GridStepSelector gridStep={gridStep} onChange={onSetGridStep} />
            </MainMenu.ItemCustom>
            <MainMenu.ItemCustom>
              <LanguageSelector langCode={langCode} onChange={onSetLangCode} />
            </MainMenu.ItemCustom>
          </MainMenu>
        </Excalidraw>
      ) : (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 text-gray-500 dark:text-gray-400">
          <span className="text-sm font-medium">
            {isSceneLoading ? "Loading drawing..." : "Preparing canvas..."}
          </span>
        </div>
      )}
      {historyPreview ? (
        <HistoryPreviewCanvas
          snapshot={historyPreview}
          theme={theme}
          langCode={langCode}
        />
      ) : null}
      {presentation.isPresenting && presentation.slideMask ? (
        // Covers everything around the current slide with the canvas color.
        <div
          aria-hidden
          className="pointer-events-none fixed z-40"
          style={{
            left: presentation.slideMask.left,
            top: presentation.slideMask.top,
            width: presentation.slideMask.width,
            height: presentation.slideMask.height,
            boxShadow: `0 0 0 200vmax ${presentation.slideMask.color}`,
            filter: presentation.slideMask.filter,
          }}
        />
      ) : null}
      {comments &&
      !presentation.isPresenting &&
      !isHistoryOpen &&
      onOpenCommentThread ? (
        <CommentMarkers
          comments={comments}
          minY={isHeaderVisible ? 64 : 0}
          onOpen={onOpenCommentThread}
        />
      ) : null}
      {comments &&
      isCommentsOpen &&
      !presentation.isPresenting &&
      !isHistoryOpen &&
      onToggleComments ? (
        <CommentsPanel
          comments={comments}
          onClose={onToggleComments}
          top={isHeaderVisible ? "4rem" : "0"}
        />
      ) : null}
      {presentation.isPresenting ? (
        <PresentationControls
          slideIndex={presentation.slideIndex}
          slideCount={presentation.slideCount}
          slideName={presentation.slideName}
          onNext={presentation.nextSlide}
          onPrevious={presentation.previousSlide}
          onExit={presentation.stopPresentation}
        />
      ) : null}
      <Toaster position="bottom-center" />
    </div>
  </div>
);

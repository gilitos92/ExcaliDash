import { useCallback, useEffect, useRef, useState } from "react";
import { CaptureUpdateAction } from "@excalidraw/excalidraw";
import { toast } from "sonner";
import { getFramesInReadingOrder } from "../../utils/frameExport";

// Presents a drawing's frames as slides: full screen, view only, one frame at a
// time in reading order. Collaborators who follow the presenter's viewport see
// the same slides, because each slide change is an ordinary viewport change.

type PresentationState = {
  frames: Array<{ id: string; name: string }>;
  index: number;
};

type SavedView = {
  frameRendering: any;
  scrollX: number;
  scrollY: number;
  zoom: any;
};

const NEXT_KEYS = new Set(["ArrowRight", "ArrowDown", "PageDown", " ", "Enter"]);
const PREVIOUS_KEYS = new Set(["ArrowLeft", "ArrowUp", "PageUp", "Backspace"]);

export const usePresentationMode = ({
  refs,
}: {
  refs: { excalidrawAPI: React.MutableRefObject<any> };
}) => {
  const [state, setState] = useState<PresentationState | null>(null);
  const savedViewRef = useRef<SavedView | null>(null);
  const enteredFullscreenRef = useRef(false);
  const isPresenting = state !== null;

  const showFrame = useCallback(
    (frameId: string, animate: boolean) => {
      const api = refs.excalidrawAPI.current;
      const frame = api
        ?.getSceneElements()
        .find((element: any) => element.id === frameId && !element.isDeleted);
      if (!api || !frame) return;
      api.scrollToContent(frame, {
        fitToViewport: true,
        viewportZoomFactor: 1,
        animate,
        duration: 300,
      });
    },
    [refs],
  );

  const stop = useCallback(() => {
    const api = refs.excalidrawAPI.current;
    const saved = savedViewRef.current;
    savedViewRef.current = null;
    if (api && saved) {
      api.updateScene({
        appState: {
          frameRendering: saved.frameRendering,
          scrollX: saved.scrollX,
          scrollY: saved.scrollY,
          zoom: saved.zoom,
        },
        captureUpdate: CaptureUpdateAction.NEVER,
      });
    }
    if (enteredFullscreenRef.current && document.fullscreenElement) {
      void document.exitFullscreen?.().catch(() => undefined);
    }
    enteredFullscreenRef.current = false;
    setState(null);
  }, [refs]);

  const start = useCallback(async () => {
    const api = refs.excalidrawAPI.current;
    if (!api || savedViewRef.current) return;
    const frames = getFramesInReadingOrder(api.getSceneElements() as any[]);
    if (frames.length === 0) {
      toast.info("Add frames to present: each frame becomes a slide.");
      return;
    }
    const appState = api.getAppState();
    savedViewRef.current = {
      frameRendering: appState.frameRendering,
      scrollX: appState.scrollX,
      scrollY: appState.scrollY,
      zoom: appState.zoom,
    };
    api.updateScene({
      appState: {
        frameRendering: {
          ...appState.frameRendering,
          enabled: true,
          clip: true,
          name: false,
          outline: false,
        },
      },
      captureUpdate: CaptureUpdateAction.NEVER,
    });
    try {
      if (!document.fullscreenElement && document.documentElement.requestFullscreen) {
        await document.documentElement.requestFullscreen();
        enteredFullscreenRef.current = true;
      }
    } catch {
      // Full screen is optional: the browser may refuse it (for example inside an iframe).
    }
    setState({
      frames: frames.map((frame: any) => ({
        id: frame.id,
        name: typeof frame.name === "string" ? frame.name.trim() : "",
      })),
      index: 0,
    });
  }, [refs]);

  const goTo = useCallback((index: number) => {
    setState((current) =>
      current
        ? {
            ...current,
            index: Math.max(0, Math.min(current.frames.length - 1, index)),
          }
        : current,
    );
  }, []);

  const next = useCallback(() => {
    setState((current) =>
      current
        ? { ...current, index: Math.min(current.frames.length - 1, current.index + 1) }
        : current,
    );
  }, []);

  const previous = useCallback(() => {
    setState((current) =>
      current ? { ...current, index: Math.max(0, current.index - 1) } : current,
    );
  }, []);

  // Show the current slide once the editor has resized for presenting (the
  // header disappears and the page may have just entered full screen).
  const currentFrameId = state ? state.frames[state.index].id : null;
  const shownOnceRef = useRef(false);
  useEffect(() => {
    if (!currentFrameId) {
      shownOnceRef.current = false;
      return;
    }
    const animate = shownOnceRef.current;
    shownOnceRef.current = true;
    const timer = window.setTimeout(() => showFrame(currentFrameId, animate), animate ? 0 : 150);
    return () => window.clearTimeout(timer);
  }, [currentFrameId, showFrame]);

  useEffect(() => {
    if (!currentFrameId) return;
    const onResize = () => showFrame(currentFrameId, false);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [currentFrameId, showFrame]);

  useEffect(() => {
    if (!isPresenting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      let handled = true;
      if (event.key === "Escape") stop();
      else if (NEXT_KEYS.has(event.key)) next();
      else if (PREVIOUS_KEYS.has(event.key)) previous();
      else if (event.key === "Home") goTo(0);
      else if (event.key === "End") goTo(Number.MAX_SAFE_INTEGER);
      else handled = false;
      if (handled) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    // Leaving full screen (the browser's own Escape) ends the presentation too.
    const onFullscreenChange = () => {
      if (enteredFullscreenRef.current && !document.fullscreenElement) stop();
    };
    window.addEventListener("keydown", onKeyDown, true);
    document.addEventListener("fullscreenchange", onFullscreenChange);
    return () => {
      window.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("fullscreenchange", onFullscreenChange);
    };
  }, [goTo, isPresenting, next, previous, stop]);

  // Leaving the editor while presenting restores nothing, but must not leave
  // the page in full screen.
  useEffect(
    () => () => {
      if (enteredFullscreenRef.current && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => undefined);
      }
    },
    [],
  );

  return {
    isPresenting,
    slideIndex: state?.index ?? 0,
    slideCount: state?.frames.length ?? 0,
    slideName: state ? state.frames[state.index].name : "",
    startPresentation: start,
    stopPresentation: stop,
    nextSlide: next,
    previousSlide: previous,
  };
};

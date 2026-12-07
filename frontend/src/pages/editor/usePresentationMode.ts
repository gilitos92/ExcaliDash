import { useCallback, useEffect, useRef, useState } from "react";
import type { MutableRefObject } from "react";
import {
  CaptureUpdateAction,
  sceneCoordsToViewportCoords,
} from "@excalidraw/excalidraw";
import { toast } from "sonner";
import { getFramesInReadingOrder } from "../../utils/frameExport";

// Presents a drawing's frames as slides: full screen, view only, one frame at a
// time in reading order. Collaborators who follow the presenter's viewport see
// the same slides, because each slide change is an ordinary viewport change.

type Slide = { id: string; name: string };
type PresentationState = { slides: Slide[]; index: number };

/** The current slide's position on screen, for masking everything else. */
export type SlideMask = {
  left: number;
  top: number;
  width: number;
  height: number;
  color: string;
  filter: string;
};

type SavedView = {
  frameRendering: any;
  scrollX: number;
  scrollY: number;
  zoom: any;
};

const NEXT_KEYS = new Set([
  "ArrowRight",
  "ArrowDown",
  "PageDown",
  " ",
  "Enter",
]);
const PREVIOUS_KEYS = new Set(["ArrowLeft", "ArrowUp", "PageUp", "Backspace"]);
// Excalidraw darkens the canvas with this filter in dark mode; the mask uses it
// too, so it matches the canvas background.
const DARK_MODE_FILTER = "invert(93%) hue-rotate(180deg)";

/** Keys typed into fields, and Enter/Space on buttons, belong to the control. */
const isInteractiveTarget = (target: EventTarget | null, key: string) => {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  if (target.closest("input, textarea, select, [role='dialog']")) return true;
  return (
    (key === "Enter" || key === " ") &&
    target.closest("button, a, [role='button']") !== null
  );
};

const findFrame = (api: any, id: string | null) =>
  id
    ? api
        ?.getSceneElements()
        .find((element: any) => element.id === id && !element.isDeleted)
    : undefined;

/**
 * The canvas colour as an opaque colour: a transparent or translucent
 * background is composited over white, as the canvas shows it.
 */
const opaqueColor = (color: unknown) => {
  if (typeof document === "undefined" || typeof color !== "string") {
    return "#ffffff";
  }
  const canvas = document.createElement("canvas");
  canvas.width = 1;
  canvas.height = 1;
  const context = canvas.getContext("2d");
  if (!context) return "#ffffff";
  context.fillStyle = "#ffffff";
  context.fillRect(0, 0, 1, 1);
  context.fillStyle = color;
  context.fillRect(0, 0, 1, 1);
  const [r, g, b] = context.getImageData(0, 0, 1, 1).data;
  return `rgb(${r}, ${g}, ${b})`;
};

const maskFor = (frame: any, appState: any): SlideMask => {
  const topLeft = sceneCoordsToViewportCoords(
    { sceneX: frame.x, sceneY: frame.y },
    appState,
  );
  const bottomRight = sceneCoordsToViewportCoords(
    { sceneX: frame.x + frame.width, sceneY: frame.y + frame.height },
    appState,
  );
  return {
    left: topLeft.x,
    top: topLeft.y,
    width: bottomRight.x - topLeft.x,
    height: bottomRight.y - topLeft.y,
    color: opaqueColor(appState.viewBackgroundColor),
    filter: appState.theme === "dark" ? DARK_MODE_FILTER : "none",
  };
};

const sameMask = (a: SlideMask | null, b: SlideMask) =>
  a !== null &&
  Math.abs(a.left - b.left) < 0.5 &&
  Math.abs(a.top - b.top) < 0.5 &&
  Math.abs(a.width - b.width) < 0.5 &&
  Math.abs(a.height - b.height) < 0.5 &&
  a.color === b.color &&
  a.filter === b.filter;

export const usePresentationMode = ({
  excalidrawAPIRef,
}: {
  excalidrawAPIRef: MutableRefObject<any>;
}) => {
  const [state, setState] = useState<PresentationState | null>(null);
  const [mask, setMask] = useState<SlideMask | null>(null);
  const savedViewRef = useRef<SavedView | null>(null);
  const enteredFullscreenRef = useRef(false);
  // Changes on every start and stop, so a start that is still waiting for full
  // screen knows it was cancelled.
  const runRef = useRef(0);
  const mountedRef = useRef(true);
  const stateRef = useRef<PresentationState | null>(null);
  // The last frame shown, kept even if it is deleted later: scrolling to it
  // without animation is how a running slide animation is cancelled.
  const lastShownFrameRef = useRef<any>(null);
  useEffect(() => {
    stateRef.current = state;
  }, [state]);
  const isPresenting = state !== null;
  const currentSlideId = state ? (state.slides[state.index]?.id ?? null) : null;

  const showSlide = useCallback(
    (slideId: string, animate: boolean) => {
      const api = excalidrawAPIRef.current;
      const frame = findFrame(api, slideId);
      if (!api || !frame) return;
      lastShownFrameRef.current = frame;
      api.scrollToContent(frame, {
        fitToViewport: true,
        viewportZoomFactor: 1,
        animate,
        duration: 300,
      });
    },
    [excalidrawAPIRef],
  );

  const stop = useCallback(() => {
    runRef.current += 1;
    const api = excalidrawAPIRef.current;
    const saved = savedViewRef.current;
    savedViewRef.current = null;
    if (api && saved) {
      // A slide animation still in flight would overwrite the restored view,
      // so finish it first with an immediate scroll.
      if (lastShownFrameRef.current) {
        api.scrollToContent(lastShownFrameRef.current, { animate: false });
      }
      lastShownFrameRef.current = null;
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
    setMask(null);
    setState(null);
  }, [excalidrawAPIRef]);

  const start = useCallback(async () => {
    const api = excalidrawAPIRef.current;
    if (!api || savedViewRef.current) return;
    const appState = api.getAppState();
    if (appState.userToFollow) {
      toast.info("Stop following your collaborator before presenting.");
      return;
    }
    const frames = getFramesInReadingOrder(api.getSceneElements() as any[]);
    if (frames.length === 0) {
      toast.info("Add frames to present: each frame becomes a slide.");
      return;
    }
    const run = ++runRef.current;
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
      if (
        !document.fullscreenElement &&
        document.documentElement.requestFullscreen
      ) {
        await document.documentElement.requestFullscreen();
        enteredFullscreenRef.current = true;
      }
    } catch {
      // Full screen is optional: the browser may refuse it (for example inside an iframe).
    }
    if (run !== runRef.current || !mountedRef.current) {
      // Stopped, or the editor closed, while the browser entered full screen.
      if (enteredFullscreenRef.current && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => undefined);
      }
      enteredFullscreenRef.current = false;
      return;
    }
    setState({
      slides: frames.map((frame: any) => ({
        id: frame.id,
        name: typeof frame.name === "string" ? frame.name.trim() : "",
      })),
      index: 0,
    });
  }, [excalidrawAPIRef]);

  const goTo = useCallback((index: number) => {
    setState((current) =>
      current
        ? {
            ...current,
            index: Math.max(0, Math.min(current.slides.length - 1, index)),
          }
        : current,
    );
  }, []);

  const next = useCallback(() => {
    setState((current) =>
      current
        ? {
            ...current,
            index: Math.min(current.slides.length - 1, current.index + 1),
          }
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
  const shownOnceRef = useRef(false);
  useEffect(() => {
    if (!currentSlideId) {
      shownOnceRef.current = false;
      return;
    }
    const animate = shownOnceRef.current;
    shownOnceRef.current = true;
    const timer = window.setTimeout(
      () => showSlide(currentSlideId, animate),
      animate ? 0 : 150,
    );
    return () => window.clearTimeout(timer);
  }, [currentSlideId, showSlide]);

  useEffect(() => {
    if (!currentSlideId) return;
    const onResize = () => showSlide(currentSlideId, false);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [currentSlideId, showSlide]);

  // Follow the scene while presenting: keep the mask on the current frame, and
  // drop slides whose frames were deleted (by anyone), ending when none remain.
  useEffect(() => {
    const api = excalidrawAPIRef.current;
    if (!isPresenting || !api?.onChange) return;
    let pending = 0;
    const refresh = () => {
      pending = 0;
      const current = stateRef.current;
      if (!current) return;
      const remaining = current.slides.filter((slide) =>
        findFrame(api, slide.id),
      );
      if (remaining.length === 0) {
        stop();
        return;
      }
      if (remaining.length !== current.slides.length) {
        const currentId = current.slides[current.index]?.id;
        const kept = remaining.findIndex((slide) => slide.id === currentId);
        setState({
          slides: remaining,
          index:
            kept >= 0 ? kept : Math.min(current.index, remaining.length - 1),
        });
        return;
      }
      const frame = findFrame(api, current.slides[current.index]?.id ?? null);
      if (!frame) return;
      const next = maskFor(frame, api.getAppState());
      setMask((previousMask) =>
        sameMask(previousMask, next) ? previousMask : next,
      );
    };
    refresh();
    const unsubscribe = api.onChange(() => {
      if (!pending) pending = window.requestAnimationFrame(refresh);
    });
    return () => {
      if (pending) window.cancelAnimationFrame(pending);
      unsubscribe?.();
    };
  }, [currentSlideId, isPresenting, excalidrawAPIRef, stop]);

  useEffect(() => {
    if (!isPresenting) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isInteractiveTarget(event.target, event.key)) return;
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

  // Leaving the editor must not leave the page in full screen, including when
  // a start is still waiting for the browser.
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      runRef.current += 1;
      if (enteredFullscreenRef.current && document.fullscreenElement) {
        void document.exitFullscreen?.().catch(() => undefined);
      }
      enteredFullscreenRef.current = false;
    };
  }, []);

  return {
    isPresenting,
    slideIndex: state?.index ?? 0,
    slideCount: state?.slides.length ?? 0,
    slideName: state ? (state.slides[state.index]?.name ?? "") : "",
    slideMask: mask,
    startPresentation: start,
    stopPresentation: stop,
    nextSlide: next,
    previousSlide: previous,
  };
};

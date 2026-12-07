import React, { useEffect, useRef } from "react";
import { ChevronLeft, ChevronRight, X } from "lucide-react";

type PresentationControlsProps = {
  slideIndex: number;
  slideCount: number;
  slideName: string;
  onNext: () => void;
  onPrevious: () => void;
  onExit: () => void;
};

export const PresentationControls: React.FC<PresentationControlsProps> = ({
  slideIndex,
  slideCount,
  slideName,
  onNext,
  onPrevious,
  onExit,
}) => {
  const regionRef = useRef<HTMLDivElement>(null);
  // Take focus from the (now hidden) Present button, so the slide keys work
  // right away, also after starting with the keyboard.
  useEffect(() => {
    regionRef.current?.focus({ preventScroll: true });
  }, []);
  return (
    <div
      ref={regionRef}
      tabIndex={-1}
      role="region"
      aria-label="Presentation controls"
      className="group fixed inset-x-0 bottom-0 z-50 flex justify-center pb-5 pt-10 outline-none"
      data-testid="presentation-controls"
    >
      <div className="flex items-center gap-1 rounded-full border border-slate-200 bg-white/90 px-2 py-1 text-sm text-slate-700 opacity-30 shadow-lg backdrop-blur transition-opacity duration-200 group-hover:opacity-100 focus-within:opacity-100 dark:border-neutral-700 dark:bg-neutral-900/90 dark:text-neutral-200">
        <button
          type="button"
          onClick={onPrevious}
          disabled={slideIndex === 0}
          className="rounded-full p-2 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-neutral-800"
          title="Previous slide (←)"
          aria-label="Previous slide"
        >
          <ChevronLeft size={18} />
        </button>
        <span
          className="min-w-[5rem] px-2 text-center tabular-nums"
          aria-live="polite"
        >
          {slideIndex + 1} / {slideCount}
          {slideName ? (
            <span className="ml-2 max-w-[16rem] truncate align-bottom text-slate-400 dark:text-neutral-500 inline-block">
              {slideName}
            </span>
          ) : null}
        </span>
        <button
          type="button"
          onClick={onNext}
          disabled={slideIndex >= slideCount - 1}
          className="rounded-full p-2 hover:bg-slate-100 disabled:opacity-30 dark:hover:bg-neutral-800"
          title="Next slide (→ or Space)"
          aria-label="Next slide"
        >
          <ChevronRight size={18} />
        </button>
        <div className="mx-1 h-5 w-px bg-slate-200 dark:bg-neutral-700" />
        <button
          type="button"
          onClick={onExit}
          className="rounded-full p-2 hover:bg-slate-100 dark:hover:bg-neutral-800"
          title="End presentation (Esc)"
          aria-label="End presentation"
        >
          <X size={18} />
        </button>
      </div>
    </div>
  );
};

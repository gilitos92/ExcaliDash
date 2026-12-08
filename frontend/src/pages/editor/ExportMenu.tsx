import React, { useEffect, useRef, useState } from "react";
import { Download, FileDown, FileText, Presentation } from "lucide-react";
import clsx from "clsx";

type ExportMenuProps = {
  onExportExcalidraw: () => void;
  onExportPdf: () => void;
  onExportPptx: () => void;
  canExportFile: boolean;
  onOpenChange?: (isOpen: boolean) => void;
};

export const ExportMenu: React.FC<ExportMenuProps> = ({
  onExportExcalidraw,
  onExportPdf,
  onExportPptx,
  canExportFile,
  onOpenChange,
}) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);

  // Tell the editor while the menu is open, so auto-hide keeps the header
  // (and the menu inside it) on screen.
  useEffect(() => {
    onOpenChange?.(isOpen);
  }, [isOpen, onOpenChange]);
  useEffect(() => () => onOpenChange?.(false), [onOpenChange]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setIsOpen(false);
    };
    // A document-level listener, because the header's transform would confine
    // a fixed backdrop to the header.
    const onPointerDown = (event: PointerEvent) => {
      if (!containerRef.current?.contains(event.target as Node)) {
        setIsOpen(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown, true);
    };
  }, [isOpen]);

  const choose = (action: () => void) => () => {
    setIsOpen(false);
    action();
  };

  return (
    <div className="relative" ref={containerRef}>
      <button
        onClick={() => setIsOpen((open) => !open)}
        className={clsx(
          "ui-toolbar-button",
          isOpen &&
            "bg-indigo-50 text-indigo-600 dark:bg-neutral-800 dark:text-indigo-300",
        )}
        title="Export drawing"
        aria-label="Export drawing"
        aria-haspopup="menu"
        aria-expanded={isOpen}
      >
        <Download size={20} />
      </button>
      {isOpen ? (
        <>
          <div
            role="menu"
            className="ui-menu absolute right-0 top-full z-50 mt-2 w-72 animate-in fade-in zoom-in-95 duration-100"
          >
            {canExportFile ? (
              <button
                role="menuitem"
                onClick={choose(onExportExcalidraw)}
                className="ui-menu-item"
              >
                <FileDown size={16} />
                <span>
                  Excalidraw file
                  <span className="block text-xs font-normal text-slate-400 dark:text-neutral-500">
                    .excalidraw, with images, to import later
                  </span>
                </span>
              </button>
            ) : null}
            <button
              role="menuitem"
              onClick={choose(onExportPdf)}
              className="ui-menu-item"
            >
              <FileText size={16} />
              <span>
                PDF
                <span className="block text-xs font-normal text-slate-400 dark:text-neutral-500">
                  One page per frame, or the whole drawing
                </span>
              </span>
            </button>
            <button
              role="menuitem"
              onClick={choose(onExportPptx)}
              className="ui-menu-item"
            >
              <Presentation size={16} />
              <span>
                PowerPoint
                <span className="block text-xs font-normal text-slate-400 dark:text-neutral-500">
                  One slide per frame, or the whole drawing
                </span>
              </span>
            </button>
          </div>
        </>
      ) : null}
    </div>
  );
};

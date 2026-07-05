/**
 * Image viewer with zoom + rotate + drag-to-pan controls (ARCHITECTURE.md §10 left pane).
 *
 * Renders the uploaded/preprocessed document with crisp geometric controls.
 * Sharp corners, solid borders, mono micro-text labels — no icon catalog.
 *
 * Drag-to-pan (Phase 5 UX fix): when the image is zoomed in beyond 100%, the
 * user can click-and-drag anywhere on the canvas to pan the viewport in real
 * time. The transform composes `translate(x,y) scale(z) rotate(r)` so pan,
 * zoom, and rotation stack without fighting each other. Panning is also live at
 * any zoom level (the bounding box simply has nowhere to go at 100%), and the
 * cursor switches to a grab/grabbing affordance.
 */

import { useEffect, useRef, useState } from 'react';
import type { PointerEvent as ReactPointerEvent } from 'react';

interface ImageViewerProps {
  imageUrl: string | null;
  /** Optional preprocessing metrics line, e.g. "IMG 4032×3024 → 1024×768 · 4.2MB→180KB · WEBP" */
  metrics?: string | null;
  fileName?: string | null;
  statusText?: string | null;
}

const ROTATION_STEP = 90;
const ZOOM_MIN = 0.25;
const ZOOM_MAX = 4;
const ZOOM_STEP = 0.25;

export function ImageViewer({ imageUrl, metrics, fileName, statusText }: ImageViewerProps) {
  const [zoom, setZoom] = useState(1);
  const [rotation, setRotation] = useState(0);
  // Pan offset in viewport pixels. Composed AFTER scale in the transform so the
  // drag delta maps 1:1 to screen pixels regardless of zoom level.
  const [pan, setPan] = useState({ x: 0, y: 0 });

  // Active-drag bookkeeping kept in refs so mousemove doesn't trigger a render
  // closure over stale coordinates.
  const dragging = useRef(false);
  const lastPointer = useRef({ x: 0, y: 0 });

  // Reset transform whenever the image changes.
  useEffect(() => {
    setZoom(1);
    setRotation(0);
    setPan({ x: 0, y: 0 });
  }, [imageUrl]);

  // Global mouseup listener so releasing the button outside the canvas still
  // ends the drag (otherwise the next hover would continue panning).
  useEffect(() => {
    if (!dragging.current) return;
    function handleUp() {
      dragging.current = false;
    }
    window.addEventListener('mouseup', handleUp);
    return () => window.removeEventListener('mouseup', handleUp);
  }, []);

  function handleMouseDown(e: ReactPointerEvent<HTMLDivElement>) {
    // Only react to the primary button (left click).
    if (e.button !== 0) return;
    dragging.current = true;
    lastPointer.current = { x: e.clientX, y: e.clientY };
  }

  function handleMouseMove(e: ReactPointerEvent<HTMLDivElement>) {
    if (!dragging.current) return;
    const dx = e.clientX - lastPointer.current.x;
    const dy = e.clientY - lastPointer.current.y;
    lastPointer.current = { x: e.clientX, y: e.clientY };
    setPan((prev) => ({ x: prev.x + dx, y: prev.y + dy }));
  }

  function handleMouseUp() {
    dragging.current = false;
  }

  if (!imageUrl) return null;

  const isPannable = zoom !== 1 || pan.x !== 0 || pan.y !== 0;

  return (
    <div className="flex h-full w-full flex-col">
      {/* Toolbar */}
      <div className="flex shrink-0 items-center justify-between border-b border-border bg-surface px-4 py-2 font-mono text-[10px] uppercase tracking-[0.2em] text-chalk-dim">
        <button
          type="button"
          onClick={() => setRotation((r) => (r + ROTATION_STEP) % 360)}
          className="border border-border-strong px-2 py-1 text-chalk hover:border-lime hover:text-lime"
        >
          Rotate
        </button>
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(ZOOM_MIN, z - ZOOM_STEP))}
            className="border border-border-strong px-2 py-1 text-chalk hover:border-lime hover:text-lime"
          >
            −
          </button>
          <span className="w-14 text-center text-chalk-muted">{Math.round(zoom * 100)}%</span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(ZOOM_MAX, z + ZOOM_STEP))}
            className="border border-border-strong px-2 py-1 text-chalk hover:border-lime hover:text-lime"
          >
            +
          </button>
          <button
            type="button"
            onClick={() => {
              setZoom(1);
              setRotation(0);
              setPan({ x: 0, y: 0 });
            }}
            className="ml-2 border border-border-strong px-2 py-1 text-chalk hover:border-lime hover:text-lime"
          >
            Reset
          </button>
        </div>
      </div>

      {/* Canvas — drag-to-pan surface */}
      <div
        className="relative min-h-0 flex-1 overflow-hidden bg-obsidian"
        style={{ cursor: isPannable ? (dragging.current ? 'grabbing' : 'grab') : 'default' }}
        onMouseDown={handleMouseDown}
        onMouseMove={handleMouseMove}
        onMouseUp={handleMouseUp}
        onMouseLeave={handleMouseUp}
      >
        <div
          className="flex h-full w-full items-center justify-center p-8"
          style={{
            // user-select:none while dragging prevents the image from being
            // highlight-dragged during a fast pan.
            userSelect: dragging.current ? 'none' : 'auto',
          }}
        >
          <img
            src={imageUrl}
            alt={fileName ?? 'Uploaded document'}
            // pointer-events-none so the img never steals the drag target from
            // the canvas wrapper; every pointer event flows to the handlers above.
            draggable={false}
            className="pointer-events-none max-h-full max-w-full select-none border border-border-strong bg-white"
            style={{
              transform: `translate(${pan.x}px, ${pan.y}px) scale(${zoom}) rotate(${rotation}deg)`,
              transformOrigin: 'center center',
              // Snappy 60fps feel — only transition the zoom/rotate changes; pan
              // is driven by raw mouse delta and must NOT be eased (it would lag).
              transition: dragging.current ? 'none' : 'transform 120ms ease-out',
            }}
          />
        </div>
      </div>

      {/* Metrics micro-indicator */}
      <div className="shrink-0 border-t border-border bg-surface px-4 py-2 font-mono text-[10px] uppercase tracking-[0.15em] text-chalk-muted">
        {statusText ? (
          <span className="text-lime">{statusText}</span>
        ) : metrics ? (
          <span className="text-chalk-dim">{metrics}</span>
        ) : fileName ? (
          <span className="text-chalk-dim">{fileName}</span>
        ) : null}
      </div>
    </div>
  );
}

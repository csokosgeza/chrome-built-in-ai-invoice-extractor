/**
 * Drag-and-drop upload zone (ARCHITECTURE.md §3, §10 left pane).
 *
 * Geometric, high-contrast. Dashed border on the resting state; lime fill on
 * drag-over. No soft shadows — sharp corners only.
 */

import { useCallback, useRef, useState } from 'react';
import type { DragEvent } from 'react';

interface DropZoneProps {
  onFile: (file: File) => void;
  disabled?: boolean;
}

export function DropZone({ onFile, disabled = false }: DropZoneProps) {
  const [isOver, setIsOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  const handleFiles = useCallback(
    (files: FileList | null) => {
      if (!files || files.length === 0) return;
      const file = files[0];
      if (!file.type.startsWith('image/')) return;
      onFile(file);
    },
    [onFile],
  );

  const onDrop = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      setIsOver(false);
      if (disabled) return;
      handleFiles(e.dataTransfer.files);
    },
    [disabled, handleFiles],
  );

  const onDragOver = useCallback(
    (e: DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      if (!disabled) setIsOver(true);
    },
    [disabled],
  );

  const onDragLeave = useCallback(() => setIsOver(false), []);

  return (
    <div
      onDrop={onDrop}
      onDragOver={onDragOver}
      onDragLeave={onDragLeave}
      onClick={() => !disabled && inputRef.current?.click()}
      role="button"
      tabIndex={0}
      onKeyDown={(e) => {
        if ((e.key === 'Enter' || e.key === ' ') && !disabled) {
          e.preventDefault();
          inputRef.current?.click();
        }
      }}
      className={`flex h-full w-full cursor-pointer flex-col items-center justify-center border-2 border-dashed p-8 transition-colors duration-150 ease-out ${
        isOver
          ? 'border-lime bg-lime/5'
          : 'border-border-strong bg-surface hover:border-chalk-muted'
      } ${disabled ? 'cursor-not-allowed opacity-40' : ''}`}
    >
      <input
        ref={inputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => handleFiles(e.target.files)}
      />
      <div className="font-display text-3xl font-light tracking-tight text-chalk">
        Drop document
      </div>
      <div className="mt-2 font-mono text-[10px] uppercase tracking-[0.3em] text-chalk-muted">
        PNG · JPG · WEBP · or click to browse
      </div>
      <div className="mt-8 h-px w-16 bg-border-strong" />
      <div className="mt-4 max-w-[280px] text-center font-sans text-[12px] leading-relaxed text-chalk-dim">
        Local inference only. No image leaves this browser.
      </div>
    </div>
  );
}

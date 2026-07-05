/**
 * Component tests for the ImageViewer drag-to-pan fix (Phase 5 UX bug).
 *
 * Verifies the three required behaviors:
 *   1. Zooming past 100% reveals the grab cursor and a non-identity transform.
 *   2. Mouse-down + mouse-move updates the translate offset (real-time pan).
 *   3. Reset zeroes both zoom and pan.
 *
 * Uses fireEvent to synthesize raw mouse coordinate sequences, which is what
 * the production handlers read (clientX/clientY).
 */

import { describe, it, expect } from 'vitest';
import { render, fireEvent, screen } from '@testing-library/react';
import { ImageViewer } from './ImageViewer';

const SRC = 'data:image/png;base64,iVBORw0KGgo=';

function getImg(): HTMLImageElement {
  // Query the rendered <img> directly — the alt text varies with the fileName
  // prop, so getByAltText would be fragile.
  return document.querySelector('img') as HTMLImageElement;
}

/** Grab the canvas (drag) surface — the outer overflow-hidden div. */
function getCanvas(): HTMLElement {
  return getImg().parentElement!.parentElement!;
}

describe('ImageViewer — drag-to-pan (Phase 5 UX fix)', () => {
  it('renders the image and starts at 100% with no translate', () => {
    render(<ImageViewer imageUrl={SRC} fileName="doc.png" />);
    const img = getImg();
    expect(img).toBeInTheDocument();
    expect(screen.getByText('100%')).toBeInTheDocument();
    expect(img.style.transform).toContain('translate(0px, 0px)');
    expect(img.style.transform).toContain('scale(1)');
  });

  it('zooming in scales the image and switches the canvas cursor to grab', () => {
    render(<ImageViewer imageUrl={SRC} fileName="doc.png" />);
    fireEvent.click(screen.getByText('+'));
    fireEvent.click(screen.getByText('+')); // 150%
    const img = getImg();
    expect(img.style.transform).toContain('scale(1.5)');
    expect(getCanvas().style.cursor).toBe('grab');
  });

  it('mouse drag updates the translate offset in real time', () => {
    render(<ImageViewer imageUrl={SRC} fileName="doc.png" />);
    const canvas = getCanvas();

    // Begin a drag at (100, 100).
    fireEvent.mouseDown(canvas, { clientX: 100, clientY: 100, button: 0 });
    // Move to (140, 130) — a +40 / +30 delta.
    fireEvent.mouseMove(canvas, { clientX: 140, clientY: 130 });
    fireEvent.mouseMove(canvas, { clientX: 160, clientY: 150 }); // another +20 / +20

    const img = getImg();
    expect(img.style.transform).toContain('translate(60px, 50px)');
  });

  it('only the primary mouse button initiates a drag', () => {
    render(<ImageViewer imageUrl={SRC} fileName="doc.png" />);
    const canvas = getCanvas();
    // Right-click (button 2) must NOT start a pan.
    fireEvent.mouseDown(canvas, { clientX: 0, clientY: 0, button: 2 });
    fireEvent.mouseMove(canvas, { clientX: 50, clientY: 50 });
    expect(getImg().style.transform).toContain('translate(0px, 0px)');
  });

  it('mouse-up ends the drag (subsequent moves do not pan)', () => {
    render(<ImageViewer imageUrl={SRC} fileName="doc.png" />);
    const canvas = getCanvas();

    fireEvent.mouseDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(canvas, { clientX: 10, clientY: 10 });
    fireEvent.mouseUp(canvas);
    fireEvent.mouseMove(canvas, { clientX: 100, clientY: 100 });

    expect(getImg().style.transform).toContain('translate(10px, 10px)');
  });

  it('Reset zeroes zoom, rotation, AND pan', () => {
    render(<ImageViewer imageUrl={SRC} fileName="doc.png" />);
    const canvas = getCanvas();
    fireEvent.click(screen.getByText('+'));
    fireEvent.mouseDown(canvas, { clientX: 0, clientY: 0, button: 0 });
    fireEvent.mouseMove(canvas, { clientX: 30, clientY: 40 });

    fireEvent.click(screen.getByText('Reset'));
    const img = getImg();
    expect(img.style.transform).toContain('scale(1)');
    expect(img.style.transform).toContain('translate(0px, 0px)');
    expect(img.style.transform).toContain('rotate(0deg)');
  });
});

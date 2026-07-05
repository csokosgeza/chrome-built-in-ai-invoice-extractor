/**
 * Obsidian Ledger — application entry point.
 *
 * Mounts the React root (Strict Mode) and loads the global stylesheet. The
 * bespoke UI workspace + state hooks live in App.tsx.
 */

import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import './index.css';

const rootElement = document.getElementById('root');
if (!rootElement) {
  throw new Error('Root element #root not found in index.html.');
}

createRoot(rootElement).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

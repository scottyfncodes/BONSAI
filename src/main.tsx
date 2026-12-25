import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { boot } from './app/actions';
import './styles.css';
import { App } from './ui/App';
import { ErrorBoundary } from './ui/ErrorBoundary';

// iOS Safari ignores user-scalable=no; stop page pinch-zoom from hijacking tree gestures.
for (const type of ['gesturestart', 'gesturechange', 'gestureend']) {
  document.addEventListener(type, (e) => e.preventDefault(), { passive: false });
}

boot();
document.getElementById('splash')?.remove();
createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  </StrictMode>,
);

// Open without a connection, once visited.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {
      /* private mode or blocked storage: the game still works online */
    });
  });
}

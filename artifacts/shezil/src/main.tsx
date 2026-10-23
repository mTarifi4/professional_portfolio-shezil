import { createRoot } from 'react-dom/client';

import App from './App';
import { ErrorBoundary } from '@/components/error-boundary';

import './index.css';

if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  const serviceWorkerUrl = new URL(
    `${import.meta.env.BASE_URL}sw.js`,
    window.location.origin,
  );
  navigator.serviceWorker
    .register(serviceWorkerUrl, { scope: import.meta.env.BASE_URL })
    .catch((error: unknown) => {
      console.warn('Shezil offline support could not be enabled.', error);
    });
}

createRoot(document.getElementById('root')!, {
  // Keeps caught errors off reportError(), which would raise the dev overlay.
  onCaughtError: (error, errorInfo) => {
    console.error(error, errorInfo.componentStack);
  },
}).render(
  <ErrorBoundary>
    <App />
  </ErrorBoundary>,
);

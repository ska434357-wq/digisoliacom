import { createRoot } from 'react-dom/client';
import { registerSW } from 'virtual:pwa-register';
import App from './App.tsx';
import { ErrorBoundary } from './components/ErrorBoundary.tsx';
import './index.css';

async function cleanupDevServiceWorkers() {
  if (typeof window === 'undefined' || !('serviceWorker' in navigator)) return;
  try {
    const registrations = await navigator.serviceWorker.getRegistrations();
    const hadController = Boolean(navigator.serviceWorker.controller);
    if (registrations.length > 0) {
      await Promise.all(registrations.map((reg) => reg.unregister().catch(() => false)));
      if ('caches' in window) {
        const keys = await caches.keys();
        await Promise.all(keys.map((k) => caches.delete(k).catch(() => false)));
      }
      if (hadController && !sessionStorage.getItem('digisolia_sw_cleaned')) {
        sessionStorage.setItem('digisolia_sw_cleaned', '1');
        window.location.reload();
      }
    }
  } catch {
    // Ignore restricted Service Worker environments
  }
}

if (import.meta.env.DEV) {
  cleanupDevServiceWorkers();
} else {
  try {
    registerSW({
      immediate: true,
      onRegisterError(err) {
        console.warn('Enregistrement PWA ignoré :', err);
      },
    });
  } catch {
    // Ignore SW errors in restricted browsers/iframes
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('vite:preloadError', () => {
    try {
      const key = 'digisolia_preload_reloaded';
      if (!sessionStorage.getItem(key)) {
        sessionStorage.setItem(key, '1');
        window.location.reload();
      }
    } catch {
      window.location.reload();
    }
  });
}

const rootEl = document.getElementById('root');
if (rootEl) {
  createRoot(rootEl).render(
    <ErrorBoundary>
      <App />
    </ErrorBoundary>
  );
}

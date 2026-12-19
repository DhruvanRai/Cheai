// PWA lifecycle, service worker registration, in-app install prompt, and offline status.

import { registerSW } from 'virtual:pwa-register';

export function initPwa({ installBtn, iosModal, iosCloseBtn, offlineBanner, onToast }) {
  let deferredPrompt = null;

  const isStandalone = () =>
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true ||
    document.referrer.startsWith('android-app://');

  const isIos = () => /iphone|ipad|ipod/i.test(window.navigator.userAgent);

  const syncInstallButton = () => {
    if (!installBtn) return;
    if (isStandalone()) {
      installBtn.hidden = true;
      return;
    }
    installBtn.hidden = !(deferredPrompt || isIos());
  };

  const syncOnlineBanner = () => {
    if (!offlineBanner) return;
    offlineBanner.hidden = navigator.onLine;
  };

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    syncInstallButton();
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    syncInstallButton();
    if (onToast) onToast('Cheai installed');
  });

  window.addEventListener('online', () => {
    syncOnlineBanner();
    if (onToast) onToast('Back online');
  });

  window.addEventListener('offline', () => {
    syncOnlineBanner();
  });

  if (installBtn) {
    installBtn.addEventListener('click', async () => {
      if (deferredPrompt) {
        await deferredPrompt.prompt();
        const { outcome } = await deferredPrompt.userChoice;
        if (outcome === 'accepted') {
          deferredPrompt = null;
        }
        syncInstallButton();
        return;
      }
      if (isIos() && iosModal) {
        iosModal.hidden = false;
      }
    });
  }

  if (iosCloseBtn && iosModal) {
    iosCloseBtn.addEventListener('click', () => {
      iosModal.hidden = true;
    });
    iosModal.addEventListener('click', (e) => {
      if (e.target === iosModal) {
        iosModal.hidden = true;
      }
    });
  }

  syncInstallButton();
  syncOnlineBanner();

  try {
    registerSW({
      immediate: true,
      onOfflineReady() {
        if (onToast) onToast('Ready for offline use');
      },
      onNeedRefresh() {
        if (onToast) onToast('App updated — reload for latest version');
      },
    });
  } catch {
    // Fallback registration if virtual helper is unavailable
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('/sw.js').catch(() => {});
    }
  }
}

/**
 * PWA installation, Service Worker registration, Theme (3-state light/dark/system),
 * Dialog light-dismiss fallback, and post-interaction ARIA validation sync.
 */

export function initThemeControl() {
  const meta = document.querySelector('meta[name="color-scheme"]');
  const buttons = document.querySelectorAll('.theme-option');

  const getStored = () => {
    try {
      const val = localStorage.getItem('color-scheme');
      return val === 'light' || val === 'dark' ? val : 'system';
    } catch {
      return 'system';
    }
  };

  const applyTheme = (mode) => {
    const metaValue = mode === 'light' || mode === 'dark' ? mode : 'light dark';
    if (meta) meta.content = metaValue;
    try {
      if (mode === 'system') localStorage.removeItem('color-scheme');
      else localStorage.setItem('color-scheme', mode);
    } catch {
      // ignore storage errors
    }
    buttons.forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.theme === mode ? 'true' : 'false');
    });
  };

  applyTheme(getStored());

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => applyTheme(btn.dataset.theme));
  });

  window.addEventListener('storage', (e) => {
    if (e.key === 'color-scheme') {
      applyTheme(getStored());
    }
  });
}

export function initDialogLightDismissFallback() {
  if ('closedBy' in HTMLDialogElement.prototype) return;

  const isOutside = (e, dialog) => {
    const r = dialog.getBoundingClientRect();
    return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom;
  };

  document.querySelectorAll('dialog[closedby="any"]').forEach((dialog) => {
    let pressedOutside = false;
    dialog.addEventListener('pointerdown', (e) => {
      pressedOutside = isOutside(e, dialog);
    });
    dialog.addEventListener('pointerup', (e) => {
      if (pressedOutside && isOutside(e, dialog)) {
        dialog.close();
      }
      pressedOutside = false;
    });
  });
}

export function initAccessibleFormValidation() {
  const linkError = (el, shown) => {
    const errorId = el.dataset.error;
    if (!errorId) return;
    const ids = (el.getAttribute('aria-describedby') || '')
      .split(/\s+/)
      .filter((id) => id && id !== errorId);
    if (shown) ids.push(errorId);
    if (ids.length) el.setAttribute('aria-describedby', ids.join(' '));
    else el.removeAttribute('aria-describedby');
  };

  const announcer = document.createElement('div');
  announcer.setAttribute('aria-live', 'polite');
  announcer.classList.add('visually-hidden');
  document.body.append(announcer);
  let announceTimer;
  let announcedField;

  const spokenText = (node) => {
    const copy = node.cloneNode(true);
    copy.querySelectorAll('[aria-hidden="true"]').forEach((n) => n.remove());
    copy.querySelectorAll('[role="img"][aria-label]').forEach((n) => n.replaceWith(`${n.getAttribute('aria-label')}: `));
    return copy.textContent.replace(/\s+/g, ' ').trim();
  };

  const announceError = (el) => {
    const error = document.getElementById(el.dataset.error);
    if (!error) return;
    const label = el.labels?.[0] ? `${spokenText(el.labels[0])}: ` : '';
    clearTimeout(announceTimer);
    announcer.textContent = '';
    announcedField = el;
    announceTimer = setTimeout(() => {
      announcer.textContent = label + spokenText(error);
    }, 450);
  };

  const supportsUserInvalid = CSS.supports('selector(:user-invalid)');
  const dirtyState = new WeakMap();
  const flagged = new WeakSet();
  const announced = new WeakSet();

  const syncField = (el, announce = false) => {
    if (!el.matches?.('input, select, textarea')) return;
    let invalid = false;
    if (supportsUserInvalid) {
      invalid = el.matches(':user-invalid');
    } else {
      const state = dirtyState.get(el);
      invalid = Boolean(state?.hasInteracted && state?.hasBlurred && !el.validity.valid);
      el.classList.toggle('user-invalid-fallback', invalid);
    }

    if (invalid) {
      if (announce && !announced.has(el)) {
        announceError(el);
        announced.add(el);
      }
      el.setAttribute('aria-invalid', 'true');
      linkError(el, true);
      flagged.add(el);
    } else if (flagged.has(el) || el.getAttribute('aria-invalid') !== 'true') {
      el.setAttribute('aria-invalid', 'false');
      linkError(el, false);
      flagged.delete(el);
      announced.delete(el);
      if (announcedField === el) {
        clearTimeout(announceTimer);
        announcer.textContent = '';
      }
    }
  };

  document.querySelectorAll('input, select, textarea').forEach((el) => syncField(el));

  document.addEventListener('blur', (e) => {
    const el = e.target;
    if (!supportsUserInvalid && el.matches?.('input, select, textarea')) {
      const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
      state.hasBlurred = true;
      dirtyState.set(el, state);
    }
    syncField(el, true);
  }, true);

  document.addEventListener('input', (e) => {
    const el = e.target;
    if (!supportsUserInvalid && el.matches?.('input, select, textarea')) {
      const state = dirtyState.get(el) || { hasInteracted: false, hasBlurred: false };
      state.hasInteracted = true;
      dirtyState.set(el, state);
    }
    if (el.hasAttribute?.('aria-invalid')) syncField(el);
  });

  document.addEventListener('invalid', (e) => {
    const el = e.target;
    if (!supportsUserInvalid) {
      dirtyState.set(el, { hasInteracted: true, hasBlurred: true });
    }
    announced.add(el);
    syncField(el);
  }, true);

  document.addEventListener('reset', (e) => {
    const form = e.target;
    setTimeout(() => {
      for (const el of form.elements || []) {
        dirtyState.delete(el);
        el.classList?.remove('user-invalid-fallback');
        syncField(el);
      }
    });
  }, true);
}

export function initPwa(onToast) {
  let deferredPrompt = null;

  const headerInstallBtn = document.getElementById('header-install-btn');
  const installBanner = document.getElementById('install-banner');
  const bannerInstallBtn = document.getElementById('banner-install-btn');
  const bannerDismissBtn = document.getElementById('banner-dismiss-btn');
  const settingsInstallBtn = document.getElementById('settings-install-btn');
  const iosGuideBtn = document.getElementById('ios-guide-btn');
  const iosDialog = document.getElementById('ios-install-dialog');
  const statusText = document.getElementById('pwa-status-text');
  const offlineIndicator = document.getElementById('offline-indicator');

  const isStandalone = window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
  const isIos = /iphone|ipad|ipod/i.test(navigator.userAgent);

  const updateOfflineBadge = () => {
    if (offlineIndicator) offlineIndicator.hidden = navigator.onLine;
  };
  updateOfflineBadge();
  window.addEventListener('online', () => {
    updateOfflineBadge();
    onToast?.('İnternet bağlantısı geri geldi.');
  });
  window.addEventListener('offline', () => {
    updateOfflineBadge();
    onToast?.('Çevrimdışı moddasın. Verilerin cihazda güvenle kaydedilir.');
  });

  if (isStandalone) {
    if (statusText) {
      statusText.textContent = 'KuryeKasa şu an cihazında uygulama modunda çalışıyor! İnternetsiz kullanıma hazır.';
    }
    if (settingsInstallBtn) {
      settingsInstallBtn.textContent = 'Uygulama Kuruldu ✓';
      settingsInstallBtn.disabled = true;
    }
  } else if (isIos) {
    const dismissed = sessionStorage.getItem('kuryekasa_install_dismissed') === '1';
    if (!dismissed && installBanner) installBanner.hidden = false;
    if (headerInstallBtn) headerInstallBtn.hidden = false;
  }

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferredPrompt = e;
    if (headerInstallBtn) headerInstallBtn.hidden = false;
    const dismissed = sessionStorage.getItem('kuryekasa_install_dismissed') === '1';
    if (!dismissed && installBanner) installBanner.hidden = false;
  });

  window.addEventListener('appinstalled', () => {
    deferredPrompt = null;
    if (headerInstallBtn) headerInstallBtn.hidden = true;
    if (installBanner) installBanner.hidden = true;
    if (statusText) statusText.textContent = 'KuryeKasa ana ekranına eklendi!';
    if (settingsInstallBtn) {
      settingsInstallBtn.textContent = 'Uygulama Kuruldu ✓';
      settingsInstallBtn.disabled = true;
    }
    onToast?.('KuryeKasa uygulama olarak kuruldu!');
  });

  const triggerInstall = async () => {
    if (deferredPrompt) {
      deferredPrompt.prompt();
      const { outcome } = await deferredPrompt.userChoice;
      deferredPrompt = null;
      if (outcome === 'accepted') {
        if (installBanner) installBanner.hidden = true;
        if (headerInstallBtn) headerInstallBtn.hidden = true;
      }
      return;
    }
    if (isIos) {
      iosDialog?.showModal();
      return;
    }
    onToast?.('Tarayıcı menüsünden "Ana ekrana ekle" veya adres çubuğundaki Yükle simgesini kullanabilirsin.');
  };

  headerInstallBtn?.addEventListener('click', triggerInstall);
  bannerInstallBtn?.addEventListener('click', triggerInstall);
  settingsInstallBtn?.addEventListener('click', triggerInstall);
  iosGuideBtn?.addEventListener('click', () => iosDialog?.showModal());
  bannerDismissBtn?.addEventListener('click', () => {
    if (installBanner) installBanner.hidden = true;
    sessionStorage.setItem('kuryekasa_install_dismissed', '1');
  });

  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    window.addEventListener('load', () => {
      navigator.serviceWorker.register('./sw.js').catch((err) => {
        console.warn('Service worker kaydı atlandı:', err);
      });
    });
  }
}

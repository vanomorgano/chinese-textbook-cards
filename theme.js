(function () {
  const storageKey = 'zizi-theme-v1';
  const root = document.documentElement;
  const themeColor = document.querySelector('meta[name="theme-color"]');
  const media = typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)')
    : null;

  function readSavedTheme() {
    try {
      const saved = window.localStorage.getItem(storageKey);
      return saved === 'light' || saved === 'dark' ? saved : null;
    } catch {
      return null;
    }
  }

  let savedTheme = readSavedTheme();

  function systemTheme() {
    return media?.matches ? 'dark' : 'light';
  }

  function applyTheme(theme) {
    const dark = theme === 'dark';
    root.dataset.theme = dark ? 'dark' : 'light';
    if (themeColor) themeColor.content = dark ? '#171c19' : '#f5f6f1';

    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    const icon = toggle.querySelector('.theme-icon');
    if (icon) icon.textContent = dark ? '☼' : '☾';
    toggle.setAttribute('aria-pressed', String(dark));
    toggle.setAttribute('aria-label', 'Тёмная тема');
    toggle.title = dark ? 'Выключить тёмную тему' : 'Включить тёмную тему';
  }

  function bindToggle() {
    const toggle = document.getElementById('themeToggle');
    if (!toggle) return;
    applyTheme(savedTheme || systemTheme());
    toggle.addEventListener('click', () => {
      savedTheme = root.dataset.theme === 'dark' ? 'light' : 'dark';
      try {
        window.localStorage.setItem(storageKey, savedTheme);
      } catch {
        // The current page can still switch themes when browser storage is disabled.
      }
      applyTheme(savedTheme);
    });
  }

  applyTheme(savedTheme || systemTheme());
  if (media) {
    const syncWithSystem = () => {
      if (!savedTheme) applyTheme(systemTheme());
    };
    if (typeof media.addEventListener === 'function') media.addEventListener('change', syncWithSystem);
    else if (typeof media.addListener === 'function') media.addListener(syncWithSystem);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindToggle, { once: true });
  } else {
    bindToggle();
  }
})();

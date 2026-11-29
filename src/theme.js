const THEME_KEY = 'pht:theme';
const VALID_THEMES = new Set(['auto', 'dark', 'light']);

export function getThemePreference() {
  try {
    const saved = localStorage.getItem(THEME_KEY);
    if (saved && VALID_THEMES.has(saved)) return saved;
  } catch {
    // localStorage indisponible
  }
  return 'auto';
}

export function resolveTheme(pref = getThemePreference()) {
  if (pref === 'light' || pref === 'dark') return pref;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    return window.matchMedia('(prefers-color-scheme: light)').matches ? 'light' : 'dark';
  }
  return 'dark';
}

export function applyTheme(pref = getThemePreference()) {
  if (typeof document === 'undefined') return 'dark';
  const resolved = resolveTheme(pref);
  const root = document.documentElement;
  root.classList.toggle('theme-light', resolved === 'light');
  root.classList.toggle('theme-dark', resolved === 'dark');

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', resolved === 'light' ? '#eef3fa' : '#151b2e');
  }
  return resolved;
}

export function setThemePreference(pref) {
  const next = VALID_THEMES.has(pref) ? pref : 'auto';
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // ignore
  }
  return applyTheme(next);
}

export function initTheme() {
  applyTheme(getThemePreference());
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    const mq = window.matchMedia('(prefers-color-scheme: light)');
    const onChange = () => {
      if (getThemePreference() === 'auto') applyTheme('auto');
    };
    mq.addEventListener?.('change', onChange);
  }
}

import { useEffect, useState } from 'react';

const STORAGE_KEY = 'pht:gm-view';
const QUERY = '(min-width: 1024px)';

export function useViewport() {
  const [matchesDesktop, setMatchesDesktop] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia(QUERY).matches : true
  );
  const [mode, setModeState] = useState(() => {
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved === 'desktop' || saved === 'mobile' || saved === 'auto') return saved;
    } catch {
      // ignore
    }
    return 'auto';
  });

  useEffect(() => {
    if (typeof window === 'undefined') return undefined;
    const mq = window.matchMedia(QUERY);
    const onChange = (e) => setMatchesDesktop(e.matches);
    setMatchesDesktop(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  function setMode(next) {
    const clean = next === 'desktop' || next === 'mobile' ? next : 'auto';
    setModeState(clean);
    try {
      localStorage.setItem(STORAGE_KEY, clean);
    } catch {
      // ignore
    }
  }

  const isDesktop = mode === 'auto' ? matchesDesktop : mode === 'desktop';

  function toggleMode() {
    setMode(isDesktop ? 'mobile' : 'desktop');
  }

  return { isDesktop, mode, setMode, toggleMode };
}

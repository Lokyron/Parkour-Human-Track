import { useEffect, useState } from 'react';

export default function AnimatedBg() {
  const [paused, setPaused] = useState(() =>
    typeof document !== 'undefined' ? document.hidden : false
  );

  useEffect(() => {
    function onVisibility() {
      setPaused(document.hidden);
    }
    document.addEventListener('visibilitychange', onVisibility);
    return () => document.removeEventListener('visibilitychange', onVisibility);
  }, []);

  return (
    <div
      aria-hidden="true"
      className={`pht-bg-wrap${paused ? ' pht-bg-paused' : ''}`}
    >
      <div className="pht-bg-grid" />
      <div className="pht-bg-orb pht-bg-orb-cyan" />
      <div className="pht-bg-orb pht-bg-orb-violet" />
      <div className="pht-bg-orb pht-bg-orb-magenta" />
    </div>
  );
}

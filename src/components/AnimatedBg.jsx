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
      className={`ht-bg-tactical${paused ? ' ht-bg-paused' : ''}`}
    >
      <div className="ht-bg-grid" />
      <div className="ht-bg-radar">
        <div className="ht-radar-sweep" />
      </div>
      <div className="ht-gps-blip hidden sm:flex" style={{ top: '15%', left: '52%' }}>
        <span className="ht-gps-dot" />
        <span>UNIT-04 // 43.6115° N 3.8701° E</span>
      </div>
      <div
        className="ht-gps-blip danger hidden sm:flex"
        style={{ top: '62%', right: '4%', animationDelay: '1.4s' }}
      >
        <span className="ht-gps-dot" />
        <span>CIBLE-ALPHA // PING 00:42</span>
      </div>
      <div
        className="ht-gps-blip hidden md:flex"
        style={{ bottom: '8%', left: '3%', animationDelay: '2.6s' }}
      >
        <span className="ht-gps-dot" />
        <span>ZONE 350 M // ACTIVE</span>
      </div>
    </div>
  );
}

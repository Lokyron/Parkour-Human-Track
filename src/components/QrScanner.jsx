import { useEffect, useRef, useState } from 'react';
import jsQR from 'jsqr';
import { X, Camera } from 'lucide-react';

// Lit le contenu d'un QR de l'appli : invitation (?join=CODE) ou capture (?capture=CODE&game=ID).
export function parseScan(text) {
  const raw = String(text || '').trim();
  try {
    const url = new URL(raw);
    const join = url.searchParams.get('join');
    if (join) return { type: 'join', code: join.toUpperCase() };
    const capture = url.searchParams.get('capture');
    if (capture) return { type: 'capture', code: capture.toUpperCase(), gameId: (url.searchParams.get('game') || '').toUpperCase() };
  } catch {
    // pas une URL : on accepte un code brut
  }
  if (/^[A-Z0-9]{4,8}$/i.test(raw)) return { type: 'code', code: raw.toUpperCase() };
  return null;
}

// Bouton qui ouvre la caméra et renvoie le premier QR lu (via onResult(parsed)).
export function ScanButton({ onResult, label = 'Scanner un QR code', className = '' }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className={`btn-cyber btn-ghost inline-flex items-center justify-center gap-1.5 text-sm min-h-[44px] px-3 cursor-pointer ${className}`}
      >
        <Camera className="w-4 h-4" />
        {label}
      </button>
      {open && (
        <QrScanner
          onClose={() => setOpen(false)}
          onResult={(r) => {
            setOpen(false);
            onResult(r);
          }}
        />
      )}
    </>
  );
}

export default function QrScanner({ onResult, onClose }) {
  const videoRef = useRef(null);
  const canvasRef = useRef(null);
  const [error, setError] = useState('');
  const [hint, setHint] = useState('');

  useEffect(() => {
    let stream = null;
    let raf = 0;
    let stopped = false;

    if (!window.isSecureContext || !navigator.mediaDevices?.getUserMedia) {
      setError(
        'Le navigateur n’autorise la caméra que sur une adresse sécurisée (https). En attendant, scanne le QR avec l’appareil photo du téléphone : il ouvre directement la partie. Tu peux aussi saisir le code.'
      );
      return undefined;
    }

    function tick() {
      if (stopped) return;
      const video = videoRef.current;
      const canvas = canvasRef.current;
      if (video && canvas && video.readyState === video.HAVE_ENOUGH_DATA) {
        const w = video.videoWidth;
        const h = video.videoHeight;
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        ctx.drawImage(video, 0, 0, w, h);
        const found = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' });
        if (found?.data) {
          const parsed = parseScan(found.data);
          if (parsed) {
            stopped = true;
            onResult(parsed);
            return;
          }
          setHint('Ce QR ne vient pas de Parkour Human Track.');
        }
      }
      raf = requestAnimationFrame(tick);
    }

    navigator.mediaDevices
      .getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
      .catch(() => navigator.mediaDevices.getUserMedia({ video: true, audio: false }))
      .then((s) => {
        if (stopped) {
          s.getTracks().forEach((t) => t.stop());
          return;
        }
        stream = s;
        const video = videoRef.current;
        video.srcObject = s;
        video.setAttribute('playsinline', 'true');
        video.play().catch(() => {});
        raf = requestAnimationFrame(tick);
      })
      .catch(() => setError('Accès à la caméra refusé. Autorise la caméra pour ce site, ou saisis le code.'));

    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [onResult]);

  return (
    <div className="fixed inset-0 z-[2300] bg-deep/95 animate-fade-in flex flex-col items-center justify-center px-4 py-8 text-center">
      <button
        type="button"
        onClick={onClose}
        className="btn-cyber btn-ghost absolute top-4 right-4 inline-flex items-center justify-center min-h-[44px] min-w-[44px] p-2 cursor-pointer"
        aria-label="Fermer"
      >
        <X className="w-5 h-5" />
      </button>
      <p className="font-display text-base font-semibold text-ink mb-4">Vise le QR code</p>
      {error ? (
        <p className="max-w-sm text-sm text-ink bg-danger/10 border border-danger rounded-xl px-4 py-3">{error}</p>
      ) : (
        <div className="qr-viewfinder relative w-full max-w-sm aspect-square overflow-hidden">
          <video ref={videoRef} className="w-full h-full object-cover" muted playsInline />
          <div className="qr-box pointer-events-none" />
          <div className="qr-laser pointer-events-none" />
        </div>
      )}
      <canvas ref={canvasRef} className="hidden" />
      {hint && !error && <p className="mt-3 text-xs text-ink">{hint}</p>}
    </div>
  );
}

import { useEffect, useState } from 'react';

/**
 * Bouton à confirmation en deux temps pour les actions destructives ou critiques
 * (ex. Arrêter la partie, Éliminer un joueur). Évite les appuis accidentels en mouvement.
 */
export default function ConfirmButton({
  onConfirm,
  children,
  confirmLabel = 'Confirmer ?',
  timeoutMs = 3000,
  className = '',
  confirmClassName = '',
  ...rest
}) {
  const [armed, setArmed] = useState(false);

  useEffect(() => {
    if (!armed) return undefined;
    const timer = setTimeout(() => setArmed(false), timeoutMs);
    return () => clearTimeout(timer);
  }, [armed, timeoutMs]);

  function handleClick(e) {
    if (!armed) {
      setArmed(true);
      return;
    }
    setArmed(false);
    onConfirm?.(e);
  }

  return (
    <button
      type="button"
      onClick={handleClick}
      aria-live="polite"
      className={`${className} ${armed ? (confirmClassName || 'ring-2 ring-white/80') : ''}`.trim()}
      {...rest}
    >
      {armed ? confirmLabel : children}
    </button>
  );
}

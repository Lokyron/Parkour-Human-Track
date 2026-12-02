import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ChevronLeft,
  CircleDot,
  Eye,
  Flag,
  Footprints,
  Home,
  Moon,
  QrCode,
  Radar,
  Signpost,
  Target,
  Users,
} from 'lucide-react';

function buildGameRules(isZombie) {
  return [
    {
      id: 'roles',
      Icon: Target,
      tone: isZombie ? 'zombie' : 'cyan',
      title: 'Chasseurs vs Chassés',
      text: isZombie
        ? 'Mode Zombie : si un chassé est attrapé, il est contaminé et devient chasseur à son tour !'
        : 'Les chassés fuient et restent dans la zone. Les chasseurs doivent les attraper avant la fin du chrono.',
    },
    {
      id: 'rally',
      Icon: Flag,
      tone: 'cyan',
      title: 'Phase de ralliement',
      text: 'Au départ, les chassés prennent de l’avance pendant que les chasseurs rejoignent leur point de ralliement.',
    },
    {
      id: 'pings',
      Icon: Radar,
      tone: 'cyan',
      title: 'Pings GPS réguliers',
      text: 'La position des chassés apparaît périodiquement sur la carte des chasseurs.',
    },
    {
      id: 'capture',
      Icon: QrCode,
      tone: isZombie ? 'zombie' : 'cyan',
      title: 'Capture par QR code',
      text: isZombie
        ? 'Un scan QR contamine le chassé et le bascule immédiatement dans l’équipe des chasseurs.'
        : 'Pour valider une capture, le chasseur scanne le QR code du chassé (ou saisit son code).',
    },
    {
      id: 'zone',
      Icon: CircleDot,
      tone: 'cyan',
      title: 'Reste dans la zone',
      text: 'La zone rétrécit au fil du temps. Hors zone trop longtemps, tu perds des vies puis tu es éliminé.',
    },
  ];
}

const SAFETY_RULES = [
  {
    id: 'eyes-up',
    Icon: Eye,
    tone: 'amber',
    title: 'Je lève les yeux.',
    text: 'Surtout pour traverser. L’écran peut attendre.',
  },
  {
    id: 'no-trespass',
    Icon: Home,
    tone: 'amber',
    title: 'Je ne rentre jamais chez les gens.',
    text: 'Pas de jardin, de cour, de chantier ni de propriété privée, même pour me cacher.',
  },
  {
    id: 'sidewalk',
    Icon: Signpost,
    tone: 'amber',
    title: 'Je reste sur le trottoir.',
    text: 'Et je traverse aux passages piétons, même en pleine poursuite.',
  },
  {
    id: 'on-foot',
    Icon: Footprints,
    tone: 'amber',
    title: 'Je joue à pied, seulement.',
    text: 'Jamais à vélo, en trottinette ni en voiture.',
  },
  {
    id: 'respect',
    Icon: Users,
    tone: 'amber',
    title: 'Je respecte les passants.',
    text: 'Pas de bousculade, pas de cris, pas de cachette dans les commerces.',
  },
  {
    id: 'visible-night',
    Icon: Moon,
    tone: 'amber',
    title: 'Le soir, je me rends visible.',
    text: 'Vêtements clairs, bande réfléchissante ou lampe : les voitures doivent me voir.',
  },
];

const CARD_STYLE = {
  cyan: {
    card: 'border-slate-400/20',
    icon: 'bg-cyan/10 border-cyan/35 text-cyan',
  },
  zombie: {
    card: 'border-violet/35',
    icon: 'bg-violet/15 border-violet/45 text-[#d8b4fe]',
  },
  amber: {
    card: 'border-amber-500/25',
    icon: 'bg-amber-500/12 border-amber-500/40 text-amber-400',
  },
};

function RuleCard({ Icon, tone, title, text }) {
  const style = CARD_STYLE[tone] || CARD_STYLE.cyan;
  return (
    <div className={`bg-white/[0.04] border rounded-2xl px-3.5 py-3 flex items-start gap-3 ${style.card}`}>
      <div
        className={`w-10 h-10 rounded-xl border flex items-center justify-center shrink-0 ${style.icon}`}
        aria-hidden="true"
      >
        <Icon className="w-5 h-5" />
      </div>
      <div className="min-w-0">
        <strong className="block text-sm font-bold text-white mb-0.5">{title}</strong>
        <span className="block text-[13px] text-muted leading-snug">{text}</span>
      </div>
    </div>
  );
}

/**
 * Modale de briefing pré-partie en 2 étapes :
 * 1) Rappel des règles du jeu (adapté au mode Classique ou Zombie)
 * 2) Engagement sécurité terrain (sans case à cocher CGU)
 */
export default function JoinBriefingModal({ gameId, gameMode = 'classic', onAccept, onBack }) {
  const [step, setStep] = useState(1);
  const bodyRef = useRef(null);

  const isZombie = gameMode === 'zombie';
  const rules = step === 1 ? buildGameRules(isZombie) : SAFETY_RULES;

  // Bloque le défilement de l'arrière-plan tant que la modale est ouverte
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, []);

  // Remet le scroll en haut de la zone de lecture à chaque changement d'étape
  useEffect(() => {
    if (bodyRef.current) {
      bodyRef.current.scrollTop = 0;
    }
  }, [step]);

  const handleBackClick = () => {
    if (step === 2) {
      setStep(1);
    } else {
      onBack?.();
    }
  };

  const content = (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="briefing-step-title"
      className="fixed inset-0 z-[2600] bg-deep/95 backdrop-blur-md flex flex-col items-center justify-center sm:p-4 animate-backdrop-in"
    >
      <div className="panel w-full max-w-lg flex-1 sm:flex-initial sm:max-h-[90vh] min-h-0 flex flex-col overflow-hidden rounded-none sm:rounded-[18px] border-0 sm:border sm:border-violet/30 animate-modal-in">
        {/* Barre supérieure : Retour + Progression 2 segments + Passer */}
        <header
          className="shrink-0 px-4 sm:px-5 pb-2.5 flex items-center gap-3"
          style={{ paddingTop: 'max(14px, env(safe-area-inset-top, 0px))' }}
        >
          <button
            type="button"
            onClick={handleBackClick}
            className="w-11 h-11 min-h-[44px] min-w-[44px] rounded-full border border-slate-400/25 bg-white/5 text-ink hover:border-cyan inline-flex items-center justify-center shrink-0 transition-colors cursor-pointer"
            aria-label={step === 2 ? 'Revenir aux règles du jeu' : 'Retour au tableau de bord'}
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div
            className="flex-1 grid grid-cols-2 gap-2"
            role="progressbar"
            aria-valuemin={1}
            aria-valuemax={2}
            aria-valuenow={step}
            aria-label={`Étape ${step} sur 2`}
          >
            <div className="h-1 rounded-full bg-cyan transition-colors duration-200" />
            <div
              className={`h-1 rounded-full transition-colors duration-200 ${
                step === 2 ? 'bg-amber-500' : 'bg-slate-400/25'
              }`}
            />
          </div>

          <button
            type="button"
            onClick={() => setStep(2)}
            disabled={step === 2}
            aria-hidden={step === 2}
            tabIndex={step === 2 ? -1 : 0}
            className={`min-h-[44px] px-2.5 text-[13px] font-semibold text-muted hover:text-cyan transition-colors shrink-0 cursor-pointer ${
              step === 2 ? 'invisible pointer-events-none' : ''
            }`}
          >
            Passer
          </button>
        </header>

        {/* Contenu défilant */}
        <div ref={bodyRef} className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-5 pt-2 pb-5">
          <div key={step} className={step === 1 ? 'animate-tab-slide-left' : 'animate-tab-slide-right'}>
            {step === 1 ? (
              <>
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-cyan mb-1.5">
                  {gameId ? `Partie #${gameId} • Briefing rapide` : 'Briefing rapide'}
                </p>
                <h1
                  id="briefing-step-title"
                  className="font-display text-2xl font-extrabold leading-tight text-white mb-1.5"
                >
                  LES RÈGLES DU JEU.
                </h1>
                <p className="text-[13px] text-muted mb-4">
                  Déjà joué ? Touche <strong className="text-ink font-semibold">Passer</strong> en haut à droite pour
                  aller directement à la sécurité.
                </p>
              </>
            ) : (
              <>
                <p className="text-xs font-bold uppercase tracking-[0.08em] text-amber-400 mb-1.5">
                  Sécurité obligatoire
                </p>
                <h1
                  id="briefing-step-title"
                  className="font-display text-2xl font-extrabold leading-tight text-white mb-1.5"
                >
                  SUR LE TERRAIN, JE M’ENGAGE.
                </h1>
                <p className="text-[13px] text-muted mb-4">
                  Aucun écran ni aucune poursuite ne vaut un accident. Lis ces 6 règles avant d’entrer.
                </p>
              </>
            )}

            <div className="flex flex-col gap-2.5">
              {rules.map((rule) => (
                <RuleCard
                  key={rule.id}
                  Icon={rule.Icon}
                  tone={rule.tone}
                  title={rule.title}
                  text={rule.text}
                />
              ))}
            </div>
          </div>
        </div>

        {/* Pied fixe avec mention et bouton principal */}
        <footer
          className="shrink-0 px-4 sm:px-5 pt-3 border-t border-slate-400/15 bg-deep/90 flex flex-col gap-2.5"
          style={{ paddingBottom: 'max(16px, env(safe-area-inset-bottom, 0px))' }}
        >
          <p className="text-xs text-muted text-center leading-relaxed">
            {step === 1 ? (
              'Étape 1/2 — Tu peux passer cette étape si tu connais déjà les règles.'
            ) : (
              <>
                <strong className="text-ink font-semibold">
                  Chaque participant est responsable de sa sécurité et de ses actes.
                </strong>{' '}
                L’application et l’organisateur ne sauraient être tenus responsables en cas d’incident.
              </>
            )}
          </p>

          {step === 1 ? (
            <button
              type="button"
              onClick={() => setStep(2)}
              className="btn-cyber btn-primary w-full min-h-[50px] rounded-[14px] text-sm font-bold uppercase tracking-wider"
            >
              Continuer vers la sécurité
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onAccept?.()}
              className="btn-cyber w-full min-h-[50px] rounded-[14px] text-sm font-bold uppercase tracking-wider text-deep bg-gradient-to-br from-amber-500 to-amber-400 shadow-[0_8px_24px_rgba(245,158,11,0.28)]"
            >
              J’ai compris, rejoindre la partie
            </button>
          )}
        </footer>
      </div>
    </div>
  );

  if (typeof document !== 'undefined') {
    return createPortal(content, document.body);
  }
  return content;
}

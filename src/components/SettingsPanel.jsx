import { useEffect, useState } from 'react';
import { Settings2, MapPin, CircleDot, Flag, ChevronDown, SlidersHorizontal, Zap } from 'lucide-react';
import { buzz, canVibrate, isEnabled, setEnabled, unlockAudio } from '../feedback.js';

// Champ numérique qui n'envoie la valeur qu'à la validation (sortie du champ ou Entrée).
function NumberField({ label, value, unit, onCommit, disabled, step = 1, min = 0, max, hint, hintTone, compact = false }) {
  const [draft, setDraft] = useState(String(value ?? ''));
  const [focused, setFocused] = useState(false);

  useEffect(() => {
    if (!focused) setDraft(String(value ?? ''));
  }, [value, focused]);

  function commit() {
    setFocused(false);
    const n = Number(draft);
    if (Number.isFinite(n) && n !== value) onCommit(n);
    else setDraft(String(value ?? ''));
  }

  return (
    <label className="card-sub block w-full min-w-0 box-border px-3 py-2">
      <div className="flex items-center justify-between gap-2 min-w-0">
        <span className="hud-label min-w-0 flex-1 break-words leading-snug">{label}</span>
        <div className="flex items-center gap-1.5 shrink-0 min-w-0 max-w-full">
          <input
            type="number"
            inputMode="decimal"
            step={step}
            min={min}
            max={max}
            value={draft}
            disabled={disabled}
            onFocus={() => setFocused(true)}
            onChange={(e) => setDraft(e.target.value)}
            onBlur={commit}
            onKeyDown={(e) => e.key === 'Enter' && e.currentTarget.blur()}
            className={`neon-input ${compact ? 'w-20' : 'w-24'} min-w-0 box-border px-2.5 py-1.5 text-sm font-tech text-right disabled:opacity-70`}
          />
          {unit && <span className="font-tech text-[11px] text-muted shrink-0">{unit}</span>}
        </div>
      </div>
      {hint && (
        <span className={`block text-[10px] mt-1 break-words ${hintTone === 'danger' ? 'text-danger font-medium' : 'text-muted'}`}>
          {hint}
        </span>
      )}
    </label>
  );
}

function Toggle({ label, checked, onChange, disabled, hint }) {
  return (
    <label className={`card-sub block w-full min-w-0 box-border px-3 py-2 min-h-[44px] ${disabled ? 'opacity-70' : 'cursor-pointer'}`}>
      <div className="flex items-center justify-between gap-3 min-w-0">
        <span className="hud-label min-w-0 flex-1 break-words leading-snug">{label}</span>
        <input
          type="checkbox"
          checked={Boolean(checked)}
          disabled={disabled}
          onChange={(e) => onChange(e.target.checked)}
          className="sr-only"
        />
        <span className={`switch-pill shrink-0 ${checked ? 'on' : ''}`} aria-hidden="true" />
      </div>
      {hint && <span className="block text-[10px] text-muted mt-1 break-words leading-snug">{hint}</span>}
    </label>
  );
}

// Interrupteur du retour haptique et sonore, propre à l'appareil (stocké en localStorage).
export function FeedbackToggle() {
  const [on, setOn] = useState(isEnabled());

  function handleChange(next) {
    setEnabled(next);
    setOn(next);
    if (next) {
      unlockAudio();
      buzz('ping'); // petit essai pour que le joueur sente ce que ça donne
    }
  }

  return (
    <div className="space-y-1 min-w-0">
      <Toggle label="Vibrations et sons" checked={on} onChange={handleChange} />
      {!canVibrate() && (
        <p className="text-[10px] text-muted px-1">
          Ce navigateur ne peut pas faire vibrer le téléphone (iPhone) : un bip est joué à la place. Garde l’écran allumé.
        </p>
      )}
    </div>
  );
}

const min = (sec) => Math.round(((sec || 0) / 60) * 10) / 10;

function Group({ title, compact = false, children }) {
  return (
    <div className="space-y-2.5 w-full min-w-0 box-border">
      <p className="hud-label text-violet">{title}</p>
      <div className={`grid grid-cols-1 ${compact ? '' : 'sm:grid-cols-2'} gap-2 w-full min-w-0`}>{children}</div>
    </div>
  );
}

// Sélecteur de choix exclusif cohérent avec les boutons tactiles 44 px du thème.
function ChoiceGroup({ options, value, onChange, disabled, compact = false }) {
  return (
    <div className={`${compact ? 'grid grid-cols-1' : 'flex flex-wrap items-center'} gap-2 w-full min-w-0 box-border`}>
      {options.map((opt) => (
        <button
          key={opt.id}
          type="button"
          disabled={disabled}
          aria-pressed={value === opt.id}
          onClick={() => onChange(opt.id)}
          className={`btn-cyber ${value === opt.id ? 'btn-primary' : 'btn-ghost'} text-xs min-h-[44px] px-3 py-2 min-w-0 max-w-full box-border break-words text-center ${compact ? 'w-full' : ''} ${disabled ? '' : 'cursor-pointer'}`}
        >
          {opt.label}
        </button>
      ))}
    </div>
  );
}

const PROXIMITY_CAPTURE_OPTIONS = [
  { id: 'off', label: 'Désactivée (QR code uniquement)' },
  { id: 'confirm', label: 'Confirmation du chassé (1 tap)' },
  { id: 'instant', label: 'Capture instantanée' },
];

const PROXIMITY_CAPTURE_HINT = {
  off: 'Le chasseur doit scanner le QR code du chassé (ou saisir son code) pour capturer.',
  confirm: 'À moins de 10 m, le chasseur demande la capture et le chassé confirme en 1 tap (QR code toujours utilisable).',
  instant: 'À moins de 10 m, un tap du chasseur valide immédiatement la capture.',
};

function ProximityCaptureControl({ title, value, onChange, disabled, compact }) {
  return (
    <div className="space-y-2.5 min-w-0">
      <p className="hud-label text-violet">{title}</p>
      <ChoiceGroup
        compact={compact}
        value={value}
        disabled={disabled}
        onChange={onChange}
        options={PROXIMITY_CAPTURE_OPTIONS}
      />
      <p className="text-[10px] text-muted break-words">
        {PROXIMITY_CAPTURE_HINT[value] || PROXIMITY_CAPTURE_HINT.off}
      </p>
    </div>
  );
}

export default function SettingsPanel({ game, editable, compact = false, onUpdate, onSetZone, pickMode, setPickMode }) {
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const s = game.settings || {};
  const zone = game.zone;
  const isExpress = Boolean(s.expressMode);
  const gameMode = s.gameMode || 'classic';
  const rallyMode = s.rallyMode || 'shared';
  const reunionMode = s.reunionMode || 'random';
  const proximityCapture = PROXIMITY_CAPTURE_HINT[s.proximityCapture] ? s.proximityCapture : 'off';
  // Un nombre de chassés supérieur au nombre de joueurs rend la partie impossible à lancer.
  // Le dire ici, au moment du réglage, plutôt que de laisser l'organisateur buter dessus.
  const connectedCount = (game.players || []).filter((p) => p.connected).length;
  const tooManyHunted = editable && (s.huntedCount || 1) >= connectedCount && connectedCount > 0;
  const needsManualReunion = editable && reunionMode === 'manual' && !game.manualReunionPoint;
  const expertWarning = tooManyHunted || needsManualReunion;
  const set = (patch) => onUpdate(patch);
  const ro = !editable;
  const radiusMeters = zone ? Math.round(zone.radiusMeters) : 300;

  return (
    <section className={`panel ${compact ? 'p-3 space-y-4' : 'p-4 space-y-5'} animate-fade-in w-full min-w-0 box-border overflow-hidden`}>
      <div className={`flex ${compact ? 'flex-col items-start' : 'flex-wrap items-center justify-between'} gap-1.5 min-w-0`}>
        <h2 className="text-sm font-semibold text-ink flex items-center gap-2 min-w-0">
          <Settings2 className="w-4 h-4 text-cyan shrink-0" />
          <span className="truncate">Réglages essentiels</span>
        </h2>
        <span className="font-tech text-[11px] text-muted">
          {editable ? 'Modifiables jusqu’au lancement' : 'Définis par l’organisateur'}
        </span>
      </div>

      {isExpress && (
        <div className="rounded-xl border border-cyan/45 bg-cyan/10 px-3 py-2.5 text-xs text-ink flex items-start gap-2 min-w-0">
          <Zap className="w-4 h-4 text-cyan shrink-0 mt-0.5" />
          <p className="text-[11px] sm:text-xs text-ink break-words leading-snug">
            <strong className="text-cyan">Mode Express</strong> : Duel dès 2 joueurs, ralliement 0 s, stats immédiates
          </p>
        </div>
      )}

      {/* 1. Mode de jeu */}
      <div className="space-y-2.5 min-w-0">
        <p className="hud-label text-violet">1. Mode de jeu</p>
        <ChoiceGroup
          compact={compact}
          value={gameMode}
          disabled={ro}
          onChange={(mode) => set({ gameMode: mode })}
          options={[
            { id: 'classic', label: 'Classique' },
            { id: 'zombie', label: 'Zombie (Contamination)' },
          ]}
        />
        <p className="text-[10px] text-muted">
          {gameMode === 'zombie'
            ? 'Les chassés capturés sont contaminés et deviennent chasseurs à leur tour.'
            : 'Un chassé capturé est éliminé jusqu’à la fin de la partie.'}
        </p>
      </div>

      {/* 2. Durée */}
      <div className="space-y-2.5 min-w-0">
        <p className="hud-label text-violet">2. Durée</p>
        <NumberField
          compact={compact}
          label="Durée de chasse"
          unit="min"
          value={min(s.durationSeconds)}
          step={1}
          disabled={ro}
          onCommit={(v) => set({ durationSeconds: v * 60 })}
        />
      </div>

      {/* 3. Zone */}
      <div className="space-y-2.5 min-w-0">
        <p className="hud-label text-violet">3. Zone</p>
        <div className={`grid grid-cols-1 ${compact ? '' : 'sm:grid-cols-2'} gap-2 items-stretch w-full min-w-0`}>
          <NumberField
            compact={compact}
            label="Rayon (m)"
            unit="m"
            min={25}
            max={20000}
            step={10}
            value={radiusMeters}
            disabled={ro}
            hint={`Diamètre du terrain : ${radiusMeters * 2} m (2 × rayon)`}
            onCommit={(r) => {
              const clamped = Math.max(25, Math.min(20000, Math.round(r)));
              return zone
                ? onSetZone({ ...zone, radiusMeters: clamped })
                : onSetZone(null, clamped);
            }}
          />
          {editable && (
            <button
              type="button"
              onClick={() => setPickMode(pickMode === 'zone' ? null : 'zone')}
              className={`btn-cyber ${pickMode === 'zone' ? 'btn-primary' : 'btn-ghost'} inline-flex items-center justify-center gap-1.5 text-xs min-h-[44px] px-3 w-full min-w-0 box-border cursor-pointer`}
            >
              <CircleDot className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">{pickMode === 'zone' ? 'Touche la carte…' : zone ? 'Déplacer le centre' : 'Placer le centre'}</span>
            </button>
          )}
          {!zone && (
            <p className={`text-[11px] text-danger ${compact ? '' : 'sm:col-span-2'}`}>
              Centre du terrain à placer sur la carte.
            </p>
          )}
        </div>
      </div>

      {isExpress && (
        <ProximityCaptureControl
          title="4. Capture de proximité (< 10 m)"
          value={proximityCapture}
          onChange={(mode) => set({ proximityCapture: mode })}
          disabled={ro}
          compact={compact}
        />
      )}

      {/* Accordéon Paramètres avancés (Expert) — replié par défaut */}
      <div className="card-sub overflow-hidden min-w-0">
        <button
          type="button"
          aria-expanded={advancedOpen}
          aria-controls="pht-expert-settings"
          onClick={() => setAdvancedOpen((v) => !v)}
          className="w-full px-3.5 py-3 min-h-[48px] flex items-center justify-between gap-2.5 text-left hover:bg-cyan/5 transition-colors cursor-pointer"
        >
          <div className="min-w-0 flex items-center gap-2.5">
            <SlidersHorizontal className="w-4 h-4 text-violet shrink-0" />
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="text-xs font-semibold text-ink">Paramètres avancés (Expert)</span>
                {expertWarning && !advancedOpen && (
                  <span className="badge badge-danger !py-0 !px-1.5 !text-[10px]">À vérifier</span>
                )}
              </div>
              <p className="text-[11px] text-muted truncate">
                Proximité (&lt; 10 m), paliers, ralliement, stats auto, radio WebRTC, boosts…
              </p>
            </div>
          </div>
          <ChevronDown
            className={`w-4 h-4 text-muted shrink-0 transition-transform duration-200 ${advancedOpen ? 'rotate-180' : ''}`}
          />
        </button>

        {advancedOpen && (
          <div id="pht-expert-settings" className="px-3.5 pb-4 pt-3 border-t border-violet/20 space-y-5 animate-slide-down">
            {!isExpress && (
              <ProximityCaptureControl
                title="Capture de proximité (< 10 m)"
                value={proximityCapture}
                onChange={(mode) => set({ proximityCapture: mode })}
                disabled={ro}
                compact={compact}
              />
            )}

            <Group compact={compact} title="Joueurs et rythme">
              <NumberField
                compact={compact}
                label="Nombre de chassés"
                value={s.huntedCount}
                min={1}
                disabled={ro}
                onCommit={(v) => set({ huntedCount: v })}
                hint={
                  tooManyHunted
                    ? `${s.huntedCount} chassés pour ${connectedCount} joueur(s) connecté(s) : il faut au moins un chasseur, donc réduis ce nombre pour pouvoir lancer.`
                    : undefined
                }
                hintTone={tooManyHunted ? 'danger' : undefined}
              />
              <NumberField compact={compact} label="Ping des chassés" unit="min" value={min(s.pingIntervalSeconds)} step={0.5} disabled={ro} onCommit={(v) => set({ pingIntervalSeconds: v * 60 })} />
              <div className={`${compact ? '' : 'sm:col-span-2'} min-w-0`}>
                <Toggle label="L’organisateur joue aussi (tirage au sort compris)" checked={s.organizerPlays} disabled={ro} onChange={(v) => set({ organizerPlays: v })} />
              </div>
              <div className={`${compact ? '' : 'sm:col-span-2'} min-w-0`}>
                <Toggle
                  label="Mode Spectateur (éliminés/extraits)"
                  checked={Boolean(s.spectatorEnabled)}
                  disabled={ro}
                  onChange={(v) => set({ spectatorEnabled: v })}
                />
              </div>
            </Group>

            <Group compact={compact} title="Ralliement des chasseurs">
              <div className={`${compact ? '' : 'sm:col-span-2'} space-y-1.5 min-w-0`}>
                <p className="hud-label">Ralliement chasseurs</p>
                <ChoiceGroup
                  compact={compact}
                  value={rallyMode}
                  disabled={ro}
                  onChange={(mode) => set({ rallyMode: mode })}
                  options={[
                    { id: 'shared', label: 'Point commun aléatoire' },
                    { id: 'individual', label: 'Points séparés aléatoires' },
                  ]}
                />
              </div>
              <NumberField
                compact={compact}
                label="Temps pour rejoindre le point"
                unit="min"
                value={min(s.rallySeconds)}
                step={0.5}
                disabled={ro}
                onCommit={(v) => set({ rallySeconds: v * 60 })}
                hint={
                  rallyMode === 'individual'
                    ? 'Un point séparé est tiré au sort dans le terrain pour chaque chasseur'
                    : 'Point commun tiré au sort dans le terrain au lancement'
                }
              />
            </Group>

            <Group compact={compact} title="Rétrécissement de la zone">
              <NumberField compact={compact} label="Nombre de paliers" value={s.shrinkSteps} min={0} disabled={ro} onCommit={(v) => set({ shrinkSteps: v })} hint="0 = zone fixe" />
              <NumberField
                compact={compact}
                label="Rayon final (m)"
                unit="m"
                min={10}
                max={20000}
                step={10}
                value={s.finalRadiusMeters}
                disabled={ro}
                hint={`Diamètre final : ${Math.round((s.finalRadiusMeters || 0) * 2)} m (2 × rayon)`}
                onCommit={(r) => set({ finalRadiusMeters: Math.max(10, Math.min(20000, Math.round(r))) })}
              />
              <NumberField compact={compact} label="Durée d’un plateau" unit="min" step={0.5} value={min(s.holdSeconds)} disabled={ro} onCommit={(v) => set({ holdSeconds: v * 60 })} />
              <NumberField compact={compact} label="Durée d’un rétrécissement" unit="min" step={0.5} value={min(s.shrinkSeconds)} disabled={ro} onCommit={(v) => set({ shrinkSeconds: v * 60 })} />
            </Group>

            <Group compact={compact} title="Tolérances">
              <NumberField
                compact={compact}
                label="Sortie de zone"
                unit="m"
                value={s.zoneToleranceMeters}
                disabled={ro}
                onCommit={(v) => set({ zoneToleranceMeters: v })}
                hint="1re sortie : alerte, 2e : -1 vie, 3e : éliminé"
              />
              <NumberField
                compact={compact}
                label="Arrivée sur un point"
                unit="m"
                value={s.pointToleranceMeters}
                disabled={ro}
                onCommit={(v) => set({ pointToleranceMeters: v })}
                hint="Bâtiments, zones privées…"
              />
              <NumberField
                compact={compact}
                label="Distance de frôlement (m)"
                unit="m"
                min={2}
                max={1000}
                step={1}
                value={s.nearMissRadiusMeters ?? 50}
                disabled={ro}
                onCommit={(v) => set({ nearMissRadiusMeters: Math.max(2, Math.min(1000, Math.round(v))) })}
                hint="Distance entre chasseur et chassé pour comptabiliser un frôlement (2 à 1000 m)"
              />
            </Group>

            <Group compact={compact} title="Extraction des chassés">
              <div className={`${compact ? '' : 'sm:col-span-2'} min-w-0`}>
                <Toggle label="Point d’extraction activé" checked={s.extractionEnabled} disabled={ro} onChange={(v) => set({ extractionEnabled: v })} />
              </div>
              {s.extractionEnabled && (
                <NumberField
                  compact={compact}
                  label="Apparaît avant la fin"
                  unit="min"
                  step={0.5}
                  value={min(s.extractionLeadSeconds)}
                  disabled={ro}
                  onCommit={(v) => set({ extractionLeadSeconds: v * 60 })}
                  hint="Temps imparti pour l’atteindre"
                />
              )}
            </Group>

            <Group compact={compact} title="Fin de partie & Communications">
              <div className={`${compact ? '' : 'sm:col-span-2'} min-w-0`}>
                <Toggle
                  label="Révélation immédiate des stats"
                  checked={Boolean(s.autoRevealStats)}
                  disabled={ro}
                  onChange={(v) => set({ autoRevealStats: v })}
                  hint="Affiche les résultats et tracés dès la fin de la partie sans attendre le regroupement."
                />
              </div>
              <div className={`${compact ? '' : 'sm:col-span-2'} min-w-0`}>
                <Toggle
                  label="Radio & Vidéo terrain (WebRTC)"
                  checked={Boolean(s.enableComms)}
                  disabled={ro}
                  onChange={(v) => set({ enableComms: v })}
                  hint="Active le talkie-walkie et la vidéo en partie (recommandé pour les grands événements avec GM)."
                />
              </div>
            </Group>

            <Group compact={compact} title="Boosts & Malus">
              <div className={`${compact ? '' : 'sm:col-span-2'} min-w-0`}>
                <Toggle
                  label="Activer les Boosts & Malus"
                  checked={Boolean(s.boostsEnabled)}
                  disabled={ro}
                  onChange={(v) => set({ boostsEnabled: v })}
                />
              </div>
              {Boolean(s.boostsEnabled) && (
                <NumberField
                  compact={compact}
                  label="Caisses sur la carte"
                  min={0}
                  max={20}
                  step={1}
                  value={s.boostDropCount ?? 0}
                  disabled={ro}
                  onCommit={(v) => set({ boostDropCount: Math.max(0, Math.min(20, Math.round(v))) })}
                  hint="Caisses aléatoires déposées dans la zone (0 à 20)"
                />
              )}
            </Group>

            <div className="space-y-2.5 min-w-0">
              <p className="hud-label text-violet">Point de retrouvailles (éliminés et fin de partie)</p>
              <div className="flex flex-wrap items-center gap-2 w-full min-w-0">
                <ChoiceGroup
                  compact={compact}
                  value={reunionMode}
                  disabled={ro}
                  onChange={(mode) => {
                    if (mode !== 'manual' && pickMode === 'reunion') setPickMode?.(null);
                    set({ reunionMode: mode });
                  }}
                  options={[
                    { id: 'random', label: 'Aléatoire' },
                    { id: 'manual', label: 'Manuel (carte)' },
                    { id: 'gm', label: 'Position du Game Master' },
                  ]}
                />
                {editable && reunionMode === 'manual' && (
                  <button
                    type="button"
                    onClick={() => setPickMode(pickMode === 'reunion' ? null : 'reunion')}
                    className={`btn-cyber ${pickMode === 'reunion' ? 'btn-admin' : 'btn-ghost'} inline-flex items-center justify-center gap-1.5 text-xs min-h-[44px] px-3 min-w-0 max-w-full box-border ${compact ? 'w-full' : ''} cursor-pointer`}
                  >
                    <Flag className="w-3.5 h-3.5 shrink-0" />
                    {pickMode === 'reunion' ? 'Touche la carte…' : game.manualReunionPoint ? 'Déplacer le point' : 'Placer le point'}
                  </button>
                )}
                {needsManualReunion && (
                  <span className="text-[11px] text-danger inline-flex items-center gap-1">
                    <MapPin className="w-3 h-3 shrink-0" /> À placer sur la carte
                  </span>
                )}
              </div>
              {reunionMode === 'gm' && (
                <p className="text-[10px] text-muted">
                  Le point de retrouvailles suit la position GPS du Game Master (actualisable à tout moment).
                </p>
              )}
            </div>
          </div>
        )}
      </div>

      <div className="space-y-2.5 min-w-0">
        <p className="hud-label text-violet">Sur ton téléphone</p>
        <FeedbackToggle />
      </div>
    </section>
  );
}

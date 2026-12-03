import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { io } from 'socket.io-client';
import { QRCodeSVG } from 'qrcode.react';
import {
  Activity,
  AlertTriangle,
  ArrowLeft,
  BatteryLow,
  Bell,
  Check,
  Compass,
  Copy,
  Crosshair,
  Eye,
  EyeOff,
  Flag,
  Heart,
  LifeBuoy,
  Lock,
  LogOut,
  MapPin,
  Maximize2,
  Mic,
  MicOff,
  Moon,
  Navigation,
  Pause,
  PhoneCall,
  PhoneOff,
  Play,
  QrCode,
  Radar,
  Radio,
  ScanLine,
  Shield,
  Skull,
  Sparkles,
  Sun,
  Timer,
  Trash2,
  Trophy,
  Unlock,
  Users,
  Video,
  VideoOff,
  Volume2,
  WifiOff,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { BOOST_EMOJI } from '../../shared/boosts.js';
import { useRtcStar } from '../hooks/useRtcStar.js';
import { mergeGamePositions } from '../positions.js';
import { subscribeWebPush } from '../pwa.js';
import ConfirmButton from './ConfirmButton.jsx';
import GameMap from './GameMap.jsx';
import SettingsPanel, { FeedbackToggle } from './SettingsPanel.jsx';
import EndStats, { normalizeTimedTraces, normalizeTraces, traceColor } from './EndStats.jsx';
import QrScanner from './QrScanner.jsx';
import JoinBriefingModal from './JoinBriefingModal.jsx';
import { buzz, stopBuzz, unlockAudio } from '../feedback.js';
import { getThemePreference, resolveTheme, setThemePreference } from '../theme.js';
import { useAlerts } from './AlertProvider.jsx';

// Doit rester aligné sur MIN_PLAYERS de server/rules.js : le serveur refuse de toute façon,
// le bouton est grisé avant pour que l'organisateur comprenne pourquoi.
const MIN_PLAYERS = 3;

const ELIMINATION_TEXT = {
  capture: 'Tu as été attrapé',
  zone: 'Tu es sorti de la zone trop de fois',
  organizer: 'L’organisateur t’a éliminé',
};

// Durées des paliers de sortie de zone, en secondes (repli si le serveur n'envoie pas durationMs)
const ZONE_TIER_SECONDS = { 1: 45, 2: 30, 3: 20 };

const ZONE_TIER_STYLE = {
  1: { box: 'bg-amber-500/20 border-amber-500 text-amber-100', chrono: 'text-amber-300', bar: 'bg-amber-400' },
  2: { box: 'bg-orange-500/25 border-orange-500 text-orange-100', chrono: 'text-orange-300', bar: 'bg-orange-400' },
  3: { box: 'bg-danger/30 border-danger text-ink animate-pulse', chrono: 'text-danger', bar: 'bg-danger' },
};

// Alerte de proximité du chassé : le serveur ne donne qu'un palier (m), jamais la distance ni la direction
const PROXIMITY_RANK = { 25: 1, 10: 2, 5: 3, 2: 4 };
const PROXIMITY_HYSTERESIS_MS = 2000;
const PROXIMITY_BUZZ = { 10: 'zone-1', 5: 'zone-2', 2: 'zone-3' };
const PROXIMITY_STYLE = {
  25: { box: 'bg-violet/10 border-violet/50 text-ink', icon: 'text-violet', text: 'Quelqu’un rôde dans le secteur' },
  10: { box: 'bg-orange-500/20 border-orange-500 text-orange-100', icon: 'text-orange-300', text: 'Un chasseur à moins de 10 m' },
  5: { box: 'bg-danger/25 border-danger text-ink', icon: 'text-danger', text: 'Il est à moins de 5 m' },
  2: { box: 'bg-danger/40 border-danger text-ink animate-pulse', icon: 'text-danger', text: 'IL EST SUR TOI' },
};

const ZONE_TIER_COPY = {
  1: { title: 'HORS ZONE', text: 'Reviens dans le cercle avant la fin du décompte, sinon tu perds une vie.' },
  2: { title: 'VIE PERDUE', text: 'Un joker est brûlé. Reviens vite dans la zone.' },
  3: { title: 'DERNIER SURSIS', text: 'Tu n’es pas éliminé : rentre dans la zone avant la fin du décompte, sinon c’est fini.' },
};

const HELP_REASON_LABEL = { battery: 'batterie faible', other: 'besoin d’aide' };

// Balises tactiques rapides réservées aux chasseurs en course
const BEACON_BUTTONS = [
  { kind: 'seen', label: 'Vu ici', emoji: '👁️', color: '#ff2a5f' },
  { kind: 'going', label: 'J’y vais', emoji: '🏃', color: '#00e5ff' },
  { kind: 'backup', label: 'Renfort', emoji: '⚡', color: '#f59e0b' },
];
const BEACON_META = Object.fromEntries(BEACON_BUTTONS.map((b) => [b.kind, b]));

const COMPASS_DIRS = [
  { label: 'N', arrow: '↑' },
  { label: 'NE', arrow: '↗' },
  { label: 'E', arrow: '→' },
  { label: 'SE', arrow: '↘' },
  { label: 'S', arrow: '↓' },
  { label: 'SO', arrow: '↙' },
  { label: 'O', arrow: '←' },
  { label: 'NO', arrow: '↖' },
];

const DIR_ARROW = {
  N: '↑',
  NORD: '↑',
  NE: '↗',
  'NORD-EST': '↗',
  E: '→',
  EST: '→',
  SE: '↘',
  'SUD-EST': '↘',
  S: '↓',
  SUD: '↓',
  SO: '↙',
  SW: '↙',
  'SUD-OUEST': '↙',
  O: '←',
  W: '←',
  OUEST: '←',
  NO: '↖',
  NW: '↖',
  'NORD-OUEST': '↖',
};

function bearingBetween(a, b) {
  const rad = (d) => (d * Math.PI) / 180;
  const deg = (r) => (r * 180) / Math.PI;
  const lat1 = rad(a.lat);
  const lat2 = rad(b.lat);
  const dLng = rad(b.lng - a.lng);
  const y = Math.sin(dLng) * Math.cos(lat2);
  const x = Math.cos(lat1) * Math.sin(lat2) - Math.sin(lat1) * Math.cos(lat2) * Math.cos(dLng);
  return (deg(Math.atan2(y, x)) + 360) % 360;
}

function compassFromDegrees(deg) {
  if (!Number.isFinite(deg)) return null;
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS_DIRS[Math.round(norm / 45) % 8];
}

function formatCompassDirection(target, selfPos) {
  if (!target) return '🧭';
  const arrowProp = typeof target.arrow === 'string' ? target.arrow.trim() : '';
  const dirProp = typeof target.direction === 'string' ? target.direction.trim() : '';
  const degProp = [target.bearingDeg, target.bearing, target.azimuth, target.angle].find(Number.isFinite);
  if (degProp != null) {
    const c = compassFromDegrees(degProp);
    if (c) return `${c.arrow} ${dirProp || c.label}`;
  }
  if (arrowProp && dirProp) return `${arrowProp} ${dirProp}`;
  if (dirProp) {
    const matched = DIR_ARROW[dirProp.toUpperCase()];
    return matched ? `${matched} ${dirProp}` : dirProp;
  }
  if (arrowProp) return arrowProp;
  if (selfPos && Number.isFinite(target.lat) && Number.isFinite(target.lng)) {
    const c = compassFromDegrees(bearingBetween(selfPos, target));
    if (c) return `${c.arrow} ${c.label}`;
  }
  return '🧭';
}

// Échappe les chaînes injectées dans les infobulles HTML de Leaflet
function escapeHtmlText(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({
    '&': '&amp;',
    '<': '&lt;',
    '>': '&gt;',
    '"': '&quot;',
    "'": '&#39;',
  })[c]);
}

// Durée écoulée lisible : « 12 s », « 3 min », « 1 h 05 »
function formatAgo(ms) {
  const sec = Math.max(0, Math.round(ms / 1000));
  if (sec < 60) return `${sec} s`;
  const min = Math.floor(sec / 60);
  if (min < 60) return `${min} min`;
  return `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')}`;
}

function formatClock(ts) {
  return new Date(ts).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
}

function formatDistance(m) {
  return m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m} m`;
}

// Distance en mètres entre deux positions { lat, lng }
function distanceBetween(a, b) {
  const R = 6371000;
  const rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return Math.round(2 * R * Math.asin(Math.sqrt(h)));
}

// Distance positive en mètres à parcourir pour rentrer dans le cercle de zone
function computeOutOfZoneMeters(meInGame, game) {
  if (Number.isFinite(meInGame?.distanceToZoneEdgeMeters)) {
    return Math.max(0, Math.round(meInGame.distanceToZoneEdgeMeters));
  }
  const activeZone =
    game?.zoneNow && Number.isFinite(game.zoneNow.centerLat) && Number.isFinite(game.zoneNow.radiusMeters)
      ? game.zoneNow
      : game?.zone;
  if (
    meInGame?.livePos &&
    Number.isFinite(activeZone?.centerLat) &&
    Number.isFinite(activeZone?.centerLng) &&
    Number.isFinite(activeZone?.radiusMeters)
  ) {
    const distFromCenter = distanceBetween(meInGame.livePos, {
      lat: activeZone.centerLat,
      lng: activeZone.centerLng,
    });
    return Math.max(0, Math.round(distFromCenter - activeZone.radiusMeters));
  }
  return null;
}

// Au-delà de ce silence, la liste des joueurs affiche « dernier signal il y a X »
const SILENT_AFTER_MS = 15_000;

function formatCountdown(ms) {
  if (!ms || ms <= 0) return '00:00';
  const totalSec = Math.ceil(ms / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

const BRIEFING_STORAGE_KEY = 'pht:briefing:accepted';

function readBriefed() {
  try {
    return typeof localStorage !== 'undefined' && localStorage.getItem(BRIEFING_STORAGE_KEY) === '1';
  } catch {
    return false;
  }
}

function DrawerSheet({ title, onClose, children }) {
  return createPortal(
    <div
      className="fixed inset-0 z-[2200] bg-deep/85 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        className="panel w-full max-w-lg max-h-[84vh] flex flex-col rounded-t-2xl sm:rounded-2xl overflow-hidden animate-fade-in"
        style={{ paddingBottom: 'env(safe-area-inset-bottom, 0px)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-violet/25 shrink-0">
          <h2 className="font-display text-sm font-bold text-ink">{title}</h2>
          <button
            type="button"
            onClick={onClose}
            className="btn-cyber btn-ghost p-2 min-h-[44px] min-w-[44px]"
            aria-label="Fermer le panneau"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <div className="p-4 overflow-y-auto space-y-4">{children}</div>
      </div>
    </div>,
    document.body
  );
}

function QuickBeaconButtons({ onSend }) {
  return (
    <div className="grid grid-cols-3 gap-2">
      {BEACON_BUTTONS.map((b) => (
        <button
          key={b.kind}
          type="button"
          onClick={() => onSend(b.kind)}
          className="btn-cyber btn-ghost min-h-[44px] px-2 text-xs"
        >
          <span aria-hidden="true">{b.emoji}</span>
          <span>{b.label}</span>
        </button>
      ))}
    </div>
  );
}

function CaptureControls({ captureInput, setCaptureInput, onSubmit, onOpenScanner }) {
  return (
    <div className="space-y-2.5">
      <button
        type="button"
        onClick={onOpenScanner}
        className="btn-cyber btn-primary w-full min-h-[48px] text-sm"
      >
        <ScanLine className="w-4 h-4" />
        Scanner le QR du chassé
      </button>
      <form onSubmit={onSubmit} className="flex gap-2">
        <input
          value={captureInput}
          onChange={(e) => setCaptureInput(e.target.value.toUpperCase())}
          placeholder="Saisir le code manuellement"
          maxLength={6}
          aria-label="Code de capture manuel"
          className="neon-input flex-1 min-h-[44px] text-sm font-tech uppercase tracking-widest"
        />
        <button type="submit" className="btn-cyber btn-ghost min-h-[44px] px-4 text-sm shrink-0">
          Valider
        </button>
      </form>
    </div>
  );
}

function RemoteGmAudio({ stream }) {
  const ref = useRef(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || !stream) return undefined;
    if (el.srcObject !== stream) {
      el.srcObject = stream;
    }

    let cleanupGesture = null;
    const tryPlay = () => {
      el.play().catch(() => {
        if (cleanupGesture) return;
        const events = ['pointerdown', 'touchstart', 'keydown'];
        const retry = () => {
          el.play().catch(() => {});
          events.forEach((ev) => window.removeEventListener(ev, retry));
          cleanupGesture = null;
        };
        events.forEach((ev) => window.addEventListener(ev, retry, { once: true }));
        cleanupGesture = () => events.forEach((ev) => window.removeEventListener(ev, retry));
      });
    };

    tryPlay();
    stream.addEventListener?.('addtrack', tryPlay);
    return () => {
      stream.removeEventListener?.('addtrack', tryPlay);
      cleanupGesture?.();
    };
  }, [stream]);

  return <audio ref={ref} autoPlay playsInline />;
}

function GmAssistanceControls({
  gmUserId,
  rtc,
  onJoinListen,
  onJoinFull,
  onHangup,
  compact = false,
}) {
  if (!gmUserId) {
    return (
      <p className="text-xs text-muted">
        Aucun Game Master dédié sur cette partie (l’organisateur joue sur le terrain).
      </p>
    );
  }

  const joinListen = onJoinListen || (() => rtc.joinRtc({ listenOnly: true }));
  const joinFull = onJoinFull || (() => rtc.joinRtc());
  const hangup = onHangup || rtc.hangup;

  return (
    <div className="space-y-2.5">
      {!rtc.joined ? (
        <div className={`grid ${compact ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2'} gap-2`}>
          <button
            type="button"
            onClick={joinListen}
            className="btn-cyber btn-primary w-full min-h-[48px] text-sm"
          >
            <Radio className="w-4 h-4" />
            Écouter le GM (écoute seule)
          </button>
          <button
            type="button"
            onClick={joinFull}
            className="btn-cyber btn-ghost w-full min-h-[48px] text-sm"
          >
            <PhoneCall className="w-4 h-4" />
            Contacter le GM (micro)
          </button>
        </div>
      ) : (
        <div className="space-y-2">
          <p className="text-[11px] text-cyan font-tech">
            {rtc.rtcStatus === 'reconnecting'
              ? 'Reconnexion à la radio GM…'
              : rtc.rtcStatus === 'connecting'
                ? 'Connexion à la radio GM…'
                : rtc.micOpen
                  ? 'Radio GM active — micro ouvert'
                  : rtc.listenOnly
                    ? 'Écoute seule active — utilise le micro si besoin de parler'
                    : 'Radio GM connectée — écoute active'}
          </p>
          <div className={`grid ${compact ? 'grid-cols-2' : 'grid-cols-1 sm:grid-cols-3'} gap-2`}>
            <button
              type="button"
              onPointerDown={() => rtc.toggleMic(true)}
              onPointerUp={() => rtc.toggleMic(false)}
              onPointerCancel={() => rtc.toggleMic(false)}
              className={`btn-cyber px-3 min-h-[46px] text-xs ${compact ? 'col-span-2' : ''} ${rtc.micOpen ? 'btn-primary' : 'btn-ghost'}`}
            >
              {rtc.micOpen ? <Mic className="w-4 h-4" /> : <MicOff className="w-4 h-4" />}
              Maintenir pour parler
            </button>
            <button
              type="button"
              onClick={() => rtc.toggleMic()}
              className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs"
              title="Basculer mains libres"
            >
              {rtc.micOpen ? 'Couper micro' : 'Mains libres'}
            </button>
            <button
              type="button"
              onClick={() => rtc.toggleVideo()}
              className={`btn-cyber px-3 min-h-[44px] text-xs ${rtc.videoOpen ? 'btn-danger' : 'btn-ghost'}`}
            >
              {rtc.videoOpen ? <Video className="w-4 h-4" /> : <VideoOff className="w-4 h-4" />}
              {rtc.videoOpen ? 'Couper vidéo' : 'Caméra'}
            </button>
          </div>
          <button
            type="button"
            onClick={hangup}
            className="btn-cyber btn-danger w-full min-h-[46px] text-sm"
          >
            <PhoneOff className="w-4 h-4" />
            Raccrocher
          </button>
        </div>
      )}

      {rtc.rtcError && <p className="text-xs text-danger">{rtc.rtcError}</p>}

      {rtc.incomingCall && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-cyan/15 border border-cyan/50 rounded-xl px-3 py-2.5">
          <span className="font-semibold text-ink">Le Game Master vous appelle en privé.</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={async () => {
                rtc.dismissIncomingCall?.();
                await rtc.toggleMic(true);
              }}
              className="btn-cyber btn-primary px-3 min-h-[44px] text-xs"
            >
              Répondre (Micro)
            </button>
            <button
              type="button"
              onClick={() => rtc.dismissIncomingCall?.()}
              className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs"
            >
              Fermer
            </button>
          </div>
        </div>
      )}

      {rtc.videoRequestPending && (
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs bg-violet/15 border border-violet/40 rounded-xl px-3 py-2.5">
          <span>Le Game Master demande à voir ta caméra.</span>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => rtc.toggleVideo(true)}
              className="btn-cyber btn-primary px-3 min-h-[44px] text-xs"
            >
              Accepter
            </button>
            <button
              type="button"
              onClick={rtc.dismissVideoRequest}
              className="btn-cyber btn-ghost px-3 min-h-[44px] text-xs"
            >
              Refuser
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

function PlayerRow({
  p,
  game,
  userId,
  isOrganizer,
  now,
  outcomeOf,
  onReinstate,
  onSetRole,
  onEliminate,
  onDelegate,
  onRemove,
}) {
  const isHunter = p.gameRole === 'hunter';
  // lastSeenAt n'existe que pour l'organisateur (absent s'il joue) : on se tait sinon
  const silentMs =
    game.status === 'running' &&
    isOrganizer &&
    p.lastSeenAt > 0 &&
    !p.eliminated &&
    !p.extracted &&
    !p.captured &&
    now - p.lastSeenAt >= SILENT_AFTER_MS
      ? now - p.lastSeenAt
      : null;

  return (
    <div className="card-sub flex flex-wrap items-center justify-between gap-2 px-3 py-2.5">
      <div className="flex items-center gap-2.5 min-w-0">
        <span className={`w-2 h-2 rounded-full shrink-0 ${p.connected ? 'bg-cyan' : 'bg-muted/50'}`} />
        <div className="min-w-0">
          <p className="text-xs font-medium text-ink truncate">
            {p.firstName} {p.lastName}
            {p.userId === userId && <span className="text-muted"> (Vous)</span>}
          </p>
          <p className="text-[11px] text-muted font-tech flex items-center gap-1">
            {p.captured ? (
              <span className="text-danger font-medium">Capturé</span>
            ) : p.pingPos ? (
              <>
                <MapPin className="w-3 h-3" />
                Ping {new Date(p.pingPos.pingedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' })}
              </>
            ) : p.livePos ? (
              `GPS actif • ${p.distanceMeters || 0} m`
            ) : (
              'En attente GPS'
            )}
          </p>
          {silentMs != null && (
            <p className="text-[11px] text-amber-300 font-tech">
              Dernier signal il y a {formatAgo(silentMs)}
            </p>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-1.5">
        {game.status === 'lobby' ? (
          <span className="inline-flex items-center gap-1 badge badge-muted">Tirage au lancement</span>
        ) : (
          <span className={`badge ${isHunter ? 'badge-cyan' : 'badge-danger'}`}>
            {isHunter ? 'Chasseur' : 'Chassé'}
          </span>
        )}
        {p.infected && (
          <span className="badge badge-violet" title="Joueur contaminé en mode Zombie">
            Contaminé
          </span>
        )}

        {game.status === 'running' && p.zoneFrozen && (
          <span className="badge badge-muted" title="Le décompte de sortie de zone est suspendu">
            Décompte gelé
          </span>
        )}
        {p.techPause && (
          <span className="badge badge-violet inline-flex items-center gap-1">
            <Wrench className="w-3 h-3" />
            Pause tech
          </span>
        )}
        {p.help && (
          <span className="badge badge-danger inline-flex items-center gap-1">
            <LifeBuoy className="w-3 h-3" />
            Détresse
          </span>
        )}
        {game.status === 'running' && (p.eliminated || p.extracted) && (
          <span className="badge badge-muted">{outcomeOf(p)}</span>
        )}
        {game.status === 'running' && isOrganizer && !p.extracted && (
          p.eliminated ? (
            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => onReinstate(p.userId, 'hunter')}
                className="btn-cyber btn-ghost min-h-[44px] px-2.5 text-xs text-cyan border-cyan/40"
              >
                Réintégrer Chasseur
              </button>
              <button
                type="button"
                onClick={() => onReinstate(p.userId, 'hunted')}
                className="btn-cyber btn-ghost min-h-[44px] px-2.5 text-xs text-danger border-danger/40"
              >
                Réintégrer Chassé
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-1.5">
              <ConfirmButton
                onConfirm={() => onSetRole(p.userId, isHunter ? 'hunted' : 'hunter')}
                confirmLabel={`Passer ${isHunter ? 'Chassé' : 'Chasseur'} ?`}
                className="btn-cyber btn-ghost min-h-[44px] px-2.5 text-xs text-violet border-violet/40"
              >
                {isHunter ? 'Passer Chassé' : 'Passer Chasseur'}
              </ConfirmButton>
              <ConfirmButton
                onConfirm={() => onEliminate(p.userId)}
                confirmLabel="Confirmer ?"
                className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs text-danger border-danger/40"
              >
                Éliminer
              </ConfirmButton>
            </div>
          )
        )}
        {isOrganizer && game.status === 'lobby' && p.userId !== userId && !p.guest && (
          <button
            type="button"
            onClick={() => onDelegate(p)}
            className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs text-violet"
            title="Transférer définitivement les droits de Game Master"
          >
            Déléguer GM
          </button>
        )}
        {isOrganizer && game.status === 'lobby' && p.userId !== userId && (
          <button
            type="button"
            onClick={() => onRemove(p.userId)}
            className="min-h-[44px] min-w-[44px] inline-flex items-center justify-center rounded-lg text-muted hover:text-danger cursor-pointer"
            title="Retirer de la partie"
            aria-label={`Retirer ${p.firstName}`}
          >
            <X className="w-4 h-4" />
          </button>
        )}
      </div>
    </div>
  );
}

export default function GameRoom({ gameId, user, onLeave, onBecomeGm, onJoinGame, onCreateAccount }) {
  const [socket, setSocket] = useState(null);
  const [game, setGame] = useState(null);
  const [error, setError] = useState('');
  const [connectionLost, setConnectionLost] = useState(false);
  const [now, setNow] = useState(Date.now());
  const [gpsStatus, setGpsStatus] = useState('idle');
  const [simMode, setSimMode] = useState(false);
  const [pickMode, setPickMode] = useState(null); // 'zone' | 'reunion' | null
  const [zoneRadius, setZoneRadius] = useState(300);
  const [overlay, setOverlay] = useState(null); // { type: 'eliminated' | 'extracted', reason, by }
  const [notice, setNotice] = useState(null); // { tone, text }
  const [captureInput, setCaptureInput] = useState('');
  const gameLoadedRef = useRef(false);
  const [copied, setCopied] = useState(false);
  const [showInvite, setShowInvite] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [confirmDeleteGame, setConfirmDeleteGame] = useState(false);
  const [deletingGame, setDeletingGame] = useState(false);
  const [lifeHitAt, setLifeHitAt] = useState(0);
  const [damageFlash, setDamageFlash] = useState(false);
  const [hudShake, setHudShake] = useState(false);
  const [zoneEvt, setZoneEvt] = useState(null); // { tier, deadlineAt, durationMs, frozen, active }
  const [tierFlash, setTierFlash] = useState(null); // { tier, lives }
  const [selfTrace, setSelfTrace] = useState([]); // [[lat, lng], ...]
  const [helpLocal, setHelpLocal] = useState(null); // null = on suit le serveur
  const [helpDialog, setHelpDialog] = useState(false);
  const [unreachable, setUnreachable] = useState({}); // userId -> { firstName, lat, lng, lastSeenAt } (organisateur)
  const [orgPos, setOrgPos] = useState(null); // position locale de l'organisateur qui ne joue pas
  const [batteryAlert, setBatteryAlert] = useState(null); // pourcentage, ou null
  const [tracesStatus, setTracesStatus] = useState('idle'); // 'idle' | 'loading' | 'ready' | 'error'
  const [traces, setTraces] = useState([]); // [{ userId, points }]
  const [timedTraces, setTimedTraces] = useState([]); // [{ userId, points: [{ lat, lng, t }] }]
  const [replayTimeMs, setReplayTimeMs] = useState(null);
  const [rematchPending, setRematchPending] = useState(false);
  const [commsOpenExplicit, setCommsOpenExplicit] = useState(false);
  const [tracesRetry, setTracesRetry] = useState(0);
  const [hiddenTraces, setHiddenTraces] = useState(() => new Set());
  const [shownBand, setShownBand] = useState(null); // palier de proximité affiché (avec hystérésis)
  const [liveBeacons, setLiveBeacons] = useState([]); // balises tactiques temps réel des chasseurs
  const [activeDrawer, setActiveDrawer] = useState(null); // 'gm' | 'players' | 'capture' | 'boosts' | null
  const [confirmBoost, setConfirmBoost] = useState(null); // { id, kind, label, desc }
  const [showMyQr, setShowMyQr] = useState(false);
  const [showScanner, setShowScanner] = useState(false);
  const [pauseDismissed, setPauseDismissed] = useState(false);
  const [briefed, setBriefed] = useState(() => readBriefed());
  const [theme, setTheme] = useState(() => resolveTheme(getThemePreference()));
  const [userInteracted, setUserInteracted] = useState(
    () => typeof navigator !== 'undefined' && Boolean(navigator.userActivation?.hasBeenActive)
  );
  const pushSupported =
    typeof window !== 'undefined' &&
    'PushManager' in window &&
    'Notification' in window;
  const [pushPermission, setPushPermission] = useState(() =>
    typeof window !== 'undefined' && 'Notification' in window ? Notification.permission : 'default'
  );
  const [pushPending, setPushPending] = useState(false);
  const pushSyncedRef = useRef(false);
  const [pocketMode, setPocketMode] = useState(false);
  const [unlockProgress, setUnlockProgress] = useState(0);
  const unlockTimerRef = useRef(null);
  const unlockStartRef = useRef(0);
  const [proximitySendingId, setProximitySendingId] = useState(null);
  const [proximityDeclinedMsg, setProximityDeclinedMsg] = useState('');
  const [respondingCapture, setRespondingCapture] = useState(false);
  const lastCaptureReqKeyRef = useRef('');

  const shownBandRef = useRef(null);
  const bandTimerRef = useRef(null);
  const lastZoneTierRef = useRef(0);
  const zoneActiveRef = useRef(false);
  const tracesRequestedRef = useRef(-1);
  const rtcManualHangupRef = useRef(false);
  const autoJoinedGmRef = useRef(null);
  const sirenUntilRef = useRef(0);
  const rematchTimerRef = useRef(null);
  const onJoinGameRef = useRef(onJoinGame);
  onJoinGameRef.current = onJoinGame;

  const [delegateTarget, setDelegateTarget] = useState(null);
  const { enqueueAlert, bindSocket } = useAlerts();
  const rtc = useRtcStar({
    socket,
    gameId,
    userId: user.id,
    gmUserId: game?.gmUserId || null,
    isGm: false,
  });
  const isOrganizer = Boolean(game?.canManage);
  const meInGame = game?.players?.find((p) => p.userId === user.id);
  const gmUserId = game?.gmUserId || null;

  useEffect(() => {
    setBriefed(readBriefed());
  }, [gameId]);

  useEffect(() => {
    if (!pushSupported || pushPermission !== 'granted' || pushSyncedRef.current) return;
    pushSyncedRef.current = true;
    subscribeWebPush({ gameId }).catch(() => {});
  }, [pushSupported, pushPermission, gameId]);

  function cancelPocketUnlock() {
    if (unlockTimerRef.current) {
      clearInterval(unlockTimerRef.current);
      unlockTimerRef.current = null;
    }
    unlockStartRef.current = 0;
    setUnlockProgress(0);
  }

  function startPocketUnlock(e) {
    if (e?.button != null && e.button !== 0) return;
    e?.preventDefault?.();
    if (unlockTimerRef.current) return;
    const durationMs = 1000;
    unlockStartRef.current = Date.now();
    setUnlockProgress(5);
    unlockTimerRef.current = setInterval(() => {
      const elapsed = Date.now() - unlockStartRef.current;
      const pct = Math.min(100, Math.round((elapsed / durationMs) * 100));
      setUnlockProgress(pct);
      if (elapsed >= durationMs) {
        cancelPocketUnlock();
        setPocketMode(false);
      }
    }, 40);
  }

  useEffect(() => {
    if (game?.status !== 'running') {
      cancelPocketUnlock();
      setPocketMode(false);
    }
  }, [game?.status]);

  useEffect(() => () => cancelPocketUnlock(), []);

  useEffect(() => {
    if (!game?.paused || game?.status !== 'running') {
      setPauseDismissed(false);
      return;
    }
    setShowScanner(false);
    setConfirmBoost(null);
    setActiveDrawer((prev) => (prev === 'capture' || prev === 'boosts' ? null : prev));
  }, [game?.paused, game?.status]);

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  const rawPendingCaptureReq =
    game?.status === 'running' &&
    meInGame &&
    !meInGame.eliminated &&
    !meInGame.extracted &&
    !meInGame.captured &&
    !game.paused &&
    meInGame.pendingCaptureRequest
      ? meInGame.pendingCaptureRequest
      : null;
  const pendingCaptureReq =
    rawPendingCaptureReq && (!rawPendingCaptureReq.expiresAt || rawPendingCaptureReq.expiresAt > now)
      ? rawPendingCaptureReq
      : null;
  const pendingCaptureReqKey = pendingCaptureReq
    ? `${pendingCaptureReq.requestId || pendingCaptureReq.id || pendingCaptureReq.hunterUserId || pendingCaptureReq.hunterId || 'req'}:${pendingCaptureReq.expiresAt || ''}`
    : '';

  useEffect(() => {
    if (!pendingCaptureReqKey) {
      lastCaptureReqKeyRef.current = '';
      setRespondingCapture(false);
      return;
    }
    if (lastCaptureReqKeyRef.current !== pendingCaptureReqKey) {
      lastCaptureReqKeyRef.current = pendingCaptureReqKey;
      setRespondingCapture(false);
      cancelPocketUnlock();
      setPocketMode(false);
      buzz('zone-2', { critical: true });
    }
  }, [pendingCaptureReqKey]);

  useEffect(() => {
    if (!proximityDeclinedMsg) return undefined;
    const id = setTimeout(() => setProximityDeclinedMsg(''), 5000);
    return () => clearTimeout(id);
  }, [proximityDeclinedMsg]);

  useEffect(() => {
    if (!proximitySendingId) return undefined;
    const id = setTimeout(() => setProximitySendingId(null), 1500);
    return () => clearTimeout(id);
  }, [proximitySendingId]);

  useEffect(() => {
    if (!respondingCapture) return undefined;
    const id = setTimeout(() => setRespondingCapture(false), 2000);
    return () => clearTimeout(id);
  }, [respondingCapture]);

  // Fermeture des modales/tiroirs à la touche Échap
  useEffect(() => {
    if (!showMyQr && !activeDrawer && !confirmBoost) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (confirmBoost) setConfirmBoost(null);
        else if (showMyQr) setShowMyQr(false);
        else if (activeDrawer) setActiveDrawer(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [showMyQr, activeDrawer, confirmBoost]);

  // Le navigateur n'autorise le son qu'après un geste : on débloque au premier contact.
  useEffect(() => {
    const events = ['pointerdown', 'touchstart', 'keydown'];
    const unlock = () => {
      unlockAudio();
      setUserInteracted(true);
      events.forEach((e) => window.removeEventListener(e, unlock));
    };
    if (typeof navigator !== 'undefined' && navigator.userActivation?.hasBeenActive) {
      unlockAudio();
      setUserInteracted(true);
    }
    events.forEach((e) => window.addEventListener(e, unlock));
    return () => events.forEach((e) => window.removeEventListener(e, unlock));
  }, []);

  // Connexion automatique en écoute seule à la radio GM uniquement si les comms sont activées (ou GM dédié) ou à l'ouverture explicite
  const commsEnabled = Boolean(game && (game.settings?.enableComms || !game.organizerPlays));
  const showPlayerComms =
    commsEnabled ||
    commsOpenExplicit ||
    rtc.joined ||
    Boolean(rtc.incomingCall) ||
    Boolean(rtc.videoRequestPending);
  const shouldAutoJoinRtc =
    (commsEnabled && (game?.status === 'running' || activeDrawer === 'gm')) ||
    (commsOpenExplicit && activeDrawer === 'gm');
  useEffect(() => {
    if (!socket || !gmUserId || gmUserId === user.id) return;
    if (!shouldAutoJoinRtc || !userInteracted) return;
    if (rtc.joined || rtcManualHangupRef.current) return;
    if (autoJoinedGmRef.current === gmUserId) return;
    autoJoinedGmRef.current = gmUserId;
    rtc.joinRtc({ listenOnly: true });
  }, [socket, gmUserId, user.id, shouldAutoJoinRtc, userInteracted, rtc.joined, rtc.joinRtc]);

  const handleRtcJoinListen = () => {
    rtcManualHangupRef.current = false;
    return rtc.joinRtc({ listenOnly: true });
  };

  const handleRtcJoinFull = () => {
    rtcManualHangupRef.current = false;
    return rtc.joinRtc();
  };

  const handleRtcHangup = () => {
    rtcManualHangupRef.current = true;
    rtc.hangup();
  };

  useEffect(() => {
    const s = io({ transports: ['websocket', 'polling'] });
    let deletedTimer = null;
    setSocket(s);
    bindSocket(s, gameId);
    s.on('alert:push', (alert) => enqueueAlert(alert));

    s.on('connect', () => {
      // Un événement de zone reçu avant la coupure est périmé : à la reconnexion, l'état de partie fait foi
      setConnectionLost(false);
      setError('');
      setZoneEvt(null);
      s.emit('game:join', { gameId });
    });

    s.on('disconnect', () => {
      if (gameLoadedRef.current) setConnectionLost(true);
    });

    s.on('game:state', (state) => {
      if (state.gmUserId && state.gmUserId === user.id) {
        onBecomeGm?.();
        return;
      }
      const me = state.players?.find((p) => p.userId === user.id);
      if (!gameLoadedRef.current) {
        // Premier état (ou reconnexion) : on part du palier déjà atteint, sans rejouer l'animation
        lastZoneTierRef.current = Math.max(lastZoneTierRef.current, me?.zoneTier || 0);
      }
      if (me && me.eliminated === false) {
        setOverlay((prev) => (prev?.type === 'eliminated' ? null : prev));
        if (me.zoneTier === 0 && !me.outOfZone) {
          lastZoneTierRef.current = 0;
          zoneActiveRef.current = false;
          setZoneEvt((prev) => (prev ? null : prev));
        }
      }
      if (me && (me.eliminated || me.extracted || me.gameRole !== 'hunted')) {
        setShowMyQr(false);
      }
      if (me && (me.eliminated || me.extracted || me.gameRole !== 'hunter')) {
        setShowScanner(false);
      }
      gameLoadedRef.current = true;
      setConnectionLost(false);
      setGame(state);
      if (state.zone?.radiusMeters) {
        setZoneRadius(state.zone.radiusMeters);
      }
      if (state.status !== 'running') {
        setLiveBeacons([]);
        setShowMyQr(false);
        setShowScanner(false);
        setActiveDrawer(null);
        setConfirmBoost(null);
        setProximitySendingId(null);
        setProximityDeclinedMsg('');
      } else if (Array.isArray(state.beacons)) {
        setLiveBeacons((prev) => {
          const t = Date.now();
          const byId = new Map();
          for (const b of state.beacons) {
            if (b && b.expiresAt > t) byId.set(b.id, b);
          }
          // Conserve les balises reçues à l'instant qui précèdent un game:state en vol
          for (const b of prev) {
            if (b && b.expiresAt > t && !byId.has(b.id) && t - (b.createdAt || t) < 3000) {
              byId.set(b.id, b);
            }
          }
          return Array.from(byId.values()).slice(-50);
        });
      }
      setError('');
    });

    s.on('game:positions', (payload) => {
      setGame((prev) => mergeGamePositions(prev, payload));
    });

    s.on('connect_error', () => {
      // Si la partie est déjà chargée, on garde la carte affichée et on informe via bandeau non bloquant
      if (gameLoadedRef.current) {
        setConnectionLost(true);
      } else {
        setError('Session expirée ou connexion impossible. Rechargez la page.');
      }
    });

    // Le serveur a bien retiré le joueur : on referme la vue, sans réémettre game:join.
    s.on('game:left', () => {
      onLeave();
    });

    s.on('game:error', (payload) => {
      clearTimeout(rematchTimerRef.current);
      setRematchPending(false);
      const text = payload.message || 'Erreur de connexion à la partie.';
      if (gameLoadedRef.current) setNotice({ tone: 'error', text });
      else setError(text);
    });

    s.on('player:eliminated', (payload) => {
      const elimKind =
        payload?.reason === 'organizer'
          ? 'eliminated-admin'
          : payload?.reason === 'zone'
            ? 'eliminated-zone'
            : 'eliminated';
      buzz(elimKind, { critical: true });
      setOverlay({ type: 'eliminated', ...payload });
    });
    s.on('player:extracted', () => {
      buzz('extracted', { critical: true });
      setOverlay({ type: 'extracted' });
    });
    s.on('zone:tier', ({ tier, deadlineAt, lives, durationMs, frozen }) => {
      const prevTier = lastZoneTierRef.current;
      const wasActive = zoneActiveRef.current;
      lastZoneTierRef.current = Math.max(prevTier, tier);
      zoneActiveRef.current = true;
      setZoneEvt({ tier, deadlineAt, durationMs, frozen: Boolean(frozen), active: true });
      // Un renvoi du même palier (position gelée, reprise) ne doit pas faire vibrer à nouveau
      if (tier > prevTier || !wasActive) buzz(`zone-${tier}`);
      if (tier > prevTier && prevTier > 0) {
        setTierFlash({ tier, lives });
        if (tier === 2) setLifeHitAt(Date.now());
      }
    });
    s.on('zone:safe', ({ tier }) => {
      zoneActiveRef.current = false;
      buzz('zone-safe');
      setZoneEvt((prev) => ({
        tier: Math.max(prev?.tier || 0, tier || 0),
        deadlineAt: null,
        durationMs: prev?.durationMs,
        frozen: false,
        active: false,
      }));
      setNotice({ tone: 'info', text: 'Tu es de retour dans la zone. Le palier atteint reste acquis.' });
    });
    s.on('trace:self', ({ points }) => {
      setSelfTrace(
        Array.isArray(points)
          ? points.filter((p) => Number.isFinite(p?.lat) && Number.isFinite(p?.lng)).map((p) => [p.lat, p.lng])
          : []
      );
    });
    s.on('trace:point', ({ lat, lng }) => {
      if (Number.isFinite(lat) && Number.isFinite(lng)) setSelfTrace((prev) => [...prev, [lat, lng]]);
    });
    s.on('player:beacon', (beacon) => {
      if (!beacon?.id) return;
      setLiveBeacons((prev) => {
        const t = Date.now();
        const filtered = prev.filter((b) => b.id !== beacon.id && b.expiresAt > t);
        return [...filtered, beacon].slice(-50);
      });
      if (beacon.userId !== user.id) {
        buzz('player-beacon');
        const meta = BEACON_META[beacon.kind];
        const sender = beacon.senderName || beacon.name || 'Chasseur';
        setNotice({
          tone: 'info',
          text: `Balise ${meta ? `« ${meta.label} »` : ''} posée par ${sender}.`,
        });
      }
    });
    s.on('player:techPauseCleared', () => {
      setNotice({ tone: 'info', text: 'Le Game Master a acquitté ta pause technique / GPS.' });
    });
    s.on('help:raised', ({ firstName, reason }) => {
      buzz('help');
      setNotice({ tone: 'error', text: `${firstName} demande de l’aide (${HELP_REASON_LABEL[reason] || HELP_REASON_LABEL.other}).` });
    });
    s.on('help:notice', ({ firstName }) => {
      setNotice({ tone: 'warn', text: `${firstName} a demandé de l’aide.` });
    });
    s.on('player:unreachable', ({ userId, firstName, lastSeenAt, lat, lng }) => {
      if (userId) setUnreachable((prev) => ({ ...prev, [userId]: { firstName, lat, lng, lastSeenAt } }));
      setNotice({ tone: 'warn', text: `${firstName} : signal perdu (plus de position depuis un moment).` });
    });
    s.on('game:revealed', () => {
      setNotice({ tone: 'info', text: 'Les statistiques et les parcours sont révélés !' });
    });
    s.on('game:rematchCreated', async (payload) => {
      clearTimeout(rematchTimerRef.current);
      const rawCode =
        typeof payload === 'string'
          ? payload
          : payload?.code || payload?.gameId || payload?.newGameId || payload?.id;
      if (!rawCode) {
        setRematchPending(false);
        return;
      }
      const code = String(rawCode).trim().toUpperCase();
      try {
        const res = await fetch(`/api/games/${encodeURIComponent(code)}/join`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: '{}',
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          setRematchPending(false);
          setNotice({ tone: 'error', text: data.error || `Impossible de rejoindre la revanche (${code}).` });
          return;
        }
        setRematchPending(false);
        onJoinGameRef.current?.(data.gameId || code, Boolean(data.isGm));
      } catch {
        setRematchPending(false);
        setNotice({ tone: 'error', text: `Impossible de rejoindre la revanche (${code}) : réseau indisponible.` });
      }
    });
    s.on('game:deleted', (payload) => {
      if (payload?.gameId && payload.gameId !== gameId) return;
      setNotice({ tone: 'warn', text: 'L’organisateur a supprimé cette partie' });
      deletedTimer = setTimeout(() => onLeave(), 2500);
    });
    s.on('game:phase', ({ phase }) => {
      if (phase === 'hunt' || phase === 'hunt-start') {
        buzz('hunt-start');
        setNotice({ tone: 'info', text: 'La chasse commence !' });
      }
      if (phase === 'extraction') setNotice({ tone: 'info', text: 'Le point d’extraction est apparu !' });
    });
    s.on('capture:proximityDeclined', (payload) => {
      setProximitySendingId(null);
      const who = payload?.targetPseudo || payload?.pseudo || payload?.targetName || payload?.name;
      const text = who
        ? `${who} : Capture refusée — utilise le QR code !`
        : 'Capture refusée — utilise le QR code !';
      buzz('zone-1');
      setNotice({ tone: 'warn', text });
      setProximityDeclinedMsg(text);
    });

    return () => {
      clearTimeout(deletedTimer);
      clearTimeout(rematchTimerRef.current);
      s.disconnect();
    };
  }, [gameId, user.id]);

  const isPositionActive = game?.status === 'lobby' || game?.status === 'running';
  useEffect(() => {
    if (!socket || !meInGame || simMode || !isPositionActive) return;
    if (!('geolocation' in navigator)) {
      setGpsStatus('denied');
      return;
    }

    setGpsStatus('active');
    let lastEmitAt = 0;
    const emitFix = (pos) => {
      if (!socket.connected) return;
      lastEmitAt = Date.now();
      socket.emit('player:position', {
        gameId,
        lat: pos.coords.latitude,
        lng: pos.coords.longitude,
        accuracy: pos.coords.accuracy,
      });
    };

    const watchId = navigator.geolocation.watchPosition(
      (pos) => {
        setGpsStatus('active');
        emitFix(pos);
      },
      () => {
        setGpsStatus('denied');
      },
      {
        enableHighAccuracy: true,
        maximumAge: 5000,
        timeout: 15000,
      }
    );

    // watchPosition se tait quand on ne bouge pas : sans émission régulière, le serveur
    // ne peut pas mesurer le temps d'immobilité. On redemande une position fraîche toutes les 5 s.
    const tickId = setInterval(() => {
      if (Date.now() - lastEmitAt < 2500) return;
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          setGpsStatus('active');
          emitFix(pos);
        },
        (err) => {
          // Un délai dépassé ponctuel n'est pas un refus : on ne signale que la permission retirée
          if (err.code === err.PERMISSION_DENIED) setGpsStatus('denied');
        },
        { enableHighAccuracy: true, maximumAge: 4000, timeout: 10000 }
      );
    }, 5000);

    return () => {
      navigator.geolocation.clearWatch(watchId);
      clearInterval(tickId);
    };
  }, [socket, gameId, Boolean(meInGame), simMode, isPositionActive]);

  // Organisateur qui ne joue pas : sa position reste locale (elle ne sert qu'à mesurer la distance aux alertes)
  const watchOrgPos = isOrganizer && !meInGame && game?.status === 'running';
  useEffect(() => {
    if (!watchOrgPos || !('geolocation' in navigator)) return;
    const watchId = navigator.geolocation.watchPosition(
      (pos) => setOrgPos({ lat: pos.coords.latitude, lng: pos.coords.longitude }),
      () => setOrgPos(null),
      { enableHighAccuracy: true, maximumAge: 5000, timeout: 15000 }
    );
    return () => navigator.geolocation.clearWatch(watchId);
  }, [watchOrgPos]);

  // Alertes en cours : détresses (position de l'appel) et joueurs injoignables (dernière position connue)
  const viewerPos = meInGame?.livePos || orgPos;
  const helpAlerts = useMemo(() => {
    if (!isOrganizer || !game?.players) return [];
    const list = [];
    for (const p of game.players) {
      let alert = null;
      if (p.help) {
        const lat = p.help.lat ?? p.livePos?.lat ?? null;
        const lng = p.help.lng ?? p.livePos?.lng ?? null;
        alert = { kind: 'help', reason: p.help.reason, at: p.help.at, lat, lng };
      } else {
        const u = unreachable[p.userId];
        const stillSilent = u && p.lastSeenAt != null && p.lastSeenAt <= u.lastSeenAt;
        if (stillSilent && !p.paused && !p.eliminated && !p.extracted && !p.captured) {
          alert = {
            kind: 'unreachable',
            reason: null,
            at: u.lastSeenAt,
            lat: u.lat ?? p.livePos?.lat ?? null,
            lng: u.lng ?? p.livePos?.lng ?? null,
          };
        }
      }
      if (!alert) continue;
      const hasPos = Number.isFinite(alert.lat) && Number.isFinite(alert.lng);
      list.push({
        ...alert,
        userId: p.userId,
        firstName: p.firstName,
        lat: hasPos ? alert.lat : null,
        lng: hasPos ? alert.lng : null,
        distanceMeters: hasPos && viewerPos ? distanceBetween(viewerPos, alert) : null,
      });
    }
    return list.sort((a, b) => a.at - b.at);
  }, [game?.players, isOrganizer, unreachable, viewerPos?.lat, viewerPos?.lng]);

  const joinUrl = useMemo(() => {
    if (typeof window === 'undefined') return '';
    return `${window.location.origin}/?join=${gameId}`;
  }, [gameId]);

  function handleCopyLink() {
    navigator.clipboard?.writeText(joinUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 7000);
    return () => clearTimeout(id);
  }, [notice]);

  // Proximité : uniquement pour un chassé encore en jeu ; absent ou invalide = silence
  const rawBand =
    game?.status === 'running' &&
    meInGame &&
    meInGame.gameRole === 'hunted' &&
    !meInGame.eliminated &&
    !meInGame.extracted &&
    !meInGame.captured &&
    PROXIMITY_RANK[game.proximityBand]
      ? game.proximityBand
      : null;
  useEffect(() => {
    clearTimeout(bandTimerRef.current);
    const shownRank = PROXIMITY_RANK[shownBandRef.current] || 0;
    const rank = PROXIMITY_RANK[rawBand] || 0;
    if (rank >= shownRank) {
      // Palier identique ou resserré : on affiche tout de suite, et on ne vibre que si ça se resserre
      if (rank > shownRank) {
        const type = PROXIMITY_BUZZ[rawBand];
        if (type) buzz(type);
      }
      shownBandRef.current = rawBand;
      setShownBand(rawBand);
    } else if (rawBand === null && !(game?.status === 'running' && meInGame)) {
      // Plus en jeu : pas de rémanence
      shownBandRef.current = null;
      setShownBand(null);
    } else {
      // Palier élargi : on garde le bandeau un instant pour éviter le clignotement autour d'un seuil
      bandTimerRef.current = setTimeout(() => {
        shownBandRef.current = rawBand;
        setShownBand(rawBand);
      }, PROXIMITY_HYSTERESIS_MS);
    }
    return () => clearTimeout(bandTimerRef.current);
  }, [rawBand]);

  // Effets visuels de perte de vie (flash rouge + tremblement du HUD)
  useEffect(() => {
    if (!lifeHitAt) return;
    setDamageFlash(true);
    setHudShake(true);
    const flashId = setTimeout(() => setDamageFlash(false), 750);
    const shakeId = setTimeout(() => setHudShake(false), 450);
    return () => {
      clearTimeout(flashId);
      clearTimeout(shakeId);
    };
  }, [lifeHitAt]);

  // Animation plein écran d'un changement de palier : se ferme seule
  useEffect(() => {
    if (!tierFlash) return;
    const id = setTimeout(() => setTierFlash(null), 4500);
    return () => clearTimeout(id);
  }, [tierFlash]);

  // Détresse : on repasse sur l'état serveur dès qu'il a rattrapé l'action locale
  const serverHelp = Boolean(meInGame?.help);
  useEffect(() => {
    setHelpLocal(null);
  }, [serverHelp]);
  const helpSent = helpLocal ?? serverHelp;

  // Batterie faible : l'API n'existe que sur Chrome/Android. Ailleurs on se tait.
  const batteryWatch = Boolean(meInGame) && game?.status === 'running';
  useEffect(() => {
    if (!batteryWatch || typeof navigator.getBattery !== 'function') return;
    let battery = null;
    let cancelled = false;
    const asked = new Set();
    const check = () => {
      if (!battery || battery.charging) return;
      const pct = Math.round(battery.level * 100);
      const threshold = pct <= 10 ? 10 : pct <= 20 ? 20 : null;
      if (!threshold || asked.has(threshold)) return;
      asked.add(threshold);
      if (threshold === 10) asked.add(20);
      setBatteryAlert(pct);
    };
    navigator
      .getBattery()
      .then((b) => {
        if (cancelled) return;
        battery = b;
        b.addEventListener('levelchange', check);
        b.addEventListener('chargingchange', check);
        check();
      })
      .catch(() => {
        // API refusée par le navigateur : pas d'alerte batterie, rien d'autre à faire
      });
    return () => {
      cancelled = true;
      if (battery) {
        battery.removeEventListener('levelchange', check);
        battery.removeEventListener('chargingchange', check);
      }
    };
  }, [batteryWatch]);

  // Tracés de tous les joueurs : un seul GET, une fois la partie révélée
  const isRevealed = Boolean(game?.revealed);
  useEffect(() => {
    if (!isRevealed || tracesRequestedRef.current === tracesRetry) return;
    tracesRequestedRef.current = tracesRetry;
    setTracesStatus('loading');
    fetch(`/api/games/${gameId}/traces`)
      .then(async (res) => {
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || 'Tracés indisponibles');
        setTraces(normalizeTraces(data));
        setTimedTraces(normalizeTimedTraces(data));
        setTracesStatus('ready');
      })
      .catch(() => setTracesStatus('error'));
  }, [isRevealed, gameId, tracesRetry]);

  const playersSig = game?.players?.map((p) => `${p.userId}${p.firstName}${p.lastName}`).join('|');
  const mapTraces = useMemo(() => {
    if (!isRevealed || tracesStatus !== 'ready' || !game) return null;
    return traces
      .filter((t) => !hiddenTraces.has(t.userId))
      .map((t) => {
        const idx = game.players.findIndex((p) => p.userId === t.userId);
        const p = game.players[idx];
        return { ...t, color: traceColor(Math.max(idx, 0)), name: p ? `${p.firstName} ${p.lastName}` : '?' };
      });
  }, [isRevealed, tracesStatus, traces, hiddenTraces, playersSig]);

  const coloredTimedTraces = useMemo(() => {
    if (!isRevealed || tracesStatus !== 'ready' || !game) return null;
    return timedTraces.map((t) => {
      const idx = game.players.findIndex((p) => p.userId === t.userId);
      const p = game.players[idx];
      return { ...t, color: traceColor(Math.max(idx, 0)), name: p ? `${p.firstName} ${p.lastName}` : '?' };
    });
  }, [isRevealed, tracesStatus, timedTraces, playersSig]);

  const mapTimedTraces = useMemo(() => {
    if (!coloredTimedTraces) return null;
    return coloredTimedTraces.filter((t) => !hiddenTraces.has(t.userId));
  }, [coloredTimedTraces, hiddenTraces]);

  const handleRematch = () => {
    if (!socket || rematchPending) return;
    setRematchPending(true);
    clearTimeout(rematchTimerRef.current);
    rematchTimerRef.current = setTimeout(() => setRematchPending(false), 8000);
    socket.emit('game:rematch', { gameId }, (res) => {
      if (res && res.ok === false) {
        clearTimeout(rematchTimerRef.current);
        setRematchPending(false);
        setNotice({ tone: 'error', text: res.error || 'Impossible de créer la revanche.' });
      }
    });
  };

  const activeBeacons = useMemo(
    () => liveBeacons.filter((b) => b && Number.isFinite(b.lat) && Number.isFinite(b.lng) && b.expiresAt > now),
    [liveBeacons, now]
  );
  // Évite de reconstruire `mapPoints` à chaque seconde si les balises actives n'ont pas changé
  const activeBeaconSig = activeBeacons.map((b) => b.id).join('|');
  const myRole = meInGame?.gameRole || null;
  const iAmIn = Boolean(meInGame && !meInGame.eliminated && !meInGame.extracted);
  const isRally = game?.phase === 'rally';

  const effectiveNowState =
    game?.paused && Number.isFinite(game.pausedAt) ? Math.min(now, game.pausedAt) : now;
  const myInventory = Array.isArray(game?.myInventory) ? game.myInventory : [];
  const myEffects = game?.myEffects || null;
  const hasBoosts = game?.status === 'running' && iAmIn && myInventory.length > 0;
  const proximityTargets =
    game?.status === 'running' &&
    meInGame &&
    !meInGame.eliminated &&
    !meInGame.extracted &&
    myRole === 'hunter' &&
    !game.paused &&
    !isRally &&
    Array.isArray(meInGame.proximityTargets)
      ? meInGame.proximityTargets.filter((t) => t && (t.userId || t.targetUserId))
      : [];
  const showProximityBar =
    game?.status === 'running' &&
    myRole === 'hunter' &&
    iAmIn &&
    !game.paused &&
    !isRally &&
    (proximityTargets.length > 0 || Boolean(proximityDeclinedMsg));

  const blackoutRaw = myEffects?.blackout;
  const blackoutUntil = Number.isFinite(myEffects?.blackoutUntil)
    ? myEffects.blackoutUntil
    : Number.isFinite(blackoutRaw?.until)
      ? blackoutRaw.until
      : Number.isFinite(blackoutRaw?.expiresAt)
        ? blackoutRaw.expiresAt
        : typeof blackoutRaw === 'number' && Number.isFinite(blackoutRaw)
          ? blackoutRaw
          : null;
  const blackoutActive =
    game?.status === 'running' &&
    iAmIn &&
    (blackoutUntil != null ? blackoutUntil > effectiveNowState : Boolean(blackoutRaw));

  const compassTargetRaw = myEffects?.compassTarget || null;
  const compassExpiresAt = Number.isFinite(compassTargetRaw?.until)
    ? compassTargetRaw.until
    : Number.isFinite(compassTargetRaw?.expiresAt)
      ? compassTargetRaw.expiresAt
      : Number.isFinite(myEffects?.compassUntil)
        ? myEffects.compassUntil
        : null;
  const compassActive =
    game?.status === 'running' &&
    iAmIn &&
    Boolean(compassTargetRaw) &&
    (compassExpiresAt == null || compassExpiresAt > effectiveNowState);
  const compassDistance = compassActive
    ? Number.isFinite(compassTargetRaw?.distanceMeters)
      ? Math.max(0, Math.round(compassTargetRaw.distanceMeters))
      : Number.isFinite(compassTargetRaw?.distance)
        ? Math.max(0, Math.round(compassTargetRaw.distance))
        : meInGame?.livePos && Number.isFinite(compassTargetRaw?.lat) && Number.isFinite(compassTargetRaw?.lng)
          ? distanceBetween(meInGame.livePos, compassTargetRaw)
          : null
    : null;
  const compassDir = compassActive ? formatCompassDirection(compassTargetRaw, meInGame?.livePos) : '';

  const zoneShieldUntil = Number.isFinite(myEffects?.zoneShieldUntil) ? myEffects.zoneShieldUntil : 0;
  const zoneShieldActive = game?.status === 'running' && iAmIn && zoneShieldUntil > effectiveNowState;

  const sirenUntil = Number.isFinite(myEffects?.sirenUntil) ? myEffects.sirenUntil : 0;
  const sirenActive = game?.status === 'running' && iAmIn && sirenUntil > effectiveNowState;
  sirenUntilRef.current = sirenUntil;

  // Sirène active : vibration + bip critique toutes les 2,5 s pendant toute la durée de l'effet
  useEffect(() => {
    if (!sirenActive || game?.paused) return undefined;
    buzz('siren', { critical: true });
    const id = setInterval(() => {
      if (Date.now() >= sirenUntilRef.current) return;
      buzz('siren', { critical: true });
    }, 2500);
    return () => {
      clearInterval(id);
      stopBuzz();
    };
  }, [sirenActive, game?.paused]);

  // Ferme la confirmation / le tiroir bonus si le joueur quitte la partie ou si le bonus n'est plus en stock
  useEffect(() => {
    if (game?.status !== 'running' || !iAmIn) {
      setConfirmBoost(null);
      if (activeDrawer === 'boosts') setActiveDrawer(null);
      return;
    }
    if (activeDrawer === 'boosts' && myInventory.length === 0) {
      setActiveDrawer(null);
    }
    if (confirmBoost && !myInventory.some((b) => b.id === confirmBoost.id)) {
      setConfirmBoost(null);
    }
  }, [game?.status, iAmIn, myInventory, activeDrawer, confirmBoost]);

  function handleUseBoost(boost) {
    if (!socket || !boost?.id || !iAmIn || game?.status !== 'running') return;
    buzz('boost-use');
    socket.emit('player:useBoost', { gameId, boostId: boost.id }, (res) => {
      if (res && res.ok === false) {
        setNotice({ tone: 'error', text: res.error || 'Impossible d’activer ce bonus.' });
      } else if (res?.message) {
        setNotice({ tone: 'info', text: res.message });
      }
    });
    setConfirmBoost(null);
    setActiveDrawer((prev) => (prev === 'boosts' ? null : prev));
  }

  const mapPoints = useMemo(() => {
    if (!game) return [];
    const tol = game.settings?.pointToleranceMeters;
    const pts = [];

    if (game.status === 'running' && isRally) {
      const isIndividualRally = game.settings?.rallyMode === 'individual';
      if (!meInGame && isOrganizer && isIndividualRally && game.rallyPoints) {
        const playerMap = new Map((game.players || []).map((p) => [p.userId, p]));
        const entries = Array.isArray(game.rallyPoints)
          ? game.rallyPoints.map((pt, i) => [pt?.userId || String(i), pt])
          : typeof game.rallyPoints === 'object'
            ? Object.entries(game.rallyPoints)
            : [];
        for (const [uid, pt] of entries) {
          if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
          const p = playerMap.get(pt.userId || uid);
          const who = escapeHtmlText(p ? (p.pseudo || p.firstName) : pt.label || pt.firstName || '');
          pts.push({
            key: `rally-${uid}`,
            ...pt,
            emoji: '🚩',
            color: '#00e5ff',
            label: who ? `Ralliement — ${who}` : 'Point de ralliement',
            toleranceMeters: pt.toleranceMeters ?? tol,
          });
        }
      } else {
        const rally = meInGame?.rallyPoint || game.rallyPoint || null;
        if (rally && Number.isFinite(rally.lat) && Number.isFinite(rally.lng)) {
          pts.push({
            ...rally,
            emoji: '🚩',
            color: '#00e5ff',
            label: isIndividualRally ? 'Mon point de ralliement' : 'Point de ralliement des chasseurs',
            toleranceMeters: tol,
          });
        }
      }
    }

    if (game.extraction && Number.isFinite(game.extraction.lat) && Number.isFinite(game.extraction.lng)) {
      pts.push({ ...game.extraction, emoji: '🚁', color: '#f59e0b', label: 'Point d’extraction', toleranceMeters: tol });
    }

    const showReunion = game.status === 'finished' || !iAmIn;
    const reunion = showReunion
      ? game.reunionPoint || game.manualReunionPoint
      : game.status === 'lobby' && isOrganizer && game.settings?.reunionMode === 'manual'
        ? game.manualReunionPoint
        : null;
    if (reunion && Number.isFinite(reunion.lat) && Number.isFinite(reunion.lng)) {
      pts.push({
        ...reunion,
        emoji: '🤝',
        color: '#a855f7',
        label: 'Point de retrouvailles',
        toleranceMeters: showReunion && game.reunionPoint ? tol : 0,
      });
    }

    if (game.status === 'running' && myRole === 'hunter' && iAmIn) {
      for (const b of activeBeacons) {
        const meta = BEACON_META[b.kind] || { label: b.kind || 'Balise', emoji: '📍', color: '#00e5ff' };
        const sender = escapeHtmlText(b.senderName || b.name || 'Chasseur');
        const tsLabel = formatClock(b.createdAt || b.expiresAt - 90_000);
        pts.push({
          key: `beacon-${b.id}`,
          lat: b.lat,
          lng: b.lng,
          emoji: meta.emoji,
          color: meta.color,
          label: `${meta.label} — ${sender} (${tsLabel})`,
          toleranceMeters: 0,
        });
      }
    }
    return pts;
  }, [game, myRole, iAmIn, isRally, isOrganizer, meInGame?.rallyPoint, activeBeaconSig]);

  function sendHelp(reason) {
    socket?.emit('player:help', { gameId, reason });
    setHelpLocal(true);
    setHelpDialog(false);
    setBatteryAlert(null);
    buzz('help');
  }

  // Signalement technique non bloquant (ne retire pas le joueur de la partie, contrairement au SOS)
  function sendTechPause() {
    if (!socket || !meInGame || !iAmIn) return;
    const reason = gpsStatus === 'denied' ? 'Problème GPS' : 'Pause technique / GPS';
    socket.emit('player:techPause', { gameId, reason });
    setNotice({
      tone: 'info',
      text: 'Signalement « Pause technique / GPS » envoyé au Game Master (tu restes en jeu).',
    });
  }

  function sendBeacon(kind) {
    if (!socket || !meInGame || myRole !== 'hunter' || !iAmIn || meInGame.paused) return;
    const emitAt = (lat, lng) => {
      socket.emit('player:beacon', { gameId, kind, lat, lng }, (res) => {
        if (res?.ok && res.beacon) {
          setLiveBeacons((prev) => {
            const t = Date.now();
            const filtered = prev.filter((b) => b.id !== res.beacon.id && b.expiresAt > t);
            return [...filtered, res.beacon].slice(-50);
          });
          const meta = BEACON_META[kind] || BEACON_BUTTONS[0];
          setNotice({ tone: 'info', text: `Balise « ${meta.label} » envoyée aux chasseurs.` });
        } else {
          setNotice({ tone: 'error', text: 'Impossible d’envoyer la balise.' });
        }
      });
    };

    if (meInGame.livePos && Number.isFinite(meInGame.livePos.lat) && Number.isFinite(meInGame.livePos.lng)) {
      emitAt(meInGame.livePos.lat, meInGame.livePos.lng);
      return;
    }
    if ('geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => emitAt(pos.coords.latitude, pos.coords.longitude),
        () => setNotice({ tone: 'error', text: 'Position GPS indisponible pour placer une balise.' }),
        { enableHighAccuracy: true, maximumAge: 5000, timeout: 6000 }
      );
    } else {
      setNotice({ tone: 'error', text: 'Position GPS indisponible pour placer une balise.' });
    }
  }

  // Seul l'organisateur lève une alerte : le serveur ignore targetUserId venant d'un autre
  function clearHelp(targetUserId) {
    socket?.emit('player:help:clear', { gameId, targetUserId });
  }

  function dismissUnreachable(userId) {
    setUnreachable((prev) => {
      const { [userId]: _removed, ...rest } = prev;
      return rest;
    });
  }

  function updateSettings(patch) {
    socket?.emit('game:updateSettings', { gameId, settings: patch });
  }

  async function handleDeleteGame() {
    if (deletingGame) return;
    setDeletingGame(true);
    try {
      const res = await fetch(`/api/games/${encodeURIComponent(gameId)}`, { method: 'DELETE' });
      let data = {};
      try {
        data = await res.json();
      } catch {
        data = {};
      }
      if (!res.ok) {
        throw new Error(data.error || 'Suppression impossible.');
      }
      onLeave?.();
    } catch (err) {
      setNotice({
        tone: 'error',
        text:
          err instanceof TypeError
            ? 'Connexion au serveur impossible. Réessaie dans un instant.'
            : err.message,
      });
      setDeletingGame(false);
    }
  }

  function handleSetZone(zone, pendingRadius) {
    if (zone) socket?.emit('game:setZone', { gameId, zone });
    else if (pendingRadius) setZoneRadius(pendingRadius);
  }

  async function submitCapture(e, scanned) {
    e?.preventDefault();
    const code = (scanned || captureInput).trim().toUpperCase();
    if (!code) return;
    try {
      const res = await fetch('/api/capture', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code, gameId }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || 'Code refusé');
      setNotice({
        tone: 'info',
        text: data.infected
          ? `Capture validée : ${data.capturedName} est contaminé et devient chasseur !`
          : `Capture validée : ${data.capturedName} est éliminé !`,
      });
      setCaptureInput('');
      setActiveDrawer(null);
    } catch (err) {
      setNotice({ tone: 'error', text: err.message });
    }
  }

  function handleScanResult(r) {
    setShowScanner(false);
    if (r.type === 'join') {
      setNotice({ tone: 'error', text: 'Ce QR est une invitation, pas le QR de capture d’un chassé.' });
    } else {
      submitCapture(null, r.code);
    }
  }

  function handleProximityCaptureRequest(targetUserId) {
    if (!socket || !game?.id || !targetUserId) return;
    setProximitySendingId(targetUserId);
    setProximityDeclinedMsg('');
    socket.emit('capture:proximityRequest', {
      gameId: game.id,
      targetUserId,
    });
  }

  function handleProximityRespond(accept) {
    if (!socket || !pendingCaptureReq || respondingCapture) return;
    setRespondingCapture(true);
    const requestId = pendingCaptureReq.requestId || pendingCaptureReq.id;
    const hunterUserId = pendingCaptureReq.hunterUserId || pendingCaptureReq.hunterId;
    socket.emit('capture:proximityRespond', {
      gameId: game?.id || gameId,
      accept: Boolean(accept),
      ...(requestId ? { requestId } : {}),
      ...(hunterUserId ? { hunterUserId } : {}),
    });
  }

  function handleMapClick(lat, lng) {
    if (pickMode === 'zone' && isOrganizer && socket) {
      socket.emit('game:setZone', {
        gameId,
        zone: { centerLat: lat, centerLng: lng, radiusMeters: Number(game?.zone?.radiusMeters || zoneRadius) },
      });
      setPickMode(null);
      return;
    }
    if (pickMode === 'reunion' && isOrganizer && socket) {
      socket.emit('game:setReunionPoint', { gameId, point: { lat, lng } });
      setPickMode(null);
      return;
    }
    if (simMode && socket?.connected && meInGame && isPositionActive) {
      socket.emit('player:position', {
        gameId,
        lat,
        lng,
        accuracy: 5,
      });
    }
  }

  // Si la partie est déjà chargée, on ne remplace jamais l'écran par une erreur bloquante
  if (error && !game) {
    return (
      <div className="min-h-screen flex flex-col items-center justify-center p-6 text-center space-y-4">
        <p className="text-danger text-sm">{error}</p>
        <button
          onClick={onLeave}
          className="btn-cyber btn-ghost min-h-[44px] px-4 text-sm"
        >
          Retour
        </button>
      </div>
    );
  }

  if (!game) {
    return (
      <div className="min-h-screen flex items-center justify-center text-muted font-tech text-sm">
        Connexion à la partie {gameId}...
      </div>
    );
  }

  const effectiveNow = game.paused && Number.isFinite(game.pausedAt) ? Math.min(now, game.pausedAt) : now;
  const hunters = game.players.filter((p) => p.gameRole === 'hunter');
  const hunted = game.players.filter((p) => p.gameRole === 'hunted');
  const connectedCount = game.players.filter((p) => p.connected).length;
  const remainingPingMs = game.nextPingAt ? Math.max(0, game.nextPingAt - effectiveNow) : 0;
  const remainingGameMs = game.endsAt ? Math.max(0, game.endsAt - effectiveNow) : 0;

  const nearestHunted = hunted
    .filter((p) => !p.captured && p.distanceFromViewerMeters != null)
    .sort((a, b) => a.distanceFromViewerMeters - b.distanceFromViewerMeters)[0];

  const isRunning = game.status === 'running';
  const rallyRemainingMs = game.huntStartsAt ? Math.max(0, game.huntStartsAt - effectiveNow) : 0;
  const zoneNow = game.zoneNow;
  const zoneChangeMs = zoneNow?.nextChangeAt ? Math.max(0, zoneNow.nextChangeAt - effectiveNow) : 0;
  const extractionInMs = game.extractionAppearsAt ? Math.max(0, game.extractionAppearsAt - effectiveNow) : 0;
  const winnerLabel =
    game.winner === 'hunters' ? 'Victoire des chasseurs !' : game.winner === 'hunted' ? 'Victoire des chassés !' : 'Aucun gagnant';

  // Palier de sortie de zone : l'événement serveur prime, l'état de partie sert à la reconnexion
  const myTier = Math.max(zoneEvt?.tier || 0, meInGame?.zoneTier || 0);
  const zoneActive = zoneEvt ? zoneEvt.active : Boolean(meInGame?.zoneDeadlineAt);
  const zoneDeadlineAt = zoneEvt ? zoneEvt.deadlineAt : meInGame?.zoneDeadlineAt;
  const zoneFrozen = Boolean(zoneEvt?.frozen) && zoneActive;
  const zoneRemainingMs = zoneDeadlineAt ? Math.max(0, zoneDeadlineAt - effectiveNow) : 0;
  const zoneDurationMs = zoneEvt?.durationMs || (ZONE_TIER_SECONDS[myTier] || 45) * 1000;
  const showZoneBanner = isRunning && iAmIn && myTier > 0;
  const tierStyle = ZONE_TIER_STYLE[myTier] || ZONE_TIER_STYLE[1];
  const tierCopy = ZONE_TIER_COPY[myTier] || ZONE_TIER_COPY[1];
  const outOfZoneMeters = computeOutOfZoneMeters(meInGame, game);

  // Regroupement et révélation (§7 du contrat)
  const inReunion = game.status === 'finished' && !game.revealed;
  const missingAtReunion = game.reunionPoint ? game.players.filter((p) => p.connected && !p.atReunion) : [];
  const canReveal =
    isOrganizer && inReunion && (!meInGame || !game.reunionPoint || Boolean(meInGame.atReunion));
  const coloredPlayers = game.players.map((p, i) => ({ ...p, color: traceColor(i) }));
  const canAskHelp = Boolean(meInGame) && (isRunning || inReunion);
  const selfColor = myRole === 'hunted' ? '#ff2a5f' : '#00e5ff';
  const spectatorActive = Boolean(game.settings?.spectatorEnabled && meInGame && !iAmIn);

  const outcomeOf = (p) => {
    if (p.gameRole === 'hunted') {
      if (p.extracted) return 'Extrait (gagnant)';
      if (p.captured) return `Attrapé${p.capturedByName ? ` par ${p.capturedByName}` : ''}`;
      if (p.eliminated) return p.eliminationReason === 'zone' ? 'Éliminé (zone)' : 'Éliminé';
      return 'Non extrait';
    }
    if (p.eliminated) return p.eliminationReason === 'zone' ? 'Éliminé (zone)' : 'Éliminé';
    return p.infected ? 'Contaminé (Chasseur)' : 'En jeu';
  };

  const roleThemeClass =
    isRunning && myRole === 'hunter'
      ? 'theme-hunter'
      : isRunning && myRole === 'hunted'
        ? 'theme-hunted'
        : '';

  // Libellé unique du rôle affiché dans l'en-tête compact en cours de partie
  const roleHeaderBadge = (() => {
    if (meInGame && !iAmIn) {
      if (meInGame.extracted) return { label: 'EXTRAIT', cls: 'badge-cyan' };
      return { label: spectatorActive ? 'SPECTATEUR' : 'ÉLIMINÉ', cls: spectatorActive ? 'badge-violet' : 'badge-muted' };
    }
    if (myRole === 'hunted') return { label: 'CHASSÉ', cls: 'badge-danger' };
    if (myRole === 'hunter') {
      return meInGame?.infected
        ? { label: 'CONTAMINÉ', cls: 'badge-violet' }
        : { label: 'CHASSEUR', cls: 'badge-cyan' };
    }
    if (isOrganizer) return { label: 'ORGANISATEUR', cls: 'badge-violet' };
    return { label: 'EN JEU', cls: 'badge-muted' };
  })();

  const aliveHuntedCount = hunted.filter((p) => !p.captured && !p.eliminated && !p.extracted).length;
  const zoneStatusLabel = game.paused
    ? 'PAUSE'
    : zoneActive && outOfZoneMeters != null
      ? `HORS (${formatDistance(outOfZoneMeters)})`
      : zoneNow
        ? `Ø ${Math.round(zoneNow.radiusMeters * 2)} m`
        : game.zone
          ? `${game.zone.radiusMeters} m`
          : 'Libre';

  function handleToggleTheme() {
    const next = theme === 'light' ? 'dark' : 'light';
    setTheme(setThemePreference(next));
  }

  async function handleEnablePush() {
    if (pushPending) return;
    setPushPending(true);
    try {
      const result = await subscribeWebPush({ gameId });
      const nextPerm =
        typeof window !== 'undefined' && 'Notification' in window
          ? Notification.permission
          : pushPermission;
      setPushPermission(nextPerm);
      if (result.ok) {
        pushSyncedRef.current = true;
        setNotice({ tone: 'info', text: 'Alertes en poche (Push) activées.' });
      } else if (result.reason === 'denied') {
        setNotice({
          tone: 'warn',
          text: 'Notifications bloquées : autorise-les dans les réglages de ton navigateur pour recevoir les alertes en poche.',
        });
      } else if (result.reason === 'unavailable' || result.reason === 'subscribe-failed') {
        setNotice({
          tone: 'warn',
          text: 'Les alertes Push ne sont pas disponibles sur ce serveur pour le moment.',
        });
      } else if (result.reason === 'insecure') {
        setNotice({
          tone: 'warn',
          text: 'Les alertes Push nécessitent une connexion HTTPS sécurisée.',
        });
      }
    } finally {
      setPushPending(false);
    }
  }

  const rawLives = Number.isFinite(meInGame?.lives) ? Math.max(0, meInGame.lives) : 0;
  const configuredMaxLives = [
    meInGame?.maxLives,
    game?.maxLives,
    game?.settings?.maxLives,
    game?.settings?.lives,
  ].find((v) => Number.isFinite(v) && v > 0);
  const maxLives = Math.min(10, Math.max(rawLives, configuredMaxLives ?? 2));

  const pushButton = pushSupported && pushPermission !== 'granted' && (
    <button
      type="button"
      onClick={handleEnablePush}
      disabled={pushPending}
      title={
        pushPermission === 'denied'
          ? 'Notifications bloquées dans les réglages du navigateur'
          : 'Activer les alertes en poche (Push)'
      }
      aria-label="Activer les alertes en poche (Push)"
      className="btn-cyber btn-ghost shrink-0 p-2 min-h-[36px] min-w-[36px] sm:px-2.5 flex items-center justify-center gap-1 text-xs cursor-pointer"
    >
      <Bell className={`w-3.5 h-3.5 shrink-0 ${pushPermission === 'denied' ? 'text-muted' : 'text-cyan'}`} />
      <span className="sm:hidden">{pushPending ? '…' : 'Push'}</span>
      <span className="hidden sm:inline">{pushPending ? 'Activation…' : 'Alertes en poche (Push)'}</span>
    </button>
  );

  const pocketButton = (
    <button
      type="button"
      onClick={() => {
        setActiveDrawer(null);
        setConfirmBoost(null);
        cancelPocketUnlock();
        setPocketMode(true);
      }}
      title="Activer le Mode Poche (verrouille l’écran contre les touches accidentelles)"
      aria-label="Activer le Mode Poche"
      className="btn-cyber btn-ghost shrink-0 p-2 min-h-[36px] min-w-[36px] sm:px-2.5 flex items-center justify-center gap-1 text-xs cursor-pointer"
    >
      <Lock className="w-3.5 h-3.5 shrink-0 text-violet" />
      <span>Poche</span>
    </button>
  );

  const themeButton = (
    <button
      type="button"
      onClick={handleToggleTheme}
      title={theme === 'light' ? 'Passer en mode nuit (Sombre)' : 'Passer en mode soleil (Clair)'}
      aria-label={theme === 'light' ? 'Passer en mode nuit (Sombre)' : 'Passer en mode soleil (Clair)'}
      className="btn-cyber btn-ghost shrink-0 p-2 min-h-[36px] min-w-[36px] sm:px-2.5 flex items-center justify-center gap-1 text-xs cursor-pointer"
    >
      {theme === 'light' ? <Moon className="w-3.5 h-3.5 shrink-0" /> : <Sun className="w-3.5 h-3.5 shrink-0 text-amber-400" />}
      <span className="hidden sm:inline">{theme === 'light' ? 'Nuit' : 'Soleil'}</span>
    </button>
  );

  const gpsChip = meInGame && (
    <button
      type="button"
      disabled={!isOrganizer}
      onClick={() => {
        if (!isOrganizer) return;
        setPickMode(null);
        setSimMode((v) => !v);
      }}
      className={`badge min-h-[36px] ${isOrganizer ? 'cursor-pointer' : ''} ${
        simMode ? 'badge-violet' : gpsStatus === 'active' ? 'badge-cyan' : 'badge-danger'
      }`}
      title={isOrganizer ? 'Activer le mode simulation GPS' : 'État du GPS'}
    >
      <Navigation className="w-3 h-3" />
      {simMode ? 'Simu GPS' : gpsStatus === 'active' ? 'GPS OK' : 'GPS inactif'}
    </button>
  );

  const renderPlayerRow = (p) => (
    <PlayerRow
      key={p.userId}
      p={p}
      game={game}
      userId={user.id}
      isOrganizer={isOrganizer}
      now={now}
      outcomeOf={outcomeOf}
      onReinstate={(targetUserId, gameRole) =>
        socket?.emit('gm:reinstatePlayer', gameRole ? { gameId, targetUserId, gameRole } : { gameId, targetUserId })
      }
      onSetRole={(targetUserId, gameRole) =>
        socket?.emit('gm:setPlayerRole', { gameId, targetUserId, gameRole })
      }
      onEliminate={(targetUserId) =>
        socket?.emit('player:setEliminated', { gameId, targetUserId, eliminated: true })
      }
      onDelegate={(target) => setDelegateTarget(target)}
      onRemove={(targetUserId) => socket?.emit('game:removePlayer', { gameId, targetUserId })}
    />
  );

  const renderZoneAndProximityAlerts = () => (
    <>
      {game.paused && (
        <div
          role="status"
          className="rounded-xl bg-amber-500/20 border border-amber-500 px-3.5 py-2.5 text-xs font-semibold text-amber-100 flex items-center gap-2"
        >
          <Pause className="w-4 h-4 text-amber-300 shrink-0" />
          <span>Partie en pause globale par le Game Master — chronos et pings suspendus.</span>
        </div>
      )}

      {/* Alerte de proximité (chassé) : intensité seule, aucune direction ni distance précise */}
      {shownBand && PROXIMITY_STYLE[shownBand] && (
        <>
          {shownBand === 2 && (
            <div className="pointer-events-none fixed inset-0 z-40 border-8 border-danger/70 animate-pulse" aria-hidden="true" />
          )}
          <div
            className={`sticky top-2 z-30 panel border px-4 py-2.5 flex items-center gap-3 animate-fade-in ${PROXIMITY_STYLE[shownBand].box}`}
            role="alert"
          >
            <Radar className={`w-5 h-5 shrink-0 ${PROXIMITY_STYLE[shownBand].icon}`} />
            <p className={`font-display font-bold ${shownBand === 2 ? 'text-base sm:text-lg' : 'text-sm'}`}>
              {PROXIMITY_STYLE[shownBand].text}
            </p>
          </div>
        </>
      )}

      {/* Palier de sortie de zone avec distance à parcourir pour rentrer */}
      {showZoneBanner && (
        <div className={`rounded-2xl border-2 px-4 py-3 space-y-2 ${zoneActive ? tierStyle.box : 'bg-cyan/10 border-cyan/40 text-ink'}`}>
          <div className="flex items-center justify-between gap-3">
            <div className="min-w-0">
              <p className="font-display text-sm font-bold tracking-widest flex flex-wrap items-center gap-2">
                <AlertTriangle className="w-5 h-5 shrink-0" />
                {zoneActive ? tierCopy.title : 'DE RETOUR DANS LA ZONE'}
                <span className="badge badge-muted font-tech">Palier {myTier}/3</span>
              </p>
              <p className="text-xs mt-1">
                {zoneActive
                  ? zoneFrozen
                    ? 'Position perdue, décompte suspendu. Remets ton GPS en route et reviens dans la zone.'
                    : tierCopy.text
                  : `Le palier ${myTier} reste acquis. Une nouvelle sortie relance un décompte de ${Math.round(
                      ZONE_TIER_SECONDS[myTier] || 45
                    )} s.`}
              </p>
              {zoneActive && outOfZoneMeters != null && (
                <p className="text-xs font-tech font-bold mt-1">
                  {outOfZoneMeters > 0
                    ? `À ${formatDistance(outOfZoneMeters)} du bord pour rentrer dans la zone.`
                    : 'Tout proche du bord — avance encore vers le centre.'}
                </p>
              )}
            </div>
            {zoneActive && !zoneFrozen && (
              <span className={`font-tech text-3xl sm:text-4xl font-black shrink-0 ${tierStyle.chrono}`}>
                {formatCountdown(zoneRemainingMs)}
              </span>
            )}
          </div>
          {zoneActive && !zoneFrozen && (
            <div className="h-1.5 rounded-full bg-white/10 overflow-hidden">
              <div
                className={`h-full ${tierStyle.bar} transition-[width] duration-1000 ease-linear`}
                style={{ width: `${Math.min(100, (zoneRemainingMs / zoneDurationMs) * 100)}%` }}
              />
            </div>
          )}
        </div>
      )}
    </>
  );

  const renderSharedAlerts = () => (
    <>
      {isOrganizer && helpAlerts.length > 0 && (
        <section className="panel border-danger p-3 space-y-2" role="alert" aria-label="Alertes en cours">
          <h2 className="font-display text-sm font-bold text-danger flex items-center gap-2">
            <LifeBuoy className="w-4 h-4" />
            {helpAlerts.length} alerte{helpAlerts.length > 1 ? 's' : ''} en cours
          </h2>
          {helpAlerts.map((a) => (
            <div
              key={a.userId}
              className="card-sub border border-danger/60 flex flex-wrap items-center justify-between gap-2 px-3 py-2.5"
            >
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">
                  {a.firstName}
                  <span className="text-muted">
                    {' '}•{' '}
                    {a.kind === 'help'
                      ? `demande de l’aide (${HELP_REASON_LABEL[a.reason] || HELP_REASON_LABEL.other})`
                      : 'signal perdu'}
                  </span>
                </p>
                <p className="text-[11px] text-muted font-tech">
                  {a.kind === 'help' ? 'Depuis' : 'Dernier signal il y a'} {formatAgo(now - a.at)} ({formatClock(a.at)}) •{' '}
                  {a.lat == null
                    ? 'position inconnue'
                    : a.distanceMeters != null
                      ? `à ${formatDistance(a.distanceMeters)} de vous`
                      : 'distance inconnue (votre position n’est pas disponible)'}
                </p>
              </div>
              {a.kind === 'help' ? (
                <button
                  type="button"
                  onClick={() => clearHelp(a.userId)}
                  className="btn-cyber btn-danger shrink-0 min-h-[44px] px-3 text-xs"
                >
                  Lever l’alerte
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => dismissUnreachable(a.userId)}
                  className="btn-cyber btn-ghost shrink-0 min-h-[44px] px-3 text-xs"
                >
                  Masquer
                </button>
              )}
            </div>
          ))}
        </section>
      )}

      {notice && (
        <div
          className={`rounded-2xl px-4 py-2.5 text-xs sm:text-sm font-medium border animate-fade-in flex items-center justify-between gap-2 ${
            notice.tone === 'error'
              ? 'bg-danger/20 border-danger text-ink'
              : notice.tone === 'warn'
                ? 'bg-amber-500/20 border-amber-500 text-amber-100'
                : 'bg-cyan/10 border-cyan/50 text-ink'
          }`}
        >
          <span>{notice.text}</span>
          <button
            type="button"
            onClick={() => setNotice(null)}
            className="shrink-0 p-1 rounded-lg text-muted hover:text-ink cursor-pointer"
            aria-label="Fermer la notification"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {helpSent && canAskHelp && (
        <div className="bg-danger/20 border border-danger rounded-2xl px-4 py-3 space-y-1 text-ink">
          <p className="text-sm font-display font-bold flex items-center gap-2">
            <LifeBuoy className="w-5 h-5 text-danger shrink-0" />
            L’organisateur est prévenu
          </p>
          <p className="text-xs">
            Il connaît ta position et va venir te chercher : reste où tu es. Tu es retiré du jeu le temps de
            l’intervention (plus de ping, plus de capture). Lui seul peut lever l’alerte.
          </p>
        </div>
      )}

      {batteryAlert != null && !helpSent && canAskHelp && (
        <div className="bg-amber-500/20 border border-amber-500 rounded-2xl px-4 py-3 text-amber-100 space-y-2">
          <p className="text-xs font-medium flex items-center gap-2">
            <BatteryLow className="w-5 h-5 shrink-0" />
            Batterie à {batteryAlert} %. Prévenir l’organisateur avant que le téléphone s’éteigne ?
          </p>
          <div className="flex gap-2">
            <button type="button" onClick={() => sendHelp('battery')} className="btn-cyber btn-danger min-h-[44px] px-3 text-xs">
              Signaler ma batterie
            </button>
            <button type="button" onClick={() => setBatteryAlert(null)} className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs">
              Ignorer
            </button>
          </div>
        </div>
      )}
    </>
  );

  const minPlayers = game.settings?.expressMode ? 2 : MIN_PLAYERS;

  return (
    <div
      className={`min-h-screen max-w-4xl mx-auto px-3 pt-3 flex flex-col ${
        isRunning
          ? `gap-2.5 ${
              showProximityBar && hasBoosts
                ? 'pb-[calc(13rem+env(safe-area-inset-bottom,0px))]'
                : showProximityBar || hasBoosts
                  ? 'pb-[calc(9.5rem+env(safe-area-inset-bottom,0px))]'
                  : 'pb-[calc(5.75rem+env(safe-area-inset-bottom,0px))]'
            }`
          : 'gap-4 pb-6'
      } ${roleThemeClass}`}
    >
      {/* Bandeau persistant de reconnexion non bloquante */}
      {connectionLost && (
        <div
          role="status"
          aria-live="polite"
          className="rounded-xl bg-amber-500/20 border border-amber-500 px-3.5 py-2 text-xs font-semibold text-amber-100 flex items-center gap-2"
        >
          <WifiOff className="w-4 h-4 text-amber-300 shrink-0" />
          <span>Connexion perdue — reconnexion…</span>
        </div>
      )}

      {/* Flux audio GM maintenu même lorsque le tiroir d'assistance est refermé */}
      {game.gmUserId && rtc.remoteStreams[game.gmUserId] && (
        <RemoteGmAudio stream={rtc.remoteStreams[game.gmUserId]} />
      )}

      {/* ===================================================================
          EN-TÊTE : compact en course (Map-First), complet en lobby / fin
         =================================================================== */}
      {isRunning ? (
        <div className="space-y-2">
          <header className="panel flex flex-wrap items-center justify-between gap-2 px-2.5 py-1.5">
            <div className="flex min-w-0 items-center gap-2">
              <button
                onClick={onLeave}
                className="btn-cyber btn-ghost shrink-0 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center"
                title="Retour au tableau de bord"
                aria-label="Retour au tableau de bord"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>
              <span className={`badge shrink-0 ${roleHeaderBadge.cls}`}>
                {roleHeaderBadge.label}
              </span>
              {meInGame && iAmIn && (
                <span
                  className="inline-flex items-center gap-1 shrink-0"
                  aria-label={`${rawLives} vie(s) restante(s) sur ${maxLives}`}
                >
                  {Array.from({ length: maxLives }, (_, i) => i).map((i) => (
                    <Heart
                      key={i}
                      className={`w-4 h-4 ${i < rawLives ? 'heart text-danger fill-danger' : 'heart-lost text-muted'}`}
                    />
                  ))}
                </span>
              )}
              <span className="hidden sm:inline truncate text-xs text-muted font-medium">
                {game.name} • {aliveHuntedCount} chassé{aliveHuntedCount > 1 ? 's' : ''}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              {pushButton}
              {pocketButton}
              {themeButton}
              {game.gmUserId && showPlayerComms && (
                rtc.joined ? (
                  <button
                    type="button"
                    onClick={() => {
                      setCommsOpenExplicit(true);
                      setActiveDrawer('gm');
                    }}
                    className="badge badge-cyan min-h-[36px] cursor-pointer"
                    title="Radio Game Master active"
                  >
                    <Radio className="w-3 h-3" />
                    {rtc.micOpen ? 'GM (micro)' : 'GM (écoute)'}
                  </button>
                ) : (
                  <button
                    type="button"
                    onClick={() => {
                      setCommsOpenExplicit(true);
                      handleRtcJoinListen();
                    }}
                    className="badge badge-violet min-h-[36px] cursor-pointer"
                    title="Rejoindre la radio du Game Master en écoute seule"
                  >
                    <Radio className="w-3 h-3" />
                    Écouter GM
                  </button>
                )
              )}
              {gpsChip}
            </div>
          </header>

          {/* Bandeau HUD ultra-compact : Chrono + Prochain ping + Statut Zone / Pause globale */}
          <div className={`grid grid-cols-3 gap-1.5 ${hudShake ? 'shake' : ''}`}>
            <div className={`hud-box !py-1.5 !px-2 ${game.isFinalSprint ? 'border-danger/60' : ''}`}>
              <p className="hud-label flex items-center gap-1 truncate">
                <Timer className="w-3 h-3 shrink-0" />
                {isRally ? 'Ralliement' : 'Chrono'}
              </p>
              <p className={`hud-val text-base sm:text-lg leading-tight font-tech ${game.isFinalSprint ? 'text-danger glitch-text' : 'text-ink'}`}>
                {formatCountdown(isRally ? rallyRemainingMs : remainingGameMs)}
              </p>
            </div>

            <div className={`hud-box !py-1.5 !px-2 ${game.isFinalSprint ? 'border-danger/60' : ''}`}>
              <p className="hud-label flex items-center gap-1 truncate">
                <Radio className="w-3 h-3 shrink-0" />
                Ping
                {game.isFinalSprint && (
                  <span className="badge badge-danger !py-0 !px-1.5 !text-[11px]">1m</span>
                )}
              </p>
              <p className={`hud-val text-base sm:text-lg leading-tight font-tech ${game.isFinalSprint ? 'text-danger' : 'text-cyan'}`}>
                {formatCountdown(remainingPingMs)}
              </p>
            </div>

            <div className={`hud-box !py-1.5 !px-2 ${game.paused ? 'border-amber-500/70' : zoneActive ? 'border-danger/70' : ''}`}>
              <p className="hud-label flex items-center gap-1 truncate">
                {game.paused ? <Pause className="w-3 h-3 shrink-0 text-amber-300" /> : <Crosshair className="w-3 h-3 shrink-0" />}
                {game.paused ? 'État' : 'Zone'}
              </p>
              <p
                className={`hud-val text-sm sm:text-base leading-tight font-tech truncate ${
                  game.paused ? '!text-amber-300' : zoneActive ? '!text-danger' : ''
                }`}
              >
                {zoneStatusLabel}
              </p>
            </div>
          </div>
        </div>
      ) : (
        <header className="panel flex flex-wrap items-center justify-between gap-2 px-3.5 py-2.5">
          <div className="flex min-w-0 flex-1 items-center gap-2.5">
            <button
              onClick={onLeave}
              className="btn-cyber btn-ghost shrink-0 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center"
              title="Retour au tableau de bord"
              aria-label="Retour au tableau de bord"
            >
              <ArrowLeft className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex min-w-0 items-center gap-2">
                <h1 className="truncate text-sm font-semibold text-ink">{game.name}</h1>
                <span className="badge badge-cyan font-tech shrink-0">{game.id}</span>
              </div>
              <p className="text-xs text-muted">
                {hunters.length} chasseur(s) • {hunted.length} chassé(s)
                {game.zone ? ` • Zone ${game.zone.radiusMeters} m` : ''}
              </p>
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            {pushButton}
            {themeButton}
            {gpsChip}
          </div>
        </header>
      )}

      {renderSharedAlerts()}
      {renderZoneAndProximityAlerts()}

      {/* Rappel phase de ralliement (compact) */}
      {isRunning && isRally && (
        <div className="panel-cyan px-3.5 py-2 flex items-center justify-between gap-3">
          <p className="text-xs sm:text-sm text-ink">
            {meInGame?.rallyPoint
              ? `Ralliement : rejoins ton point 🚩${meInGame?.atRally ? ' (tu y es ✓)' : ''}${meInGame.rallyPoint.distanceMeters != null ? ` • ${meInGame.rallyPoint.distanceMeters} m` : ''}.`
              : myRole === 'hunter'
                ? `Ralliement : rejoins le point 🚩${meInGame?.atRally ? ' (tu y es ✓)' : ''}${game.rallyPoint?.distanceMeters != null ? ` • ${game.rallyPoint.distanceMeters} m` : ''}.`
                : myRole === 'hunted'
                  ? 'Les chasseurs se rassemblent : éloigne-toi !'
                  : 'Ralliement des chasseurs en cours.'}
          </p>
          <span className="font-tech text-base font-bold text-cyan shrink-0">{formatCountdown(rallyRemainingMs)}</span>
        </div>
      )}

      {/* ===================================================================
          VUE EN COURSE (Map-First : carte dès le premier écran, outils en bas)
         =================================================================== */}
      {isRunning && (
        <>
          {/* Effets de bonus / malus actifs */}
          {(sirenActive || compassActive || zoneShieldActive) && (
            <div className="space-y-1.5">
              {sirenActive && (
                <div
                  role="alert"
                  className="rounded-xl bg-danger/25 border-2 border-danger px-3.5 py-2 text-xs sm:text-sm font-bold text-ink flex items-center justify-between gap-2 animate-pulse"
                >
                  <span className="flex items-center gap-2">
                    <Volume2 className="w-4 h-4 text-danger shrink-0" />
                    <span>Sirène active !</span>
                  </span>
                  <span className="font-tech text-xs text-danger shrink-0">
                    {formatCountdown(Math.max(0, sirenUntil - effectiveNow))}
                  </span>
                </div>
              )}

              {compassActive && (
                <div
                  role="status"
                  className="rounded-xl bg-amber-500/15 border border-amber-400/70 px-3.5 py-2 text-xs sm:text-sm font-semibold text-amber-100 flex items-center justify-between gap-2"
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <Compass className="w-4 h-4 text-amber-300 shrink-0" />
                    <span className="truncate">
                      Piste Chaude : ~{compassDistance != null ? compassDistance : '?'} m ({compassDir})
                    </span>
                  </span>
                  {compassExpiresAt != null && (
                    <span className="font-tech text-xs text-amber-300 shrink-0">
                      {formatCountdown(Math.max(0, compassExpiresAt - effectiveNow))}
                    </span>
                  )}
                </div>
              )}

              {zoneShieldActive && (
                <div className="flex flex-wrap items-center gap-2">
                  <span className="badge badge-cyan border-cyan/60 py-1 px-3 text-xs">
                    <Shield className="w-3.5 h-3.5 shrink-0" />
                    <span>Bouclier Zone actif</span>
                    <span className="font-tech opacity-90">
                      • {formatCountdown(Math.max(0, zoneShieldUntil - effectiveNow))}
                    </span>
                  </span>
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <div className="relative h-[56vh] min-h-[380px]">
              <GameMap
                players={blackoutActive ? game.players.filter((p) => p.userId === user.id) : game.players}
                currentUserId={user.id}
                zone={game.zone}
                zoneNow={game.zoneNow}
                points={blackoutActive ? [] : mapPoints}
                drops={blackoutActive ? [] : game.drops || []}
                lastPingAt={game.lastPingAt}
                selfTrace={meInGame && !game.revealed ? selfTrace : null}
                selfColor={selfColor}
                traces={blackoutActive ? null : mapTraces}
                alerts={isOrganizer && !blackoutActive ? helpAlerts : null}
                unreachableLabel="Signal perdu"
                onMapClick={!blackoutActive && (pickMode || simMode) ? handleMapClick : null}
              />
              {blackoutActive && (
                <div
                  role="alert"
                  className="absolute inset-0 z-[1100] rounded-2xl bg-[#05050d]/95 backdrop-blur-md border-2 border-danger/70 flex flex-col items-center justify-center p-5 text-center space-y-3"
                >
                  <div className="w-12 h-12 rounded-2xl bg-danger/20 border border-danger/60 text-danger flex items-center justify-center animate-pulse">
                    <EyeOff className="w-6 h-6" />
                  </div>
                  <p className="font-display text-base sm:text-lg font-extrabold text-danger tracking-wide">
                    Blackout Radar — carte masquée !
                  </p>
                  <p className="text-xs text-slate-300 max-w-xs">
                    Ton radar est temporairement brouillé : la carte et les marqueurs adverses sont masqués.
                  </p>
                  {blackoutUntil != null && (
                    <span className="badge badge-danger font-tech text-xs px-3 py-1">
                      Fin dans {formatCountdown(Math.max(0, blackoutUntil - effectiveNow))}
                    </span>
                  )}
                </div>
              )}
            </div>

            {simMode && (
              <p className="text-xs text-violet text-center">
                Mode simulation actif : cliquez sur la carte pour déplacer votre position GPS.
              </p>
            )}

            <div className="flex flex-wrap items-center justify-center gap-3 text-xs text-muted">
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-cyan ring-2 ring-white/70 inline-block" />
                Votre position
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-cyan inline-block" />
                Chasseurs (direct)
              </span>
              <span className="inline-flex items-center gap-1.5">
                <span className="w-2.5 h-2.5 rounded-full bg-danger inline-block" />
                Chassés (ping {Math.round(game.currentPingIntervalSeconds / 60)} min)
              </span>
              {myRole === 'hunter' && iAmIn && (
                <span className="inline-flex items-center gap-1 text-cyan">
                  • {activeBeacons.length} balise{activeBeacons.length > 1 ? 's' : ''}
                </span>
              )}
              {Array.isArray(game.drops) && game.drops.length > 0 && !blackoutActive && (
                <span className="inline-flex items-center gap-1 text-amber-300">
                  • {game.drops.length} bonus au sol
                </span>
              )}
            </div>
          </div>

          {/* 3 boutons rapides de balise tactique (chasseurs en jeu uniquement) */}
          {myRole === 'hunter' && iAmIn && !meInGame?.paused && !game.paused && (
            <div className="panel p-2.5 space-y-1.5">
              <p className="hud-label px-1">Balise tactique rapide (visible 90 s par les chasseurs)</p>
              <QuickBeaconButtons onSend={sendBeacon} />
            </div>
          )}

          {/* Informations complémentaires chassé / spectateur / zone */}
          <div className="flex flex-wrap items-center gap-2">
            {myRole === 'hunted' && iAmIn && game.extractionAppearsAt && (
              <span className="badge border border-amber-500/40 bg-amber-500/15 text-amber-200">
                {game.extraction
                  ? `🚁 Extraction à ${game.extraction.distanceMeters ?? '?'} m`
                  : `🚁 Extraction dans ${formatCountdown(extractionInMs)}`}
              </span>
            )}
            {zoneNow?.nextChangeAt && (
              <span className="badge badge-violet font-tech">
                {zoneNow.phase === 'shrink'
                  ? `Zone rétrécit encore ${formatCountdown(zoneChangeMs)}`
                  : `Prochaine réduction dans ${formatCountdown(zoneChangeMs)}`}
              </span>
            )}
            {meInGame && iAmIn && (
              <span className="badge badge-muted font-tech">
                {myRole === 'hunted'
                  ? `Distance : ${meInGame.distanceMeters || 0} m`
                  : blackoutActive
                    ? 'Radar brouillé'
                    : nearestHunted
                      ? `Chassé + proche : ${nearestHunted.distanceFromViewerMeters} m`
                      : 'Aucun chassé pingé'}
              </span>
            )}
          </div>

          {meInGame && !iAmIn && (
            <div className="panel p-3 space-y-1 text-xs">
              <p className="font-semibold text-ink flex items-center gap-1.5">
                {spectatorActive && <Eye className="w-4 h-4 text-violet" />}
                {meInGame.extracted ? 'Tu es extrait !' : 'Tu es éliminé de la chasse.'}
              </p>
              <p className="text-muted">
                {spectatorActive
                  ? 'Mode spectateur actif : tu vois l’ensemble des joueurs en direct sur la carte.'
                  : 'Rejoins le point de retrouvailles indiqué sur la carte.'}
                {game.reunionPoint?.distanceMeters != null ? ` (${game.reunionPoint.distanceMeters} m)` : ''}
              </p>
            </div>
          )}

          {/* Pause technique / GPS (légère, distincte du SOS critique) + réglages locaux */}
          {meInGame && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 items-start">
              {iAmIn && (
                <div className="panel p-3 flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-semibold text-ink">Souci GPS ou technique ?</p>
                    <p className="text-xs text-muted">
                      {meInGame.techPause
                        ? `Signalé à ${formatClock(meInGame.techPause.at)} (tu restes en jeu).`
                        : 'Prévient le GM sans quitter la partie.'}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={sendTechPause}
                    className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs shrink-0 border-amber-500/40 text-amber-200"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    Pause technique / GPS
                  </button>
                </div>
              )}
              <FeedbackToggle />
            </div>
          )}

          {isOrganizer && (
            <div className="flex flex-wrap items-center justify-end gap-2">
              <button
                onClick={() => socket?.emit('game:manualPing', { gameId })}
                className="btn-cyber btn-admin inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs"
              >
                <Radio className="w-3.5 h-3.5" />
                Ping maintenant
              </button>
              <ConfirmButton
                onConfirm={() => socket?.emit('game:finish', { gameId })}
                confirmLabel="Confirmer la fin ?"
                className="btn-cyber btn-ghost inline-flex items-center gap-1.5 min-h-[44px] px-3 text-xs border-danger/40 text-danger"
              >
                <Flag className="w-3.5 h-3.5" />
                Terminer la partie
              </ConfirmButton>
            </div>
          )}
        </>
      )}

      {/* ===================================================================
          VUES HORS COURSE : Lobby & Fin de partie
         =================================================================== */}
      {!isRunning && (
        <>
          {game.status === 'finished' && (
            <div className="panel-cyan p-5 space-y-4">
              <div className="flex items-center gap-3">
                <div className="w-11 h-11 rounded-2xl bg-cyan/10 border border-cyan/30 text-cyan flex items-center justify-center">
                  <Trophy className="w-6 h-6" />
                </div>
                <div>
                  <h2 className="font-display text-base font-bold text-ink">{winnerLabel}</h2>
                  <p className="text-xs text-muted">{game.winReason}</p>
                </div>
              </div>

              {inReunion ? (
                <div className="space-y-3">
                  {game.reunionPoint ? (
                    <div className="card-sub px-3.5 py-3 space-y-2">
                      <p className="text-sm text-violet font-medium">
                        🤝 Rendez-vous au point de retrouvailles
                        {game.reunionPoint.distanceMeters != null ? ` : à ${game.reunionPoint.distanceMeters} m` : ''}.
                      </p>
                      {missingAtReunion.length > 0 ? (
                        <div className="space-y-1.5">
                          <p className="hud-label">Pas encore arrivés ({missingAtReunion.length})</p>
                          <div className="flex flex-wrap gap-1.5">
                            {missingAtReunion.map((p) => (
                              <span key={p.userId} className="badge badge-muted">
                                {p.firstName} {p.lastName}
                              </span>
                            ))}
                          </div>
                        </div>
                      ) : (
                        <p className="text-xs text-cyan">Tout le monde est arrivé.</p>
                      )}
                      <p className="text-xs text-muted">
                        Les parcours et les statistiques seront dévoilés quand tout le monde sera là.
                      </p>
                    </div>
                  ) : (
                    <p className="text-xs text-muted">
                      Retrouvez-vous, puis l’organisateur dévoilera les parcours et les statistiques.
                    </p>
                  )}

                  <div className="space-y-1.5">
                    {game.players.map((p) => (
                      <div key={p.userId} className="flex items-center justify-between gap-2 text-xs text-ink">
                        <span className="font-medium">
                          {p.firstName} {p.lastName}
                        </span>
                        <span className="text-muted">
                          {p.gameRole === 'hunter' ? 'Chasseur' : 'Chassé'} • {outcomeOf(p)}
                        </span>
                      </div>
                    ))}
                  </div>

                  {canReveal && (
                    <button
                      type="button"
                      onClick={() => socket?.emit('game:reveal', { gameId })}
                      className="btn-cyber btn-admin w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] px-3 text-xs"
                    >
                      <Activity className="w-3.5 h-3.5" />
                      Révéler les statistiques
                    </button>
                  )}
                  {isOrganizer && meInGame && game.reunionPoint && !meInGame.atReunion && (
                    <p className="text-xs text-muted">Rejoins toi aussi le point de retrouvailles pour pouvoir révéler.</p>
                  )}
                </div>
              ) : (
                <EndStats
                  players={coloredPlayers}
                  outcomeOf={outcomeOf}
                  tracesStatus={tracesStatus}
                  hidden={hiddenTraces}
                  onToggle={(id) =>
                    setHiddenTraces((prev) => {
                      const next = new Set(prev);
                      if (next.has(id)) next.delete(id);
                      else next.add(id);
                      return next;
                    })
                  }
                  onSolo={(id) => setHiddenTraces(new Set(game.players.filter((p) => p.userId !== id).map((p) => p.userId)))}
                  onShowAll={() => setHiddenTraces(new Set())}
                  onRetry={() => setTracesRetry((n) => n + 1)}
                  currentUserId={user.id}
                  gameName={game.name}
                  isGuest={Boolean(user?.guest)}
                  onCreateAccount={onCreateAccount}
                  traces={traces}
                  timedTraces={coloredTimedTraces}
                  replayTimeMs={replayTimeMs}
                  onReplayTimeChange={setReplayTimeMs}
                  canRematch={isOrganizer}
                  onRematch={handleRematch}
                  rematchPending={rematchPending}
                />
              )}
            </div>
          )}

          {game.gmUserId && showPlayerComms && (
            <div className="panel p-3 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-ink flex items-center gap-1.5">
                  <Radio className="w-3.5 h-3.5 text-cyan" /> Radio Game Master
                </span>
              </div>
              <GmAssistanceControls
                gmUserId={game.gmUserId}
                rtc={rtc}
                onJoinListen={handleRtcJoinListen}
                onJoinFull={handleRtcJoinFull}
                onHangup={handleRtcHangup}
              />
            </div>
          )}

          {game.gmUserId && !showPlayerComms && (
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setCommsOpenExplicit(true)}
                className="btn-cyber btn-ghost min-h-[44px] px-3.5 text-xs"
              >
                <Radio className="w-3.5 h-3.5 text-cyan" />
                Ouvrir la radio / vidéo (GM)
              </button>
            </div>
          )}

          {/* Carte interactive */}
          <div className="space-y-2">
            <div className="h-[360px] sm:h-[420px]">
              <GameMap
                players={game.players}
                currentUserId={user.id}
                zone={game.zone}
                zoneNow={null}
                points={mapPoints}
                drops={game.drops || []}
                lastPingAt={game.lastPingAt}
                selfTrace={meInGame && !game.revealed ? selfTrace : null}
                selfColor={selfColor}
                traces={mapTraces}
                timedTraces={mapTimedTraces}
                replayTimeMs={replayTimeMs}
                alerts={isOrganizer ? helpAlerts : null}
                unreachableLabel="Signal perdu"
                onMapClick={pickMode || simMode ? handleMapClick : null}
              />
            </div>
            {simMode && (
              <p className="text-xs text-violet text-center">
                Mode simulation actif : cliquez sur la carte pour déplacer votre position GPS.
              </p>
            )}
          </div>

          {game.status !== 'lobby' && meInGame && (
            <div className="max-w-sm">
              <FeedbackToggle />
            </div>
          )}

          {game.status === 'lobby' && (
            <SettingsPanel
              game={game}
              editable={isOrganizer}
              onUpdate={updateSettings}
              onSetZone={handleSetZone}
              pickMode={pickMode}
              setPickMode={(m) => {
                setSimMode(false);
                setPickMode(m);
              }}
            />
          )}

          {/* Lobby / Gestion des joueurs & Invitation (masquée hors lobby) */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
            <section className={`${game.status === 'lobby' ? 'md:col-span-2' : 'md:col-span-3'} panel p-4 space-y-3`}>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-ink flex items-center gap-2">
                  <Users className="w-4 h-4 text-cyan" />
                  Joueurs ({game.players.length})
                </h2>
                {isOrganizer && game.status === 'lobby' && (
                  <button
                    onClick={() => socket?.emit('game:start', { gameId })}
                    disabled={connectedCount < minPlayers || connectedCount <= (game.huntedCount || 1)}
                    title={
                      connectedCount < minPlayers
                        ? `Il faut au moins ${minPlayers} joueurs connectés (actuellement ${connectedCount})`
                        : `${game.huntedCount || 1} chassé(s) réglé(s) pour ${connectedCount} joueur(s) : réduis le nombre de chassés à ${Math.max(1, connectedCount - 1)} au plus`
                    }
                    className="btn-cyber btn-primary inline-flex items-center gap-1.5 min-h-[44px] px-3.5 text-xs disabled:opacity-40"
                  >
                    <Play className="w-3.5 h-3.5" />
                    Lancer la chasse
                  </button>
                )}
              </div>

              {game.status === 'lobby' && (
                <div className="text-xs text-muted card-sub px-3 py-2 flex flex-wrap items-center justify-between gap-2">
                  <span>
                    {game.huntedCount || 1} chassé(s) tiré(s) au sort au lancement parmi les {connectedCount} joueur(s) connecté(s) ; tous les autres seront chasseurs.
                  </span>
                  {Boolean(game.settings?.expressMode) && (
                    <span className="badge badge-cyan inline-flex items-center gap-1">
                      <Zap className="w-3 h-3 shrink-0" />
                      Express • Duel dès 2 joueurs
                    </span>
                  )}
                </div>
              )}

              {meInGame && game.status === 'lobby' && (
                <div className="card-sub p-3 flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs text-muted">
                    Tu ne pourras plus quitter une fois la partie lancée.
                  </span>
                  {confirmLeave ? (
                    <div className="flex items-center gap-2">
                      <button
                        onClick={() => setConfirmLeave(false)}
                        className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs"
                      >
                        Annuler
                      </button>
                      <button
                        onClick={() => {
                          setConfirmLeave(false);
                          socket?.emit('game:leave', { gameId });
                        }}
                        className="btn-cyber btn-danger min-h-[44px] px-3 text-xs"
                      >
                        Confirmer
                      </button>
                    </div>
                  ) : (
                    <button
                      onClick={() => setConfirmLeave(true)}
                      className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      Quitter la partie
                    </button>
                  )}
                </div>
              )}

              {!meInGame && isOrganizer && game.status === 'lobby' && (
                <div className="card-sub p-3 flex items-center justify-between gap-2">
                  <span className="text-xs text-ink">
                    Vous supervisez en tant qu’organisateur. Voulez-vous aussi jouer ?
                  </span>
                  <button
                    onClick={() => updateSettings({ organizerPlays: true })}
                    className="btn-cyber btn-primary min-h-[44px] px-3 text-xs"
                  >
                    Je joue
                  </button>
                </div>
              )}

              {isOrganizer && game.status !== 'running' && (
                <div className="card-sub p-3 space-y-2.5">
                  {!confirmDeleteGame ? (
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs text-muted">
                        Supprimer définitivement cette partie et son historique.
                      </span>
                      <button
                        type="button"
                        onClick={() => setConfirmDeleteGame(true)}
                        className="btn-cyber btn-ghost text-danger hover:bg-danger/10 min-h-[44px] px-3 text-xs inline-flex items-center gap-1.5"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        Supprimer la partie
                      </button>
                    </div>
                  ) : (
                    <div className="space-y-2.5 animate-slide-down">
                      <p className="text-xs text-danger">
                        Cette partie et son tracé GPS seront définitivement supprimés. Cette action est irréversible.
                      </p>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteGame(false)}
                          disabled={deletingGame}
                          className="btn-cyber btn-ghost min-h-[44px] px-3 text-xs"
                        >
                          Annuler
                        </button>
                        <button
                          type="button"
                          onClick={handleDeleteGame}
                          disabled={deletingGame}
                          className="btn-cyber btn-danger min-h-[44px] px-3 text-xs"
                        >
                          {deletingGame ? 'Suppression...' : 'Supprimer définitivement'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              )}

              <div className="space-y-2">{game.players.map(renderPlayerRow)}</div>
            </section>

            {/* Bloc Inviter masqué quand game.status !== 'lobby' */}
            {game.status === 'lobby' && (
              <section className="panel p-4 flex flex-col items-center justify-center text-center space-y-3">
                <p className="text-xs font-medium text-ink">Inviter des participants</p>
                <button
                  type="button"
                  onClick={() => setShowInvite(true)}
                  className="bg-white p-3 rounded-xl cursor-pointer"
                  title="Afficher en grand"
                >
                  <QRCodeSVG value={joinUrl} size={136} />
                </button>
                <p className="font-tech text-lg font-bold tracking-widest text-cyan">{game.id}</p>
                <button
                  type="button"
                  onClick={handleCopyLink}
                  className="btn-cyber btn-ghost w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] text-xs px-3"
                >
                  {copied ? (
                    <>
                      <Check className="w-3.5 h-3.5 text-cyan" />
                      Lien copié !
                    </>
                  ) : (
                    <>
                      <Copy className="w-3.5 h-3.5" />
                      Copier le lien d’invitation
                    </>
                  )}
                </button>
                {isOrganizer && (
                  <button
                    type="button"
                    onClick={() => setShowInvite(true)}
                    className="btn-cyber btn-admin w-full inline-flex items-center justify-center gap-1.5 min-h-[44px] text-xs px-3"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    Afficher le QR code en grand
                  </button>
                )}
              </section>
            )}
          </div>
        </>
      )}

      {/* ===================================================================
          BARRE D'ACTIONS FIXE EN BAS (zone du pouce) EN COURS DE PARTIE
         =================================================================== */}
      {isRunning && (
        <nav
          aria-label="Actions rapides en partie"
          className="fixed bottom-0 inset-x-0 z-[1500] pht-bottom-bar backdrop-blur-md border-t border-violet/35"
          style={{ paddingBottom: 'max(0.5rem, env(safe-area-inset-bottom, 0px))' }}
        >
          {showProximityBar && (
            <div className="max-w-4xl mx-auto px-2.5 pt-2 pb-1.5 border-b border-danger/30 space-y-1.5">
              {proximityDeclinedMsg && (
                <p
                  role="alert"
                  className="text-xs font-semibold text-amber-100 bg-amber-500/20 border border-amber-400/50 rounded-xl px-3 py-1.5 flex items-center justify-between gap-2"
                >
                  <span>{proximityDeclinedMsg}</span>
                  <button
                    type="button"
                    onClick={() => setProximityDeclinedMsg('')}
                    className="text-muted hover:text-ink p-0.5 cursor-pointer"
                    aria-label="Fermer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </p>
              )}
              {proximityTargets.map((target) => {
                const targetUserId = target.userId || target.targetUserId;
                const targetName = target.pseudo || target.name || target.firstName || 'Chassé';
                const rawDist = target.distanceMeters ?? target.distance;
                const distLabel = Number.isFinite(Number(rawDist))
                  ? `${Math.max(0, Math.round(Number(rawDist)))} m`
                  : '< 10 m';
                const isPending = Boolean(target.pending) || proximitySendingId === targetUserId;
                return (
                  <button
                    key={targetUserId}
                    type="button"
                    disabled={isPending}
                    onClick={() => handleProximityCaptureRequest(targetUserId)}
                    className={`btn-cyber w-full min-h-[52px] px-4 text-sm font-bold ${
                      isPending
                        ? 'btn-ghost border-amber-400/60 text-amber-200'
                        : 'btn-danger shadow-[0_0_24px_rgba(255,42,95,0.45)] border border-rose-300/40'
                    }`}
                  >
                    <Crosshair className="w-5 h-5 shrink-0" />
                    <span className="truncate">
                      {isPending
                        ? `Confirmation demandée à ${targetName}…`
                        : `Capturer ${targetName} (${distLabel})`}
                    </span>
                  </button>
                );
              })}
            </div>
          )}

          {hasBoosts && !game.paused && (
            <div className="max-w-4xl mx-auto px-2.5 pt-2 flex items-center gap-1.5 overflow-x-auto border-b border-amber-400/15 pb-1.5">
              <button
                type="button"
                onClick={() => setActiveDrawer(activeDrawer === 'boosts' ? null : 'boosts')}
                className={`btn-cyber min-h-[38px] px-3 py-1 text-xs shrink-0 ${
                  activeDrawer === 'boosts'
                    ? 'btn-primary'
                    : 'bg-amber-500/20 border border-amber-400/60 text-amber-200 hover:border-amber-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Bonus ({myInventory.length})</span>
              </button>
              <div className="flex items-center gap-1.5 min-w-0 overflow-x-auto">
                {myInventory.map((b) => (
                  <button
                    key={b.id}
                    type="button"
                    onClick={() => setConfirmBoost(b)}
                    className="badge border border-amber-400/40 bg-amber-500/10 text-amber-100 hover:bg-amber-500/25 min-h-[34px] px-2.5 shrink-0 cursor-pointer transition"
                    title={b.desc || b.label}
                  >
                    <span aria-hidden="true">{b.emoji || BOOST_EMOJI[b.kind] || '⚡'}</span>
                    <span className="truncate max-w-[130px] normal-case">{b.label}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="max-w-4xl mx-auto px-2.5 pt-2 flex items-center gap-1.5">
            <div className="flex-1 flex items-center gap-1.5 min-w-0">
              {myRole === 'hunted' && iAmIn && game.myCaptureCode && (
                <button
                  type="button"
                  onClick={() => setShowMyQr(true)}
                  className="btn-cyber btn-primary flex-1 min-h-[46px] px-2 text-xs truncate"
                >
                  <QrCode className="w-4 h-4 shrink-0" />
                  <span className="truncate">Mon QR</span>
                </button>
              )}

              {myRole === 'hunter' && iAmIn && (
                <button
                  type="button"
                  disabled={isRally || game.paused}
                  onClick={() => setActiveDrawer('capture')}
                  title={
                    game.paused
                      ? 'Indisponible pendant la pause'
                      : isRally
                        ? 'Disponible dès la fin du ralliement'
                        : 'Scanner le QR d’un chassé'
                  }
                  className="btn-cyber btn-primary flex-1 min-h-[46px] px-2 text-xs truncate"
                >
                  <ScanLine className="w-4 h-4 shrink-0" />
                  <span className="truncate">Scanner QR</span>
                </button>
              )}

              {!meInGame && isOrganizer && (
                <button
                  type="button"
                  onClick={() => socket?.emit('game:manualPing', { gameId })}
                  className="btn-cyber btn-admin flex-1 min-h-[46px] px-2 text-xs truncate"
                >
                  <Radio className="w-4 h-4 shrink-0" />
                  <span className="truncate">Ping</span>
                </button>
              )}

              {showPlayerComms && (
                <button
                  type="button"
                  onClick={() => {
                    setCommsOpenExplicit(true);
                    setActiveDrawer(activeDrawer === 'gm' ? null : 'gm');
                  }}
                  className={`btn-cyber relative flex-1 min-h-[46px] px-2 text-xs truncate ${
                    activeDrawer === 'gm' || rtc.joined ? 'btn-admin' : 'btn-ghost'
                  }`}
                >
                  <PhoneCall className="w-4 h-4 shrink-0" />
                  <span className="truncate">Contacter GM</span>
                  {rtc.videoRequestPending && (
                    <span className="w-2 h-2 rounded-full bg-danger animate-pulse shrink-0" aria-label="Demande vidéo" />
                  )}
                </button>
              )}

              <button
                type="button"
                onClick={() => setActiveDrawer(activeDrawer === 'players' ? null : 'players')}
                className={`btn-cyber flex-1 min-h-[46px] px-2 text-xs truncate ${
                  activeDrawer === 'players' ? 'btn-primary' : 'btn-ghost'
                }`}
              >
                <Users className="w-4 h-4 shrink-0" />
                <span className="truncate">Joueurs / Balises</span>
              </button>
            </div>

            {/* SOS isolé à droite pour éviter tout déclenchement accidentel */}
            {canAskHelp && (
              <div className="ml-1 pl-2 border-l border-violet/25 shrink-0">
                {!helpSent ? (
                  <button
                    type="button"
                    onClick={() => setHelpDialog(true)}
                    className="btn-cyber btn-danger min-h-[46px] px-3 text-xs shadow-lg"
                    aria-label="Demander de l’aide (SOS)"
                  >
                    <LifeBuoy className="w-4 h-4 shrink-0" />
                    SOS
                  </button>
                ) : (
                  <span className="inline-flex items-center gap-1 min-h-[46px] px-2.5 rounded-xl border border-danger/60 bg-danger/20 text-danger text-xs font-bold">
                    <LifeBuoy className="w-4 h-4 shrink-0" />
                    SOS actif
                  </span>
                )}
              </div>
            )}
          </div>
        </nav>
      )}

      {/* SOS flottant conservé en fin de partie (regroupement) */}
      {!isRunning && canAskHelp && !helpSent && (
        <button
          type="button"
          onClick={() => setHelpDialog(true)}
          className="btn-cyber btn-danger fixed bottom-4 right-4 z-[1500] inline-flex items-center gap-2 min-h-[48px] px-4 text-xs shadow-lg"
          aria-label="Demander de l’aide"
        >
          <LifeBuoy className="w-4 h-4" />
          SOS
        </button>
      )}

      {/* ===================================================================
          TIROIRS & MODALES
         =================================================================== */}
      {activeDrawer === 'boosts' && (
        <DrawerSheet title={`Bonus (${myInventory.length})`} onClose={() => setActiveDrawer(null)}>
          {myInventory.length === 0 ? (
            <p className="text-xs text-muted">Aucun bonus disponible dans ton inventaire.</p>
          ) : (
            <div className="space-y-2">
              <p className="text-xs text-muted">
                Appuie sur un bonus pour afficher le détail et confirmer son activation.
              </p>
              {myInventory.map((b) => (
                <button
                  key={b.id}
                  type="button"
                  disabled={game.paused}
                  onClick={() => setConfirmBoost(b)}
                  className="card-sub w-full text-left px-3.5 py-3 flex items-center justify-between gap-3 border border-amber-400/35 hover:border-amber-300 transition cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
                >
                  <div className="min-w-0 space-y-0.5">
                    <p className="text-sm font-semibold text-ink flex items-center gap-1.5">
                      <span aria-hidden="true">{b.emoji || BOOST_EMOJI[b.kind] || '⚡'}</span>
                      <span className="truncate">{b.label}</span>
                    </p>
                    {b.desc && <p className="text-xs text-muted leading-snug">{b.desc}</p>}
                  </div>
                  <span className="badge border border-amber-400/60 bg-amber-500/20 text-amber-200 shrink-0">
                    Utiliser
                  </span>
                </button>
              ))}
            </div>
          )}
        </DrawerSheet>
      )}

      {confirmBoost &&
        isRunning &&
        !game.paused &&
        iAmIn &&
        createPortal(
          <div
            className="fixed inset-0 z-[2600] bg-deep/90 backdrop-blur-md flex items-center justify-center px-4"
            onClick={() => setConfirmBoost(null)}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-labelledby="pht-boost-confirm-title"
              className="panel panel-cyan max-w-sm w-full p-5 space-y-4 animate-fade-in"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="space-y-2">
                <h3
                  id="pht-boost-confirm-title"
                  className="font-display text-base font-bold text-ink flex items-center gap-2"
                >
                  <Sparkles className="w-5 h-5 text-amber-300 shrink-0" />
                  <span>Activer « {confirmBoost.label} » ?</span>
                </h3>
                {confirmBoost.desc && (
                  <p className="text-xs text-cyan/95 leading-relaxed card-sub px-3 py-2">
                    {confirmBoost.desc}
                  </p>
                )}
                <p className="text-xs text-muted">Voulez-vous vraiment l’activer ?</p>
              </div>
              <div className="flex gap-2 justify-end">
                <button
                  type="button"
                  onClick={() => setConfirmBoost(null)}
                  className="btn-cyber btn-ghost flex-1 min-h-[46px] text-xs"
                >
                  Non
                </button>
                <button
                  type="button"
                  onClick={() => handleUseBoost(confirmBoost)}
                  className="btn-cyber btn-primary flex-1 min-h-[46px] text-xs"
                >
                  Oui, activer
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {activeDrawer === 'gm' && (
        <DrawerSheet title="Contacter le Game Master" onClose={() => setActiveDrawer(null)}>
          <GmAssistanceControls
            gmUserId={game.gmUserId}
            rtc={rtc}
            onJoinListen={handleRtcJoinListen}
            onJoinFull={handleRtcJoinFull}
            onHangup={handleRtcHangup}
            compact
          />

          {meInGame && iAmIn && (
            <div className="pt-3 border-t border-violet/25 space-y-2">
              <p className="hud-label">Signalement léger (sans quitter la partie)</p>
              <button
                type="button"
                onClick={sendTechPause}
                className="btn-cyber btn-ghost w-full min-h-[46px] text-xs border-amber-500/40 text-amber-200"
              >
                <Wrench className="w-4 h-4" />
                Pause technique / GPS
              </button>
              <p className="text-xs text-muted">
                Informe le GM d’un souci de GPS ou de batterie légère sans déclencher le retrait SOS.
              </p>
            </div>
          )}
        </DrawerSheet>
      )}

      {activeDrawer === 'capture' && !game.paused && (
        <DrawerSheet title="Capturer un chassé" onClose={() => setActiveDrawer(null)}>
          <p className="text-xs text-muted">
            Scanne directement le QR code sur le téléphone du chassé, ou saisis son code à 6 caractères.
          </p>
          <CaptureControls
            captureInput={captureInput}
            setCaptureInput={setCaptureInput}
            onSubmit={submitCapture}
            onOpenScanner={() => {
              setActiveDrawer(null);
              setShowScanner(true);
            }}
          />
        </DrawerSheet>
      )}

      {activeDrawer === 'players' && (
        <DrawerSheet title="Joueurs & Balises" onClose={() => setActiveDrawer(null)}>
          {myRole === 'hunter' && iAmIn && (
            <div className="space-y-2.5">
              <p className="hud-label text-cyan">Balises tactiques actives ({activeBeacons.length})</p>
              {!meInGame?.paused && !game.paused && <QuickBeaconButtons onSend={sendBeacon} />}
              {activeBeacons.length === 0 ? (
                <p className="text-xs text-muted card-sub px-3 py-2.5">
                  Aucune balise active (durée d’affichage : 90 s).
                </p>
              ) : (
                <div className="space-y-1.5">
                  {activeBeacons.map((b) => {
                    const meta = BEACON_META[b.kind] || { label: b.kind || 'Balise', emoji: '📍' };
                    const dist = viewerPos ? distanceBetween(viewerPos, b) : null;
                    const remSec = Math.max(0, Math.round((b.expiresAt - now) / 1000));
                    return (
                      <div key={b.id} className="card-sub px-3 py-2 flex items-center justify-between gap-2 text-xs">
                        <div className="min-w-0">
                          <p className="font-medium text-ink truncate">
                            {meta.emoji} {meta.label} — {b.senderName || b.name || 'Chasseur'}
                          </p>
                          <p className="text-[11px] text-muted font-tech">
                            Il y a {formatAgo(Math.max(0, now - (b.createdAt || b.expiresAt - 90_000)))} • expire dans {remSec} s
                          </p>
                        </div>
                        {dist != null && (
                          <span className="badge badge-cyan font-tech shrink-0">{formatDistance(dist)}</span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}

          <div className="space-y-2">
            <p className="hud-label text-violet">Cibles chassées ({hunted.length})</p>
            <div className="grid grid-cols-1 gap-2">
              {hunted.map((p) => (
                <div key={p.userId} className="card-sub px-3 py-2.5 flex items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-medium text-ink">
                      {p.firstName} {p.lastName}
                    </p>
                    <p className="text-[11px] text-muted font-tech">
                      {p.captured
                        ? 'Capturé'
                        : p.distanceFromViewerMeters != null
                          ? `À ${p.distanceFromViewerMeters} m (dernier ping)`
                          : 'En attente de ping'}
                    </p>
                  </div>
                  {isOrganizer && (
                    <span className="font-tech badge badge-muted text-amber-300">
                      {p.nearMissCount ?? 0} frôlement(s)
                    </span>
                  )}
                </div>
              ))}
            </div>
          </div>

          <div className="space-y-2">
            <p className="hud-label">Tous les joueurs ({game.players.length})</p>
            {game.players.map(renderPlayerRow)}
          </div>

          {!showPlayerComms && game.gmUserId && (
            <div className="pt-2 border-t border-violet/25">
              <button
                type="button"
                onClick={() => {
                  setCommsOpenExplicit(true);
                  setActiveDrawer('gm');
                }}
                className="btn-cyber btn-ghost w-full min-h-[44px] text-xs"
              >
                <Radio className="w-4 h-4 text-cyan" />
                Ouvrir radio / assistance GM
              </button>
            </div>
          )}
        </DrawerSheet>
      )}

      {/* Modale plein écran fond blanc haute luminosité : Mon QR de capture (chassé) */}
      {showMyQr &&
        isRunning &&
        myRole === 'hunted' &&
        iAmIn &&
        game.myCaptureCode &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mon QR de capture"
            className="fixed inset-0 z-[2400] bg-white text-slate-950 flex flex-col items-center justify-between px-6 text-center"
            style={{
              backgroundColor: '#ffffff',
              color: '#05050d',
              paddingTop: 'max(1rem, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 0px))',
            }}
          >
            <div className="w-full max-w-md flex items-center justify-between gap-3">
              <div className="text-left">
                <p className="font-display text-sm font-extrabold uppercase tracking-wider text-slate-950">
                  Mon QR de capture
                </p>
                <p className="text-xs text-slate-700">
                  {meInGame?.pseudo || meInGame?.firstName} • Partie {game.id}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowMyQr(false)}
                className="min-h-[44px] min-w-[44px] rounded-full bg-slate-200 text-slate-950 flex items-center justify-center cursor-pointer"
                aria-label="Fermer mon QR de capture"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="flex flex-col items-center gap-4 my-auto py-4">
              <div className="p-4 rounded-2xl border-2 border-slate-900 bg-white">
                <QRCodeSVG
                  value={`${typeof window !== 'undefined' ? window.location.origin : ''}/?capture=${game.myCaptureCode}&game=${game.id}`}
                  size={Math.min(300, typeof window !== 'undefined' ? window.innerWidth - 88 : 280)}
                  bgColor="#ffffff"
                  fgColor="#000000"
                  level="M"
                />
              </div>
              <p className="font-tech text-4xl sm:text-5xl font-black tracking-[0.28em] text-slate-950 select-all">
                {game.myCaptureCode}
              </p>
            </div>

            <div className="w-full max-w-md space-y-3">
              <p className="text-xs font-medium text-slate-700">
                Montre ce QR code en plein écran au chasseur qui t’attrape.
              </p>
              <button
                type="button"
                onClick={() => setShowMyQr(false)}
                className="w-full min-h-[48px] rounded-xl bg-slate-950 text-white font-bold text-sm cursor-pointer"
              >
                Fermer
              </button>
            </div>
          </div>,
          document.body
        )}

      {/* Scanner caméra plein écran (chasseur) */}
      {showScanner && isRunning && !game.paused && myRole === 'hunter' && iAmIn && !isRally && (
        <QrScanner
          onClose={() => setShowScanner(false)}
          onResult={handleScanResult}
          onManualCode={(code) => {
            setShowScanner(false);
            submitCapture(null, code);
          }}
        />
      )}

      {damageFlash && <div className="damage-flash" />}

      {helpDialog && (
        <div
          className="fixed inset-0 z-[2500] bg-deep/90 backdrop-blur-md flex items-center justify-center px-4"
          onClick={() => setHelpDialog(false)}
        >
          <div className="panel p-5 space-y-3 w-full max-w-sm" onClick={(e) => e.stopPropagation()}>
            <h2 className="font-display text-base font-bold text-ink flex items-center gap-2">
              <LifeBuoy className="w-5 h-5 text-danger" />
              Demander de l’aide
            </h2>
            <p className="text-xs text-muted">
              L’organisateur recevra ta position exacte et viendra te chercher. Tu seras retiré du jeu le temps de
              l’intervention : plus de ping, plus de capture, plus de sortie de zone. Seul l’organisateur pourra lever l’alerte.
            </p>
            <button type="button" onClick={() => sendHelp('battery')} className="btn-cyber btn-danger w-full min-h-[48px] text-sm">
              Ma batterie lâche
            </button>
            <button type="button" onClick={() => sendHelp('other')} className="btn-cyber btn-danger w-full min-h-[48px] text-sm">
              Venez me chercher
            </button>
            <button type="button" onClick={() => setHelpDialog(false)} className="btn-cyber btn-ghost w-full min-h-[44px] text-xs">
              Annuler
            </button>
          </div>
        </div>
      )}

      {/* Écran plein écran dédié de pause globale (z-2500, sous AlertProvider z-3000) */}
      {isRunning && game.paused && !pauseDismissed && (
        <div
          role="dialog"
          aria-modal="true"
          aria-labelledby="pht-pause-title"
          className="fullscreen-event fs-danger"
          style={{ zIndex: 2500 }}
        >
          <Pause className="w-20 h-20 text-amber-300 pht-elim-icon" />
          <p
            id="pht-pause-title"
            className="mt-6 text-3xl sm:text-4xl font-display font-black tracking-wider text-amber-300 pht-elim-title text-center"
          >
            PARTIE EN PAUSE
          </p>
          <p className="mt-4 text-sm sm:text-base text-ink max-w-md text-center leading-relaxed">
            Arrête-toi à l’endroit où tu es et reste à ta position jusqu’à la reprise par le Game Master.
          </p>
          <button
            type="button"
            onClick={() => setPauseDismissed(true)}
            className="btn-cyber btn-ghost mt-8 min-h-[44px] px-5 text-xs text-muted hover:text-ink"
          >
            Voir la carte (lecture seule)
          </button>
        </div>
      )}

      {tierFlash && (
        <div className="fullscreen-event fs-danger" onClick={() => setTierFlash(null)}>
          <AlertTriangle className="w-24 h-24 text-danger pht-elim-icon" />
          <p className="mt-6 text-4xl font-display font-black tracking-widest text-danger pht-elim-title">
            <span className="glitch-text inline-block">
              {tierFlash.tier === 2 ? 'JOKER BRÛLÉ' : 'DERNIER SURSIS'}
            </span>
          </p>
          <p className="mt-3 text-ink max-w-xs">
            {tierFlash.tier === 2
              ? `Tu as perdu une vie${Number.isFinite(tierFlash.lives) ? ` : il t’en reste ${tierFlash.lives}` : ''}. Reviens dans la zone.`
              : 'Encore un joker de brûlé. Tu n’es pas éliminé : tu as un dernier sursis pour rentrer dans la zone.'}
          </p>
          <button
            type="button"
            onClick={() => setTierFlash(null)}
            className="btn-cyber btn-ghost mt-8 min-h-[44px] px-5 text-sm"
          >
            Compris
          </button>
        </div>
      )}

      {overlay && (
        <div className={`fullscreen-event ${overlay.type === 'eliminated' ? 'fs-danger' : 'fs-cyan'}`}>
          {overlay.type === 'eliminated' ? (
            <>
              <Skull className="w-24 h-24 text-danger pht-elim-icon" />
              <p className="mt-6 text-5xl font-display font-black tracking-widest text-danger pht-elim-title">
                <span className="glitch-text inline-block">ÉLIMINÉ</span>
              </p>
              <p className="mt-3 text-ink">
                {ELIMINATION_TEXT[overlay.reason] || 'Tu es éliminé'}
                {overlay.by ? ` par ${overlay.by}` : ''}.
              </p>
              <p className="mt-6 text-sm text-violet max-w-xs">
                🤝 Rejoins le point de retrouvailles affiché sur la carte
                {game.reunionPoint?.distanceMeters != null ? ` (à ${game.reunionPoint.distanceMeters} m)` : ''}.
              </p>
            </>
          ) : (
            <>
              <Trophy className="w-24 h-24 text-cyan pht-elim-icon" />
              <p className="mt-6 text-5xl font-display font-black tracking-widest text-cyan pht-elim-title">
                <span className="glitch-text inline-block">EXTRAIT !</span>
              </p>
              <p className="mt-3 text-ink">Tu as rejoint le point d’extraction : tu as gagné !</p>
            </>
          )}
          <button
            type="button"
            onClick={() => setOverlay(null)}
            className="btn-cyber btn-ghost mt-8 min-h-[44px] px-5 text-sm"
          >
            Voir la carte
          </button>
        </div>
      )}

      {showInvite && (
        <div
          className="fixed inset-0 z-[2500] bg-deep/95 backdrop-blur-md flex flex-col items-center justify-center px-4 py-8 text-center"
          onClick={() => setShowInvite(false)}
        >
          <button
            type="button"
            onClick={() => setShowInvite(false)}
            className="btn-cyber btn-ghost absolute top-4 right-4 p-2 min-h-[44px] min-w-[44px] flex items-center justify-center"
            aria-label="Fermer"
          >
            <X className="w-5 h-5" />
          </button>
          <p className="font-display text-lg font-semibold text-ink mb-1">{game.name}</p>
          <p className="text-sm text-muted mb-5">Scanne le QR code pour rejoindre la partie</p>
          <div className="bg-white p-4 rounded-2xl" onClick={(e) => e.stopPropagation()}>
            <QRCodeSVG value={joinUrl} size={Math.min(360, typeof window !== 'undefined' ? window.innerWidth - 80 : 360)} />
          </div>
          <p className="text-sm text-muted mt-6">ou entre le code sur {typeof window !== 'undefined' ? window.location.host : ''}</p>
          <p className="font-tech text-5xl font-bold tracking-[0.3em] text-cyan mt-2">{game.id}</p>
        </div>
      )}

      {delegateTarget && (
        <div
          className="fixed inset-0 z-[2500] bg-deep/90 backdrop-blur-md flex items-center justify-center px-4"
          onClick={() => setDelegateTarget(null)}
        >
          <div
            className="panel max-w-sm w-full p-5 space-y-4"
            onClick={(e) => e.stopPropagation()}
          >
            <h3 className="font-display text-base font-bold text-ink">
              Déléguer le rôle de Game Master
            </h3>
            <p className="text-xs text-muted leading-relaxed">
              Tu es sur le point de transférer la gestion complète de cette partie à{' '}
              <strong className="text-ink">
                {delegateTarget.pseudo || `${delegateTarget.firstName} ${delegateTarget.lastName}`.trim()}
              </strong>
              . Ce transfert est <strong className="text-danger">définitif et irréversible</strong>{'\u00a0'}: tu perdras immédiatement tes droits de gestion sans retour possible, et cette personne quittera la liste des joueurs pour piloter la partie.
            </p>
            <div className="flex gap-2 justify-end">
              <button
                type="button"
                onClick={() => setDelegateTarget(null)}
                className="btn-cyber btn-ghost px-4 min-h-[44px] text-xs"
              >
                Annuler
              </button>
              <button
                type="button"
                onClick={() => {
                  socket?.emit('game:delegateGm', { gameId, targetUserId: delegateTarget.userId });
                  setDelegateTarget(null);
                }}
                className="btn-cyber btn-danger px-4 min-h-[44px] text-xs"
              >
                Confirmer le transfert
              </button>
            </div>
          </div>
        </div>
      )}

      {game && game.status !== 'finished' && !isOrganizer && !briefed && (
        <JoinBriefingModal
          gameId={game.id}
          gameMode={game.settings?.gameMode}
          onAccept={() => {
            try {
              localStorage.setItem(BRIEFING_STORAGE_KEY, '1');
            } catch {
              // Stockage indisponible : la session courante reste débloquée
            }
            setBriefed(true);
          }}
          onBack={onLeave}
        />
      )}

      {isRunning &&
        pocketMode &&
        createPortal(
          <div
            role="dialog"
            aria-modal="true"
            aria-label="Mode Poche actif"
            className="fixed inset-0 z-[2800] bg-black text-slate-300 flex flex-col items-center justify-between px-6 text-center select-none touch-none"
            style={{
              backgroundColor: '#000000',
              paddingTop: 'max(2rem, env(safe-area-inset-top, 0px))',
              paddingBottom: 'max(2.5rem, env(safe-area-inset-bottom, 0px))',
            }}
            onContextMenu={(e) => e.preventDefault()}
          >
            <div className="flex flex-col items-center gap-2 mt-4">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full border border-slate-800 bg-slate-950 text-[11px] font-tech tracking-wider text-slate-400">
                <Lock className="w-3.5 h-3.5 text-slate-500" />
                MODE POCHE ACTIF
              </span>
              <p className="text-xs text-slate-500 max-w-xs leading-relaxed">
                Écran verrouillé contre les touches accidentelles. GPS et alertes critiques restent actifs.
              </p>
            </div>

            <div className="flex flex-col items-center gap-3 my-auto">
              <p className="font-tech text-3xl font-bold text-slate-400 tabular-nums">
                {formatCountdown(isRally ? rallyRemainingMs : remainingGameMs)}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-tech">
                <span
                  className={`px-2.5 py-1 rounded-full border ${
                    gpsStatus === 'active'
                      ? 'border-slate-800 text-slate-400'
                      : 'border-rose-900/70 text-rose-400'
                  }`}
                >
                  {simMode ? 'Simu GPS' : gpsStatus === 'active' ? 'GPS OK' : 'GPS inactif'}
                </span>
                {game.paused && (
                  <span className="px-2.5 py-1 rounded-full border border-amber-700/60 text-amber-300">
                    Partie en pause
                  </span>
                )}
                {zoneActive && (
                  <span className="px-2.5 py-1 rounded-full border border-rose-700/70 text-rose-400 animate-pulse">
                    HORS ZONE • {formatCountdown(zoneRemainingMs)}
                  </span>
                )}
                {shownBand && PROXIMITY_STYLE[shownBand] && (
                  <span className="px-2.5 py-1 rounded-full border border-rose-700/70 text-rose-300">
                    {PROXIMITY_STYLE[shownBand].text}
                  </span>
                )}
              </div>
            </div>

            <div className="w-full max-w-xs space-y-2">
              <button
                type="button"
                onPointerDown={startPocketUnlock}
                onPointerUp={cancelPocketUnlock}
                onPointerLeave={cancelPocketUnlock}
                onPointerCancel={cancelPocketUnlock}
                onBlur={cancelPocketUnlock}
                onKeyDown={(e) => {
                  if ((e.key === 'Enter' || e.key === ' ') && !e.repeat) startPocketUnlock(e);
                }}
                onKeyUp={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') cancelPocketUnlock();
                }}
                onContextMenu={(e) => e.preventDefault()}
                style={{ WebkitTouchCallout: 'none' }}
                className="relative w-full min-h-[56px] rounded-2xl border border-slate-700 bg-slate-950 text-slate-200 font-semibold text-sm overflow-hidden flex items-center justify-center gap-2 cursor-pointer select-none touch-none active:border-cyan/60"
              >
                <span
                  aria-hidden="true"
                  className="absolute inset-y-0 left-0 bg-cyan/25 transition-[width] duration-75 ease-linear"
                  style={{ width: `${unlockProgress}%` }}
                />
                <span className="relative z-10 inline-flex items-center gap-2 px-4">
                  <Unlock className="w-4 h-4 text-cyan shrink-0" />
                  <span>
                    {unlockProgress > 0
                      ? `Déverrouillage… ${unlockProgress}%`
                      : 'Maintenir 1 s pour déverrouiller'}
                  </span>
                </span>
              </button>
            </div>
          </div>,
          document.body
        )}

      {pendingCaptureReq &&
        createPortal(
          (() => {
            const hunterName =
              pendingCaptureReq.hunterPseudo ||
              pendingCaptureReq.hunterName ||
              pendingCaptureReq.pseudo ||
              pendingCaptureReq.name ||
              pendingCaptureReq.firstName ||
              'Un chasseur';
            const rawDist = pendingCaptureReq.distanceMeters ?? pendingCaptureReq.distance;
            const distText = Number.isFinite(Number(rawDist))
              ? `${Math.max(0, Math.round(Number(rawDist)))} m`
              : 'moins de 10 m';
            const remSec = pendingCaptureReq.expiresAt
              ? Math.max(1, Math.ceil((pendingCaptureReq.expiresAt - now) / 1000))
              : null;
            return (
              <div
                role="alertdialog"
                aria-modal="true"
                aria-labelledby="pht-proximity-capture-title"
                className="fixed inset-0 z-[2850] bg-[#04050d]/92 backdrop-blur-md flex items-center justify-center p-4 animate-backdrop-in"
              >
                <div className="panel border-2 border-danger max-w-sm w-full p-5 space-y-4 shadow-[0_0_50px_rgba(255,42,95,0.45)] animate-modal-in text-center">
                  <div className="mx-auto w-14 h-14 rounded-2xl bg-danger/20 border border-danger/60 text-danger flex items-center justify-center">
                    <Crosshair className="w-7 h-7" />
                  </div>
                  <div className="space-y-1.5">
                    <p className="font-tech text-[11px] uppercase tracking-widest text-danger font-bold">
                      Capture de proximité
                    </p>
                    <h2
                      id="pht-proximity-capture-title"
                      className="font-display text-xl font-extrabold text-ink leading-snug"
                    >
                      {hunterName} te touche à {distText} !
                    </h2>
                    {remSec != null && (
                      <p className="font-tech text-xs text-muted">
                        Réponse attendue sous {remSec} s
                      </p>
                    )}
                  </div>
                  <div className="space-y-2.5 pt-1">
                    <button
                      type="button"
                      disabled={respondingCapture}
                      onClick={() => handleProximityRespond(true)}
                      className="btn-cyber btn-danger w-full min-h-[54px] text-sm font-bold"
                    >
                      <Check className="w-4 h-4 shrink-0" />
                      Confirmer ma capture
                    </button>
                    <button
                      type="button"
                      disabled={respondingCapture}
                      onClick={() => handleProximityRespond(false)}
                      className="btn-cyber btn-ghost w-full min-h-[48px] text-sm"
                    >
                      <X className="w-4 h-4 shrink-0" />
                      Faux signal (continuer)
                    </button>
                  </div>
                </div>
              </div>
            );
          })(),
          document.body
        )}
    </div>
  );
}

import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { LocateFixed, Maximize2 } from 'lucide-react';

// Repli quand aucune position n'est connue : la Promenade du Peyrou, à Montpellier.
const DEFAULT_CENTER = [43.6114679, 3.8700779];

const MAP_STYLES = {
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri',
  },
};

function createPlayerIcon({ initials, kind, glowColor, pulse, outOfZone }) {
  const badgeClass = kind === 'out' ? 'pht-badge-out' : kind === 'hunter' ? 'pht-badge-hunter' : 'pht-badge-hunted';
  const borderStyle = outOfZone ? 'border-color:#ff2a5f;' : '';
  return L.divIcon({
    className: '',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -14],
    html: `
      <div class="pht-marker-wrap" style="width:32px;height:32px;">
        ${pulse ? `<div class="pht-pulse-ring" style="background:${glowColor};"></div>` : ''}
        <div class="pht-badge ${badgeClass}" style="${borderStyle}">
          ${escapeHtml(initials)}
        </div>
      </div>
    `,
  });
}

// Marqueur fantôme/radar pour le dernier ping d'un chassé (distinct de la position en direct)
function createPingIcon({ initials, captured }) {
  const borderColor = captured ? '#94a3b8' : '#ff2a5f';
  const bgColor = captured ? 'rgba(71, 85, 105, 0.32)' : 'rgba(255, 42, 95, 0.22)';
  const pillColor = captured ? '#cbd5e1' : '#fda4af';
  return L.divIcon({
    className: '',
    iconSize: [38, 38],
    iconAnchor: [19, 19],
    popupAnchor: [0, -16],
    html: `
      <div class="pht-marker-wrap" style="width:38px;height:38px;opacity:0.78;">
        <div style="position:relative;width:34px;height:34px;border-radius:9999px;background:${bgColor};border:2px dashed ${borderColor};display:flex;align-items:center;justify-content:center;font-size:15px;box-shadow:0 0 12px ${captured ? 'rgba(100,116,139,0.25)' : 'rgba(255,42,95,0.4)'};">
          <span aria-hidden="true">📡</span>
          <span style="position:absolute;bottom:-5px;right:-5px;background:rgba(5,5,13,0.92);color:${pillColor};border:1px dashed ${borderColor};border-radius:9999px;padding:0 4px;font-size:9px;font-family:var(--font-mono);font-weight:700;line-height:13px;">${escapeHtml(initials)}</span>
        </div>
      </div>
    `,
  });
}

// Les prénoms viennent des joueurs : on échappe avant de les mettre dans une infobulle HTML
function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
}

// Marqueur d'alerte : plus gros que les joueurs, rouge danger, halo animé
function createDistressIcon(kind) {
  const color = kind === 'help' ? '#ff2a5f' : '#f59e0b';
  return L.divIcon({
    className: '',
    iconSize: [52, 52],
    iconAnchor: [26, 26],
    popupAnchor: [0, -24],
    html: `
      <div class="pht-marker-wrap" style="width:52px;height:52px;">
        <div style="position:absolute;width:52px;height:52px;border-radius:9999px;background:${color};opacity:0.6;animation:pulse 1.1s infinite;"></div>
        <div style="position:relative;width:40px;height:40px;border-radius:9999px;background:${color};border:3px solid #fff;display:flex;align-items:center;justify-content:center;font-size:20px;font-weight:700;color:#fff;box-shadow:0 0 22px ${color};">${kind === 'help' ? 'SOS' : '?'}</div>
      </div>
    `,
  });
}

function createEffectIcon(className, extraStyle = '') {
  return L.divIcon({
    className: '',
    iconSize: [2, 2],
    iconAnchor: [1, 1],
    html: `<div style="position:relative;width:2px;height:2px;pointer-events:none;"><div class="${className}" style="${extraStyle}"></div></div>`,
  });
}

function createPointIcon({ emoji, color }) {
  return L.divIcon({
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16],
    html: `<div style="width:34px;height:34px;border-radius:9999px;background:${color};border:2px solid #fff;display:flex;align-items:center;justify-content:center;font-size:17px;box-shadow:0 0 16px ${color};">${emoji}</div>`,
  });
}

const BONUS_DROP_KINDS = new Set(['ghost', 'decoy', 'radar_reverse', 'zone_shield', 'quick_scan', 'compass']);
const MALUS_DROP_KINDS = new Set(['spotlight', 'blackout', 'siren']);

const DROP_FALLBACK_LABELS = {
  ghost: 'Fantôme',
  decoy: 'Leurre',
  radar_reverse: 'Radar inversé',
  zone_shield: 'Bouclier zone',
  quick_scan: 'Scan rapide',
  compass: 'Boussole',
  spotlight: 'Projecteur',
  blackout: 'Blackout',
  siren: 'Sirène',
};

function resolveDropMeta(drop) {
  const cat = drop?.category;
  const kind = drop?.kind;
  let tone = 'mystery';
  if (cat === 'mystery' || kind === 'mystery') {
    tone = 'mystery';
  } else if (cat === 'malus' || (!cat && MALUS_DROP_KINDS.has(kind))) {
    tone = 'malus';
  } else if (cat === 'bonus' || cat === 'boost' || (!cat && BONUS_DROP_KINDS.has(kind))) {
    tone = 'bonus';
  }

  if (tone === 'bonus') {
    return {
      emoji: '🎁',
      color: '#22c55e',
      glow: 'rgba(34, 197, 94, 0.55)',
      badgeText: 'BONUS',
      badgeColor: '#4ade80',
      defaultLabel: DROP_FALLBACK_LABELS[kind] || 'Boost',
    };
  }
  if (tone === 'malus') {
    return {
      emoji: '💀',
      color: '#ff2a5f',
      glow: 'rgba(255, 42, 95, 0.55)',
      badgeText: 'MALUS',
      badgeColor: '#fb7185',
      defaultLabel: DROP_FALLBACK_LABELS[kind] || 'Malus',
    };
  }
  return {
    emoji: '📦',
    color: '#a855f7',
    glow: 'rgba(168, 85, 247, 0.55)',
    badgeText: 'MYSTÈRE',
    badgeColor: '#c084fc',
    defaultLabel: 'Caisse mystère',
  };
}

function createDropIcon(meta) {
  return L.divIcon({
    className: '',
    iconSize: [34, 34],
    iconAnchor: [17, 17],
    popupAnchor: [0, -16],
    html: `
      <div class="pht-marker-wrap" style="width:34px;height:34px;">
        <div style="width:32px;height:32px;border-radius:10px;background:rgba(5,5,13,0.92);border:2px solid ${meta.color};display:flex;align-items:center;justify-content:center;font-size:17px;box-shadow:0 0 14px ${meta.glow};">
          <span aria-hidden="true">${meta.emoji}</span>
        </div>
      </div>
    `,
  });
}

// points : [{ key, lat, lng, emoji, color, label, toleranceMeters }]
// drops : [{ id, kind, category, label, lat, lng }] caisses boosts/malus sur la carte
// selfTrace : [[lat, lng], ...] tracé du joueur lui-même pendant la partie
// alerts : [{ userId, firstName, kind: 'help' | 'unreachable', reason, at, lat, lng, distanceMeters }] (organisateur)
// traces : [{ userId, name, color, points: [[lat, lng], ...] }] tracés révélés en fin de partie
export default function GameMap({
  players,
  currentUserId,
  viewerPos = null,
  zone,
  zoneNow,
  points = [],
  drops = [],
  lastPingAt = null,
  selfTrace = null,
  selfColor = '#00e5ff',
  traces = null,
  alerts = null,
  onMapClick,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const layerGroupRef = useRef(null);
  const traceGroupRef = useRef(null);
  const tracesFittedRef = useRef(null);
  const hasCenteredRef = useRef(false);
  const [followMe, setFollowMe] = useState(false);
  const followMeRef = useRef(false);
  const onMapClickRef = useRef(onMapClick);
  const playersRef = useRef(players);
  const lastPingSeenRef = useRef(lastPingAt);
  const capturedSeenRef = useRef(null);
  const effectTimersRef = useRef(new Set());
  const effectLayersRef = useRef(new Set());

  useEffect(() => {
    playersRef.current = players;
  }, [players]);

  // Pose un effet temporaire (onde) sur la carte, retiré après ttl ms
  function spawnEffect(lat, lng, className, extraStyle, ttl) {
    const map = mapRef.current;
    if (!map) return;
    const marker = L.marker([lat, lng], {
      icon: createEffectIcon(className, extraStyle),
      interactive: false,
      keyboard: false,
      zIndexOffset: -100,
    }).addTo(map);
    effectLayersRef.current.add(marker);
    const id = setTimeout(() => {
      effectTimersRef.current.delete(id);
      effectLayersRef.current.delete(marker);
      marker.remove();
    }, ttl);
    effectTimersRef.current.add(id);
  }

  // Nettoyage des ondes en cours au démontage
  useEffect(() => {
    const timers = effectTimersRef.current;
    const layers = effectLayersRef.current;
    return () => {
      timers.forEach((id) => clearTimeout(id));
      timers.clear();
      layers.forEach((m) => m.remove());
      layers.clear();
    };
  }, []);

  // Onde de ping à chaque nouveau lastPingAt, centrée sur les positions pingées
  useEffect(() => {
    if (lastPingAt === lastPingSeenRef.current) return;
    lastPingSeenRef.current = lastPingAt;
    if (!lastPingAt) return;
    for (const p of playersRef.current) {
      if (p.gameRole === 'hunter' || p.captured || !p.pingPos) continue;
      spawnEffect(p.pingPos.lat, p.pingPos.lng, 'pht-radar-sweep', '', 1300);
    }
  }, [lastPingAt]);

  // Onde de capture quand un joueur passe à captured
  useEffect(() => {
    const seen = capturedSeenRef.current;
    const now = new Set(players.filter((p) => p.captured).map((p) => p.userId));
    capturedSeenRef.current = now;
    if (!seen) return;
    for (const p of players) {
      if (!p.captured || seen.has(p.userId)) continue;
      const pos = p.pingPos || p.livePos;
      if (pos) spawnEffect(pos.lat, pos.lng, 'pht-shockwave', 'left:50%;top:50%;', 1000);
    }
  }, [players]);

  useEffect(() => {
    onMapClickRef.current = onMapClick;
  }, [onMapClick]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 15,
      zoomControl: true,
    });

    const style = MAP_STYLES.satellite;
    const tileLayer = L.tileLayer(style.url, {
      attribution: style.attribution,
      maxZoom: 19,
    }).addTo(map);

    const group = L.layerGroup().addTo(map);
    // Les tracés vivent dans leur propre groupe : ils changent toutes les 5 s sans redessiner le reste.
    traceGroupRef.current = L.layerGroup().addTo(map);
    mapRef.current = map;
    tileLayerRef.current = tileLayer;
    layerGroupRef.current = group;

    map.on('click', (e) => {
      if (onMapClickRef.current) {
        onMapClickRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    map.on('dragstart', () => {
      if (followMeRef.current) {
        followMeRef.current = false;
        setFollowMe(false);
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      layerGroupRef.current = null;
      traceGroupRef.current = null;
    };
  }, []);

  // Tracés : le sien pendant la partie, ceux de tous une fois la partie révélée
  useEffect(() => {
    const map = mapRef.current;
    const group = traceGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();

    if (selfTrace && selfTrace.length > 1) {
      L.polyline(selfTrace, {
        color: selfColor,
        weight: 3,
        opacity: 0.55,
        dashArray: '2 6',
        interactive: false,
      }).addTo(group);
    }

    if (traces && traces.length > 0) {
      const all = [];
      for (const t of traces) {
        if (!t.points || t.points.length === 0) continue;
        const line = L.polyline(t.points, { color: t.color, weight: 3.5, opacity: 0.85 }).addTo(group);
        const label = document.createElement('span');
        label.textContent = t.name;
        line.bindTooltip(label, { sticky: true });
        L.circleMarker(t.points[t.points.length - 1], {
          radius: 5,
          color: '#fff',
          weight: 1.5,
          fillColor: t.color,
          fillOpacity: 1,
          interactive: false,
        }).addTo(group);
        all.push(...t.points);
      }
      // Cadrage une seule fois à l'arrivée des tracés, pas à chaque interrupteur
      if (all.length > 0 && tracesFittedRef.current === null) {
        tracesFittedRef.current = true;
        map.fitBounds(all, { padding: [30, 30], maxZoom: 17 });
      }
    }
  }, [selfTrace, selfColor, traces]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = [];

    // 1. Zone : terrain initial (pointillés) et zone actuelle (trait plein), prochain palier
    if (Number.isFinite(zone?.centerLat) && Number.isFinite(zone?.centerLng) && Number.isFinite(zone?.radiusMeters)) {
      const shrunk = zoneNow && zoneNow.radiusMeters < zone.radiusMeters - 1;
      L.circle([zone.centerLat, zone.centerLng], {
        radius: zone.radiusMeters,
        color: shrunk ? '#ff2a5f' : '#a855f7',
        weight: shrunk ? 1.5 : 2.5,
        dashArray: '8 6',
        fillColor: shrunk ? '#ff2a5f' : '#a855f7',
        fillOpacity: shrunk ? 0 : 0.07,
      }).addTo(group);
      if (shrunk) {
        L.circle([zoneNow.centerLat, zoneNow.centerLng], {
          radius: zoneNow.radiusMeters,
          color: '#ff2a5f',
          weight: 3,
          fillColor: '#ff2a5f',
          fillOpacity: 0.08,
        }).addTo(group);
      }
      if (zoneNow?.nextRadiusMeters) {
        L.circle([zone.centerLat, zone.centerLng], {
          radius: zoneNow.nextRadiusMeters,
          color: '#f8fafc',
          weight: 1.5,
          dashArray: '4 6',
          fill: false,
        }).addTo(group);
      }
      bounds.push([zone.centerLat, zone.centerLng]);
    }

    // 1 bis. Points de la partie (ralliement, extraction, retrouvailles)
    for (const pt of points) {
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      if (pt.toleranceMeters) {
        L.circle([pt.lat, pt.lng], {
          radius: pt.toleranceMeters,
          color: pt.color,
          weight: 1.5,
          fillColor: pt.color,
          fillOpacity: 0.15,
        }).addTo(group);
      }
      L.marker([pt.lat, pt.lng], { icon: createPointIcon(pt), zIndexOffset: 500 })
        .bindPopup(`<div style="font-size:12px;"><strong style="color:#fff;">${pt.label}</strong>${pt.distanceMeters != null ? `<br/><span style="color:#e2e8f0;">À ${pt.distanceMeters} m</span>` : ''}</div>`)
        .addTo(group);
      bounds.push([pt.lat, pt.lng]);
    }

    // 1 ter. Caisses Boosts & Malus à ramasser sur place
    for (const d of drops || []) {
      if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lng)) continue;
      const meta = resolveDropMeta(d);
      const label = escapeHtml(d.label || meta.defaultLabel);
      const marker = L.marker([d.lat, d.lng], {
        icon: createDropIcon(meta),
        zIndexOffset: 350,
        title: d.label || meta.defaultLabel,
      });
      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.45;">
          <span style="font-size:10px;font-weight:700;letter-spacing:0.05em;color:${meta.badgeColor};">${meta.badgeText}</span><br/>
          <strong style="color:#fff;">${meta.emoji} ${label}</strong><br/>
          <span style="color:#94a3b8;">À ramasser sur place</span>
        </div>`
      );
      marker.addTo(group);
      bounds.push([d.lat, d.lng]);
    }

    // 2. Joueurs
    for (const p of players) {
      const isSelf = p.userId === currentUserId;
      const isHunter = p.gameRole === 'hunter';
      const initials = `${(p.firstName || '?')[0]}${(p.lastName || '')[0] || ''}`.toUpperCase();
      const fullName = escapeHtml(`${p.firstName || ''} ${p.lastName || ''}`.trim());

      if (p.livePos) {
        const { lat, lng } = p.livePos;
        bounds.push([lat, lng]);

        const kind = p.eliminated ? 'out' : isHunter ? 'hunter' : 'hunted';
        const glowColor = isHunter ? 'rgba(0, 229, 255, 0.5)' : 'rgba(255, 42, 95, 0.55)';

        const marker = L.marker([lat, lng], {
          icon: createPlayerIcon({
            initials,
            kind,
            glowColor,
            pulse: isSelf,
            outOfZone: p.outOfZone,
          }),
          zIndexOffset: isSelf ? 400 : 250,
        });

        const roleLabel = isHunter ? 'Chasseur' : 'Chassé';
        marker.bindPopup(
          `<div style="font-size:12px;line-height:1.45;">
            <strong style="color:#fff;">${fullName}</strong>${isSelf ? ' <span style="color:#34d399;">(Vous)</span>' : ''}<br/>
            <span style="color:#94a3b8;">${roleLabel} • En direct</span>
            ${p.distanceFromViewerMeters != null ? `<br/><span style="color:#e2e8f0;">Distance : <strong>${p.distanceFromViewerMeters} m</strong></span>` : ''}
            ${p.outOfZone ? '<br/><strong style="color:#f87171;">Hors zone !</strong>' : ''}
            ${p.captured ? '<br/><em style="color:#94a3b8;">Capturé</em>' : p.eliminated ? '<br/><em style="color:#94a3b8;">Éliminé</em>' : ''}
          </div>`
        );
        marker.addTo(group);
      }

      if (!isHunter && p.pingPos) {
        const { lat, lng, pingedAt } = p.pingPos;
        bounds.push([lat, lng]);

        const timeStr = Number.isFinite(pingedAt)
          ? new Date(pingedAt).toLocaleTimeString('fr-FR', {
              hour: '2-digit',
              minute: '2-digit',
              second: '2-digit',
            })
          : '--:--:--';

        L.circle([lat, lng], {
          radius: 40,
          color: p.captured ? '#64748b' : '#ff2a5f',
          weight: 1.5,
          dashArray: '6 6',
          opacity: 0.72,
          fillColor: p.captured ? '#64748b' : '#ff2a5f',
          fillOpacity: 0.1,
          interactive: false,
        }).addTo(group);

        const pingMarker = L.marker([lat, lng], {
          icon: createPingIcon({
            initials,
            captured: p.captured,
          }),
          zIndexOffset: 100,
        });

        pingMarker.bindPopup(
          `<div style="font-size:12px;line-height:1.45;">
            <strong style="color:#fff;">${fullName}</strong>${isSelf ? ' <span style="color:#34d399;">(Vous)</span>' : ''}<br/>
            <span style="color:#fda4af;">📡 Dernier ping à ${timeStr}</span>
            ${!p.livePos && p.distanceFromViewerMeters != null ? `<br/><span style="color:#e2e8f0;">Distance (dernier ping) : <strong>${p.distanceFromViewerMeters} m</strong></span>` : ''}
            ${p.captured ? '<br/><em style="color:#94a3b8;">Capturé</em>' : ''}
          </div>`
        );
        pingMarker.addTo(group);
      }
    }

    // 2 bis. Position du GM dédié (s'il n'apparaît pas déjà dans players)
    const validViewerPos =
      Number.isFinite(viewerPos?.lat) && Number.isFinite(viewerPos?.lng) ? viewerPos : null;
    const hasZoneInEffect =
      Number.isFinite(zone?.centerLat) &&
      Number.isFinite(zone?.centerLng) &&
      Number.isFinite(zone?.radiusMeters);
    if (
      validViewerPos &&
      !players.some((p) => p.userId === currentUserId && (p.livePos || p.pingPos))
    ) {
      L.circleMarker([validViewerPos.lat, validViewerPos.lng], {
        radius: 7,
        color: '#ffffff',
        weight: 2,
        fillColor: '#00e5ff',
        fillOpacity: 0.95,
      })
        .bindTooltip('Votre position (GM)')
        .addTo(group);
      if (!hasCenteredRef.current && !hasZoneInEffect) {
        bounds.push([validViewerPos.lat, validViewerPos.lng]);
      }
    }

    // 3. Alertes : au-dessus de tout le reste
    for (const a of alerts || []) {
      if (!Number.isFinite(a.lat) || !Number.isFinite(a.lng)) continue;
      bounds.push([a.lat, a.lng]);
      const isHelp = a.kind === 'help';
      const clock = new Date(a.at).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
      const reason = a.reason === 'battery' ? 'Batterie faible' : 'Besoin d’aide';
      const distance =
        a.distanceMeters == null
          ? ''
          : `<br/><span style="color:#e2e8f0;">Distance : <strong>${a.distanceMeters >= 1000 ? `${(a.distanceMeters / 1000).toFixed(1)} km` : `${a.distanceMeters} m`}</strong></span>`;
      const marker = L.marker([a.lat, a.lng], {
        icon: createDistressIcon(a.kind),
        zIndexOffset: 2000,
        title: `${a.firstName} : ${isHelp ? 'détresse' : 'injoignable'}`,
      });
      marker.bindPopup(
        `<div style="font-size:12px;line-height:1.45;">
          <strong style="color:#fff;">${escapeHtml(a.firstName)}</strong><br/>
          ${
            isHelp
              ? `<strong style="color:#ff2a5f;">DÉTRESSE</strong> • appel à ${clock}<br/><span style="color:#94a3b8;">Raison : ${reason}</span>`
              : `<strong style="color:#f59e0b;">INJOIGNABLE</strong><br/><span style="color:#94a3b8;">Dernier signal à ${clock} (dernière position connue)</span>`
          }
          ${distance}
        </div>`
      );
      marker.addTo(group);
    }

    if (!hasCenteredRef.current && bounds.length > 0) {
      hasCenteredRef.current = true;
      if (bounds.length === 1) {
        map.setView(bounds[0], 15);
      } else {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
      }
    } else if (followMeRef.current) {
      const me = players.find((p) => p.userId === currentUserId);
      const myPos = me?.livePos || me?.pingPos || validViewerPos;
      if (myPos && Number.isFinite(myPos.lat) && Number.isFinite(myPos.lng)) {
        map.panTo([myPos.lat, myPos.lng], { animate: true });
      }
    }
  }, [players, currentUserId, viewerPos, zone, zoneNow, points, drops, alerts]);

  const me = players.find((p) => p.userId === currentUserId);
  const myPos =
    me?.livePos ||
    me?.pingPos ||
    (Number.isFinite(viewerPos?.lat) && Number.isFinite(viewerPos?.lng) ? viewerPos : null);
  const hasMyPos = Boolean(myPos && Number.isFinite(myPos.lat) && Number.isFinite(myPos.lng));
  const activeZone = zoneNow && Number.isFinite(zoneNow.centerLat) ? zoneNow : zone;
  const hasZone = Boolean(
    Number.isFinite(activeZone?.centerLat) &&
      Number.isFinite(activeZone?.centerLng) &&
      Number.isFinite(activeZone?.radiusMeters)
  );

  function handleCenterMe() {
    const map = mapRef.current;
    if (!map || !hasMyPos) return;
    followMeRef.current = true;
    setFollowMe(true);
    map.setView([myPos.lat, myPos.lng], Math.max(map.getZoom(), 16), { animate: true });
  }

  function handleCenterZone() {
    const map = mapRef.current;
    if (!map || !hasZone) return;
    followMeRef.current = false;
    setFollowMe(false);
    const zoneBounds = L.latLng(activeZone.centerLat, activeZone.centerLng).toBounds(
      Math.max(activeZone.radiusMeters * 2.2, 100)
    );
    map.fitBounds(zoneBounds, { padding: [24, 24], animate: true });
  }

  return (
    <div className="relative w-full h-full min-h-[340px] rounded-2xl overflow-hidden border border-violet/30 shadow-2xl">
      <div ref={containerRef} className="w-full h-full" />
      <div className="absolute top-3 right-3 z-[1000] flex flex-col gap-2">
        <button
          type="button"
          onClick={handleCenterMe}
          disabled={!hasMyPos}
          aria-label="Recentrer sur ma position (suivi automatique)"
          aria-pressed={followMe}
          title={
            !hasMyPos
              ? 'Position GPS indisponible'
              : followMe
                ? 'Suivi automatique actif'
                : 'Recentrer sur ma position'
          }
          className={`w-11 h-11 rounded-xl flex items-center justify-center backdrop-blur-md border shadow-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
            followMe
              ? 'bg-cyan text-deep border-cyan'
              : 'bg-panel/90 text-ink border-cyan/35 hover:border-cyan'
          }`}
        >
          <LocateFixed className="w-5 h-5" />
        </button>
        <button
          type="button"
          onClick={handleCenterZone}
          disabled={!hasZone}
          aria-label="Cadrer toute la zone"
          title={hasZone ? 'Cadrer toute la zone' : 'Aucune zone définie'}
          className="w-11 h-11 rounded-xl flex items-center justify-center bg-panel/90 text-ink border border-violet/40 hover:border-violet backdrop-blur-md shadow-lg transition cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
        >
          <Maximize2 className="w-5 h-5" />
        </button>
      </div>
    </div>
  );
}

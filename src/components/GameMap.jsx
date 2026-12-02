import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';
import { LocateFixed, Map as MapIcon, Maximize2, Satellite } from 'lucide-react';

// Repli quand aucune position n'est connue : la Promenade du Peyrou, à Montpellier.
const DEFAULT_CENTER = [43.6114679, 3.8700779];
const MAP_STYLE_STORAGE_KEY = 'pht:mapStyle';

const MAP_STYLES = {
  satellite: {
    label: 'Satellite',
    shortLabel: 'SAT',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri',
  },
  street: {
    label: 'Plan de rue',
    shortLabel: 'PLAN',
    url: 'https://tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap',
  },
};

function readInitialMapStyle() {
  try {
    const saved = typeof localStorage !== 'undefined' ? localStorage.getItem(MAP_STYLE_STORAGE_KEY) : null;
    if (saved && MAP_STYLES[saved]) return saved;
  } catch {
    // localStorage indisponible
  }
  return 'satellite';
}

function hasValidZone(z) {
  return Boolean(
    Number.isFinite(z?.centerLat) &&
      Number.isFinite(z?.centerLng) &&
      Number.isFinite(z?.radiusMeters)
  );
}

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

function buildReplayTraceFrame(pts, tMs) {
  if (!Array.isArray(pts) || pts.length === 0) return null;
  const line = [];
  let prev = null;
  for (let i = 0; i < pts.length; i += 1) {
    const pt = pts[i];
    if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng) || !Number.isFinite(pt.t)) continue;
    if (line.length === 0 && tMs < pt.t) return null;
    if (pt.t <= tMs) {
      line.push([pt.lat, pt.lng]);
      prev = pt;
    } else {
      if (prev && pt.t > prev.t) {
        const ratio = Math.min(1, Math.max(0, (tMs - prev.t) / (pt.t - prev.t)));
        const interpLat = prev.lat + (pt.lat - prev.lat) * ratio;
        const interpLng = prev.lng + (pt.lng - prev.lng) * ratio;
        if (ratio > 0) line.push([interpLat, interpLng]);
        return { line, pos: { lat: interpLat, lng: interpLng } };
      }
      break;
    }
  }
  const last = line[line.length - 1];
  return last ? { line, pos: { lat: last[0], lng: last[1] } } : null;
}

// points : [{ key, lat, lng, emoji, color, label, toleranceMeters }]
// drops : [{ id, kind, category, label, lat, lng }] caisses boosts/malus sur la carte
// selfTrace : [[lat, lng], ...] tracé du joueur lui-même pendant la partie
// alerts : [{ userId, firstName, kind: 'help' | 'unreachable', reason, at, lat, lng, distanceMeters }] (organisateur)
// traces : [{ userId, name, color, points: [[lat, lng], ...] }] tracés révélés en fin de partie
// timedTraces : [{ userId, name, color, points: [{ lat, lng, t }, ...] }] tracés horodatés pour le replay timelapse
// replayTimeMs : instant t (ms) du replay timelapse, ou null si inactif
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
  timedTraces = null,
  replayTimeMs = null,
  alerts = null,
  unreachableLabel = 'INJOIGNABLE',
  onMapClick,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const appliedStyleRef = useRef(null);
  const layerGroupRef = useRef(null);
  const layersMapRef = useRef(new globalThis.Map());
  const traceGroupRef = useRef(null);
  const tracesFittedRef = useRef(null);
  const hasCenteredRef = useRef(false);
  const userMovedMapRef = useRef(false);
  const zoneValidRef = useRef(hasValidZone(zone));
  zoneValidRef.current = hasValidZone(zone);
  const [mapStyle, setMapStyle] = useState(readInitialMapStyle);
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

    let cancelled = false;
    const map = L.map(containerRef.current, {
      center: DEFAULT_CENTER,
      zoom: 15,
      zoomControl: true,
    });

    const initialStyle = MAP_STYLES[mapStyle] || MAP_STYLES.satellite;
    const tileLayer = L.tileLayer(initialStyle.url, {
      attribution: initialStyle.attribution,
      maxZoom: 19,
    }).addTo(map);
    appliedStyleRef.current = mapStyle;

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
      userMovedMapRef.current = true;
      if (followMeRef.current) {
        followMeRef.current = false;
        setFollowMe(false);
      }
    });

    // Quand aucune zone n'est encore placée, on tente de centrer rapidement sur le GPS de l'utilisateur
    if (!zoneValidRef.current && !hasCenteredRef.current && typeof navigator !== 'undefined' && 'geolocation' in navigator) {
      navigator.geolocation.getCurrentPosition(
        (pos) => {
          if (cancelled || !mapRef.current || hasCenteredRef.current || zoneValidRef.current || userMovedMapRef.current) {
            return;
          }
          const { latitude, longitude } = pos.coords;
          if (Number.isFinite(latitude) && Number.isFinite(longitude)) {
            hasCenteredRef.current = true;
            mapRef.current.setView([latitude, longitude], 15, { animate: false });
          }
        },
        () => {
          // Repli silencieux sur DEFAULT_CENTER si refusé ou indisponible
        },
        { enableHighAccuracy: true, timeout: 4000, maximumAge: 30000 }
      );
    }

    return () => {
      cancelled = true;
      layersMapRef.current.clear();
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      appliedStyleRef.current = null;
      layerGroupRef.current = null;
      traceGroupRef.current = null;
    };
  }, []);

  // Bascule Satellite / Plan de rue OpenStreetMap sans réinitialiser la carte ni les marqueurs
  useEffect(() => {
    const map = mapRef.current;
    if (!map || appliedStyleRef.current === mapStyle) return;
    const nextStyle = MAP_STYLES[mapStyle] || MAP_STYLES.satellite;
    if (tileLayerRef.current) {
      tileLayerRef.current.remove();
    }
    tileLayerRef.current = L.tileLayer(nextStyle.url, {
      attribution: nextStyle.attribution,
      maxZoom: 19,
    }).addTo(map);
    appliedStyleRef.current = mapStyle;
  }, [mapStyle]);

  // Tracés : le sien pendant la partie, ceux de tous une fois la partie révélée (ou mode replay timelapse)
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

    const isReplaying = Number.isFinite(replayTimeMs) && Array.isArray(timedTraces);
    if (isReplaying) {
      const all = [];
      for (const t of timedTraces) {
        if (!t?.points || t.points.length === 0) continue;
        if (tracesFittedRef.current === null) {
          for (const pt of t.points) {
            if (Number.isFinite(pt?.lat) && Number.isFinite(pt?.lng)) all.push([pt.lat, pt.lng]);
          }
        }
        const frame = buildReplayTraceFrame(t.points, replayTimeMs);
        if (!frame || frame.line.length === 0) continue;
        if (frame.line.length > 1) {
          const line = L.polyline(frame.line, { color: t.color, weight: 3.5, opacity: 0.9 }).addTo(group);
          const label = document.createElement('span');
          label.textContent = t.name || t.userId;
          line.bindTooltip(label, { sticky: true });
        }
        L.circleMarker(frame.line[0], {
          radius: 3.5,
          color: '#fff',
          weight: 1,
          fillColor: t.color,
          fillOpacity: 0.9,
          interactive: false,
        }).addTo(group);
      }
      if (all.length > 0 && tracesFittedRef.current === null) {
        tracesFittedRef.current = true;
        map.fitBounds(all, { padding: [30, 30], maxZoom: 17 });
      }
      return;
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
  }, [selfTrace, selfColor, traces, timedTraces, replayTimeMs]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    const layerMap = layersMapRef.current;
    const seenKeys = new Set();
    const bounds = [];

    function upsertCircle(key, lat, lng, radius, styleObj, interactive = true) {
      seenKeys.add(key);
      const styleSig = `${interactive ? 1 : 0}|${styleObj.color || ''}|${styleObj.weight ?? ''}|${styleObj.dashArray || ''}|${styleObj.opacity ?? ''}|${styleObj.fillColor || ''}|${styleObj.fillOpacity ?? ''}|${styleObj.fill ?? ''}`;
      const existing = layerMap.get(key);
      if (existing && existing.type === 'circle' && existing.interactive === interactive) {
        if (existing.lat !== lat || existing.lng !== lng) {
          existing.layer.setLatLng([lat, lng]);
          existing.lat = lat;
          existing.lng = lng;
        }
        if (existing.radius !== radius) {
          existing.layer.setRadius(radius);
          existing.radius = radius;
        }
        if (existing.styleSig !== styleSig) {
          existing.layer.setStyle(styleObj);
          existing.styleSig = styleSig;
        }
        return;
      }
      if (existing) {
        group.removeLayer(existing.layer);
      }
      const layer = L.circle([lat, lng], { ...styleObj, radius, interactive }).addTo(group);
      layerMap.set(key, { type: 'circle', layer, lat, lng, radius, styleSig, interactive });
    }

    function upsertMarker(key, lat, lng, { iconSig, buildIcon, zIndexOffset = 0, popupHtml = null, title = undefined }) {
      seenKeys.add(key);
      const existing = layerMap.get(key);
      if (existing && existing.type === 'marker') {
        const marker = existing.layer;
        if (existing.lat !== lat || existing.lng !== lng) {
          marker.setLatLng([lat, lng]);
          existing.lat = lat;
          existing.lng = lng;
        }
        if (existing.iconSig !== iconSig) {
          marker.setIcon(buildIcon());
          existing.iconSig = iconSig;
        }
        if (existing.zIndexOffset !== zIndexOffset) {
          marker.setZIndexOffset(zIndexOffset);
          existing.zIndexOffset = zIndexOffset;
        }
        if (existing.popupHtml !== popupHtml) {
          if (popupHtml) {
            if (marker.getPopup()) marker.setPopupContent(popupHtml);
            else marker.bindPopup(popupHtml);
          } else if (marker.getPopup()) {
            marker.unbindPopup();
          }
          existing.popupHtml = popupHtml;
        }
        return;
      }
      if (existing) {
        group.removeLayer(existing.layer);
      }
      const marker = L.marker([lat, lng], {
        icon: buildIcon(),
        zIndexOffset,
        ...(title ? { title } : {}),
      });
      if (popupHtml) marker.bindPopup(popupHtml);
      marker.addTo(group);
      layerMap.set(key, { type: 'marker', layer: marker, lat, lng, iconSig, zIndexOffset, popupHtml });
    }

    function upsertCircleMarker(key, lat, lng, opts, tooltipText) {
      seenKeys.add(key);
      const existing = layerMap.get(key);
      if (existing && existing.type === 'circleMarker') {
        if (existing.lat !== lat || existing.lng !== lng) {
          existing.layer.setLatLng([lat, lng]);
          existing.lat = lat;
          existing.lng = lng;
        }
        if (existing.tooltipText !== tooltipText) {
          existing.layer.setTooltipContent(tooltipText);
          existing.tooltipText = tooltipText;
        }
        return;
      }
      if (existing) {
        group.removeLayer(existing.layer);
      }
      const layer = L.circleMarker([lat, lng], opts).bindTooltip(tooltipText).addTo(group);
      layerMap.set(key, { type: 'circleMarker', layer, lat, lng, tooltipText });
    }

    // 1. Zone : terrain initial (pointillés) et zone actuelle (trait plein), prochain palier
    if (hasValidZone(zone)) {
      const shrunk = zoneNow && zoneNow.radiusMeters < zone.radiusMeters - 1;
      upsertCircle('zone-initial', zone.centerLat, zone.centerLng, zone.radiusMeters, {
        color: shrunk ? '#ff2a5f' : '#a855f7',
        weight: shrunk ? 1.5 : 2.5,
        dashArray: '8 6',
        fillColor: shrunk ? '#ff2a5f' : '#a855f7',
        fillOpacity: shrunk ? 0 : 0.07,
      });
      if (shrunk) {
        upsertCircle('zone-current', zoneNow.centerLat, zoneNow.centerLng, zoneNow.radiusMeters, {
          color: '#ff2a5f',
          weight: 3,
          fillColor: '#ff2a5f',
          fillOpacity: 0.08,
        });
      }
      if (zoneNow?.nextRadiusMeters) {
        upsertCircle('zone-next', zone.centerLat, zone.centerLng, zoneNow.nextRadiusMeters, {
          color: '#f8fafc',
          weight: 1.5,
          dashArray: '4 6',
          fill: false,
        });
      }
      bounds.push([zone.centerLat, zone.centerLng]);
    }

    // 1 bis. Points de la partie (ralliement, extraction, retrouvailles)
    for (let i = 0; i < points.length; i += 1) {
      const pt = points[i];
      if (!pt || !Number.isFinite(pt.lat) || !Number.isFinite(pt.lng)) continue;
      const baseKey = pt.key || pt.id || `${pt.emoji || 'pt'}:${pt.label || i}`;
      let ptKey = baseKey;
      let suffix = 1;
      while (seenKeys.has(`point-marker:${ptKey}`)) {
        ptKey = `${baseKey}#${suffix++}`;
      }
      if (pt.toleranceMeters) {
        upsertCircle(`point-tol:${ptKey}`, pt.lat, pt.lng, pt.toleranceMeters, {
          color: pt.color,
          weight: 1.5,
          fillColor: pt.color,
          fillOpacity: 0.15,
        });
      }
      const popupHtml = `<div style="font-size:12px;"><strong style="color:#fff;">${pt.label}</strong>${pt.distanceMeters != null ? `<br/><span style="color:#e2e8f0;">À ${pt.distanceMeters} m</span>` : ''}</div>`;
      upsertMarker(`point-marker:${ptKey}`, pt.lat, pt.lng, {
        iconSig: `${pt.emoji || ''}|${pt.color || ''}`,
        buildIcon: () => createPointIcon(pt),
        zIndexOffset: 500,
        popupHtml,
      });
      bounds.push([pt.lat, pt.lng]);
    }

    // 1 ter. Caisses Boosts & Malus à ramasser sur place
    for (const d of drops || []) {
      if (!d || !Number.isFinite(d.lat) || !Number.isFinite(d.lng)) continue;
      const meta = resolveDropMeta(d);
      const label = escapeHtml(d.label || meta.defaultLabel);
      const dropKey = `drop:${d.id || `${d.kind || ''}:${d.lat},${d.lng}`}`;
      const popupHtml = `<div style="font-size:12px;line-height:1.45;">
          <span style="font-size:10px;font-weight:700;letter-spacing:0.05em;color:${meta.badgeColor};">${meta.badgeText}</span><br/>
          <strong style="color:#fff;">${meta.emoji} ${label}</strong><br/>
          <span style="color:#94a3b8;">À ramasser sur place</span>
        </div>`;
      upsertMarker(dropKey, d.lat, d.lng, {
        iconSig: `${meta.badgeText}|${meta.color}|${meta.emoji}`,
        buildIcon: () => createDropIcon(meta),
        zIndexOffset: 350,
        title: d.label || meta.defaultLabel,
        popupHtml,
      });
      bounds.push([d.lat, d.lng]);
    }

    // 2. Joueurs (ou positions interpolées en Replay Timelapse)
    const isReplaying = Number.isFinite(replayTimeMs) && Array.isArray(timedTraces);
    const replayPosByUser = new globalThis.Map();
    if (isReplaying) {
      for (const t of timedTraces) {
        if (!t?.userId || !Array.isArray(t.points)) continue;
        const frame = buildReplayTraceFrame(t.points, replayTimeMs);
        if (frame?.pos) replayPosByUser.set(t.userId, frame.pos);
      }
    }

    for (const p of players) {
      const isSelf = p.userId === currentUserId;
      const isHunter = p.gameRole === 'hunter';
      const initials = `${(p.firstName || '?')[0]}${(p.lastName || '')[0] || ''}`.toUpperCase();
      const fullName = escapeHtml(`${p.firstName || ''} ${p.lastName || ''}`.trim());

      if (isReplaying) {
        const replayPos = replayPosByUser.get(p.userId);
        if (replayPos) {
          const { lat, lng } = replayPos;
          bounds.push([lat, lng]);
          const kind = isHunter ? 'hunter' : 'hunted';
          const glowColor = isHunter ? 'rgba(0, 229, 255, 0.5)' : 'rgba(255, 42, 95, 0.55)';
          const roleLabel = isHunter ? 'Chasseur' : 'Chassé';
          const popupHtml = `<div style="font-size:12px;line-height:1.45;">
              <strong style="color:#fff;">${fullName}</strong>${isSelf ? ' <span style="color:#34d399;">(Vous)</span>' : ''}<br/>
              <span style="color:#94a3b8;">${roleLabel} • Replay</span>
            </div>`;
          upsertMarker(`player-live:${p.userId}`, lat, lng, {
            iconSig: `${initials}|${kind}|${isSelf ? 1 : 0}|replay`,
            buildIcon: () =>
              createPlayerIcon({
                initials,
                kind,
                glowColor,
                pulse: isSelf,
                outOfZone: false,
              }),
            zIndexOffset: isSelf ? 400 : 250,
            popupHtml,
          });
        }
        continue;
      }

      if (p.livePos) {
        const { lat, lng } = p.livePos;
        bounds.push([lat, lng]);

        const kind = p.eliminated ? 'out' : isHunter ? 'hunter' : 'hunted';
        const glowColor = isHunter ? 'rgba(0, 229, 255, 0.5)' : 'rgba(255, 42, 95, 0.55)';
        const roleLabel = isHunter ? 'Chasseur' : 'Chassé';
        const popupHtml = `<div style="font-size:12px;line-height:1.45;">
            <strong style="color:#fff;">${fullName}</strong>${isSelf ? ' <span style="color:#34d399;">(Vous)</span>' : ''}<br/>
            <span style="color:#94a3b8;">${roleLabel} • En direct</span>
            ${p.distanceFromViewerMeters != null ? `<br/><span style="color:#e2e8f0;">Distance : <strong>${p.distanceFromViewerMeters} m</strong></span>` : ''}
            ${p.outOfZone ? '<br/><strong style="color:#f87171;">Hors zone !</strong>' : ''}
            ${p.captured ? '<br/><em style="color:#94a3b8;">Capturé</em>' : p.eliminated ? '<br/><em style="color:#94a3b8;">Éliminé</em>' : ''}
          </div>`;

        upsertMarker(`player-live:${p.userId}`, lat, lng, {
          iconSig: `${initials}|${kind}|${isSelf ? 1 : 0}|${p.outOfZone ? 1 : 0}`,
          buildIcon: () =>
            createPlayerIcon({
              initials,
              kind,
              glowColor,
              pulse: isSelf,
              outOfZone: p.outOfZone,
            }),
          zIndexOffset: isSelf ? 400 : 250,
          popupHtml,
        });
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

        upsertCircle(
          `player-ping-circle:${p.userId}`,
          lat,
          lng,
          40,
          {
            color: p.captured ? '#64748b' : '#ff2a5f',
            weight: 1.5,
            dashArray: '6 6',
            opacity: 0.72,
            fillColor: p.captured ? '#64748b' : '#ff2a5f',
            fillOpacity: 0.1,
          },
          false
        );

        const popupHtml = `<div style="font-size:12px;line-height:1.45;">
            <strong style="color:#fff;">${fullName}</strong>${isSelf ? ' <span style="color:#34d399;">(Vous)</span>' : ''}<br/>
            <span style="color:#fda4af;">📡 Dernier ping à ${timeStr}</span>
            ${!p.livePos && p.distanceFromViewerMeters != null ? `<br/><span style="color:#e2e8f0;">Distance (dernier ping) : <strong>${p.distanceFromViewerMeters} m</strong></span>` : ''}
            ${p.captured ? '<br/><em style="color:#94a3b8;">Capturé</em>' : ''}
          </div>`;

        upsertMarker(`player-ping:${p.userId}`, lat, lng, {
          iconSig: `${initials}|${p.captured ? 1 : 0}`,
          buildIcon: () =>
            createPingIcon({
              initials,
              captured: p.captured,
            }),
          zIndexOffset: 100,
          popupHtml,
        });
      }
    }

    // 2 bis. Position du GM dédié (s'il n'apparaît pas déjà dans players)
    const validViewerPos =
      Number.isFinite(viewerPos?.lat) && Number.isFinite(viewerPos?.lng) ? viewerPos : null;
    const hasZoneInEffect = hasValidZone(zone);
    if (
      validViewerPos &&
      !players.some((p) => p.userId === currentUserId && (p.livePos || p.pingPos))
    ) {
      upsertCircleMarker(
        'viewer-gm',
        validViewerPos.lat,
        validViewerPos.lng,
        {
          radius: 7,
          color: '#ffffff',
          weight: 2,
          fillColor: '#00e5ff',
          fillOpacity: 0.95,
        },
        'Votre position (GM)'
      );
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
      const popupHtml = `<div style="font-size:12px;line-height:1.45;">
          <strong style="color:#fff;">${escapeHtml(a.firstName)}</strong><br/>
          ${
            isHelp
              ? `<strong style="color:#ff2a5f;">DÉTRESSE</strong> • appel à ${clock}<br/><span style="color:#94a3b8;">Raison : ${reason}</span>`
              : `<strong style="color:#f59e0b;">${escapeHtml(unreachableLabel.toUpperCase())}</strong><br/><span style="color:#94a3b8;">Dernier signal à ${clock} (dernière position connue)</span>`
          }
          ${distance}
        </div>`;
      upsertMarker(`alert:${a.userId}`, a.lat, a.lng, {
        iconSig: `${a.kind}|${unreachableLabel}`,
        buildIcon: () => createDistressIcon(a.kind),
        zIndexOffset: 2000,
        title: `${a.firstName} : ${isHelp ? 'détresse' : unreachableLabel.toLowerCase()}`,
        popupHtml,
      });
    }

    // Suppression ciblée des couches disparues sans fermer les popups des marqueurs toujours présents
    for (const [key, entry] of layerMap.entries()) {
      if (!seenKeys.has(key)) {
        group.removeLayer(entry.layer);
        layerMap.delete(key);
      }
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
      const myPos = isReplaying
        ? replayPosByUser.get(currentUserId) || me?.livePos || me?.pingPos || validViewerPos
        : me?.livePos || me?.pingPos || validViewerPos;
      if (myPos && Number.isFinite(myPos.lat) && Number.isFinite(myPos.lng)) {
        map.panTo([myPos.lat, myPos.lng], { animate: true });
      }
    }
  }, [players, currentUserId, viewerPos, zone, zoneNow, points, drops, alerts, unreachableLabel, timedTraces, replayTimeMs]);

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

  function handleToggleMapStyle() {
    const next = mapStyle === 'satellite' ? 'street' : 'satellite';
    setMapStyle(next);
    try {
      if (typeof localStorage !== 'undefined') localStorage.setItem(MAP_STYLE_STORAGE_KEY, next);
    } catch {
      // ignore
    }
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
        <button
          type="button"
          onClick={handleToggleMapStyle}
          aria-pressed={mapStyle === 'street'}
          aria-label={mapStyle === 'satellite' ? 'Afficher le plan de rue (OpenStreetMap)' : 'Afficher la vue satellite'}
          title={mapStyle === 'satellite' ? 'Passer en Plan de rue (OpenStreetMap)' : 'Passer en vue Satellite'}
          className={`w-11 h-11 rounded-xl flex flex-col items-center justify-center gap-0.5 backdrop-blur-md border shadow-lg transition cursor-pointer ${
            mapStyle === 'street'
              ? 'bg-panel/95 text-cyan border-cyan/60'
              : 'bg-panel/90 text-ink border-violet/40 hover:border-cyan'
          }`}
        >
          {mapStyle === 'satellite' ? <Satellite className="w-4 h-4" /> : <MapIcon className="w-4 h-4" />}
          <span className="font-tech text-[9px] font-bold leading-none">
            {MAP_STYLES[mapStyle]?.shortLabel || 'SAT'}
          </span>
        </button>
      </div>
    </div>
  );
}

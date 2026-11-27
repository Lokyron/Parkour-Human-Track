import { useEffect, useRef, useState } from 'react';
import L from 'leaflet';

const DEFAULT_CENTER = [48.8566, 2.3522];

const MAP_STYLES = {
  satellite: {
    label: 'Satellite',
    url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
    attribution: '&copy; Esri',
  },
  plan: {
    label: 'Plan',
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attribution: '&copy; OpenStreetMap',
  },
};

function createPlayerIcon({ initials, bgColor, glowColor, pulse, outOfZone }) {
  const borderColor = outOfZone ? '#ef4444' : '#ffffff';
  return L.divIcon({
    className: '',
    iconSize: [32, 32],
    iconAnchor: [16, 16],
    popupAnchor: [0, -14],
    html: `
      <div class="pht-marker-wrap" style="width:32px;height:32px;">
        ${pulse ? `<div class="pht-pulse-ring" style="background:${glowColor};"></div>` : ''}
        <div class="pht-badge" style="background:${bgColor};border-color:${borderColor};box-shadow:0 0 14px ${glowColor};">
          ${initials}
        </div>
      </div>
    `,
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

// points : [{ key, lat, lng, emoji, color, label, toleranceMeters }]
export default function GameMap({
  players,
  currentUserId,
  zone,
  zoneNow,
  points = [],
  onMapClick,
}) {
  const containerRef = useRef(null);
  const mapRef = useRef(null);
  const tileLayerRef = useRef(null);
  const layerGroupRef = useRef(null);
  const hasCenteredRef = useRef(false);
  const onMapClickRef = useRef(onMapClick);
  const [mapStyle, setMapStyle] = useState('satellite');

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
    mapRef.current = map;
    tileLayerRef.current = tileLayer;
    layerGroupRef.current = group;

    map.on('click', (e) => {
      if (onMapClickRef.current) {
        onMapClickRef.current(e.latlng.lat, e.latlng.lng);
      }
    });

    return () => {
      map.remove();
      mapRef.current = null;
      tileLayerRef.current = null;
      layerGroupRef.current = null;
    };
  }, []);

  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (tileLayerRef.current) {
      map.removeLayer(tileLayerRef.current);
    }
    const style = MAP_STYLES[mapStyle] || MAP_STYLES.satellite;
    tileLayerRef.current = L.tileLayer(style.url, {
      attribution: style.attribution,
      maxZoom: 19,
    }).addTo(map);
    tileLayerRef.current.bringToBack();
  }, [mapStyle]);

  useEffect(() => {
    const map = mapRef.current;
    const group = layerGroupRef.current;
    if (!map || !group) return;

    group.clearLayers();
    const bounds = [];

    // 1. Zone : terrain initial (pointillés) et zone actuelle (trait plein), prochain palier
    if (zone?.centerLat && zone?.centerLng && zone?.radiusMeters) {
      const shrunk = zoneNow && zoneNow.radiusMeters < zone.radiusMeters - 1;
      L.circle([zone.centerLat, zone.centerLng], {
        radius: zone.radiusMeters,
        color: shrunk ? '#64748b' : '#10b981',
        weight: shrunk ? 1.5 : 2.5,
        dashArray: '8 6',
        fillColor: '#10b981',
        fillOpacity: shrunk ? 0 : 0.07,
      }).addTo(group);
      if (shrunk) {
        L.circle([zoneNow.centerLat, zoneNow.centerLng], {
          radius: zoneNow.radiusMeters,
          color: '#10b981',
          weight: 3,
          fillColor: '#10b981',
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

    // 2. Joueurs
    for (const p of players) {
      const isSelf = p.userId === currentUserId;
      const isHunter = p.gameRole === 'hunter';
      const initials = `${(p.firstName || '?')[0]}${(p.lastName || '')[0] || ''}`.toUpperCase();

      if (p.livePos) {
        const { lat, lng } = p.livePos;
        bounds.push([lat, lng]);

        const bgColor = p.eliminated
          ? '#475569'
          : isSelf
          ? '#10b981'
          : isHunter
            ? '#0ea5e9'
            : '#f59e0b';
        const glowColor = isSelf
          ? 'rgba(16, 185, 129, 0.55)'
          : isHunter
            ? 'rgba(14, 165, 233, 0.5)'
            : 'rgba(245, 158, 11, 0.5)';

        const marker = L.marker([lat, lng], {
          icon: createPlayerIcon({
            initials,
            bgColor,
            glowColor,
            pulse: isSelf,
            outOfZone: p.outOfZone,
          }),
        });

        const roleLabel = isHunter ? 'Chasseur' : 'Chassé';
        marker.bindPopup(
          `<div style="font-size:12px;line-height:1.45;">
            <strong style="color:#fff;">${p.firstName} ${p.lastName}</strong>${isSelf ? ' <span style="color:#34d399;">(Vous)</span>' : ''}<br/>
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

        const timeStr = new Date(pingedAt).toLocaleTimeString('fr-FR', {
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        });

        L.circle([lat, lng], {
          radius: 40,
          color: p.captured ? '#64748b' : '#f43f5e',
          weight: 1.5,
          fillColor: p.captured ? '#64748b' : '#f43f5e',
          fillOpacity: 0.14,
        }).addTo(group);

        const pingMarker = L.marker([lat, lng], {
          icon: createPlayerIcon({
            initials,
            bgColor: p.captured ? '#475569' : '#f43f5e',
            glowColor: p.captured ? 'rgba(100,116,139,0.4)' : 'rgba(244, 63, 94, 0.65)',
            pulse: !p.captured,
            outOfZone: false,
          }),
        });

        pingMarker.bindPopup(
          `<div style="font-size:12px;line-height:1.45;">
            <strong style="color:#fff;">${p.firstName} ${p.lastName}</strong><br/>
            <span style="color:#fda4af;">Chassé • Ping de ${timeStr}</span>
            ${p.distanceFromViewerMeters != null ? `<br/><span style="color:#e2e8f0;">Distance (dernier ping) : <strong>${p.distanceFromViewerMeters} m</strong></span>` : ''}
            ${p.captured ? '<br/><em style="color:#94a3b8;">Capturé</em>' : ''}
          </div>`
        );
        pingMarker.addTo(group);
      }
    }

    if (!hasCenteredRef.current && bounds.length > 0) {
      hasCenteredRef.current = true;
      if (bounds.length === 1) {
        map.setView(bounds[0], 15);
      } else {
        map.fitBounds(bounds, { padding: [40, 40], maxZoom: 16 });
      }
    }
  }, [players, currentUserId, zone, zoneNow, points]);

  return (
    <div className="relative w-full h-full min-h-[340px] rounded-2xl overflow-hidden border border-slate-800 shadow-2xl">
      <div ref={containerRef} className="w-full h-full" />

      {/* Sélecteur de style de carte */}
      <div className="absolute top-3 right-3 z-[400] flex items-center gap-1 bg-slate-950/85 backdrop-blur-md border border-slate-800 rounded-xl p-1 shadow-lg">
        {Object.entries(MAP_STYLES).map(([key, cfg]) => (
          <button
            key={key}
            type="button"
            onClick={() => setMapStyle(key)}
            className={`px-2.5 py-1 rounded-lg text-[11px] font-medium transition cursor-pointer ${
              mapStyle === key
                ? 'bg-emerald-500 text-slate-950'
                : 'text-slate-300 hover:text-white'
            }`}
          >
            {cfg.label}
          </button>
        ))}
      </div>
    </div>
  );
}

// Fusion incrémentale des deltas de position `game:positions` dans `game.players`,
// sans écraser les champs d'identité, de rôle ou de statut portés par `game:state`.

const POSITION_FIELDS = [
  'livePos',
  'pingPos',
  'distanceMeters',
  'distanceFromViewerMeters',
  'distanceToZoneEdgeMeters',
  'outOfZone',
  'atRally',
  'atReunion',
  'lastSeenAt',
  'zoneFrozen',
  'zoneTier',
  'zoneDeadlineAt',
  'connected',
  'proximityTargets',
  'pendingCaptureRequest',
];

export function mergeGamePositions(prev, payload) {
  if (!prev || !Array.isArray(prev.players) || !payload || !payload.positions) return prev;
  if (payload.gameId && prev.id && String(payload.gameId).toUpperCase() !== String(prev.id).toUpperCase()) {
    return prev;
  }

  const byUser = new Map();
  if (Array.isArray(payload.positions)) {
    for (const entry of payload.positions) {
      if (entry?.userId) byUser.set(entry.userId, entry);
    }
  } else if (typeof payload.positions === 'object') {
    for (const [uid, entry] of Object.entries(payload.positions)) {
      if (entry && typeof entry === 'object') {
        byUser.set(entry.userId || uid, entry);
      }
    }
  }

  if (byUser.size === 0 && payload.zoneNow === undefined && payload.proximityBand === undefined) {
    return prev;
  }

  let changed = false;
  const players = prev.players.map((p) => {
    const delta = byUser.get(p.userId);
    if (!delta) return p;

    const patch = {};
    for (const key of POSITION_FIELDS) {
      if (delta[key] !== undefined) {
        patch[key] = delta[key];
      }
    }
    if (delta.livePos === undefined && Number.isFinite(delta.lat) && Number.isFinite(delta.lng)) {
      patch.livePos = {
        ...(p.livePos || {}),
        lat: delta.lat,
        lng: delta.lng,
        ...(Number.isFinite(delta.accuracy) ? { accuracy: delta.accuracy } : {}),
      };
    }

    if (Object.keys(patch).length === 0) return p;
    changed = true;
    return { ...p, ...patch };
  });

  const extra = {};
  if (payload.zoneNow !== undefined) {
    extra.zoneNow = payload.zoneNow;
    changed = true;
  }
  if (payload.proximityBand !== undefined) {
    extra.proximityBand = payload.proximityBand;
    changed = true;
  }

  if (!changed) return prev;
  return {
    ...prev,
    ...extra,
    ...(payload.serverNow !== undefined ? { serverNow: payload.serverNow } : {}),
    players,
  };
}

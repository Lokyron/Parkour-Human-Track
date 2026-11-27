import crypto from 'node:crypto';

export function pushAlert({ game, targets, type, title, body, payload = null, emitToUser }) {
  if (!game || !Array.isArray(targets) || targets.length === 0) return null;
  if (!Array.isArray(game._alerts)) game._alerts = [];

  const uniqueTargets = [...new Set(targets.filter(Boolean))];
  const alert = {
    id: crypto.randomUUID(),
    type,
    title: String(title || '').slice(0, 100),
    body: String(body || '').slice(0, 500),
    payload,
    targets: uniqueTargets,
    acks: {},
    createdAt: Date.now(),
  };

  game._alerts.push(alert);
  if (game._alerts.length > 100) {
    game._alerts = game._alerts.slice(-100);
  }

  if (emitToUser) {
    const wire = toWireAlert(alert);
    for (const uid of uniqueTargets) {
      emitToUser(game.id, uid, 'alert:push', wire);
    }
  }
  return alert;
}

export function ackAlert({ game, alertId, userId }) {
  if (!game || !Array.isArray(game._alerts) || !alertId || !userId) return false;
  const alert = game._alerts.find((a) => a.id === alertId);
  if (!alert || !alert.targets.includes(userId)) return false;
  if (!alert.acks[userId]) {
    alert.acks[userId] = Date.now();
  }
  return true;
}

export function getPendingAlertsForUser(game, userId) {
  if (!game || !Array.isArray(game._alerts) || !userId) return [];
  return game._alerts
    .filter((a) => a.targets.includes(userId) && !a.acks[userId])
    .map(toWireAlert);
}

export function summarizeAlertsForGm(game) {
  if (!game || !Array.isArray(game._alerts)) return [];
  return game._alerts.slice(-15).map((a) => ({
    id: a.id,
    type: a.type,
    title: a.title,
    createdAt: a.createdAt,
    targetsCount: a.targets.length,
    ackedUserIds: Object.keys(a.acks),
  }));
}

function toWireAlert(alert) {
  return {
    id: alert.id,
    type: alert.type,
    title: alert.title,
    body: alert.body,
    payload: alert.payload,
    createdAt: alert.createdAt,
  };
}

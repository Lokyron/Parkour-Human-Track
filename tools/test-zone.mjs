import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
// Règles de zone et traçage, en pur appel de fonction : aucun serveur, aucun réseau.
const root = process.argv[2] || process.cwd();
const tmp = fs.mkdtempSync(path.join(process.argv[3] || os.tmpdir(), 'pht-test-'));
process.env.DATA_DIR = tmp;
const { tickZone, newTrackingState, setPaused, recordTrackPoint, ZONE_DURATIONS, DEFAULT_SETTINGS, mergeSettings } = await import(root + '/server/rules.js');
const { loadStore } = await import(root + '/server/store.js');
const { appendTracePoint, flushTraces, readTracesSync, purgeOldTraces } = await import(root + '/server/traces.js');

const C = { lat: 43.6, lng: 3.88 };
const IN = { lat: C.lat, lng: C.lng };
const OUT = { lat: C.lat + 0.01, lng: C.lng }; // ~1100 m
const mk = () => ({
  id: 'T1', status: 'running', zone: { centerLat: C.lat, centerLng: C.lng, radiusMeters: 300 }, settings: { zoneToleranceMeters: 20 }, players: {},
});
const mkp = () => ({ userId: 'u', lives: 2, outOfZoneCount: 0, ...newTrackingState() });
let t = 1_000_000;
const game = mk(); const p = mkp(); game.players.u = p;
const step = (pos, dt = 1000, fresh = true) => { t += dt; p.livePos = pos; if (fresh) p.lastSeenAt = t; return tickZone(game, p, t); };
const ok = (n) => console.log('OK  ' + n);

p.livePos = IN; p.lastSeenAt = t; tickZone(game, p, t);
assert.deepEqual(step(IN), []); ok('dedans : rien');
assert.deepEqual(step(OUT), ['tier']);
assert.equal(p.zoneTier, 1); assert.equal(p.outOfZoneCount, 1); assert.equal(p.zoneDeadlineAt, t + 45000); ok('sortie -> palier 1, deadline +45 s, outOfZoneCount=1');
let guard = 0; while (p.zoneTier === 1 && guard++ < 100) step(OUT, 1000);
assert.equal(p.zoneTier, 2); assert.equal(p.lives, 1); ok('expiration palier 1 -> palier 2, vie -1 (lives=1)');
assert.equal(p.zoneDeadlineAt - t, 30000);
assert.deepEqual(step(IN), ['safe']); assert.equal(p.zoneDeadlineAt, null); assert.equal(p.zoneTier, 2); ok('retour : zone:safe, deadline=null, palier conservé');
assert.deepEqual(step(OUT), ['tier']);
assert.equal(p.zoneTier, 2); assert.equal(p.zoneDeadlineAt, t + 30000); assert.equal(p.outOfZoneCount, 2); assert.equal(p.lives, 1); ok('ressortie : chrono rechargé à plein (30 s), count=2, pas de vie de plus');

// gel : le décompte n'avance jamais sur une position périmée.
// Le seuil de gel (15 s) est plus court que le plus court palier (20 s au palier 3) :
// un joueur qui perd le signal au palier 2 ou 3 ne doit pas être éliminé sur du vieux GPS.
{
  const f = mkp(); const gf = mk(); gf.players.f = f; let ft = 9_000_000;
  const fstep = (pos, dt, fresh) => { ft += dt; f.livePos = pos; if (fresh) f.lastSeenAt = ft; return tickZone(gf, f, ft); };
  fstep(IN, 0, true); fstep(OUT, 1000, true); assert.equal(f.zoneTier, 1);

  // Positions fraîches : l'escalade fonctionne normalement.
  let evs = [];
  for (let i = 0; i < 50; i++) evs.push(...fstep(OUT, 1000, true));
  assert.equal(f.zoneTier, 2); assert.equal(f.lives, 1); assert.ok(evs.includes('tier'));
  assert.equal(f.zoneFrozen, false);
  ok('positions fraîches : palier 1 -> 2 à 45 s, pas de gel');

  // Plus aucune position : gel au bout de 15 s, et plus jamais d'escalade.
  for (let i = 0; i < 20; i++) fstep(OUT, 1000, false);
  assert.equal(f.zoneFrozen, true); assert.equal(f.zoneTier, 2);
  ok('signal perdu : gel à 15 s, palier figé');

  const dl = f.zoneDeadlineAt;
  for (let i = 0; i < 360; i++) fstep(OUT, 1000, false);
  assert.equal(f.zoneTier, 2); assert.equal(f.eliminated, undefined);
  assert.ok(f.zoneDeadlineAt >= dl + 360000 - 1000, "deadline repoussée d'autant");
  ok('6 min hors signal : personne éliminé, deadline repoussée');

  const e2 = fstep(OUT, 1000, true);
  assert.equal(f.zoneFrozen, false); assert.deepEqual(e2, ['tier']);
  ok('retour du signal : dégel notifié');
}

// Un joueur déjà au palier 3 ne meurt pas d'une perte de signal : c'était le trou du contrat v1.
{
  const g3 = mk(); const q = mkp(); g3.players.q = q; let qt = 5_000_000;
  const qstep = (pos, dt, fresh) => { qt += dt; q.livePos = pos; if (fresh) q.lastSeenAt = qt; return tickZone(g3, q, qt); };
  qstep(IN, 0, true);
  let guard3 = 0;
  while (q.zoneTier < 3 && guard3++ < 200) qstep(OUT, 1000, true);
  assert.equal(q.zoneTier, 3);
  for (let i = 0; i < 300; i++) qstep(OUT, 1000, false);
  assert.equal(q.eliminated, undefined);
  assert.equal(q.zoneFrozen, true);
  ok('palier 3 sans signal : sursis gelé, pas d\'élimination');
}

// pause de détresse
for (let i = 0; i < 10; i++) step(OUT); // 10 s écoulées : il reste 20 s
const remaining = p.zoneDeadlineAt - t; assert.ok(remaining > 0 && remaining < 30000, String(remaining));
setPaused(p, true, t); assert.equal(p.zoneDeadlineAt, null);
for (let i = 0; i < 200; i++) assert.deepEqual(step(OUT), []);
assert.equal(p.zoneTier, 2); ok('pause : aucun avancement du palier');
t += 120000; setPaused(p, false, t); assert.equal(p.zoneDeadlineAt, t + remaining); assert.ok(p.zoneDeadlineAt - t < ZONE_DURATIONS[2]); ok('levée de pause : temps restant restitué, pas rechargé à plein');

// palier 2 -> 3 -> élimination
guard = 0; while (p.zoneTier === 2 && guard++ < 100) step(OUT);
assert.equal(p.zoneTier, 3); assert.equal(p.zoneDeadlineAt - t, 20000); ok('palier 2 -> 3, deadline +20 s');
guard = 0; let last = []; while (!p.eliminated && guard++ < 100) last = step(OUT);
assert.deepEqual(last, ['eliminated']); assert.equal(p.eliminationReason, 'zone'); assert.equal(p.zoneTier, 0); assert.equal(p.zoneDeadlineAt, null); ok('palier 3 expiré -> eliminé (zone), palier/deadline remis à zéro');

// redémarrage avec deadline expirée
const dir = fs.mkdtempSync(path.join(process.argv[3] || os.tmpdir(), 'pht-restart-'));
const g2 = { id: 'R1', status: 'running', zone: game.zone, settings: game.settings, players: { u: { ...mkp(), outOfZone: true, zoneTier: 3, zoneDeadlineAt: 5, livePos: OUT, lastSeenAt: 1 } }, createdAt: 1 };
fs.writeFileSync(path.join(dir, 'data.json'), JSON.stringify({ users: [], games: { R1: g2 } }));
const code = `process.env.DATA_DIR=${JSON.stringify(dir)};const {loadStore}=await import(${JSON.stringify(root + '/server/store.js')});const s=loadStore();console.log(JSON.stringify(s.games.R1.players.u));`;
const { execFileSync } = await import('node:child_process');
const loaded = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', code], { encoding: 'utf-8' }).trim());
assert.equal(loaded.zoneDeadlineAt, null); assert.equal(loaded.zoneTier, 3); ok('redémarrage : deadline expirée -> null, palier 3 conservé');
const q = { ...loaded, livePos: OUT, lastSeenAt: t, eliminated: false }; const g3 = { ...g2, players: { u: q } };
assert.deepEqual(tickZone(g3, q, t), ['tier']); assert.equal(q.zoneDeadlineAt, t + 20000); assert.equal(q.eliminated, false); ok('après redémarrage : pas d\'élimination, chrono rechargé à la reprise de position');

// tracé et stats
const g4 = mk(); const r = mkp(); g4.players.r = r;
let n = 5_000_000;
const pts = [[IN, 0], [IN, 5000], [{ lat: C.lat + 0.0003, lng: C.lng }, 5000], [{ lat: C.lat + 0.0003, lng: C.lng }, 2000], [{ lat: C.lat + 0.0006, lng: C.lng }, 5000]];
let kept = 0; for (const [pos, dt] of pts) { n += dt; const pt = recordTrackPoint(g4, r, pos, n, false); if (pt) { kept++; appendTracePoint('T1', 'r', pt); } }
assert.equal(kept, 4); assert.equal(r.traceCount, 4);
assert.equal(r.stats.stillMs, 5000); assert.ok(r.stats.distanceM > 60 && r.stats.distanceM < 70, String(r.stats.distanceM)); assert.ok(r.stats.topSpeedKmh > 0 && r.stats.topSpeedKmh <= 45);
flushTraces(); const back = readTracesSync('T1'); assert.equal(back.r.length, 4);
ok('tracé : point < 4,5 s ignoré, stats still/moving/distance cohérentes, relecture JSONL');

// reprise après écriture partielle : pas de doublon, pas de lignes collées ; purge des orphelins
{
  const f = path.join(tmp, 'traces', 'T1.jsonl');
  fs.appendFileSync(f, '{"u":"r","t":1,"lat":4'); // écriture interrompue
  appendTracePoint('T1', 'r', { t: n + 1, lat: 1, lng: 2 }); appendTracePoint('T1', 'r', { t: n + 1, lat: 1, lng: 2 });
  flushTraces(); assert.equal(readTracesSync('T1').r.length, 5);
  const orphan = path.join(tmp, 'traces', 'ZZ9.jsonl'); fs.writeFileSync(orphan, '');
  const old = new Date(Date.now() - 400 * 24 * 3600 * 1000); fs.utimesSync(orphan, old, old);
  assert.equal(purgeOldTraces({ T1: { id: 'T1', status: 'running' } }), 1); assert.ok(!fs.existsSync(orphan)); assert.ok(fs.existsSync(f));
  ok('tracé : ligne partielle isolée, doublon (userId,t) ignoré, orphelin ancien purgé');
}

// réglages Vague 2 (autoRevealStats, enableComms)
{
  assert.equal(DEFAULT_SETTINGS.autoRevealStats, false);
  assert.equal(DEFAULT_SETTINGS.enableComms, false);
  const s1 = mergeSettings({}, { autoRevealStats: true, enableComms: true });
  assert.equal(s1.autoRevealStats, true);
  assert.equal(s1.enableComms, true);
  const s2 = mergeSettings(s1, { autoRevealStats: 'oui', enableComms: 0 });
  assert.equal(s2.autoRevealStats, true);
  assert.equal(s2.enableComms, true);
  const s3 = mergeSettings(s1, { autoRevealStats: false, enableComms: false });
  assert.equal(s3.autoRevealStats, false);
  assert.equal(s3.enableComms, false);
  ok('réglages Vague 2 : DEFAULT_SETTINGS et mergeSettings (autoRevealStats, enableComms)');
}
console.log('TOUS LES TESTS PASSENT');

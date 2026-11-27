// Vérifie la table de routage de dist/sw.js dans un faux environnement de service worker.
import fs from 'node:fs';
import vm from 'node:vm';

const code = fs.readFileSync('dist/sw.js', 'utf-8');
const listeners = {};
const cacheStore = new Map();

function fakeCache(name) {
  if (!cacheStore.has(name)) cacheStore.set(name, new Map());
  const m = cacheStore.get(name);
  return {
    addAll: async (urls) => urls.forEach((u) => m.set(u, { url: u })),
    match: async (req) => m.get(typeof req === 'string' ? req : req.url) || undefined,
    put: async (req, res) => m.set(typeof req === 'string' ? req : req.url, res),
    keys: async () => [...m.keys()].map((u) => ({ url: u })),
    delete: async (k) => m.delete(typeof k === 'string' ? k : k.url),
  };
}

const sandbox = {
  self: {
    location: { origin: 'https://chase.lokyron.fr' },
    addEventListener: (t, fn) => { (listeners[t] ||= []).push(fn); },
    skipWaiting: () => {},
    clients: { claim: async () => {} },
  },
  caches: {
    open: async (n) => fakeCache(n),
    keys: async () => [...cacheStore.keys()],
    delete: async (n) => cacheStore.delete(n),
  },
  fetch: async (req) => ({ ok: true, type: 'basic', clone: () => ({}), _from: 'network', url: req.url || req }),
  Response: { error: () => ({ _from: 'error' }) },
  URL,
  console,
};
sandbox.self.self = sandbox.self;
vm.createContext(sandbox);
vm.runInContext(code, sandbox);

function dispatchFetch(url, { mode = 'no-cors', method = 'GET' } = {}) {
  let responded = null;
  const event = {
    request: { url, method, mode },
    respondWith: (p) => { responded = p; },
    waitUntil: () => {},
  };
  for (const fn of listeners.fetch || []) fn(event);
  return responded;
}

const cases = [
  ['https://chase.lokyron.fr/api/health', {}, false, 'API jamais interceptée'],
  ['https://chase.lokyron.fr/api/capture', { method: 'POST' }, false, 'POST API jamais intercepté'],
  ['https://chase.lokyron.fr/socket.io/?EIO=4', {}, false, 'Socket.IO jamais intercepté'],
  ['https://chase.lokyron.fr/', { mode: 'navigate' }, true, 'navigation servie'],
  ['https://chase.lokyron.fr/?join=ABCD', { mode: 'navigate' }, true, 'deep link QR servi'],
  ['https://chase.lokyron.fr/assets/index-abc.js', {}, true, 'asset versionné servi'],
  ['https://chase.lokyron.fr/icon-192.png', {}, true, 'icône précachée servie'],
  ['https://a.tile.openstreetmap.org/12/1/1.png', {}, true, 'tuile OSM servie'],
  ['https://server.arcgisonline.com/ArcGIS/rest/x/1/1/1', {}, true, 'tuile ArcGIS servie'],
  ['https://evil.example/track.js', {}, false, 'tiers ignoré'],
];

let fail = 0;
for (const [url, opts, shouldHandle, label] of cases) {
  const r = dispatchFetch(url, opts);
  const handled = r !== null;
  const ok = handled === shouldHandle;
  if (!ok) fail++;
  console.log(`${ok ? 'OK  ' : 'ECHEC'} ${label.padEnd(30)} ${handled ? 'intercepté' : 'laissé passer'}`);
}

// L'installation précache bien la coquille.
const install = { waitUntil: (p) => p };
for (const fn of listeners.install || []) fn(install);
await new Promise((r) => setTimeout(r, 50));
const shell = [...cacheStore.keys()].find((k) => k.startsWith('pht-shell-'));
const n = shell ? cacheStore.get(shell).size : 0;
console.log(`${n >= 6 ? 'OK  ' : 'ECHEC'} précache install${' '.repeat(18)}${n} fichiers`);
if (n < 6) fail++;

process.exit(fail ? 1 : 0);

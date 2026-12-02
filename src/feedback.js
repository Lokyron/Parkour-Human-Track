// Retour haptique et sonore.
//
// Le joueur court avec le téléphone en poche : il ne regarde pas l'écran. Une vibration
// le prévient qu'il se passe quelque chose.
//
// Limite à connaître : l'API Vibration n'existe pas sur iOS. Aucun iPhone ne vibrera
// depuis une page web, quoi qu'on fasse. D'où le bip de repli, et surtout la règle
// suivante : une information vitale doit **toujours** être portée par l'écran aussi.

const STORAGE_KEY = 'pht:feedback';

// Motifs de vibration, en millisecondes (vibre, pause, vibre…).
const PATTERNS = {
  'zone-1': [200],
  'zone-2': [100, 80, 100, 80, 100],
  'zone-3': [400, 120, 400],
  'zone-safe': [100, 60, 140],
  eliminated: [600],
  'eliminated-admin': [450, 100, 450],
  'eliminated-zone': [500, 120, 500],
  capture: [180, 70, 180],
  captured: [300, 100, 300],
  infected: [300, 90, 180, 90, 360],
  'role-changed': [140, 70, 220],
  reinstated: [120, 60, 120, 60, 220],
  'reinstated-other': [150, 80, 150],
  'zone-shrink': [250, 80, 250],
  'zone-changed': [180, 80, 180],
  'gm-announce': [160, 80, 160, 80, 160],
  'game-start': [140, 70, 140, 70, 240],
  'game-paused': [260, 120, 260, 120, 420],
  'game-resumed': [140, 80, 220],
  'hunt-start': [220, 80, 220, 80, 320],
  'game-end': [260, 100, 260, 100, 400],
  'player-beacon': [100, 60, 100],
  'player-unreachable': [200, 100, 200],
  extracted: [120, 60, 120],
  ping: [80],
  help: [150, 100, 150],
  sos: [120, 80, 120, 80, 320, 80, 320],
  'boost-pickup': [90, 50, 140],
  'boost-use': [120, 50, 120, 50, 180],
  'boost-malus': [260, 80, 340],
  siren: [220, 80, 220, 80, 220],
};

// Bips de retour : [fréquence Hz, durée ms] répétés. Plus c'est grave et long, plus c'est sérieux.
const TONES = {
  'zone-1': [[880, 140]],
  'zone-2': [[740, 120], [740, 120], [740, 120]],
  'zone-3': [[520, 260], [400, 320]],
  'zone-safe': [[660, 100], [880, 140]],
  eliminated: [[320, 500]],
  'eliminated-admin': [[320, 350], [260, 400]],
  'eliminated-zone': [[360, 300], [260, 420]],
  capture: [[780, 140], [980, 180]],
  captured: [[520, 220], [380, 320]],
  infected: [[440, 180], [340, 220], [260, 300]],
  'role-changed': [[580, 120], [840, 180]],
  reinstated: [[660, 120], [880, 120], [1100, 180]],
  'reinstated-other': [[720, 140], [880, 160]],
  'zone-shrink': [[540, 180], [440, 220]],
  'zone-changed': [[620, 160], [740, 160]],
  'gm-announce': [[760, 140], [760, 140], [920, 180]],
  'game-start': [[520, 110], [660, 110], [880, 180]],
  'game-paused': [
    { freq: 780, ms: 160, gain: 0.22 },
    { freq: 580, ms: 160, delay: 180, gain: 0.22 },
    { freq: 420, ms: 320, delay: 360, gain: 0.24 },
  ],
  'game-resumed': [
    { freq: 520, ms: 130, gain: 0.2 },
    { freq: 780, ms: 220, delay: 150, gain: 0.22 },
  ],
  'hunt-start': [[660, 140], [880, 140], [1040, 220]],
  'game-end': [[880, 160], [660, 160], [520, 280]],
  'player-beacon': [[980, 90], [1180, 110]],
  'player-unreachable': [[520, 160], [420, 200]],
  extracted: [[880, 110], [1180, 160]],
  ping: [[1040, 70]],
  help: [[600, 140], [600, 140]],
  sos: [[660, 130], [660, 130], [880, 220], [660, 130]],
  'boost-pickup': [[740, 90], [980, 130]],
  'boost-use': [[660, 90], [880, 90], [1180, 160]],
  'boost-malus': [[480, 180], [310, 280]],
  siren: [[960, 180], [680, 180], [960, 180], [680, 180]],
};

export function isEnabled() {
  try {
    return localStorage.getItem(STORAGE_KEY) !== 'off';
  } catch {
    return true; // navigation privée : on garde le retour actif
  }
}

export function setEnabled(on) {
  try {
    localStorage.setItem(STORAGE_KEY, on ? 'on' : 'off');
  } catch {
    // tant pis, le réglage ne survivra pas au rechargement
  }
}

export function canVibrate() {
  return typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';
}

let audioCtx = null;

// Les navigateurs n'autorisent le son qu'après un geste de l'utilisateur. On vérifie
// l'état réel du contexte à chaque appel pour pouvoir le réveiller après une mise en veille (iOS).
export function unlockAudio() {
  try {
    if (typeof window === 'undefined') return;
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    const isNew = !audioCtx || audioCtx.state === 'closed';
    if (isNew) {
      audioCtx = new Ctx();
    }
    if (!isNew && audioCtx.state === 'running') return;
    if (audioCtx.state !== 'running' && typeof audioCtx.resume === 'function') {
      audioCtx.resume().catch(() => {});
    }
    // Safari iOS exige la lecture d'un buffer (même silencieux d'un sample) dans un geste utilisateur.
    const buffer = audioCtx.createBuffer(1, 1, audioCtx.sampleRate || 22050);
    const source = audioCtx.createBufferSource();
    source.buffer = buffer;
    source.connect(audioCtx.destination);
    source.start(0);
  } catch {
    // silencieux : l'audio reste optionnel
  }
}

function scheduleTones(tones) {
  if (!audioCtx || audioCtx.state !== 'running') return;
  const baseAt = audioCtx.currentTime;
  let seqAt = baseAt;
  for (const tone of tones) {
    const isTuple = Array.isArray(tone);
    const freq = isTuple ? tone[0] : tone.freq;
    const ms = isTuple ? tone[1] : tone.ms;
    const peakGain = isTuple ? 0.12 : (tone.gain ?? 0.12);
    const at = isTuple || tone.delay == null ? seqAt : baseAt + tone.delay / 1000;
    const dur = Math.max(0.03, ms / 1000);
    const attack = Math.min(0.012, dur * 0.25);
    const releaseStart = Math.max(attack, dur - 0.02);
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    // Attaque et chute courtes : sans elles, le son claque.
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(peakGain, at + attack);
    gain.gain.setValueAtTime(peakGain, at + releaseStart);
    gain.gain.linearRampToValueAtTime(0, at + dur);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(at);
    osc.stop(at + dur);
    if (isTuple || tone.delay == null) {
      seqAt = at + dur + 0.05;
    }
  }
}

function playTones(tones) {
  if (!audioCtx) return;
  if (audioCtx.state === 'running') {
    scheduleTones(tones);
    return;
  }
  const startedAt = Date.now();
  audioCtx.resume?.()
    .then(() => {
      // N'exécuter que si le réveil est quasi immédiat (geste utilisateur récent, pas un vieux bip différé).
      if (audioCtx && audioCtx.state === 'running' && Date.now() - startedAt < 500) {
        scheduleTones(tones);
      }
    })
    .catch(() => {});
}

/**
 * Signale un événement au joueur sans qu'il ait à regarder l'écran.
 * Joue vibration ET son ensemble lorsqu'ils sont disponibles.
 * Ne remplace jamais l'affichage : c'est un rappel, pas le message.
 */
export function buzz(kind, { critical = false } = {}) {
  if (!critical && !isEnabled()) return;

  const pattern = PATTERNS[kind];
  if (pattern && canVibrate()) {
    try {
      navigator.vibrate(pattern);
    } catch {
      // silencieux : la vibration reste optionnelle
    }
  }

  if (TONES[kind]) {
    try {
      playTones(TONES[kind]);
    } catch {
      // silencieux : aucun retour n'est jamais bloquant
    }
  }
}

export function stopBuzz() {
  if (canVibrate()) {
    try {
      navigator.vibrate(0);
    } catch {
      // ignore
    }
  }
}

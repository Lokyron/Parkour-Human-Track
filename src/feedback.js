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
  eliminated: [600],
  'eliminated-admin': [450, 100, 450],
  capture: [180, 70, 180],
  captured: [300, 100, 300],
  reinstated: [120, 60, 120, 60, 220],
  'reinstated-other': [150, 80, 150],
  'zone-shrink': [250, 80, 250],
  'zone-changed': [180, 80, 180],
  'gm-announce': [160, 80, 160, 80, 160],
  extracted: [120, 60, 120],
  ping: [80],
  help: [150, 100, 150],
};

// Bips de repli : [fréquence Hz, durée ms] répétés. Plus c'est grave et long, plus c'est sérieux.
const TONES = {
  'zone-1': [[880, 140]],
  'zone-2': [[740, 120], [740, 120], [740, 120]],
  'zone-3': [[520, 260], [400, 320]],
  eliminated: [[320, 500]],
  'eliminated-admin': [[320, 350], [260, 400]],
  capture: [[780, 140], [980, 180]],
  captured: [[520, 220], [380, 320]],
  reinstated: [[660, 120], [880, 120], [1100, 180]],
  'reinstated-other': [[720, 140], [880, 160]],
  'zone-shrink': [[540, 180], [440, 220]],
  'zone-changed': [[620, 160], [740, 160]],
  'gm-announce': [[760, 140], [760, 140], [920, 180]],
  extracted: [[880, 110], [1180, 160]],
  ping: [[1040, 70]],
  help: [[600, 140], [600, 140]],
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
let audioReady = false;

// Les navigateurs n'autorisent le son qu'après un geste de l'utilisateur. On débloque
// le contexte audio au premier contact, une fois pour toutes.
export function unlockAudio() {
  if (audioReady) return;
  try {
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    audioCtx = audioCtx || new Ctx();
    if (audioCtx.state === 'suspended') audioCtx.resume().catch(() => {});
    audioReady = true;
  } catch {
    audioReady = false;
  }
}

function playTones(tones) {
  if (!audioCtx || audioCtx.state !== 'running') return;
  let at = audioCtx.currentTime;
  for (const [freq, ms] of tones) {
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = 'square';
    osc.frequency.value = freq;
    // Attaque et chute courtes : sans elles, le son claque.
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(0.12, at + 0.012);
    gain.gain.setValueAtTime(0.12, at + ms / 1000 - 0.02);
    gain.gain.linearRampToValueAtTime(0, at + ms / 1000);
    osc.connect(gain).connect(audioCtx.destination);
    osc.start(at);
    osc.stop(at + ms / 1000);
    at += ms / 1000 + 0.05;
  }
}

/**
 * Signale un événement au joueur sans qu'il ait à regarder l'écran.
 * Ne remplace jamais l'affichage : c'est un rappel, pas le message.
 */
export function buzz(kind, { critical = false } = {}) {
  if (!critical && !isEnabled()) return;

  const pattern = PATTERNS[kind];
  let vibrated = false;
  if (pattern && canVibrate()) {
    try {
      vibrated = navigator.vibrate(pattern);
    } catch {
      vibrated = false;
    }
  }

  // Pas de vibration possible (iPhone, ou refus du navigateur) : on tente le bip.
  if (!vibrated && TONES[kind]) {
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

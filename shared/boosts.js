// Source unique de vérité pour le catalogue des Boosts & Malus (partagée client & serveur).

export const BOOST_CATALOG = {
  ghost: {
    kind: 'ghost',
    category: 'bonus',
    role: 'hunted',
    label: 'Brouilleur',
    emoji: '👻',
    desc: 'Annule ton prochain ping GPS.',
    hint: 'Invisible aux prochains pings',
  },
  decoy: {
    kind: 'decoy',
    category: 'bonus',
    role: 'hunted',
    label: 'Leurre',
    emoji: '🎭',
    desc: 'Pose un faux ping de chassé ici pendant 60 s.',
    hint: 'Pose une fausse position',
  },
  radar_reverse: {
    kind: 'radar_reverse',
    category: 'bonus',
    role: 'hunted',
    label: '6e Sens',
    emoji: '📡',
    desc: 'Révèle les chasseurs en direct pendant 15 s.',
    hint: 'Révèle les adversaires',
  },
  zone_shield: {
    kind: 'zone_shield',
    category: 'bonus',
    role: 'hunted',
    label: 'Passe-muraille',
    emoji: '🛡️',
    desc: 'Gèle ton chrono hors-zone pendant 45 s.',
    hint: 'Protège hors zone',
  },
  quick_scan: {
    kind: 'quick_scan',
    category: 'bonus',
    role: 'hunter',
    label: 'Scan Rapide',
    emoji: '🔍',
    desc: 'Déclenche un ping immédiat sur les chassés.',
    hint: 'Scan immédiat',
  },
  compass: {
    kind: 'compass',
    category: 'bonus',
    role: 'hunter',
    label: 'Piste Chaude',
    emoji: '🧭',
    desc: 'Indique distance et cap du chassé le plus proche (20 s).',
    hint: 'Indique la direction cible',
  },
  spotlight: {
    kind: 'spotlight',
    category: 'malus',
    role: 'any',
    label: 'Balise Active',
    emoji: '🔦',
    desc: 'Révèle ta position GPS en direct pendant 25 s.',
    hint: 'Expose la position en direct',
  },
  blackout: {
    kind: 'blackout',
    category: 'malus',
    role: 'any',
    label: 'Blackout Radar',
    emoji: '🌑',
    desc: 'Masque la carte et les pings pendant 20 s.',
    hint: 'Brouille la carte',
  },
  siren: {
    kind: 'siren',
    category: 'malus',
    role: 'any',
    label: 'Sirène',
    emoji: '🚨',
    desc: 'Fait sonner une alerte sonore sur ton téléphone (10 s).',
    hint: 'Déclenche une alerte sonore',
  },
};

export const BOOST_ITEMS = Object.values(BOOST_CATALOG);

export const BOOST_LABELS = Object.fromEntries(
  BOOST_ITEMS.map((item) => [item.kind, item.label])
);

export const BOOST_EMOJI = Object.fromEntries(
  BOOST_ITEMS.map((item) => [item.kind, item.emoji])
);

export const BOOST_GROUPS = [
  {
    category: 'bonus',
    label: 'Bonus',
    headingClass: 'text-emerald-300',
    activeClass: 'btn-primary',
    idleClass: 'btn-ghost',
  },
  {
    category: 'malus',
    label: 'Malus',
    headingClass: 'text-rose-300',
    activeClass: 'btn-danger',
    idleClass: 'btn-ghost',
  },
];

export const PRESET_AVATARS = [
  { id: 'ghost', label: 'Spectre', glyph: '👻', ring: 'border-cyan/60 bg-cyan/15 text-cyan' },
  { id: 'viper', label: 'Vipère', glyph: '🐍', ring: 'border-emerald-400/60 bg-emerald-500/15 text-emerald-300' },
  { id: 'falcon', label: 'Faucon', glyph: '🦅', ring: 'border-sky-400/60 bg-sky-500/15 text-sky-300' },
  { id: 'phantom', label: 'Ombre', glyph: '🥷', ring: 'border-violet/60 bg-violet/15 text-violet' },
  { id: 'cyber', label: 'Cyber', glyph: '🤖', ring: 'border-magenta/60 bg-magenta/15 text-magenta' },
  { id: 'scout', label: 'Éclaireur', glyph: '🧭', ring: 'border-amber-400/60 bg-amber-500/15 text-amber-300' },
  { id: 'radar', label: 'Radar', glyph: '📡', ring: 'border-cyan/60 bg-cyan/15 text-cyan' },
  { id: 'nova', label: 'Nova', glyph: '⚡', ring: 'border-danger/60 bg-danger/15 text-danger' },
];

export function getAvatar(avatarId) {
  return PRESET_AVATARS.find((a) => a.id === avatarId) || PRESET_AVATARS[0];
}

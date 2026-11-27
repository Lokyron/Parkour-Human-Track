import { getAvatar, PRESET_AVATARS } from '../avatars.js';

export function AvatarBadge({ avatarId, size = 'md', guest = false, initials = '?' }) {
  const dims =
    size === 'sm' ? 'w-7 h-7 text-sm rounded-lg'
      : size === 'lg' ? 'w-12 h-12 text-2xl rounded-2xl'
        : 'w-10 h-10 text-lg rounded-xl';

  if (guest) {
    return (
      <div
        className={`${dims} border border-cyan/40 bg-cyan/15 text-cyan font-tech font-bold flex items-center justify-center shrink-0 select-none`}
        title="Invité"
      >
        {String(initials || '?').slice(0, 2).toUpperCase()}
      </div>
    );
  }

  const av = getAvatar(avatarId);

  return (
    <div
      className={`${dims} ${av.ring} border flex items-center justify-center shrink-0 select-none overflow-hidden`}
      title={av.label}
    >
      {av.src ? (
        <img src={av.src} alt={av.label} className="w-full h-full object-cover" />
      ) : (
        <span aria-hidden="true">{av.glyph}</span>
      )}
    </div>
  );
}

export function AvatarPicker({ value, onChange }) {
  return (
    <div className="grid grid-cols-4 gap-2">
      {PRESET_AVATARS.map((av) => {
        const active = value === av.id;
        return (
          <button
            key={av.id}
            type="button"
            onClick={() => onChange(av.id)}
            className={`p-2 rounded-xl border flex flex-col items-center gap-1 cursor-pointer transition-all ${
              active
                ? `${av.ring} ring-2 ring-cyan/60 scale-[1.03]`
                : 'border-violet/25 bg-deep/50 text-muted hover:border-cyan/40'
            }`}
          >
            {av.src ? (
              <img src={av.src} alt={av.label} className="w-8 h-8 rounded-lg object-cover" />
            ) : (
              <span className="text-xl leading-none">{av.glyph}</span>
            )}
            <span className="text-[10px] font-medium truncate w-full text-center">{av.label}</span>
          </button>
        );
      })}
    </div>
  );
}

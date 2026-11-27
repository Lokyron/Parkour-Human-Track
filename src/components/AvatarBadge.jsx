import { getAvatar, PRESET_AVATARS } from '../avatars.js';

export function AvatarBadge({ avatarId, size = 'md' }) {
  const av = getAvatar(avatarId);
  const dims =
    size === 'sm' ? 'w-7 h-7 text-sm rounded-lg'
      : size === 'lg' ? 'w-12 h-12 text-2xl rounded-2xl'
        : 'w-10 h-10 text-lg rounded-xl';

  return (
    <div
      className={`${dims} ${av.ring} border flex items-center justify-center shrink-0 select-none`}
      title={av.label}
    >
      <span aria-hidden="true">{av.glyph}</span>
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
            <span className="text-xl leading-none">{av.glyph}</span>
            <span className="text-[10px] font-medium truncate w-full text-center">{av.label}</span>
          </button>
        );
      })}
    </div>
  );
}

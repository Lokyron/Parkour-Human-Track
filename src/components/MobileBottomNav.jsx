import { Home, LogIn, PlusCircle, User } from 'lucide-react';

export default function MobileBottomNav({ activeTab, isOrganizer, isGuest, onSelect }) {
  const items = [
    { id: 'home', label: 'Accueil', icon: Home },
    { id: 'join', label: 'Rejoindre', icon: LogIn },
    ...(isOrganizer ? [{ id: 'create', label: 'Nouvelle', icon: PlusCircle }] : []),
    ...(!isGuest ? [{ id: 'account', label: 'Compte', icon: User }] : []),
  ];

  return (
    <nav
      aria-label="Navigation principale"
      className="md:hidden fixed bottom-0 inset-x-0 z-[1500] bg-[#090b16]/95 border-t border-violet/35 backdrop-blur-md grid"
      style={{
        gridTemplateColumns: `repeat(${items.length}, minmax(0, 1fr))`,
        paddingBottom: 'env(safe-area-inset-bottom, 4px)',
      }}
    >
      {items.map((item) => {
        const Icon = item.icon;
        const active = activeTab === item.id;
        return (
          <button
            key={item.id}
            type="button"
            onClick={() => onSelect(item.id)}
            className={`relative py-2.5 px-1 flex flex-col items-center justify-center gap-1 min-h-[60px] text-[11px] font-semibold cursor-pointer transition-colors ${
              active ? 'text-cyan' : 'text-muted hover:text-ink'
            }`}
          >
            {active && (
              <span
                aria-hidden="true"
                className="absolute top-0 left-[22%] right-[22%] h-[2.5px] rounded-full bg-gradient-to-r from-cyan to-violet shadow-[0_0_10px_var(--cyan)]"
              />
            )}
            <Icon className="w-5 h-5" />
            <span>{item.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

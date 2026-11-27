import { Compass, MapPin, QrCode, Radio, Shield, Flag } from 'lucide-react';
import AnimatedBg from './AnimatedBg.jsx';

const FEATURES = [
  {
    icon: MapPin,
    title: 'Zone qui se resserre',
    text: 'Le périmètre de jeu se réduit par paliers. Sortir de la zone coûte une vie après le compte à rebours.',
    tone: 'text-cyan',
  },
  {
    icon: Radio,
    title: 'Ping des chassés',
    text: 'Les chasseurs se voient en continu. La position des chassés n’apparaît qu’à intervalles réguliers.',
    tone: 'text-violet',
  },
  {
    icon: QrCode,
    title: 'Capture par QR code',
    text: 'Un chasseur capture un chassé en scannant le QR code personnel affiché sur son téléphone.',
    tone: 'text-danger',
  },
  {
    icon: Flag,
    title: 'Point d’extraction et Game Master',
    text: 'Un point d’extraction s’ouvre en fin de partie. Un Game Master peut suivre et arbitrer la session en direct.',
    tone: 'text-cyan',
  },
];

export default function LandingScreen({ onSelectMode }) {
  return (
    <div className="relative min-h-screen flex flex-col">
      <AnimatedBg />

      <main className="relative z-10 flex-1 w-full max-w-2xl mx-auto px-4 py-10 flex flex-col justify-between gap-10">
        <section className="text-center pt-4 space-y-5">
          <div className="inline-flex items-center justify-center w-14 h-14 rounded-2xl bg-cyan/10 border border-cyan/30 text-cyan">
            <Compass className="w-7 h-7" />
          </div>

          <div className="space-y-2">
            <h1 className="brand-title font-display text-3xl sm:text-4xl font-bold tracking-tight">
              Parkour Human Track
            </h1>
            <p className="text-sm sm:text-base text-muted max-w-md mx-auto">
              Une chasse à l’homme géolocalisée pour animer des ateliers de parkour en ville.
            </p>
          </div>

          <div className="flex flex-col sm:flex-row gap-3 max-w-md mx-auto pt-2">
            <button
              type="button"
              onClick={() => onSelectMode('register')}
              className="btn-cyber btn-primary flex-1 min-h-12"
            >
              Créer un compte
            </button>
            <button
              type="button"
              onClick={() => onSelectMode('login')}
              className="btn-cyber btn-ghost flex-1 min-h-12"
            >
              Se connecter
            </button>
          </div>

          <div className="pt-1">
            <button
              type="button"
              onClick={() => onSelectMode('guest')}
              className="text-xs text-cyan hover:underline cursor-pointer min-h-9 px-3"
            >
              Rejoindre une partie en invité (sans compte)
            </button>
            <p className="text-[11px] text-muted max-w-sm mx-auto mt-1">
              Un compte est requis pour organiser une partie, être Game Master et conserver l’historique de tes parties.
            </p>
          </div>
        </section>

        <section className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {FEATURES.map((item) => {
            const Icon = item.icon;
            return (
              <div key={item.title} className="panel p-4 space-y-2">
                <div className="flex items-center gap-2">
                  <Icon className={`w-4 h-4 shrink-0 ${item.tone}`} />
                  <h2 className="font-display text-sm font-semibold tracking-wide text-ink">
                    {item.title}
                  </h2>
                </div>
                <p className="text-xs text-muted leading-relaxed">{item.text}</p>
              </div>
            );
          })}
        </section>

        <footer className="text-center pt-2 pb-4">
          <button
            type="button"
            onClick={() => onSelectMode('admin')}
            className="inline-flex items-center justify-center gap-1.5 text-xs text-muted hover:text-violet min-h-10 px-3 cursor-pointer"
          >
            <Shield className="w-3.5 h-3.5" /> Accès de secours organisateur
          </button>
        </footer>
      </main>
    </div>
  );
}

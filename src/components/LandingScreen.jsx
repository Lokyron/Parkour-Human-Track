import AnimatedBg from './AnimatedBg.jsx';
import HumanTrackLogo from './HumanTrackLogo.jsx';

const FEATURES = [
  {
    tag: '01 // Périmètre',
    title: 'Zone qui se resserre',
    text: 'La zone se réduit par paliers. Sortir du périmètre déclenche un compte à rebours avant la perte d’une vie.',
    tone: 'text-cyan',
  },
  {
    tag: '02 // Furtivité',
    title: 'Ping des chassés',
    text: 'Les chasseurs partagent leur position en continu. Les cibles n’apparaissent sur le radar qu’à intervalles réguliers.',
    tone: 'text-violet',
  },
  {
    tag: '03 // Capture',
    title: 'Capture par QR code',
    text: 'Approchez la cible et scannez son QR code personnel pour valider la capture et alerter toute la partie.',
    tone: 'text-danger',
  },
  {
    tag: '04 // Commandement',
    title: 'Game Master et radio',
    text: 'Poste de pilotage bureau ou mobile avec talkie-walkie WebRTC, vidéo à la demande et point d’extraction.',
    tone: 'text-cyan',
  },
];

export default function LandingScreen({ onSelectMode, onOpenLegal }) {
  return (
    <div className="relative min-h-screen flex flex-col">
      <AnimatedBg />

      <div className="relative z-10 w-full max-w-[1320px] mx-auto px-4 sm:px-7 py-5 pb-12 min-h-screen flex flex-col justify-between gap-10 animate-screen-in">
        <header className="panel px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <HumanTrackLogo size={40} />
            <span className="brand-title font-display text-lg font-extrabold tracking-widest">
              HUMAN TRACK
            </span>
          </div>

          <div className="inline-flex items-center gap-2 font-tech text-[11px] text-cyan bg-cyan/10 border border-cyan/30 px-3 py-1.5 rounded-full">
            <span className="w-2 h-2 rounded-full bg-cyan shadow-[0_0_8px_var(--cyan)]" />
            <span className="hidden sm:inline">TRACKING GPS TEMPS RÉEL</span>
            <span className="sm:hidden">GPS LIVE</span>
          </div>
        </header>

        <main className="max-w-3xl space-y-6">
          <div>
            <p className="font-tech text-xs tracking-[0.14em] uppercase text-cyan mb-3.5">
              Jeu de traque GPS grandeur nature
            </p>
            <h1 className="font-display font-black text-4xl sm:text-5xl lg:text-[3.4rem] leading-[1.08] tracking-tight mb-4">
              TRAQUEZ.
              <br />
              ESQUIVEZ.
              <br />
              <span className="bg-gradient-to-r from-cyan via-violet to-magenta bg-clip-text text-transparent">
                DOMINEZ LE TERRAIN.
              </span>
            </h1>
            <p className="text-base sm:text-lg text-muted max-w-xl mb-7">
              Transformez n’importe quel quartier, parc ou terrain en jeu de traque GPS grandeur nature, entre amis ou en grand événement. Chasseurs connectés, cibles sous ping intermittent, zone qui se resserre et poste de commandement Game Master.
            </p>

            <div className="flex flex-wrap gap-3.5 mb-4">
              <button
                type="button"
                onClick={() => onSelectMode('guest')}
                className="btn-cyber btn-primary px-6 min-h-[52px] text-sm"
              >
                Rejoindre avec un code
              </button>
              <button
                type="button"
                onClick={() => onSelectMode('login')}
                className="btn-cyber btn-ghost px-6 min-h-[52px] text-sm"
              >
                Se connecter
              </button>
              <button
                type="button"
                onClick={() => onSelectMode('register')}
                className="btn-cyber btn-admin px-6 min-h-[52px] text-sm"
              >
                Créer un compte
              </button>
            </div>

            <p className="text-xs text-muted max-w-lg">
              Rejoins une partie en invité avec un simple code, ou crée un compte pour organiser tes parties, piloter en tant que Game Master et conserver ton historique.
            </p>
          </div>
        </main>

        <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
          {FEATURES.map((item) => (
            <article key={item.tag} className="panel p-5 space-y-2 hover:border-cyan/50 transition-colors">
              <span className={`font-tech text-[11px] tracking-wider uppercase block ${item.tone}`}>
                {item.tag}
              </span>
              <h2 className="font-display text-sm font-bold text-ink">{item.title}</h2>
              <p className="text-xs text-muted leading-relaxed">{item.text}</p>
            </article>
          ))}
        </section>

        <footer className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-violet/20 text-[11px] text-muted">
          <span>Human Track • Jeu de traque GPS grandeur nature</span>
          <div className="flex items-center gap-4">
            <button
              type="button"
              onClick={() => onOpenLegal?.('legal')}
              className="hover:text-cyan cursor-pointer"
            >
              Mentions légales
            </button>
            <button
              type="button"
              onClick={() => onOpenLegal?.('privacy')}
              className="hover:text-cyan cursor-pointer"
            >
              Confidentialité et RGPD
            </button>
          </div>
        </footer>
      </div>
    </div>
  );
}

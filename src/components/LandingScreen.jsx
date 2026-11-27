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
    tag: '03 // Neutralisation',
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

      <div className="relative z-10 w-full max-w-[1320px] mx-auto px-4 sm:px-7 py-5 pb-12 min-h-screen flex flex-col justify-between gap-10">
        <header className="panel px-4 py-3 flex items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <HumanTrackLogo size={40} />
            <span className="brand-title font-display text-lg font-extrabold tracking-widest">
              HUMAN TRACK
            </span>
          </div>

          <div className="hidden md:inline-flex items-center gap-2 font-tech text-[11px] text-cyan bg-cyan/10 border border-cyan/30 px-3 py-1.5 rounded-full">
            <span className="w-2 h-2 rounded-full bg-cyan shadow-[0_0_8px_var(--cyan)]" />
            TRACKING GPS TEMPS RÉEL
          </div>

          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={() => onSelectMode('login')}
              className="btn-cyber btn-ghost px-4 min-h-10 text-xs"
            >
              Se connecter
            </button>
            <button
              type="button"
              onClick={() => onSelectMode('register')}
              className="btn-cyber btn-primary px-4 min-h-10 text-xs hidden sm:inline-flex"
            >
              Créer un compte
            </button>
          </div>
        </header>

        <main className="grid grid-cols-1 lg:grid-cols-[1.15fr_0.85fr] gap-9 lg:gap-14 items-center">
          <div>
            <p className="font-tech text-xs tracking-[0.14em] uppercase text-cyan mb-3.5">
              Opération géolocalisée grandeur nature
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
              Transformez n’importe quel quartier, parc ou terrain en chasse à l’homme tactique en temps réel. Chasseurs connectés, cibles sous ping intermittent, zone qui se resserre et poste de commandement Game Master.
            </p>

            <div className="flex flex-wrap gap-3.5 mb-4">
              <button
                type="button"
                onClick={() => onSelectMode('register')}
                className="btn-cyber btn-primary px-7 min-h-[52px] text-sm"
              >
                Créer un compte
              </button>
              <button
                type="button"
                onClick={() => onSelectMode('login')}
                className="btn-cyber btn-ghost px-7 min-h-[52px] text-sm"
              >
                Se connecter
              </button>
            </div>

            <div className="space-y-1">
              <button
                type="button"
                onClick={() => onSelectMode('guest')}
                className="text-sm font-semibold text-cyan underline underline-offset-4 cursor-pointer py-1"
              >
                Rejoindre une partie en invité (sans compte)
              </button>
              <p className="text-xs text-muted max-w-md">
                Un compte est requis pour organiser une partie, piloter en tant que Game Master et conserver l’historique de tes parties.
              </p>
            </div>
          </div>

          <aside className="panel border-cyan/30 p-5 space-y-4 shadow-2xl" aria-label="Aperçu radar tactique">
            <div className="flex items-center justify-between font-tech text-[11px] text-muted border-b border-violet/25 pb-2.5">
              <span>SECTEUR // OP-774</span>
              <span className="text-danger font-bold inline-flex items-center gap-1.5">
                <span className="w-2 h-2 rounded-full bg-danger shadow-[0_0_10px_var(--danger)]" />
                SIGNAL EN DIRECT
              </span>
            </div>

            <div
              className="relative h-52 rounded-xl border border-cyan/25 overflow-hidden"
              style={{ background: 'radial-gradient(circle at center, rgba(0, 229, 255, 0.1), rgba(5, 5, 13, 0.92) 72%)' }}
            >
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[70px] h-[70px] rounded-full border border-cyan/20" />
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[140px] h-[140px] rounded-full border border-dashed border-cyan/20" />
              <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-[210px] h-[210px] rounded-full border border-violet/25" />
              <div
                className="ht-radar-sweep ht-radar-sweep-fast absolute left-1/2 top-1/2 w-[240px] h-[240px] -ml-[120px] -mt-[120px]"
              />
              <div className="ht-gps-blip" style={{ top: '26%', left: '20%' }}>
                <span className="ht-gps-dot" />
                <span>CHASSEUR-1</span>
              </div>
              <div className="ht-gps-blip danger" style={{ top: '58%', left: '54%' }}>
                <span className="ht-gps-dot" />
                <span>CIBLE</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2.5">
              <div className="card-sub p-2.5">
                <div className="hud-label">Prochain ping</div>
                <div className="font-tech text-sm font-bold text-cyan mt-0.5">00:42</div>
              </div>
              <div className="card-sub p-2.5">
                <div className="hud-label">Périmètre</div>
                <div className="font-tech text-sm font-bold text-ink mt-0.5">350 m</div>
              </div>
              <div className="card-sub p-2.5">
                <div className="hud-label">Alertes</div>
                <div className="font-tech text-sm font-bold text-danger mt-0.5">ACTIF</div>
              </div>
            </div>
          </aside>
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
          <span>Human Track • Jeu géolocalisé</span>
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

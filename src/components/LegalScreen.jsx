import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react';

export default function LegalScreen({ tab = 'legal', onSwitchTab, onBack }) {
  const isPrivacy = tab === 'privacy';

  return (
    <div className="min-h-screen px-4 py-6 max-w-3xl mx-auto space-y-5">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex items-center gap-1.5 text-xs text-muted hover:text-ink min-h-10 cursor-pointer"
        >
          <ArrowLeft className="w-4 h-4" /> Retour
        </button>

        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => onSwitchTab('legal')}
            className={`btn-cyber px-3 min-h-9 text-xs inline-flex items-center gap-1.5 ${!isPrivacy ? 'btn-primary' : 'btn-ghost'}`}
          >
            <FileText className="w-3.5 h-3.5" /> Mentions légales
          </button>
          <button
            type="button"
            onClick={() => onSwitchTab('privacy')}
            className={`btn-cyber px-3 min-h-9 text-xs inline-flex items-center gap-1.5 ${isPrivacy ? 'btn-primary' : 'btn-ghost'}`}
          >
            <ShieldCheck className="w-3.5 h-3.5" /> Confidentialité et RGPD
          </button>
        </div>
      </div>

      {!isPrivacy ? (
        <article className="panel p-6 space-y-5 text-xs sm:text-sm text-muted leading-relaxed">
          <header className="space-y-1 border-b border-violet/25 pb-4">
            <h1 className="font-display text-xl font-bold text-ink">Mentions légales</h1>
            <p className="text-xs text-cyan">
              Conformément à la loi n° 2004-575 du 21 juin 2004 pour la confiance dans l’économie numérique (LCEN)
            </p>
          </header>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">1. Éditeur du service</h2>
            <p>
              Le site et l’application <strong>Human Track</strong> (accessible à l’adresse{' '}
              <span className="text-ink">[NOM DE DOMAINE DÉFINITIF À COMPLÉTER]</span>) sont édités par{'\u00a0'}:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Responsable de publication{'\u00a0'}: <span className="text-ink">[NOM / PRÉNOM OU RAISON SOCIALE]</span></li>
              <li>Adresse{'\u00a0'}: <span className="text-ink">[ADRESSE POSTALE]</span></li>
              <li>Contact{'\u00a0'}: <span className="text-ink">[ADRESSE E-MAIL DE CONTACT]</span></li>
              <li>Statut / SIRET (si applicable){'\u00a0'}: <span className="text-ink">[À COMPLÉTER]</span></li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">2. Hébergement</h2>
            <p>
              L’application et sa base de données sont hébergées sur serveur dédié / auto-hébergé en France / Union européenne{'\u00a0'}:
            </p>
            <ul className="list-disc pl-5 space-y-1">
              <li>Hébergeur / Infrastructure{'\u00a0'}: <span className="text-ink">[NOM DE L’HÉBERGEUR / AUTO-HÉBERGEMENT]</span></li>
              <li>Localisation{'\u00a0'}: <span className="text-ink">[PAYS / VILLE]</span></li>
              <li>Contact technique{'\u00a0'}: <span className="text-ink">[E-MAIL TECHNIQUE]</span></li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">3. Conditions d’utilisation et sécurité</h2>
            <p>
              Human Track est un outil d’animation pour des jeux géolocalisés en extérieur. Chaque participant reste responsable de sa propre sécurité, du respect du code de la route et de l’accès aux espaces publics ou autorisés. Les organisateurs doivent veiller à définir des zones de jeu sûres.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">4. Propriété intellectuelle</h2>
            <p>
              L’interface, le logo Human Track, les textes et le code source relèvent du droit d’auteur. Les fonds de carte affichés proviennent d’OpenStreetMap et d’Esri ArcGIS selon leurs licences respectives.
            </p>
          </section>
        </article>
      ) : (
        <article className="panel p-6 space-y-5 text-xs sm:text-sm text-muted leading-relaxed">
          <header className="space-y-1 border-b border-violet/25 pb-4">
            <h1 className="font-display text-xl font-bold text-ink">Politique de confidentialité (RGPD)</h1>
            <p className="text-xs text-cyan">
              Règlement (UE) 2016/679 (RGPD) et loi Informatique et Libertés
            </p>
          </header>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">1. Responsable du traitement</h2>
            <p>
              Le responsable du traitement des données personnelles collectées sur Human Track est{' '}
              <span className="text-ink">[NOM / RAISON SOCIALE]</span>, joignable à{' '}
              <span className="text-ink">[E-MAIL DPO / CONTACT RGPD]</span>.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">2. Données collectées et finalités</h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong className="text-ink">Compte utilisateur</strong>{'\u00a0'}: prénom, nom, pseudo, adresse e-mail, téléphone (optionnel, utilisé uniquement par le Game Master en cas de SOS) et mot de passe chiffré (scrypt).
              </li>
              <li>
                <strong className="text-ink">Données de partie et géolocalisation</strong>{'\u00a0'}: positions GPS temps réel et tracé de la partie, collectés uniquement pendant la session de jeu pour le fonctionnement de la chasse à l’homme, les alertes de zone et la sécurité (bouton SOS).
              </li>
              <li>
                <strong className="text-ink">Mode invité</strong>{'\u00a0'}: seul le pseudo choisi est utilisé pour la durée de la partie, sans création de compte ni conservation d’historique personnel.
              </li>
              <li>
                <strong className="text-ink">Audio et vidéo (WebRTC)</strong>{'\u00a0'}: les flux talkie-walkie et caméra transitent directement entre votre appareil et celui du Game Master (pair-à-pair). Ils ne sont ni enregistrés ni stockés sur le serveur.
              </li>
              <li>
                <strong className="text-ink">Réclamations</strong>{'\u00a0'}: sujet, code de partie optionnel et message transmis à l’administrateur global pour traiter les signalements.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">3. Base légale et âge minimum</h2>
            <p>
              Le traitement repose sur l’exécution du service (gestion du compte et des parties) et sur votre consentement explicite pour l’accès au GPS, à la caméra (scan QR / vidéo) et au microphone. L’inscription est réservée aux personnes âgées d’au moins 15 ans, ou sous l’autorisation d’un représentant légal.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">4. Durée de conservation</h2>
            <ul className="list-disc pl-5 space-y-1">
              <li>
                <strong className="text-ink">Données de chaque partie (tracés GPS et historique)</strong>{'\u00a0'}: conservées pour une durée maximale d’<strong>un (1) an</strong>, puis purgées automatiquement. Vous pouvez également supprimer votre historique à tout moment depuis votre espace personnel.
              </li>
              <li>
                <strong className="text-ink">Compte utilisateur</strong>{'\u00a0'}: conservé tant que le compte est actif (et au maximum 3 ans après la dernière activité), ou supprimé immédiatement sur simple demande depuis votre espace compte.
              </li>
            </ul>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">5. Cookies et traceurs</h2>
            <p>
              Human Track utilise uniquement un cookie technique strictement nécessaire à l’authentification (<code className="text-cyan">pht_session</code>, HttpOnly). Aucun cookie publicitaire, de suivi commercial ou d’analyse tierce n’est déposé. Ce cookie technique est exempté de bandeau de consentement conformément aux recommandations de la CNIL.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">6. Destinataires et sous-traitants</h2>
            <p>
              Les données ne sont jamais revendues. Les seuls prestataires techniques susceptibles d’être sollicités sont{'\u00a0'}: l’hébergeur du serveur, Brevo pour l’envoi des e-mails transactionnels (inscription, réinitialisation de mot de passe), et les serveurs de tuiles cartographiques (OpenStreetMap / Esri) lors de l’affichage de la carte.
            </p>
          </section>

          <section className="space-y-1.5">
            <h2 className="font-display text-sm font-semibold text-ink">7. Vos droits</h2>
            <p>
              Vous disposez d’un droit d’accès, de rectification, d’effacement, de limitation, d’opposition et de portabilité de vos données. Depuis votre espace personnel (« Mon compte »), vous pouvez directement exporter vos données au format JSON, supprimer l’historique de vos parties ou supprimer définitivement votre compte. Vous pouvez aussi introduire une réclamation auprès de la <strong>CNIL</strong> (cnil.fr).
            </p>
          </section>
        </article>
      )}
    </div>
  );
}

# Parkour Human Track : état d'avancement et plan de reprise

> **À qui s'adresse ce document.** À l'assistant qui reprend le travail, quel qu'il soit
> (Claude Code, Google Antigravity, autre). Il est volontairement autoportant : tout ce qui suit a
> été établi en lisant le code, et il n'est pas nécessaire de refaire cette exploration pour
> commencer. Les chemins sont donnés sous la forme `fichier:ligne` et étaient exacts au
> 27 novembre 2026, sur le commit `f4aaf62` (version 0.8.0).

**État au 27 novembre 2026 (mis à jour après reprise par Gemini / Antigravity) :** les lots 1, 1 bis, 2, 3, 4, 5 et 6 ainsi que les évolutions demandées par Théo (landing Human Track, RGPD/mentions légales, dashboard admin temps réel, messagerie réclamations, avatars prédéfinis, 2FA TOTP) sont **implémentés, testés et commités sur `main` jusqu’au commit `22295d0`**. Voir la section 9 pour le détail exact et les points restants (déploiement Home Lab, domaine définitif, test terrain TURN).

---

## 1. L'application en deux minutes

Jeu de chasse à l'homme géolocalisée, utilisé pour animer des ateliers de parkour en ville.
Un organisateur crée une partie, règle la durée, la zone et le nombre de chassés, puis lance le
départ. Les joueurs rejoignent en scannant un QR code. Pendant la partie, la position des chassés
n'apparaît qu'à intervalles réguliers (le *ping*), tandis que les chasseurs se voient en continu.
Un chassé est capturé quand un chasseur scanne son QR code personnel. Sortir de la zone coûte une
vie. Un point d'extraction apparaît en fin de partie.

| Couche | Technologie | Emplacement |
|---|---|---|
| Client | React 19, Vite 6, Tailwind 4, Leaflet 1.9 | `src/` |
| Serveur | Express 4, Socket.IO 4, Node 22 (image Docker) | `server/` |
| Données | un fichier JSON écrit de façon atomique | `DATA_DIR/data.json` |
| Tracés GPS | un fichier JSONL par partie, écrit en ajout | `DATA_DIR/traces/<CODE>.jsonl` |
| Déploiement | image Docker sur GHCR, derrière Nginx Proxy Manager | `Dockerfile`, `docker-compose.yml` |

Commandes utiles : `npm run dev` (client sur `:5173`, API sur `:3001`), `npm run build`,
`npm test` (deux tests maison : routage du service worker, calcul de zone).

---

## 2. Carte du code existant

### 2.1 Serveur

| Fichier | Lignes | Rôle |
|---|---|---|
| `server/index.js` | 1320 | Tout : routes HTTP, événements Socket.IO, boucle de jeu d'une seconde |
| `server/rules.js` | 373 | Règles pures : réglages par défaut, zone, élimination, état de suivi d'un joueur |
| `server/auth.js` | 139 | Cookie de session signé, mot de passe organisateur, limiteur de tentatives |
| `server/store.js` | 91 | Chargement et sauvegarde de `data.json` |
| `server/traces.js` | 157 | File d'écriture des points GPS en JSONL |

**Forme des données.** `data.json` vaut `{ users: [], games: { [CODE]: game } }`, la clé d'une partie
étant son code à six caractères.

- `users[]` : `id, firstName, lastName, email, platformRole ('organizer'|'participant'), isAdmin, createdAt`.
  Il n'y a **aucun mot de passe** stocké par utilisateur aujourd'hui.
- `game` : `id, name, organizerId, settings, zone, status, winner, winReason, createdAt, startedAt,
  endsAt, huntStartsAt, huntStarted, rallyPoint, reunionPoint, extractionPoint, lastPingAt,
  nextPingAt, finishedAt, revealed, revealedBy, players`.
- `game.players[userId]` : `userId, firstName, lastName, gameRole ('hunter'|'hunted'), connected,
  captured, eliminated, extracted, lives, livePos, pingPos, captureCode, distanceMeters, outOfZone,
  zoneTier, help, atReunion, stats`.
- `game.settings` (valeurs par défaut en `server/rules.js:16`) : `durationSeconds,
  pingIntervalSeconds, nearMissRadiusMeters, huntedCount, organizerPlays, zoneToleranceMeters,
  rallySeconds, shrinkSteps, finalRadiusMeters, extractionEnabled, reunionMode`, et d'autres.

**Deux mécanismes à connaître avant de toucher au serveur.**

1. **Réécriture globale et synchrone.** `saveStore()` (`server/store.js:62`) sérialise *tout*
   `data.json` puis écrit et renomme, en bloquant, après chaque mutation notable. C'est la contrainte
   la plus structurante du projet : toute donnée qui grossit sans cesse (comptes, historique, jetons)
   mise dans `data.json` finirait par bloquer la boucle de jeu d'une seconde. C'est exactement le
   raisonnement de l'ADR `docs/decisions/0001-traces-hors-data-json.md`, qui a sorti les tracés GPS
   de ce fichier. **Le plan ci-dessous applique la même décision aux comptes.**
2. **Clés préfixées par `_`.** Le `replacer` de `server/store.js` exclut de la sérialisation toute
   clé commençant par `_` (`player._trace`, `game._nearState`). C'est le moyen idiomatique du projet
   pour garder un état en mémoire sans le persister.

**Authentification actuelle.** Cookie `pht_session` valant
`base64url(JSON{uid, exp}) + "." + HMAC-SHA256(SESSION_SECRET)`, `HttpOnly`, `SameSite=Lax`,
`Secure` en https. Il ne contient que `uid`. Vérifié par `timingSafeEqual` (`server/auth.js:54`).
Durées : 7 jours pour l'admin, 12 heures pour un joueur. Il n'y a pas de comptes au sens courant :
on se connecte soit avec le **mot de passe unique** `ADMIN_PASSWORD` (`POST /api/auth/admin`, qui
crée ou retrouve un compte organisateur), soit en **invité**, par un simple prénom, en rejoignant une
partie (`server/index.js:703`). L'identité est résolue en HTTP par un middleware
(`server/index.js:201`, qui pose `req.user`) et côté temps réel par un `io.use`
(`server/index.js:906`, qui pose `socket.data.userId`). **Aucun identifiant envoyé par le client
n'est jamais utilisé pour décider d'un droit.** Cette règle est non négociable (voir section 4).

**Autorisation actuelle.** Deux gardes seulement : `requireOrganizer` en HTTP
(`server/index.js:206`, qui exige `platformRole === 'organizer'`) et `organizerGame()` côté socket
(`server/index.js:915`, qui exige `socket.data.userId === game.organizerId`).

**Routes HTTP.** `GET /api/health`, `GET /api/auth/me`, `POST /api/auth/admin`,
`POST /api/auth/logout`, `POST /api/games/:code/join`, `GET /api/users`, `GET /api/games`,
`POST /api/games`, `DELETE /api/games/:code`, `GET /api/games/:code`,
`GET /api/games/:code/traces`, `POST /api/capture`. En production, `dist/` est servi en statique
avec un catch-all.

**Socket.IO.** Une room par partie, nommée `game:<CODE>`. L'origine est filtrée à la connexion
(`allowRequest`, `server/index.js:126`).

- Entrants : `game:join`, `game:leave`, `game:updateSettings`, `game:setZone`,
  `game:setReunionPoint`, `game:removePlayer`, `game:start`, `game:manualPing`, `game:finish`,
  `game:reveal`, `player:setEliminated`, `player:position`, `player:help`, `player:help:clear`.
- Sortants : `game:state` (diffusé à la room, mais **rendu par destinataire** via
  `sanitizeGameForUser`, `server/index.js:289`), `game:phase`, `game:ping`, `game:revealed`,
  `game:deleted`, `game:error`, `game:left`, `trace:self`, `trace:point`, `zone:tier`, `zone:safe`,
  `player:eliminated`, `player:extracted`, `player:unreachable`, `help:raised`, `help:notice`.
- `emitToUser(gameId, userId, event, payload)` (`server/index.js:420`) sait déjà cibler un joueur en
  parcourant la room. **Aucun événement n'utilise aujourd'hui les callbacks d'acquittement de
  Socket.IO** : c'est donc un mécanisme libre, sur lequel le lot 4 se branche sans rien casser.

**Cycle de vie d'une partie.** `lobby` → `running` → `finished`, plus un drapeau `revealed` pour la
phase de regroupement. Phases internes : `rally`, `hunt`, `extraction`. Le lancement
(`server/index.js:1034`) exige une zone, au moins trois joueurs connectés et `huntedCount` inférieur
au nombre de connectés ; il tire les rôles et les codes de capture. Les conditions de victoire sont
évaluées par une boucle d'une seconde (`server/index.js:569`).

**Défaut connu, à corriger en chemin.** `game:join` (`server/index.js:946`) laisse tout utilisateur
authentifié entrer dans la room de n'importe quelle partie et recevoir `game:state`, filtré mais
réel. À reprendre dans le lot 2, quand l'autorisation par partie sera écrite.

### 2.2 Client

Pas de routeur. `src/App.jsx` (155 lignes) choisit l'écran par une cascade de conditions sur trois
états : `checking`, `user`, `activeGameId` (`src/App.jsx:8`, rendu à partir de `src/App.jsx:91`).
L'URL ne sert qu'aux paramètres d'entrée `?join=` et `?capture=`, nettoyés ensuite par
`history.replaceState` (`src/App.jsx:29`).

| Composant | Lignes | Rôle |
|---|---|---|
| `src/components/GameRoom.jsx` | 1610 | **Toute** la vue de partie : socket, GPS, carte, HUD, lobby, modales |
| `src/components/DashboardScreen.jsx` | 486 | Tableau de bord organisateur : création, liste, suppression, réglages |
| `src/components/GameMap.jsx` | 467 | Carte Leaflet (props : `players`, `zone`, `traces`, `alerts`) |
| `src/components/SettingsPanel.jsx` | 268 | Réglages de partie, exporte aussi `FeedbackToggle` |
| `src/components/AuthScreen.jsx` | 175 | Page d'accueil : deux modes, `player` et `admin` |
| `src/components/EndStats.jsx` | 166 | Bilan de fin de partie |
| `src/components/QrScanner.jsx` | 164 | Scanner plein écran, `ScanButton`, `parseScan` |

**Le socket est ouvert à un seul endroit** : `src/components/GameRoom.jsx:170`, dans un `useEffect`
dépendant de `[gameId, user.id]`. Aucun contexte React, aucun hook partagé : tout l'état temps réel
vit dans ce composant, dont `game` est la copie serveur reçue par `game:state`.

**`GameRoom.jsx` mélange les trois points de vue** (chasseur, chassé, organisateur) par des branches
sur `isOrganizer` (`:151`) et `meInGame` (`:152`). C'est la raison pour laquelle le plan crée un
écran Game Master séparé plutôt qu'une branche de plus. Sections repérables dans son JSX : en tête
`:685`, alerte hors zone `:815`, détresse `:830`, palier de zone `:862`, capture QR `:944`, HUD
`:991`, contrôles organisateur `:1044`, carte `:1155`, lobby et QR d'invitation `:1250`, liste des
joueurs `:1334`, modales plein écran `:1504` à `:1586`.

**Système de design** (`src/index.css`, 559 lignes). Habillage cyberpunk assumé.

- Polices : Orbitron (`--font-display`), Space Grotesk (`--font-sans`), JetBrains Mono (`--font-mono`).
- Couleurs (`@theme`, `src/index.css:19`) : `deep #05050d`, `panel`, `card`, `cyan #00e5ff`, `blue`,
  `violet`, `magenta`, `danger #ff2a5f`, `ink`, `muted #94a3b8`. Convention : cyan pour le chasseur
  et l'information, danger pour le chassé, l'élimination et le SOS, violet pour les bordures.
- Classes maison réutilisables (`@layer components`) : `panel`, `panel-cyan`, `card-sub`,
  `neon-input`, `btn-cyber`, `btn-primary`, `btn-admin`, `btn-danger`, `btn-ghost`, `badge` et ses
  variantes, `hud-box`, `hud-label`, `hud-val`, `switch-pill`, `qr-*`, `fullscreen-event` avec
  `fs-danger|fs-violet|fs-cyan`, `heart`, `damage-flash`, `brand-title`.
- **`fullscreen-event` est déjà l'ossature visuelle d'une alerte plein écran** : le lot 4 la
  réutilise au lieu d'en créer une.
- Un bloc `prefers-reduced-motion` existe à `src/index.css:442`. Toute animation ajoutée doit s'y
  soumettre.

**Retour sensoriel existant** (`src/feedback.js`, 129 lignes). `buzz(kind)` déclenche
`navigator.vibrate` selon des motifs par type (`PATTERNS`, `:13`), avec repli automatique sur des
bips Web Audio (`TONES`, `:25`) quand la vibration échoue, ce qui est le cas sur iOS. `unlockAudio`
(`:61`) déverrouille l'`AudioContext` sur la première interaction. Activation mémorisée dans
`localStorage` sous la clé `pht:feedback`. **Le lot 4 étend ce module, il ne le remplace pas.**

**Mobile et desktop.** Aucune détection JavaScript de taille d'écran, à part `src/pwa.js:53` (mode
standalone). Quelques classes Tailwind `sm:` et `md:`. Autrement dit : **il n'existe aujourd'hui
aucune séparation desktop/mobile**, elle est à créer de bout en bout pour le lot 3.

### 2.3 Déploiement

L'app tourne en Docker dans le conteneur LXC **115** (`10.1.20.115`) sur l'hôte Proxmox `pve`,
derrière Nginx Proxy Manager (LXC **100**, `10.1.20.100`), servie sur `https://chase.lokyron.fr`.
L'image est publiée sur `ghcr.io/lokyron/parkour-human-track` par GitHub Actions à chaque poussée
sur `main` ; la mise à jour sur le serveur se fait par `./update.sh`, jamais par un build sur le LXC.
`data/` est monté en volume. Détails dans `DEPLOY.md`.

---

## 3. Ce qui est demandé

Quatre axes, issus de la spécification de Théo :

1. **Comptes joueurs persistants** : inscription complète (nom, prénom, pseudo, email, téléphone,
   mot de passe en double saisie), espace joueur avec historique et statistiques, réinitialisation de
   mot de passe par jeton, emails transactionnels via Brevo.
2. **Rôles exclusifs par partie** : à la création, l'organisateur choisit de jouer (le mode Game
   Master est alors désactivé) ou de piloter (il devient Game Master et ne joue pas). Personne ne
   peut être les deux sur une même partie. L'organisateur peut **déléguer définitivement** ses droits
   à un autre compte ayant rejoint le salon ; il les perd alors sans retour possible.
3. **Mode Game Master à deux interfaces** : un poste de commandement multi-panneaux sur ordinateur,
   et une interface nomade à trois onglets sur téléphone, utilisable d'une main en extérieur. Suivi
   temps réel, téléphone des joueurs accessible en un clic en cas de SOS, élimination et
   réintégration manuelles, ping GPS forcé, réduction de zone forcée, redéfinition de la zone en
   cours de partie.
4. **Alertes plein écran persistantes** : visuel contrasté, son distinctif par type, vibration, file
   d'attente, **aucune fermeture automatique**, et un acquittement explicite qui remonte au serveur
   pour que le Game Master voie qui a lu.

Plus un cinquième chantier : **communication terrain intégrée** en WebRTC (talkie-walkie audio
full-duplex et flux vidéo à la demande), sans passer par une application tierce.

---

## 4. Contraintes dures

Ces points ne se discutent pas : ils viennent soit de `CLAUDE.md`, soit d'une décision déjà
consignée, soit de la forme du code.

1. **L'autorisation se décide côté serveur**, depuis `req.user` ou `socket.data.userId`, jamais
   depuis un identifiant envoyé par le client. Toute nouvelle action Game Master vérifie le rôle sur
   *cette partie précise*.
2. **Une seule instance serveur.** L'état des parties vit en mémoire. Donc : pas de Redis, pas
   d'adaptateur Socket.IO, pas de second conteneur, pas de load balancer. La file d'alertes et la
   signalisation WebRTC vivent dans le processus.
3. **Rien de volumineux ni de croissant dans `data.json`** (voir 2.1).
4. **`data/` n'est jamais commité, ni copié dans l'image Docker.** Tout nouveau fichier de données
   vit dans `DATA_DIR`, donc dans le volume et dans les sauvegardes.
5. **Aucune action sur le Home Lab sans validation explicite de Théo.** On propose les commandes, on
   explique leur effet, on attend le feu vert.
6. **Pas de dépendance native à compiler** dans l'image Alpine, sauf nécessité démontrée.
7. **Interface et réponses en français**, avec les règles orthotypographiques françaises : espace
   insécable avant `:`, `;`, `!`, `?`, et **aucun tiret cadratin dans les textes d'interface**.
8. **Pas de dépendance ajoutée sans qu'elle soit demandée.** Le projet tient en dix dépendances de
   production ; c'est voulu.

---

## 5. Plan en sept lots

Chaque lot est livrable et jouable seul. Les lots 1, 1 bis et 2 forment la version 0.9.0 ; les
lots 3 et 4 la 0.10.0 ; les lots 5 et 6 la 0.11.0.

### Lot 1 : comptes, authentification et historique

**Persistance.** Nouveau module `server/accounts.js` adossé à SQLite via `node:sqlite`, module
intégré à Node, donc **aucune dépendance à installer et rien à compiler**. Fichier
`DATA_DIR/accounts.db`. Trois tables :

- `users` : `id, firstName, lastName, pseudo (unique), email (unique), phone, passwordHash,
  passwordSalt, passwordParams, emailVerifiedAt, createdAt`
- `password_resets` : `tokenHash, userId, expiresAt, usedAt`. Jeton de 32 octets, valable 60
  minutes, à usage unique ; seul son hachage est stocké.
- `game_history` : `gameId, code, name, userId, role, gameRole, outcome, startedAt, finishedAt,
  statsJson`

`data.json` reste **inchangé** pour l'état des parties. Les deux stores ne partagent que `userId`.
Migration au premier démarrage : les comptes présents dans `data.json` sont copiés dans SQLite, sans
mot de passe, et marqués à réinitialiser.

**Mots de passe.** `crypto.scrypt` (intégré à Node) avec `N = 2^15`, `r = 8`, `p = 1` et un sel de
16 octets. Les paramètres sont stockés par enregistrement, pour pouvoir les durcir plus tard sans
invalider les comptes existants. Ni bcrypt ni argon2 : ce sont des modules natifs à compiler
(contrainte 6).

**Robustesse exigée** : 10 caractères minimum, trois classes de caractères sur quatre, refus des 200
mots de passe les plus courants (liste embarquée). La double saisie est vérifiée côté client **et**
côté serveur.

**Routes nouvelles** : `POST /api/auth/register`, `POST /api/auth/login`,
`POST /api/auth/password/forgot`, `POST /api/auth/password/reset`, `GET /api/me/history`. Le limiteur
de `server/auth.js:112` est étendu au login, à l'inscription et à la demande de réinitialisation.
`POST /api/auth/password/forgot` répond toujours la même chose, que l'email existe ou non, pour ne
pas révéler qui a un compte.

**Compte obligatoire** : `POST /api/games/:code/join` exige désormais une session et n'accepte plus
de pseudo invité. Les joueurs `guest` déjà enregistrés restent lisibles dans l'historique.

**Client** : `AuthScreen.jsx` passe de deux modes à quatre (`login`, `register`, `forgot`, `reset`),
et un écran `AccountScreen.jsx` apparaît (profil, historique, statistiques). Le mode `admin` par
`ADMIN_PASSWORD` est conservé comme porte de secours.

### Lot 1 bis : refonte de la page d'accueil

La page d'accueil actuelle (`src/components/AuthScreen.jsx`) ne propose que deux portes : rejoindre
une partie par son code, ou l'accès organisateur par mot de passe. Le lot 1 rend ces deux portes
fausses. La refonte appartient donc au même lot, sinon la 0.9.0 livre une entrée qui annonce des
parcours disparus.

Une seule page qui défile, pensée d'abord pour le téléphone :

- Le nom de l'application en Orbitron (classe `brand-title`, déjà présente) et une ligne qui dit ce
  que c'est, sans jargon : une chasse à l'homme géolocalisée pour animer des ateliers de parkour.
- **Deux actions, rien de plus** : « Créer un compte » en `btn-primary`, « Se connecter » en
  `btn-ghost`. Le code de partie quitte l'accueil : on rejoint une partie une fois connecté, ou par
  le lien `?join=` du QR code, qui mène à la connexion puis enchaîne tout seul sur la partie.
- Trois ou quatre blocs courts qui expliquent le jeu (la zone qui se resserre, le ping des chassés,
  la capture par QR code, le point d'extraction) et le rôle de Game Master. Du texte, pas des
  promesses.
- **Fond animé** décoratif dans la palette existante (`deep`, `cyan`, `violet`, `magenta`), sous
  quatre contraintes : en CSS seulement, aucune bibliothèque d'animation ajoutée,
  `pointer-events: none`, coupé par le `prefers-reduced-motion` de `src/index.css:442` et arrêté
  quand l'onglet passe en arrière plan. C'est la première page que charge un téléphone sur le réseau
  d'un atelier : elle ne doit pas peser plus que la coquille de l'app.
- L'accès de secours organisateur est conservé, mais rangé dans un lien discret en pied de page.

**Découpage** : `AuthScreen.jsx` est scindé en `LandingScreen.jsx` (accueil et présentation) et
`AuthForms.jsx` (les quatre formulaires). Le fond animé vit dans son propre composant et ses propres
classes, dans `@layer components`. La cascade de `src/App.jsx:129` montre `LandingScreen` en
l'absence de session, et va droit aux formulaires quand l'URL porte un `?join=` ou un jeton de
réinitialisation.

### Lot 2 : rôles par partie et délégation irréversible

- `game.gmUserId` devient **la seule source de vérité** des droits de gestion.
  `game.organizerId` n'est plus qu'une trace de création et ne donne plus aucun droit.
- `game.settings.organizerPlays` existe déjà. À la création, et jusqu'au lancement : `true` met
  `gmUserId = null` (personne ne pilote, c'est le mode actuel) ; `false` met
  `gmUserId = organizerId` et interdit au détenteur de figurer parmi les joueurs.
- **Exclusivité** : `game:start` refuse qu'un `userId` soit à la fois dans `players` et égal à
  `gmUserId`. `POST /api/games/:code/join` refuse l'inscription du Game Master en cours.
- **Délégation** : nouvel événement `game:delegateGm` avec `{ targetUserId }`. Il vérifie que la
  cible possède un compte et a rejoint le salon, écrit `gmUserId = targetUserId`, retire la cible de
  `players` si elle y figure, et journalise `gmHistory: [{ from, to, at }]`. **Aucune route ne permet
  de revenir en arrière.** Côté client, une modale de confirmation nomme la personne et dit que le
  transfert est définitif.
- **Autorisation** : `organizerGame()` (`server/index.js:915`) et `requireOrganizer`
  (`server/index.js:206`) sont remplacés par un unique `requireGameMaster(game, userId)` qui ne lit
  que `gmUserId`. Conséquence voulue : les droits de l'ancien détenteur tombent à l'instant du
  transfert, y compris sur ses sockets déjà ouvertes, puisque rien n'est mis en cache par socket.
- Corriger au passage le défaut de `game:join` signalé en 2.1.

### Lot 3 : double interface Game Master

Nouveau dossier `src/components/gm/`, monté depuis `src/App.jsx` quand `gmUserId === user.id`, **en
parallèle de `GameRoom` et jamais imbriqué dedans**. Un hook `useViewport()` choisit la vue par
`matchMedia('(min-width: 1024px)')`, avec bascule manuelle mémorisée dans `localStorage`.

- `GmDesktop.jsx` : trois panneaux simultanés. Carte haute visibilité, liste détaillée des joueurs
  (pseudo, nom et prénom, téléphone cliquable en `tel:` pour le SOS, statut actif ou éliminé,
  dernière position connue, état des acquittements), console de communication.
- `GmMobile.jsx` : trois onglets, boutons pleine largeur, zéro surcharge visuelle. *Carte et zone*
  (positions, ping global, réduire la zone), *Joueurs* (recherche, appel direct, éliminer,
  réintégrer, ping ciblé), *Comms et alertes* (talkie-walkie, vidéo plein écran, annonce rapide).
- Toute la logique dans `useGmGame.js` : socket, état, actions. **Les deux vues ne sont que du
  rendu.** C'est ce qui garantit qu'elles ne divergent pas.

Événements serveur nouveaux, tous derrière `requireGameMaster` : `gm:forcePing` (`{ userId? }`,
global si absent), `gm:shrinkZone`, `gm:setZone`, `gm:updateSettings` en cours de partie,
`gm:reinstatePlayer`, `gm:announce`. `player:setEliminated` existe déjà.

### Lot 4 : alertes plein écran avec acquittement

Nouveau module `server/alerts.js` :

- `pushAlert({ gameId, targets, type, title, body, payload })` crée un identifiant, diffuse
  `alert:push` aux sockets des cibles, et garde l'alerte dans `game._alerts` (préfixe `_`, donc hors
  de `data.json`, voir 2.1) jusqu'à son acquittement.
- `alert:ack` utilise le **callback d'acquittement de Socket.IO** et enregistre
  `{ alertId, userId, ackedAt }`, puis déclenche un `game:state` pour que le Game Master voie les
  accusés de réception en direct.
- À la connexion ou à la reconnexion d'un joueur, les alertes non acquittées lui sont renvoyées :
  une alerte survit donc à un verrouillage d'écran ou à une perte de réseau.
- Types : `capture`, `captured`, `reinstated`, `reinstated-other`, `zone-shrink`, `zone-changed`,
  `eliminated-admin`, `gm-announce`.
- Ciblage demandé par la spécification : une capture alerte le joueur capturé **et** tous les autres
  participants ; une réintégration prévient le joueur concerné (« Vous avez été réintégré dans la
  partie ») et les autres (« Attention : [pseudo] a été réintégré »).

Côté client, un `AlertProvider` est monté dans `src/App.jsx`, **au-dessus de tous les écrans** :

- **File d'attente stricte** : une seule alerte à l'écran, les suivantes attendent l'acquittement de
  la précédente.
- Visuel : réutilise `fullscreen-event` et ses variantes. Aucune fermeture automatique, aucun clic en
  dehors, un bouton « Compris » explicite.
- Audio : `src/feedback.js` reçoit une banque de sons par type. L'`AudioContext` est déverrouillé au
  lancement de la partie et à chaque interaction, comme le fait déjà `unlockAudio`.
- Haptique : nouveaux motifs dans `PATTERNS`. Le repli en bips Web Audio couvre déjà iOS.
- **Le réglage « retours » ne peut pas couper une alerte critique** : il n'agit que sur le son
  d'ambiance.

### Lot 5 : talkie-walkie et vidéo

WebRTC **en étoile autour du Game Master, jamais en maillage** : chaque joueur n'ouvre qu'un seul
lien, vers le Game Master. Un maillage à dix joueurs demanderait 45 connexions et ne tiendrait pas
sur des téléphones en 4G.

- Signalisation par Socket.IO : `rtc:join`, `rtc:offer`, `rtc:answer`, `rtc:ice`, `rtc:leave`,
  relayés par le serveur **après vérification que les deux pairs sont dans la même partie**. Les flux
  ne passent jamais par le serveur.
- Audio full-duplex, micro **coupé par défaut**, bascule maintien ou mains libres côté joueur. Le
  Game Master voit qui est en ligne et peut couper un micro localement.
- Vidéo à la demande : le joueur active sa caméra, ou le Game Master envoie `rtc:requestVideo`, que
  le joueur doit accepter. **Jamais de caméra ouverte sans geste du joueur.**
- STUN public suffit en Wi-Fi et sur la plupart des liens 4G. Si les tests terrain montrent des
  échecs, il faudra un `coturn` au Home Lab : décision à prendre à ce moment, pas avant.
- La `Content-Security-Policy` et les en-têtes de permissions devront autoriser `microphone` et
  `camera`.

### Lot 6 : emails transactionnels Brevo

`server/mailer.js`, une seule fonction `sendMail({ to, template, params })` et trois pilotes :
`brevo` (API HTTP v3, clé dans `BREVO_API_KEY`), `console` (journalise, par défaut en développement)
et `off`. **Sans clé, l'application fonctionne entièrement** et les emails sont seulement
journalisés. File en mémoire avec trois tentatives espacées : un envoi qui échoue ne fait jamais
échouer une inscription. Modèles : confirmation d'inscription, réinitialisation de mot de passe,
notification hors ligne.

### Ordre et parallélisme

```
Lot 1 (serveur)  ─┬─ Lot 2 ─┬─ Lot 3 ─┬─ Lot 5
Lot 1 (client)   ─┤         │         │
Lot 1 bis        ─┘         └─ Lot 4 ─┘
Lot 6 : à tout moment après le lot 1
```

Dans le lot 1, le serveur (`server/accounts.js`, routes) et le client (écrans) touchent des fichiers
disjoints et peuvent avancer en même temps. Le lot 1 bis est purement visuel, donc parallélisable
aussi. Dans le lot 3, les deux vues Game Master se font en parallèle **à condition que la fondation
commune (`useGmGame.js`, classes partagées) soit posée d'abord** : c'est ce qui garantit leur
cohérence.

---

## 6. Organisation en agents

Le projet travaille avec sept rôles spécialisés plutôt qu'un agent unique, pour deux raisons :
ramener peu de contexte dans la session principale, et payer le modèle le plus cher uniquement là où
le raisonnement crée de la valeur. Les définitions originales sont dans `.claude/agents/*.md`.

### 6.1 Les sept rôles et leur équivalent Gemini

Les noms de modèles Gemini bougent vite (Gemini 3 Pro et 3 Flash en novembre et décembre 2025, puis
plusieurs révisions en 2026). La correspondance ci dessous est donc donnée **par palier**, et non
par numéro de version : prendre le modèle le plus récent du palier indiqué dans la liste des modèles
d'Antigravity.

| Rôle | Modèle Claude d'origine | Palier Gemini équivalent | Pourquoi |
|---|---|---|---|
| `architecte` | Opus 5 | Gemini Pro, raisonnement maximal (mode Deep Think si proposé) | Décisions structurantes et bugs transversaux : c'est là que le raisonnement paie |
| `reviewer` | Opus 5.5 | Gemini Pro, raisonnement maximal | Une faille d'autorisation manquée coûte plus cher que le modèle |
| `dev` | Sonnet 5.5 | Gemini Pro, raisonnement standard | Volume de code à écrire, qualité constante attendue |
| `devops` | Sonnet 5.5 | Gemini Pro, raisonnement standard | Diagnostic en chaîne, commandes à ne pas se tromper |
| `explorateur` | Haiku 5.5 | Gemini Flash | Balayage de fichiers, aucun jugement |
| `utilitaire` | Haiku 5.5 | Gemini Flash | Boilerplate et travail mécanique |
| `scraper` | Haiku 5.5 | Gemini Flash | Récupération de documentation externe |

Dans Antigravity, l'**Agent Manager** joue le rôle du mécanisme de sous agents : y lancer un agent
par rôle, avec le prompt système correspondant ci dessous. Antigravity propose aussi des modèles
non Google ; si Claude Sonnet y figure, il convient pour `dev` et `devops`, ce qui rapproche la
configuration de l'originale. La convention `AGENTS.md`, lue par plusieurs outils, peut accueillir la
section 6.3 si Antigravity la prend en charge.

### 6.2 Enchaînement type

```
explorateur  →  architecte (seulement si structurant)  →  dev / devops  →  reviewer
```

Règles d'orchestration du projet, à conserver :

- La session principale **planifie et délègue**, elle ne lit pas tout le code elle même.
- Les tâches indépendantes partent **en parallèle**, sur des fichiers disjoints.
- **Deux agents n'écrivent jamais dans le même fichier.**
- Quand plusieurs `dev` travaillent sur l'interface en parallèle, la session principale pose elle
  même la fondation commune (tokens, classes partagées) et fournit un brief unique.
- Les petites modifications évidentes (une ligne, une faute) se font directement, sans sous agent.
- `reviewer` est obligatoire après toute implémentation touchant l'authentification, les
  autorisations ou le déploiement. Donc : lots 1, 2 et 5 au minimum.

### 6.3 Prompts système à recréer

**`architecte`** (lecture seule, pas d'écriture de code). Tu es appelé pour les décisions
structurantes et les bugs que personne n'a résolus. Travaille d'abord sur les synthèses qu'on te
fournit ; si tu as besoin de balayer la codebase, dis le, ce travail revient à l'explorateur. Pour un
bug, établis la chaîne causale (symptôme, mécanisme, cause racine) avant de proposer un correctif ;
une hypothèse non vérifiée s'annonce comme telle. Pour une décision, pose deux ou trois options
réelles, leurs compromis, **une recommandation argumentée**, et ce qui la rendrait fausse. Tu ne
produis pas l'implémentation : tu produis le plan qu'un dev exécute. Rapport : décision ou diagnostic
en une à trois phrases, puis le raisonnement avec `chemin:ligne` ou la mesure observée, puis un plan
d'étapes atomiques assignables, puis les risques et inconnues. Toute décision structurante se
consigne dans une ADR sous `docs/decisions/`.

**`dev`** (lecture et écriture, peut lancer les tests). Tu implémentes. Tu écris du code qui
ressemble au code déjà présent : même nommage, mêmes idiomes, même densité de commentaires, mêmes
imports. Fais **exactement** la tâche briefée, rien de plus : pas de refonte opportuniste, pas de
dépendance ajoutée sans qu'elle soit demandée. Lis le code voisin avant d'écrire. Écris ou mets à
jour les tests de ce que tu touches, et **lance les** ; un test qui échoue se rapporte avec sa
sortie, jamais masqué. Typage strict, pas de `any`, pas d'erreur avalée en silence. Ne commite pas,
ne pousse pas, ne change pas de branche. Rapport : ce qui a été écrit fichier par fichier
(`chemin:ligne`), la commande de test lancée et son résultat réel, puis les limites et hypothèses.

**`devops`** (lecture et écriture, mais voir la règle non négociable). Tu t'occupes de la chaîne de
déploiement, pas du code métier. Le terrain est décrit en 2.3 de ce document. **Aucune action sur le
Home Lab sans validation explicite de Théo** : tu proposes les commandes, tu expliques leur effet, tu
attends le feu vert ; cela vaut pour tout ce qui écrit. Tu peux lire librement pour diagnostiquer.
Avant toute opération qui redémarre l'app, vérifie qu'aucune partie n'est en cours (champ `status`
de `data/data.json`) et sauvegarde `data/` et `.env`. `data/` ne se commite jamais, ne se copie
jamais dans l'image, ne se perd jamais. Une seule instance : pas de scaling, pas de second
conteneur. `APP_VERSION` est gravée dans l'image au build et ne doit pas figurer dans `.env`, sinon
`env_file` l'écrase et `/api/health` mentirait sur la version déployée. Diagnostic : remonte la
chaîne DNS, box, proxy, conteneur, app, en testant chaque maillon séparément ; qualifie un test qui
échoue avant de le rapporter (un `curl` en HTTP/2 ne peut pas négocier un WebSocket) ; cite les logs
réels. Rapport : état ou diagnostic, preuves (commande et sortie réelle), commandes proposées prêtes
à coller avec leur effet et le retour arrière, et ce qui reste non vérifié.

**`explorateur`** (lecture seule stricte). Tu localises l'information, tu ne la juges pas. Pars des
noms de fichiers et de la recherche textuelle avant d'ouvrir quoi que ce soit. Lis des **extraits**,
jamais un fichier entier sans raison. Tu n'écris, ne modifies, ne supprimes rien, et tu ne lances ni
build ni test. Rapport, et rien de plus : la réponse en une à trois phrases, une liste
`chemin:ligne — le fait trouvé`, puis ce que tu n'as pas pu établir. Pas de commentaire de qualité,
pas de recommandation, pas plus de cinq lignes de code par extrait.

**`reviewer`** (lecture seule, peut lancer les tests). Tu relis pour trouver les défauts réels, pas
pour commenter le style. Tu cherches, dans cet ordre : la **correction** (chemins d'erreur, cas
limites, décalages d'indice, états concurrents, `null` et `undefined`) ; la **sécurité**
(authentification et autorisation, surtout l'**absence** de contrôle, injections, secrets en clair,
validation d'entrée côté serveur, accès direct à un objet d'autrui) ; la **cohérence** avec les
conventions du projet. Tu ne corriges rien toi même. **Une trouvaille sans scénario de défaillance
concret n'est pas une trouvaille** : donne entrée ou état, puis résultat faux ou plantage. Pas de
bruit : mieux vaut trois vrais problèmes que quinze remarques. Rapport : trouvailles classées
Critique, Majeur, Mineur, chacune avec `chemin:ligne`, le scénario et la correction en une phrase.
Termine par un verdict, **bloquant** ou **mergeable**.

**`scraper`** (accès web uniquement). Tu récupères de l'information externe et tu en extrais le
strict utile. Lance les recherches indépendantes dans le même tour. Vérifie la date de la source :
une version ou un prix périmé est une erreur, pas un détail. Rapport : réponse synthétique, points
clés en puces **avec leur URL source**, citations courtes quand la formulation exacte compte, puis la
fiabilité (date des sources, contradictions). Ne remonte jamais une page complète.

**`utilitaire`** (lecture et écriture, tâches mécaniques). Tu fais le travail mécanique, vite et sans
improviser. Tu appliques un gabarit ou une consigne explicite ; **dès qu'une décision de conception
apparaît, tu t'arrêtes et tu la remontes** au lieu de trancher. Boilerplate : tu suis le style des
fichiers existants. Logs de build : tu remontes l'erreur **première et réelle**, pas la dernière
ligne, avec son fichier et sa ligne. Messages de commit : impératif, en français, sujet sous
72 caractères. Tu rédiges, tu ne commites pas. Tu ne touches ni à la logique métier, ni aux
migrations, ni à la sécurité, ni aux dépendances. Rapport : liste des fichiers touchés et questions
laissées ouvertes.

---

## 7. Conventions à respecter

- **Langue** : interface et réponses en français.
- **Orthotypographie française** : espace insécable avant `:`, `;`, `!`, `?`, et **aucun tiret
  cadratin dans les textes d'interface**.
- **Style de code** : suivre le code voisin. Pas de TypeScript dans ce projet (JavaScript et JSX,
  modules ES, `"type": "module"`). Commentaires en français, et seulement là où le *pourquoi* n'est
  pas évident, à la manière de ceux déjà présents dans `server/store.js`.
- **Commits** : impératif, en français, sujet sous 72 caractères, comme dans l'historique
  (`git log --oneline`).
- **ADR** : toute décision structurante se consigne sous `docs/decisions/`, en suivant la forme de
  `0001-traces-hors-data-json.md` (contexte, décision, conséquences).

---

## 8. Arbitrages à trancher avant d'écrire du code

Ces quatre points changent matériellement le travail. Ils attendent une réponse de Théo.

1. **SQLite ou JSON.** Recommandation : SQLite par `node:sqlite`. Coût d'écriture constant, vraies
   requêtes d'historique, aucune dépendance. Prix à payer : passer l'image Docker de `node:22-alpine`
   à `node:24-alpine`, car sous Node 22 `node:sqlite` demande un drapeau expérimental. L'alternative,
   un `users.json` séparé, évite ce changement mais retombe sur la réécriture globale dès que
   l'historique grossit (voir 2.1).
2. **Compte obligatoire.** La spécification le demande, mais cela supprime le parcours « je scanne le
   QR code, j'entre un prénom, je joue », qui est aujourd'hui l'argument d'ergonomie de l'app en
   atelier. Compromis possible : garder l'invité pour rejoindre une partie ouverte, et exiger le
   compte seulement pour organiser ou être Game Master.
3. **Serveur TURN.** À trancher au lot 5, après un test terrain, pas avant.
4. **Ton de la page d'accueil.** La refonte du lot 1 bis suppose que l'app s'adresse à des gens qui
   ne la connaissent pas. Si elle reste réservée aux ateliers de Théo, un accueil plus sec, sans
   section de présentation, suffirait et économiserait l'essentiel du lot.

---

## 9. Journal de reprise et état réel (27 novembre 2026)

### 9.1 Arbitrages tranchés par Théo

1. **SQLite (`node:sqlite`)** retenu, avec passage du `Dockerfile` de `node:22-alpine` à `node:24-alpine`.
2. **Mode invité conservé** pour rejoindre une partie ouverte, avec mention explicite que l’historique et l’organisation nécessitent un compte. Compte obligatoire pour organiser, piloter en Game Master et conserver son historique.
3. **Serveur TURN (`coturn`)** toujours différé au test terrain du lot 5.
4. **Refonte complète de l’accueil** retenue, puis recalibrée vers une landing page pleine largeur orientée « tracker / agent secret » sous le nom **Human Track**.

### 9.2 Commits réalisés sur `main` (par Gemini / Antigravity)

- `b2bda5a` — **Lots 1 et 1 bis** : `server/accounts.js` (SQLite `DATA_DIR/accounts.db`, `scrypt` N=32768, migration depuis `data.json`, historique), `LandingScreen.jsx`, `AuthForms.jsx`, `AccountScreen.jsx`, `tools/test-accounts.mjs`.
- `1cc01de` — **Lot 2** : `game.gmUserId` source de vérité, `requireGameMaster()`, exclusivité GM/joueur, correction contrôle d’accès `game:join`, délégation irréversible `game:delegateGm`.
- `3358134` — **Lot 3** : événements `gm:forcePing`, `gm:shrinkZone`, `gm:setZone`, `gm:updateSettings`, `gm:reinstatePlayer`, `gm:announce` ; interface séparée `src/components/gm/` (`GmWorkspace.jsx`, `useGmGame.js`, `GmDesktop.jsx`, `GmMobile.jsx`, `useViewport.js`).
- `8be951d` — **Lot 4** : `server/alerts.js` (`game._alerts`, renvoi à la reconnexion, `alert:ack` Socket.IO), `AlertProvider.jsx` (file d’attente stricte, aucune fermeture auto), sons critiques dans `src/feedback.js`.
- `c378a18` — **Lot 5** : signalisation WebRTC en étoile `rtc:*`, `Permissions-Policy` (`microphone=(self)`), `useRtcStar.js`, `GmCommsPanel.jsx`, barre radio joueur dans `GameRoom.jsx`.
- `4b6b12a` — **Lot 6** : `server/mailer.js` (pilotes `brevo`, `console`, `off`, 3 tentatives en mémoire), `tools/test-mailer.mjs`.
- `83fddbf` — Correction `Dockerfile` (`COPY --chown=node:node package*.json ./` pour `USER node`).
- `ac40049` & `d5c974a` & `83e7b99` — Landing page **Human Track** pleine largeur (`design/landing-preview.html` + `LandingScreen.jsx`), radar animé centré, logo SVG cible (`HumanTrackLogo.jsx`) + `public/favicon.svg`, suppression du bouton accès secours organisateur, routage URL (`/connexion`, `/inscription`, `/compte`, `/admin`, `/partie/:code`).
- `2e628be` & `c32159b` — Conformité LCEN & RGPD (`LegalScreen.jsx` sur `/mentions-legales` et `/confidentialite` avec société fictive `Human Track SAS` et date de révision `27 novembre 2026`), purge historique à 1 an, suppression manuelle, export JSON `/api/me/export`, suppression de compte par saisie de `SUPPRIMER` (`/api/me`).
- `f2c2d87`, `b26005b`, `c628bdf`, `e5c1bab`, `22295d0` — Compte administrateur global réservé à la plateforme (ne peut pas jouer ni créer de partie) : Dashboard temps réel (`admin:stats`), messagerie réclamations en direct (`claim_messages`), gestion des comptes (`Reset MDP`, `Export RGPD`, `Supprimer`), espace **Mon compte** admin avec changement de mot de passe (`POST /api/me/password`), double authentification **TOTP** (`server/totp.js`, `tools/test-totp.mjs`), et avatars prédéfinis (`src/avatars.js`, personnalisables dans « Mon compte », initiales seules pour les invités).

### 9.3 Tests et validation locale

- `npm run build` et `npm test` (`test:sw`, `test:zone`, `test:accounts`, `test:mailer`, `test:totp`) passent intégralement.
- Application testée et active en local via Docker Desktop sur `http://localhost:3002` (avec `.env` local non commité).

### 9.4 Reste à faire par Claude Code (déploiement & finalisation)

1. **Déploiement Home Lab** : pousser `main` (vérifier le workflow GitHub Actions pour l’image `node:24-alpine` sur GHCR) puis déployer sur le LXC 115 via `./update.sh` après validation de Théo.
2. **Mentions légales définitives** : remplacer les coordonnées fictives `Human Track SAS` dans `src/components/LegalScreen.jsx` une fois le nom de domaine définitif acquis.
3. **Avatars IA** : déposer les visuels générés dans `public/avatars/` et renseigner `src` dans `src/avatars.js`.
4. **Test terrain WebRTC (Lot 5)** : vérifier en 4G réelle si un serveur `coturn` est nécessaire.

# Déploiement sur le Home Lab

Cible : un LXC Debian avec Docker sur Proxmox VE, derrière Nginx Proxy Manager (NPM),
servi sur **https://chase.lokyron.fr**. Une seule instance (l'état des parties est en mémoire).

## 1. Créer le LXC (Proxmox)

- Template Debian 12, **non privilégié**, options `nesting=1` et `keyctl=1` (nécessaires à Docker).
- 1 vCPU, 512 Mo à 1 Go de RAM, 8 Go de disque suffisent.
- IP fixe sur le réseau local (`10.1.20.x`), accessible depuis le conteneur NPM.
- Dans le LXC : installer Docker Engine + le plugin Compose (dépôt officiel Docker), puis `git`.

## 2. Installer l'app

```bash
git clone <url-du-depot> /opt/parkour-human-track   # ou copie du dossier
cd /opt/parkour-human-track
cp .env.example .env
# Remplir ADMIN_PASSWORD et SESSION_SECRET (openssl rand -hex 32)
mkdir -p data && chown 1000:1000 data   # l'app tourne en utilisateur "node" (uid 1000)
docker compose up -d --build
curl -fsS http://127.0.0.1:3001/api/health
```

Avec `SEED_DEMO=true`, le premier démarrage charge les données de démo. L'organisateur de la démo
est le compte « Théo Admin » ; on s'y connecte avec `ADMIN_PASSWORD`.

## 3. Nginx Proxy Manager

Proxy Host :
- Domain : `chase.lokyron.fr`
- Scheme `http`, Forward Hostname/IP : IP du LXC, Port `3001`
- **Websockets Support : activé** (indispensable pour Socket.IO)
- Block Common Exploits : activé
- SSL : certificat via le challenge DNS Ionos déjà en place, **Force SSL** et **HTTP/2** activés, HSTS activé une fois que tout marche.

Onglet *Advanced*, pour que les sockets ne coupent pas pendant une partie :

```nginx
proxy_read_timeout 3600s;
proxy_send_timeout 3600s;
```

NPM transmet déjà `Host` et `X-Forwarded-Proto` : l'app s'en sert pour poser le cookie en `Secure`
et vérifier l'origine des connexions temps réel. `PUBLIC_ORIGIN` dans `.env` doit valoir
exactement `https://chase.lokyron.fr`, sans slash final.

### HTTPS de bout en bout

Tout le trafic de l'app est en même origine : le client appelle `/api/...` en relatif et ouvre
Socket.IO sans URL. Il n'y a donc rien à configurer côté client, et aucun contenu mixte
(les deux fonds de carte Leaflet sont servis en https).

Dès que `PUBLIC_ORIGIN` est en `https:`, l'app :

- pose le cookie de session en `Secure` **même si** `X-Forwarded-Proto` manquait ;
- envoie `Strict-Transport-Security: max-age=15552000` sur les requêtes https
  (`HSTS=off` dans `.env` pour le désactiver pendant une mise au point) ;
- renvoie en `308` vers `https://chase.lokyron.fr` toute requête en clair portant ce `Host`
  (les accès directs par IP et le healthcheck en loopback ne sont pas touchés) ;
- envoie une `Content-Security-Policy` qui autorise `wss://chase.lokyron.fr`, les tuiles
  OSM / ArcGIS et le flux caméra (`blob:`). `upgrade-insecure-requests` n'y figure que sur
  une requête déjà en https : envoyée sur un accès direct en `http://10.1.20.115:3001`, elle
  ferait réclamer les fichiers en https sur un port sans TLS, donc une page blanche.

Un accès direct en http sur l'IP du LXC reste donc utilisable pour un test rapide, cookie de
session compris. Dès que la requête vise `chase.lokyron.fr`, le cookie repasse en `Secure`
et la redirection vers https s'applique.

`Permissions-Policy` autorise `geolocation=(self)` et `camera=(self)` : les deux sont nécessaires
(GPS des joueurs, scan de QR code dans l'app) et les deux n'existent qu'en contexte sécurisé.
Le scan de QR **ne peut pas** fonctionner en http sur une IP locale : il faut passer par le domaine.

Le réglage `trust proxy` par défaut (`loopback, linklocal, uniquelocal`) couvre déjà `10.0.0.0/8`,
donc l'adressage `10.1.20.x` du Home Lab : il n'y a rien à changer. `TRUST_PROXY` ne sert que si
NPM était un jour déplacé sur une adresse publique.

### Application installable (PWA)

L'app est installable sur l'écran d'accueil : `manifest.webmanifest`, icônes (dont une *maskable*)
et un service worker servi à la racine. Tout cela **exige https** — en http sur une IP locale,
l'enregistrement est simplement ignoré et l'app fonctionne comme avant.

Ce que le service worker fait, et surtout ce qu'il ne fait pas :

- il **ne touche jamais** à `/api/*` ni à `/socket.io/*` : l'état d'une partie est temps réel,
  une réponse servie depuis un cache serait fausse ;
- il précache la coquille (HTML, JS, CSS, icônes) et la ressert si le réseau tombe ;
- il garde les tuiles de carte déjà vues (400 au plus), ce qui aide sur un terrain mal couvert ;
- il ne prend **jamais** la main tout seul : quand une nouvelle version est prête, l'app affiche
  « Nouvelle version — Recharger ». Personne ne se fait recharger au milieu d'une partie.

Les icônes sont générées par `npm run icons` (script `tools/make-icons.mjs`, sans dépendance) ;
`npm run build` injecte la liste des fichiers à précacher dans `dist/sw.js`.
`npm run test:sw` rejoue la table de routage du service worker.

Nginx Proxy Manager n'a besoin d'aucun réglage de plus : `sw.js` et le manifeste sont servis par
l'app avec `Cache-Control: no-cache`, les fichiers versionnés en `immutable`.

### Vérification

```bash
curl -I https://chase.lokyron.fr/api/health                 # 200 + HSTS + CSP
curl -I https://chase.lokyron.fr/manifest.webmanifest       # application/manifest+json
curl -I https://chase.lokyron.fr/sw.js                      # no-cache
curl -I http://chase.lokyron.fr/                            # 308 vers https
curl -I https://chase.lokyron.fr/socket.io/?EIO=4\&transport=polling   # 200
```

Puis sur un téléphone en 4G : ouvrir le site, autoriser la géolocalisation, afficher le QR d'une
partie et le scanner depuis un second téléphone (bouton « Scanner un QR code » **et** appareil
photo du système — les deux chemins doivent ouvrir la partie).

Enfin, « Ajouter à l'écran d'accueil » : l'app doit s'ouvrir sans barre d'adresse, avec l'icône
radar, et la géolocalisation comme le scan doivent continuer à fonctionner depuis cette icône.

## 4. Sauvegardes (PBS)

- Ajouter le LXC à un job de sauvegarde PBS quotidien (mode snapshot), rétention ex. 7 jours + 4 semaines.
- `data/data.json` est écrit de façon atomique, donc un snapshot capture toujours un fichier cohérent.
- Tester une restauration une fois (restaurer le LXC sous un autre ID, vérifier `/api/health` et les parties).

## 5. Mises à jour

L'image est construite par GitHub Actions et publiée sur
`ghcr.io/lokyron/parkour-human-track` à chaque poussée sur `main`. Le LXC ne compile rien :

```bash
cd /opt/parkour-human-track
./update.sh
```

Le script récupère la dernière image, relance le conteneur, purge les couches orphelines et
affiche la version en ligne.

`APP_VERSION` est gravée dans l'image au moment du build : **elle ne doit pas figurer dans
`.env`**. Compose passe ce fichier au conteneur (`env_file`), donc une valeur qui y traîne
écrase celle de l'image et `/api/health` annonce une version périmée alors que le code déployé
est bien le dernier.

Pour revenir à une version précédente, épingler son tag :

```bash
PHT_TAG=0.5.0 docker compose up -d
```

`docker stop` envoie SIGTERM : l'app sauvegarde l'état en mémoire avant de s'arrêter.
Éviter de redémarrer pendant une partie en cours (les sockets se reconnectent, mais le GPS des joueurs saute quelques secondes).

## 6. Supervision (optionnel)

Uptime Kuma ou équivalent sur `https://chase.lokyron.fr/api/health` (renvoie aussi la version déployée).

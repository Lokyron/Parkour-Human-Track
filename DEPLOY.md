# Déploiement sur le Home Lab

Cible : un LXC Debian avec Docker sur Proxmox VE, derrière Nginx Proxy Manager (NPM),
servi sur **https://chase.lokyron.fr**. Une seule instance (l'état des parties est en mémoire).

## 1. Créer le LXC (Proxmox)

- Template Debian 12, **non privilégié**, options `nesting=1` et `keyctl=1` (nécessaires à Docker).
- 1 vCPU, 512 Mo à 1 Go de RAM, 8 Go de disque suffisent.
- IP fixe sur le réseau local (ex. `192.168.1.50`), accessible depuis le conteneur NPM.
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
- envoie une `Content-Security-Policy` avec `upgrade-insecure-requests`, qui autorise
  `wss://chase.lokyron.fr`, les tuiles OSM / ArcGIS et le flux caméra (`blob:`).

`Permissions-Policy` autorise `geolocation=(self)` et `camera=(self)` : les deux sont nécessaires
(GPS des joueurs, scan de QR code dans l'app) et les deux n'existent qu'en contexte sécurisé.
Le scan de QR **ne peut pas** fonctionner en http sur une IP locale : il faut passer par le domaine.

Si NPM tourne dans un réseau qui n'est ni loopback ni privé, renseigner `TRUST_PROXY` dans `.env`
(sinon `req.secure` reste faux et les redirections ne se déclenchent pas).

### Vérification

```bash
curl -I https://chase.lokyron.fr/api/health                 # 200 + HSTS + CSP
curl -I http://chase.lokyron.fr/                            # 308 vers https
curl -I https://chase.lokyron.fr/socket.io/?EIO=4\&transport=polling   # 200
```

Puis sur un téléphone en 4G : ouvrir le site, autoriser la géolocalisation, afficher le QR d'une
partie et le scanner depuis un second téléphone (bouton « Scanner un QR code » **et** appareil
photo du système — les deux chemins doivent ouvrir la partie).

## 4. Sauvegardes (PBS)

- Ajouter le LXC à un job de sauvegarde PBS quotidien (mode snapshot), rétention ex. 7 jours + 4 semaines.
- `data/data.json` est écrit de façon atomique, donc un snapshot capture toujours un fichier cohérent.
- Tester une restauration une fois (restaurer le LXC sous un autre ID, vérifier `/api/health` et les parties).

## 5. Mises à jour

```bash
cd /opt/parkour-human-track
git pull
# incrémenter APP_VERSION dans .env
docker compose up -d --build
docker image prune -f
```

`docker stop` envoie SIGTERM : l'app sauvegarde l'état en mémoire avant de s'arrêter.
Éviter de redémarrer pendant une partie en cours (les sockets se reconnectent, mais le GPS des joueurs saute quelques secondes).

## 6. Supervision (optionnel)

Uptime Kuma ou équivalent sur `https://chase.lokyron.fr/api/health` (renvoie aussi la version déployée).

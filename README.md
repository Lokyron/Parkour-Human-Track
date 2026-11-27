# Parkour Human Track

Chasse à l'homme géolocalisée en temps réel, pour animer des ateliers de parkour.
L'organisateur crée une partie, les joueurs la rejoignent en scannant un QR code, et tout
le monde suit la traque sur une carte depuis son téléphone.

![version](https://img.shields.io/badge/version-0.11.0-00e5ff)

## Comment ça se joue

- L'**organisateur** se connecte avec un mot de passe, crée la partie, règle la durée, la zone
  et le nombre de chassés, puis lance le départ.
- Les **joueurs** scannent le QR code de la partie et entrent un prénom. Pas de compte à créer.
  Ils arrivent tous chasseurs ; l'organisateur désigne les chassés.
- Pendant la partie, la position des chassés n'apparaît qu'à intervalles réguliers (le *ping*).
  Les chasseurs se voient entre eux en continu.
- Un chassé est capturé quand un chasseur scanne **son** QR code personnel.
- Sortir de la zone coûte une vie. Les cinq dernières minutes, les pings s'accélèrent.
- Un point d'extraction apparaît en fin de partie : un chassé qui l'atteint s'échappe.

## Pile technique

| Partie | Choix |
|---|---|
| Client | React 19, Vite 6, Tailwind 4, Leaflet |
| Serveur | Express 4, Socket.IO 4 |
| Données | un fichier JSON écrit de façon atomique (`DATA_DIR/data.json`) |
| Déploiement | image Docker publiée sur GHCR, derrière Nginx Proxy Manager |

Une seule instance : l'état des parties vit en mémoire et n'est sauvegardé qu'au fil de l'eau.

## Développement

```bash
npm install
cp .env.example .env     # facultatif : mot de passe « admin » par défaut en dev
npm run dev              # client sur :5173, API sur :3001
```

| Script | Rôle |
|---|---|
| `npm run dev` | client et serveur en parallèle |
| `npm run build` | build Vite + injection de la liste de précache dans `dist/sw.js` |
| `npm run test:sw` | rejoue la table de routage du service worker |
| `npm run icons` | régénère les icônes PWA (sans dépendance d'image) |

## Application installable

Servie en https, l'app s'installe sur l'écran d'accueil. Le service worker précache la coquille
et garde les tuiles de carte déjà vues, mais **ne touche jamais à `/api` ni à `/socket.io`** :
l'état d'une partie est temps réel, une réponse servie depuis un cache serait fausse. Une
nouvelle version n'est jamais appliquée d'office — l'app propose de recharger.

La géolocalisation et le scan de QR code exigent tous deux un contexte sécurisé : en http sur une
IP locale, ils ne fonctionnent pas, et c'est le navigateur qui l'impose.

## Déploiement

L'image est publiée sur `ghcr.io/lokyron/parkour-human-track` à chaque poussée sur `main`.
Sur le serveur, mettre à jour revient à relancer le service :

```bash
./update.sh
```

Les détails (LXC, Nginx Proxy Manager, HTTPS, sauvegardes) sont dans [DEPLOY.md](DEPLOY.md).

## Sécurité

- L'autorisation est décidée côté serveur à partir du cookie de session signé, jamais d'un
  identifiant envoyé par le client.
- Le cookie est `HttpOnly`, `SameSite=Lax`, et `Secure` dès que l'app est jointe en https.
- Les connexions temps réel venant d'une autre origine sont refusées.
- `data/` n'est jamais commité ni copié dans l'image.

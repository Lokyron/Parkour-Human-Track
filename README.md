# Parkour Human Track

Chasse à l'homme géolocalisée en temps réel pour ateliers de parkour.
React + Vite (`src/`), Express + Socket.IO (`server/`), données dans `data/data.json`.

## Fonctionnement

- **Organisateur** : se connecte avec le mot de passe `ADMIN_PASSWORD`, crée les parties, choisit les chassés, lance la partie.
- **Joueurs** : scannent le QR code de la partie, saisissent un prénom ou pseudo, sans compte. Ils arrivent chasseurs ; l'organisateur désigne les chassés.

L'app est installable sur l'écran d'accueil (PWA) dès qu'elle est servie en https. Le service
worker ne met en cache que la coquille et les tuiles de carte : jamais l'API ni le temps réel.

## Développement

```bash
npm install
cp .env.example .env   # facultatif en dev : mot de passe "admin" par défaut
npm run dev            # client sur :5173, API sur :3001
```

## Déploiement

Voir [DEPLOY.md](DEPLOY.md).

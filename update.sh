#!/usr/bin/env bash
# Met à jour Parkour Human Track sur le LXC : récupère la dernière image
# publiée par GitHub Actions et relance le conteneur.
set -euo pipefail
cd "$(dirname "$0")"

echo "→ récupération de la dernière image"
docker compose pull

echo "→ redémarrage"
docker compose up -d

echo "→ purge des couches orphelines"
docker image prune -f >/dev/null

sleep 5
echo -n "→ version en ligne : "
curl -fsS http://127.0.0.1:3001/api/health
echo

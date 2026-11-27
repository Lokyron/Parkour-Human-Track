# 0001 — Les tracés GPS ne sont pas stockés dans `data.json`

Statut : accepté

## Contexte

`data.json` contient tout l'état (utilisateurs, parties, joueurs). `saveStore()` le réécrit en entier,
de façon synchrone (`JSON.stringify` puis `writeFileSync` et `rename`), à chaque évènement notable :
capture, ping, sortie de zone, arrêt du serveur.

Le traçage GPS ajoute un point toutes les ~5 s par joueur, conservés un an. Estimation : environ
40 Mo de JSON cumulés, soit ~75 ms de sérialisation plus une écriture bloquante de 40 Mo à chaque
sauvegarde. Le serveur est une instance unique en mémoire et pilote la boucle temps réel d'une
seconde : un tel blocage retarde les positions, les paliers de zone et les captures de toutes
les parties.

## Décision

- Les points vivent en mémoire sous `player._trace`. Le préfixe `_` les exclut du `replacer` de
  `server/store.js`, donc de `data.json`.
- Ils sont persistés **en ajout** dans `DATA_DIR/traces/<gameId>.jsonl`, une ligne JSON par point
  (`{"u","t","lat","lng"}`), par lots d'au plus 5 s (`server/traces.js`). Aucune réécriture globale.
- Au démarrage, les tracés des parties en cours ou en regroupement sont rechargés depuis ces fichiers.
- Les tracés ne passent jamais par `game:state` (milliers de points resérialisés à chaque diffusion).
  Ils sont servis une fois par `GET /api/games/:id/traces`, refusé tant que la partie n'est pas révélée.
- Les statistiques chiffrées (petites, toujours utiles) restent dans `data.json`.
- Conservation d'un an : au démarrage puis une fois par jour, les fichiers des parties terminées
  depuis plus de 365 jours sont supprimés. Les statistiques survivent.

## Conséquences

- Coût d'écriture constant et faible, indépendant de l'historique.
- Un arrêt brutal peut perdre au plus ~5 s de points ; l'arrêt propre (SIGTERM) vide la file.
  Une ligne tronquée est ignorée à la relecture.
- Le dossier `traces/` vit dans `DATA_DIR` : à inclure dans les sauvegardes, et jamais dans l'image
  Docker ni dans git (comme `data/`).
- Une seule instance serveur : la file d'attente est en mémoire du processus.

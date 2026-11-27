# Parkour Human Track — consignes Claude

App de chasse à l'homme géolocalisée : React/Vite (`src/`), Express + Socket.IO (`server/`),
données JSON dans `DATA_DIR/data.json`. Réponses et interface en français.

## Orchestration des sous-agents (`.claude/agents/`)

La session principale planifie et délègue ; elle ne lit pas tout le code elle-même.

| Besoin | Agent | Modèle |
|---|---|---|
| Trouver/résumer du code, lookups | `explorer` | Haiku |
| Lancer build, tests, smoke test | `qa-runner` | Haiku |
| Coder une tâche cadrée | `implementer` | Sonnet |
| Docker, proxy, HTTPS, sauvegardes, CI | `devops-homelab` | Sonnet |
| Architecture, sécurité, relecture avant prod | `architect` | Opus |

Enchaînement type : `explorer` → `architect` (plan, si structurant) → `implementer` / `devops-homelab`
→ `qa-runner` → `architect` (relecture si sécurité ou déploiement).

Lance en parallèle les tâches indépendantes (ex. `explorer` sur le client et sur le serveur).
Les petites modifications évidentes (une ligne, une faute) se font directement sans sous-agent.

## Règles projet
- L'autorisation se fait côté serveur depuis l'identité de session, jamais depuis un id envoyé par le client.
- Une seule instance serveur (état en mémoire).
- `data/` n'est jamais commité ni copié dans l'image Docker.
- Aucune action sur le serveur Home Lab sans validation explicite de Théo.

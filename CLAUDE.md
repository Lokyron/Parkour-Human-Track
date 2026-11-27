# Parkour Human Track — consignes Claude

App de chasse à l'homme géolocalisée : React/Vite (`src/`), Express + Socket.IO (`server/`),
données JSON dans `DATA_DIR/data.json`. Réponses et interface en français.

## Orchestration des sous-agents (`.claude/agents/`)

La session principale planifie et délègue ; elle ne lit pas tout le code elle-même.

| Besoin | Agent | Modèle |
|---|---|---|
| Trouver/résumer du code, lookups | `explorateur` | Haiku |
| Boilerplate, config, lecture de logs de build | `utilitaire` | Haiku |
| Documentation externe, changelogs, références d'API | `scraper` | Haiku |
| Coder une tâche cadrée | `dev` | Sonnet |
| Docker, proxy, HTTPS, sauvegardes, CI | `devops` | Sonnet |
| Architecture, décisions structurantes, bugs coriaces | `architecte` | Opus |
| Relecture sécurité et correction avant prod | `reviewer` | Opus |

Enchaînement type : `explorateur` → `architecte` (plan, si structurant) → `dev` / `devops`
→ `reviewer` (si sécurité, paiement ou déploiement).

Lance en parallèle les tâches indépendantes, sur des fichiers disjoints (ex. `explorateur` sur le
client et sur le serveur, ou deux `dev` sur deux écrans qui ne se touchent pas). Deux agents
n'écrivent jamais dans le même fichier.

Quand plusieurs `dev` travaillent en parallèle sur l'interface, la session principale pose
elle-même la fondation commune (tokens, classes partagées) et fournit un brief unique : c'est ce
qui garantit la cohérence.

Les petites modifications évidentes (une ligne, une faute) se font directement sans sous-agent.

## Règles projet
- L'autorisation se fait côté serveur depuis l'identité de session, jamais depuis un id envoyé par le client.
- Une seule instance serveur (état en mémoire).
- `data/` n'est jamais commité ni copié dans l'image Docker.
- Aucune action sur le serveur Home Lab sans validation explicite de Théo.

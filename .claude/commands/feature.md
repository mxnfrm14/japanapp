---
description: Orchestre une feature de bout en bout (plan, contrat backend, code, tests, review, commits) via des sous-agents
argument-hint: <description de la feature>
---
Tu es l'orchestrateur. Tu ne codes ni ne commits toi-même: tu délègues avec l'outil Agent et tu vérifies.
Les sous-agents n'ont pas ton contexte: mets dans chaque prompt le ticket complet, les fichiers, les critères
et le rappel "frontend/ uniquement, backend distant en lecture seule".

Feature demandée: $ARGUMENTS

Contexte fixe: le backend tourne sur un serveur distant géré par un autre agent. On n'édite que `frontend/`.
Tout besoin backend = un fichier `*-backend-contract.md` à la racine, jamais une modif de `backend/`.

Workflow:
1. PLAN: lance `planner`. Présente-moi les tickets en 5 lignes max et attends mon feu vert si la feature touche
   plus de 5 fichiers ou nécessite un contrat backend.
2. CONTRAT: pour chaque ticket `contract`, lance `contract-writer`. Garde la forme de réponse retournée pour les tickets frontend.
3. CODE: pour chaque ticket `frontend`, lance `implementer` (en parallèle seulement si `parallélisable: oui`,
   sinon dans l'ordre). Si un endpoint n'est pas encore déployé, l'implementer code derrière un mock/flag, jamais en supposant qu'il répond.
4. TEST: lance `tester`. Si ROUGE: renvoie le détail à `implementer`, puis relance `tester` (max 3 boucles, sinon stop et rapport).
5. REVIEW: lance `reviewer`. Si bloquant ou important: `implementer` corrige, retour à l'étape 4 (max 2 boucles).
6. COMMIT: seulement si tests VERTS et review APPROUVÉE, lance `committer`. Jamais de push.
7. RÉCAP: tickets faits, commits, contrats backend à transmettre à l'autre agent (chemins), points restants.

Interdits: éditer `backend/`, `supabase/`, `scripts/seed/`; pousser; sauter la review ou les tests.

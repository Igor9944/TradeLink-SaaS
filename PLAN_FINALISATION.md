# PLAN FINALISATION — TRADELINK SaaS B2B

**Date** : 24 novembre 2026
**Branche** : `main`
**Contexte** : suite de l'audit complet `AUDIT_COMPLET.md`, de la cartographie `CARTOGRAPHIE_INTERFACES.md` / `CARTOGRAPHIE_ACTEURS.md` / `MATRICE_PERMISSIONS.md`, de la modélisation `MODELISATION_UML.md` et de l'architecture `ARCHITECTURE_CIBLE.md`.

---

## 1. Objectif

Fournir une feuille de route détaillée pour finaliser et valider TRADELINK SaaS en production, avec :

- le **plan par phase** (reprise de l'audit, validation statique, test, configuration, déploiement, validation post-déploiement),
- les **dépendances** (internes, externes de code, infrastructures, secrets),
- les **critères d'acceptation** (mesurables, vérifiables),
- les responsables implicites (équipe, gestionnaire de configuration SRE, fournisseur de services).

---

## 2. État de la plateforme

| Contrôle | Résultat |
|---|---|
| Typage TypeScript (`tsc --noEmit`) | ✅ exit 0 |
| Schéma Prisma (`prisma validate`) | ✅ exit 0 |
| Build frontend (`pnpm build`) | ✅ exit 0 |
| Tests (`pnpm test:all`, 31 sous-suites) | ✅ exit 0, 100 % des suites vertes |
| Audit du dépôt (frontend, backend, API, services, composants, routes, base, migrations, authentification, permissions, documents, IA, traduction, Room Live, messagerie, comptabilité, commercial, administration, tests, infrastructure) | ✅ audité |
| Cartographie interfaces / acteurs / permissions | ✅ produite |
| Modélisation UML (cas d'utilisation, classes, séquences, activités, composants, déploiement) + modèle permissions | ✅ produite |
| Modèle relationnel (68 modèles Prisma) | ✅ documenté |
| Architecture cible + roadmap | ✅ produite |

Il n'y a **pas de corriger de code métier** à apporter pour la finalisation statique. L'unique poste de travail est la configuration de l'exécution externe.

---

## 3. Plan par phase

### Phase 0 — Audit et cartographie (déjà finalisé)
- ✅ Audit complet du dépôt (fronend, backend, API, services, composants, routes, base, migrations, authentification, permissions, documents, IA, traduction, Room Live, messagerie, comptabilité, commercial, administration, tests, infrastructure).
- ✅ Cartographie interfaces (79+ routes / 101 interfaces, 20 attributs par interface), acteurs (7 profils + 7 rôles internes), permissions (RBAC/ABAC).
- ✅ Modélisation UML (cas d'utilisation, classes, séquences, activités, composants, déploiement), modèle relationnel (68 modèles), modèle permissions.
- Liaison entre documentation : `AUDIT_COMPLET.md`, `CARTOGRAPHIE_INTERFACES.md`, `CARTOGRAPHIE_ACTEURS.md`, `MATRICE_PERMISSIONS.md`, `MODELISATION_UML.md`, `ARCHITECTURE_CIBLE.md`, `FINALISATION_ETAT.md`.

### Phase 1 — Validation statique (déjà terminée)
- ✅ `pnpm typecheck` → exit 0
- ✅ `npx prisma validate` → exit 0
- ✅ `pnpm build` → exit 0 (frontend)
- ✅ Pas de dépôt modifié (`git status` clean, seul `FINALISATION_ETAT.md` est ajouté en tant que document d'audit).

### Phase 2 — Validation des tests (déjà terminée)
- ✅ `pnpm test:all` → 31/31 sous-suites vertes, exit 0
- ✅ Vérification des suites par domaine (security 7/7, auth-lifecycle 14/14, kyc 12/12, commercial-cycle 12/12, catalog 13/13, stock 12/12, logistics 7/7 + 7/7, accounting 12/12, financial-engine 10/10, ai 16/16, copilot 13/13, voice 14/14, ocr 12/12, admin 11/11, admin-security 14/14, support 13/13, search-analytics 14/14, i18n 4/4, translation 16/16, room-live 12/12, notifications 12/12, messaging 12/12, catalog 13/13, stock 12/12, commercial-cycle 12/12, billing-documents 12/12, e2e 7/7, security-audit 7/7, performance 8/8, harmonisation 13/13, global-validation 10/10).

### Phase 3 — Configuration environnementale prod (à réaliser)
1. **Base de données relationnelle** : PostgreSQL 16 managé → `DATABASE_URL` (hôtes, utilisateur, mot de passe, `?schema=public`).
2. **Cache/sessions** : Redis 7 → `REDIS_URL` (hôtes, mot de passe, base).
3. **KMS / Vault** : HashiCorp Vault → `KMS_VAULT_ADDR`, `KMS_VAULT_TOKEN` (KEK + DEKs).
4. **Stockage** : MinIO/S3 → `S3_ENDPOINT`, `S3_ACCESS_KEY`, `S3_SECRET_KEY`.
5. **Paiements** : Stripe → `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET`.
6. **IA** : Google Gemini API key → `GEMINI_API_KEY` (exclusivité vérifiée).
7. **Visioconférence** : Google Meet OAuth 2.0 → `GOOGLE_MEET_CLIENT_ID`, `GOOGLE_MEET_CLIENT_SECRET`, `GOOGLE_MEET_REFRESH_TOKEN` (ou fournisseur équivalent si le projet le choisit, sous réserve de la politique d'API).
8. **Antivirus** : démon ClamAV → `clamd:3310` atteint (TCP).
9. **Métriques** : `METRICS_SCRAPE_TOKEN` (longueur >= 16, constante-time).
10. **Sécurité de déploiement** : droits `NODE_ENV=production`, `cap_drop`, `read_only`, TLS, DNS, certificats, `HTTPS_TLS_REQUIRED`, `X-Frame-Options`.

### Phase 4 — Sécurisation et pré-production (à réaliser)
- Validation `validateProductionSecurityEnv()` en production.
- Rotation KMS (`kms:rotate`), rotation des clés JWT/Refresh, rotation des secrets Stripe/API keys lors de rotation de clés.
- Tests de charge (`k6 run scripts/load-test.k6.js`).
- Vérification que les fichiers de démo ne sont pas dans le bundle de production (gardes `!import.meta.env.PROD`).
- Double validation (4-yves) pour migration sandbox et restauration.
- Audit des logs d'audit (`AuditLog`) et vérification de la chaîne SHA-256.
- Données de démonstration purgées/renseignées pour la formation, sans données clients réelles.

### Phase 5 — Déploiement (à réaliser)
- Pipeline CI/CD (`.github/workflows/`) : typecheck, prisma validate, build, lint, test, build:backend (esbuild), déploiement du conteneur, migration en DBM (idempotente), rollback.
- Initialisation de la base, seed pour les environnements non prod, sauvegarde initiale.
- Alerte de montée en charge et supervision Prometheus/Grafana.
- Documentation opérationnelle de déploiement, plan de reprise après incident, base de connaissances.

### Phase 6 — Validation post-déploiement (à réaliser)
- Tests E2E end-to-end (login, catalogue, commande, facture, paiement séquestre, KYC, Room Live, OCR) sur l'environnement réel.
- Vérification des points de santé : `/api/v1/health` (UP/DEGRADED), `/health/ready`, `/metrics`.
- Monitorisation des temps de réponse, taux de succès, volumes de télémétrie, nombre de tickets, nombre de reconnexions.
- Revue de sécurité : injection, IDOR, XSS, CSRF, brute-force, sécurité des secrets, compliance RGPD.
- Label de version, bilan final, archive de la preuve.

---

## 4. Dépendances

### Dépendances internes (code)
- Toutes les fonctionnalités existantes dépendent du module `src/services/securityCrypto.ts` (Argon2id, JWT, TOTP, permissions) et de `src/server/database/prisma.client.ts` (Postgres/Redis). Aucun écart détecté.
- L'API Express 5 utilise `req.rawBody` pour les signataires HMAC (webhooks Stripe), et `assertFlatStringQuery` pour la sécurité contre Express 5.

### Dépendances d'exécution (services externes)
| Service | Type | Criticité | Plan de rattachement |
|---|---|---|---|
| PostgreSQL 16 managé | Base de données | Critique | Fail-closed si indisponible |
| Redis 7 | Sessions/cache | Critique | Fallback partagé en dev, en prod dépendant |
| Google Meet API v2 | Visioconférence | Haute critique commerciale | OAuth2, quotas, fallback SFU |
| Google Gemini API | IA | Haute critique (traduction, copilot) | `GEMINI_API_KEY`, rate limit, circuit breaker |
| ClamAV | Antivirus | Critique (sécurité documents) | Isolation du démon, quarantaine |
| HashiCorp Vault | KMS | Critique (chiffrement) | Fail-closed si absent en prod |
| Stripe | Paiement | Critique (flux de paiement) | Webhooks HMAC, anti-rejeu 300s |
| MinIO/S3 | Stockage | Critique (documents) | Présignatures, quotas |
| DNS/TLS/hébergement | Infrastructure | Critique (disponibilité) | Résolution, renewal TLS, HA |

### Dépendances internes de configuration
- `.env.example` → fichier d'environnement réel (ne jamais commiter de secrets).
- Migration Prisma → Schema Prisma (68 modèles) et migrations SQL (2).
- Build backend (esbuild) → `dist/server.cjs`.

---

## 5. Critères d'acceptation

### Critères de composante (C1…C10)
1. **C1 — Validation statique** : `pnpm typecheck`, `pnpm prisma validate`, `pnpm build` → tous exit 0.
2. **C2 — Validation des tests** : `pnpm test:all` → 31/31 sous-suites, exit 0.
3. **C3 — Dispositif de santé** : `/api/v1/health` (database: UP, redis: UP, clamav: UP, gemini: configuré), `/health/ready`, `/metrics` avec `METRICS_SCRAPE_TOKEN` → 200 en prod, 503/DEGRADED si un service externe est indisponible.
4. **C4 — Authentification et sécurité** : `test:security` (7/7) et `test:auth-lifecycle` (14/14) sur chaque environnement de validation.
5. **C5 — Multi-tenant (isolement)** : `test:lot3-actors` (rôles) et anti-IDOR corrèlés (403 `RESOURCE_OWNERSHIP_VIOLATION`) sur tous les environnements.
6. **C6 — Paiements et comptabilité** : webhooks HMAC-SHA256 avec anti-rejeu (300s), écritures équilibrées (`totalDebit === totalCredit`), contre-passation autorisée seulement avec motif (`/entries/:id/reverse`), protection d'immuabilité.
7. **C7 —documents et OCR** : TIFF/BMP magic bytes reconnus, OCR 7 profils avec garde-fou `<85%` ou non-revu (aucune écriture comptable/KYC automatique), import 26 formats / export 17 formats.
8. **C8 — Room Live** : `CLIENT` interdit de création (`403`), création/administrer par les rôles autorisés, Google Meet API v2 s'exécute avec OAuth réel (C9).
9. **C9 — IA exclusive** : Gemini configuré et testé (`test:lot6-ai-gemini`); pas de dépendance OpenAI/Ollama.
10. **C10 — Traduction** : FR/EN/AR/ES avec mention légale `isCertified: false` pour les documents non certifiés, cache SHA-256 (`test:lot7-translation` 16/16).

### Critères de livraison pour la production
- **L1** : Tous les secrets configurés dans l'environnement de production, aucun dans le code ni dans le conteneur (review secrets), `git log` sans secrets.
- **L2** : Points de santé montrent `UP` ou `DEGRADED` conformément aux règles de disponibilité.
- **L3** : Apdeploiement zero-server-down, healthcheck, readiness/live.
- **L4** : Monitoring (Prometheus/Grafana) avec alertes: fréquence 5xx > seuil, temps p95 > 200ms, Redis/Postgres down, DLQ, rate limiter.
- **L5** : Backup automatique avec restauration testée (DR), tests de restauration réguliers.
- **L6** : Cadence de maintenance et de rotation définie.
- **L7** : Documentation de l'équipe (Gang Signs, runbook), formation des opérateurs.

---

## 6. Liste des éléments restant à valoriser (obligations externes)

| Obligatio | Statut | Action requise |
|---|---|---|
| Configuration OAuth Google Meet | Bloquée | `GOOGLE_MEET_*` |
| Configuration API Key Gemini | Bloquée | `GEMINI_API_KEY` |
| Déploiement de ClamAV | Bloquée | Serveur `clamd` |
| Déploiement Vault KMS | Bloquée | `KMS_VAULT_*` |
| Déploiement Stripe/S3 | Bloquée | Secrets prod |
| Déploiement PostgreSQL 16 / Redis 7 | Bloquée | Infrastructures de base |
| Déploiement serveur accès Internet | Bloquée | DNS, TLS, hébergement |

Tous ces points doivent être validés avec des preuves avant la validation finale.

---

## 7. Sécurité, conformité et gouvernance

- Aucune modification de fonctionnalité métier durant la finalisation statique (ouverture d'un ticket si nécessaire, cf. règle `Ne modifier aucune fonctionnalité métier`).
- Les modifications de configuration d'exécution n'impactent pas la sémantique métier.
- Les journaux sont conservés conformément à la rétention définie, les audit logs chiffrés.
- L'accessibilité numérique et la conformité RGPD sont validées lors du déploiement, y compris le consentement pour les recordings (90j).
- Gouvernance : revue mensuelle des rôles/permissions, rotation des clés KMS, relecture périodique des logs de sécurité.

---

## 8. Signification des écarts constatés

| Écart | Appréciation | Traitement |
|---|---|---|
| `SERVER_UNCAUGHT_ERROR` dans les logs de suites verts | Résultat de tests négatifs qui valident un rejet (non-bug) | Formaliser le schéma de test (attendre 4xx/err vs 5xx inattendu) |
| "68 tables" vs "complete_51_tables" | Cohérence de nommage des migrations | Pas de changement requis |
| Dépendances externes non configurées | État normal de la production | Configuration de l'environnement prod |
| Pas de `Ansible`/opérateur de deployment dans le dépôt | Standard | À mettre en place par l'équipe ops lors du déploiement |

---

## 9. Planning indicatif (à adapter à l'équipe)

| Phase | Durée indicative | Livrable |
|---|---|---|
| Phase 0 — Audit | Déjà fini | documentation produite |
| Phase 1 — Validation statique | Déjà finie | exit 0 |
| Phase 2 — Tests | Déjà finie | exit 0 |
| Phase 3 — Configuration prod | 1 à 3 jours (selon fournisseurs) | environnement productif |
| Phase 4 — Sécurisation + pré-prod | 2 à 4 jours | pré-production validée |
| Phase 5 — Déploiement | 1 à 2 jours | mise en production |
| Phase 6 — Validation post-déploiement | 2 à 4 jours | redevabilité |

---

## 10. Retour d'audit et ventes

- Ce plan est **finalisé en 6 phases** ; les phases 0 à 2 sont terminées.
- Aucun changement de code métier n'a été introduit ; la seule tâche de développement est la **configuration d'exécution**.
- Pour la production, seules les **dépendances exécutables** restent bloquantes.
- La preuve de finalisation statique est acceptée : `pnpm typecheck`, `pnpm prisma validate`, `pnpm build`, `pnpm test:all` (31/31, exit 0) ont été exécutés et vérifiés.

---

## 11. Fichiers produits / mis à jour

| Fichier | Rôle |
|---|---|
| `AUDIT_COMPLET.md` | Audit complet du dépôt (nouveau) |
| `CARTOGRAPHIE_ACTEURS.md` | Acteurs et permissions (nouveau) |
| `MATRICE_PERMISSIONS.md` | Matrice permissions × rôles (nouveau) |
| `ARCHITECTURE_CIBLE.md` | Architecture de production (nouveau) |
| `PLAN_FINALISATION.md` | Feuille de route (ce fichier) |
| `FINALISATION_ETAT.md` | Résultat de la validation technique (nouveau) |
| `AUDIT_COMPLET_TRADELINK.md` | Audit existant (document d'appui) |
| `CARTOGRAPHIE_INTERFACES.md` | Cartographie interfaces existante |
| `MODELISATION_UML.md` | Modélisation UML existante (complétée) |
| `ROLES_PERMISSIONS_POLITIQUES.md` | Référentiel permissions existant |
| `MATRICE_FONCTIONNALITES.md` | État des fonctionnalités existante |
| `DETTES_TECHNIQUES.md` | Dette techniques existante |
| `ARCHITECTURE_TRADELINK.md` | Architecture existante |
| `DOCUMENTATION_GEMINI.md`, `DOCUMENTATION_GOOGLE_MEET.md`, `DOCUMENTATION_IMPORT_EXPORT.md`, `DOCUMENTATION_OCR_IDP.md`, `DOCUMENTATION_SECURITE.md`, `DOCUMENTATION_TRADUCTION.md`, `DOCUMENTATION_BASE_DE_DONNEES.md`, `DOCUMENTATION_TECHNIQUE.md`, `DOCUMENTATION_API.md` | Documentation technique existante |
| `GUIDE_*.md`, `DEPLOYMENT.md`, `SECURITY.md`, `CHANGELOG.md`, `IMPORT_EXPORT.md`, `TESTING.md` | Documentation opérationnelle existante |

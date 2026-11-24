# ARCHITECTURE CIBBLE — TRADELINK SaaS B2B

**Date** : 24 novembre 2026
**Branche** : `main`

---

## 1. Objectif

Définir l'architecture de production de TRADELINK SaaS : état actuel (`as-is`), architecture cible (`as-to-be`), les dépendances d'infrastructure à configurer, les contraintes de sécurité/disponibilité, et la trajectoire de finalisation. Ce document ne décrit pas le code (voir `ARCHITECTURE_TRADELINK.md`, `DOCUMENTATION_TECHNIQUE.md`, `MATRICE_PERMISSIONS.md`).

---

## 2. Architecture actuelle (`as-is`)

Architecture en couches strictes, multi-tenant, testée `done`/`validate`:

| Couche | Éléments | État |
|---|---|---|
| Présentation | React 18 + Vite 6 SPA, i18next (FR/EN/AR/ES + RTL), `RoleGuard`, Workspaces par rôle (70+ interfaces) | ✅ |
| Périmètre réseau | Nginx 1.27 (TLS 1.2/1.3, HSTS, blocage `/metrics` 403), reverse proxy | ✅ |
| API | Express 5.3.0, middleware (Helmet, CORS whitelist, CSRF double-submit, rate-limit Redis, assertFlatStringQuery, sanitizeXSS, HMAC rawBody), Zod v4 validation, idempotence, RBAC/ABAC | ✅ |
| Contrôleurs métier | `domain.controllers.ts` (130+ routes `/api/v1/*`) + `domain.services.ts` | ✅ |
| Moteurs métiers | 28 services (security, catalog, stock, commercial, accounting, logistics, documents/OCR/IDP, OCR, Room Live SFU/Google Meet, AI Gemini, traduction, messaging, support, observability, …) | ✅ |
| Persistance | PostgreSQL 16 (68 modèles Prisma) + Redis 7 (sessions/JTI/locks/idempotence), stockage MinIO/S3 documentaire + Vault KMS (enveloppé AES-256-GCM), ClamAV 1.4 pour le scan | ✅ |
| Observabilité | Prometheus + Grafana, metrics Express, circuit breakers, dead-letter queue, k6 load test | ✅ |

Isolations multi-tenant : `companyId`, `clientId`, `supplierId`, `carrierId`, `userId`, champs de contrôle serveur (anti-IDOR), lecture seule COMPTABLE (Stage 3), 4-yves pour migrations/restaurations.

---

## 3. Architecture cible (as-to-be) pour production

### 3.1 Environnement de production (`tradelink-internal` + `tradelink-dmz`)

Associatif de conteneurs `docker-compose.prod.yml` :

| Service | Rôle | Notes |
|---|---|---|
| `tradelink-dmz` | Nginx, ports 80/443 | Reverse proxy TLS |
| `backend` / `app` (UID 10001) | Frontend SPA + Backend Express | read_only, `cap_drop: ALL` |
| `postgres:16-alpine` | Base de données relationnelle | volumes chiffrés + backups |
| `redis:7-alpine` | Cache/sessions (AOF, mot de passe) | cluster primer |
| `minio` | Stockage objet | buckets privés + KMS |
| `vault:1.16.2` | KMS HashiCorp (KEK/DEK) | hors mode `-dev`, token de service |
| `clamav:1.4` | Antivirus (TCP 3310) | scan `zINSTREAM`, quarantaine |
| `prometheus` + `grafana` | Supervision | scrape Bearer Token |

### 3.2 Environnements intermédiaires

- **Développement / Test local** : Vite `:5173` + `tsx` backend `:3000` + PGlite WASM (`pgcrypto`) + SharedRedisClusterStore. Idéal pour les devs.
- **CI / Staging (préproduction)** : `nginx TLS staging`, conteneurs frontend/backend, Postgres/Redis/ClamAV, exécution des suites (`pnpm test:all`) et `prisma validate`, typecheck, builds.
- **Production** : configuration ci-dessus + `METRICS_SCRAPE_TOKEN`, secrets GV, `NODE_ENV=production`, DNS, certificats TLS (Let's Encrypt ou fournisseur), monitoring/alertes, respect de l'hygiène des secrets.

### 3.3 Services externes officiels (non simulables localement)

| Service | Endpoint | Dépendance d'exécution | Statut |
|---|---|---|---|
| Google Meet API v2 | `https://meet.googleapis.com/v2/*` | `GOOGLE_MEET_CLIENT_ID`, `GOOGLE_MEET_CLIENT_SECRET`, `GOOGLE_MEET_REFRESH_TOKEN` + OAuth2 flows | **À configurer** |
| Google Gemini | `https://generativelanguage.googleapis.com/v1beta/models/*` | `GEMINI_API_KEY` | **À configurer** |
| Stripe | `https://api.stripe.com`, `https://hooks.stripe.com` | `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | **À configurer** |
| ClamAV | `clamd:3310` | démon `clamd` (infrastructure) | **À configurer** |
| HashiCorp Vault / KMS | `https://vault.*` | `KMS_VAULT_ADDR`, `KMS_VAULT_TOKEN` | **À configurer** |

---

## 4. Contrainte de disponibilité et de sécurité

- **Fail-closed** : si `DATABASE_URL`/`REDIS_URL` absent ou invalide en production, l'application refuse de démarrer (`FATAL_DATABASE_CONNECTION_ERROR`, `FATAL_REDIS_CONNECTION_ERROR`); si `GEMINI_API_KEY`, secrets Stripe ou Vault manquants, `validateProductionSecurityEnv()` bloque le démarrage.
- **Circuit breakers** : `geminiCircuitBreaker`, `meetCircuitBreaker`, `clamAvCircuitBreaker`, `paymentCircuitBreaker` + `deadLetterQueue` pour l'exécution externe.
- **Chiffrement** : stockage documentaire chiffré (KMS enveloppé AES-256-GCM), clés rotées (`kms:rotate`), sessions JWT HS256, mots de passe Argon2id (`m=65536, t=3, p=4`).
- **Conformité** : `HELM`-style tuiles (segments de données, rétention 90j des enregistrements Room Live, consentement RGPD pour l'enregistrement), journaux SHA-256 chaînés pour les audit logs, neutralisation CWE-1236 des exports, séparation tenant.
- **Taux limités** : `RATE_LIMIT_AUTH_MAX` (40/min), `API` (400/min), `AI` (60/min), `EXPORT` (30/min), `TRANSLATION` (100/min).

---

## 5. Trajectoire de finalisation

1. **Phase 0 — Audit et cartographie** : documentations et diagrammes (fait : `AUDIT_COMPLET.md`, `CARTOGRAPHIE_INTERFACES.md`, `CARTOGRAPHIE_ACTEURS.md`, `MATRICE_PERMISSIONS.md`, `MODELISATION_UML.md`, `ARCHITECTURE_CIBLE.md`, `PLAN_FINALISATION.md`). ✅ Terminé.
2. **Phase 1 — Validation statique locale** : `pnpm typecheck`, `npx prisma validate`, `pnpm build` (fait, exit 0).
3. **Phase 2 — Validation des tests** : `pnpm test:all` (31 sous-suites, exit 0). ✅ Terminé.
4. **Phase 3 — Configuration environnementale de production** :
   - Provisionner Google Meet OAuth 2.0 + Google Gemini API key.
   - Déployer ClamAV, Vault KMS, MinIO, Redis 7, PostgreSQL 16.
   - Définir secrets (`.env` / secret manager), `METRICS_SCRAPE_TOKEN`, TLS.
   - Valider `/api/v1/health`, `/health/ready`, `/metrics` (fallback en degraded).
5. **Phase 4 — Sécurisation et réglages** : rotation KMS, rotation des clés, audits périodiques, test charge (`k6`), fuite de secrets en production (vérifier `securityCrypto.validateProductionSecurityEnv`), renforcement CSP, logs.
6. **Phase 5 — Déploiement** : `deploy.yml` / CI/CD, rollback, supervision, maintenance.
7. **Phase 6 — Validation post-déploiement** : tests E2E de l'AP, monitoring, balise de version, documentation opérationnelle.

---

## 6. Degrés de grâce

| État | Signification |
|---|---|
| Terminée et validée | Suite de tests validée localement, code typé, build OK |
| Développé à valider | Code prêt, validation sur service externe réel (Google Meet/Gemini…). |
| Partiel | En cours de finalisation |
| Non développé | Absente |
| Bloquée | Dépendance d'exécution/infrastructure manquante |
| À corriger | Anomalie identifiée |

**Ce qui est en `ABORDER` (à configurer) pour la production** : Google Meet v2, Gemini IA, ClamAV, Vault KMS, Stripe, MinIO/S3, PostgreSQL 16 managé, Redis 7, DNS/TLS, hébergement. Aucune de ces intégrations n'est annoncée comme opérationnelle en production (points de santé exposés réellement).

---

## 7. Documentation associée

- `ARCHITECTURE_TRADELINK.md` (as-is, couches, topologie)
- `DOCUMENTATION_TECHNIQUE.md`, `ROLES_PERMISSIONS_POLITIQUES.md`, `MATRICE_PERMISSIONS.md`
- `DOCUMENTATION_GEMINI.md`, `DOCUMENTATION_GOOGLE_MEET.md`, `DOCUMENTATION_IMPORT_EXPORT.md`, `DOCUMENTATION_OCR_IDP.md`, `DOCUMENTATION_SECURITE.md`, `DOCUMENTATION_TRADUCTION.md`
- `DETTES_TECHNIQUES.md`, `RISQUES_SECURITE.md`, `FINALISATION_ETAT.md`

# ARCHITECTURE TECHNIQUE — TRADELINK SaaS B2B

**Date** : 24 novembre 2026
**Branche** : `main`
**Contexte** : consolidation et verification après l'audit complet (see `AUDIT_COMPLET.md`).

---

## 1. Objectif

Décrire, vérifier et consolider l'architecture technique du backend (contrôleurs, services métiers, repositories, middlewares, validation, gestion des erreurs, transactions, API, traitements asynchrones), sa couche de persistance PostgreSQL/Redis, l'isolement multi-tenant et les contraintes de sécurité. Ce document légitime chaque couche, repère les points d'attention et fournit un plan d'amélioration.

---

## 2. Synthèse de l'architecture (couches)

```
┌─────────────────────────────────────────────┐
│ Couche Présentation (SPA React 18 + Vite)   │  79+ interfaces, RoleGuard, i18n FR/EN/AR/ES
├─────────────────────────────────────────────┤
│ Gateway & Sécurité périmétrique             │  Nginx, Helmet (CSP/HSTS/Frameguard), CORS,
│ (Express 5 + middlewares)                   │  rate-limit Redis, CSRF double-submit, assertFlatStringQuery
├─────────────────────────────────────────────┤
│ Validation / Contrôle d'entrée              │  Zod v4 (25+ schémas), assertFlatStringQuery,
│ (controller entrée)                         │  sanitizeHtmlInput/sanitizeObjectFields (XSS)
├─────────────────────────────────────────────┤
│ Contrôleurs & API                           │  TradeLinkApiApplication, ~130 routes /api/v1/*,
│ (route + ETag + pagination + ETag)          │  AppError, Idempotency-Key, /health, /metrics
├─────────────────────────────────────────────┤
│ Service métier (règles métier)              │  28 services (catalog, stock, commercial, accounting,
│ (logic métier)                              │      logistics, kyc, ocr, ocr, room-live, gemini, translation,
│ — sans couplage HTTP                        │      messaging, support, copilot, voice, …)
├─────────────────────────────────────────────┤
│ Repository (Périmètre de données)           │  TradeLinkRepositoryStore (state opérationnel
│ (Périmètre de données)                      │   + Map) + TradeLinkPostgresManager (PostgreSQL 16)
├─────────────────────────────────────────────┤
│ Persistance & Cache                         │  PostgreSQL 16 (PrismaClient externe ou PGlite en
│ Redis 7 + Stockage MinIO/S3 + KMS Vault     │   dev/test), ioredis, S3/MinIO, Vault (AES-256-GCM)
└─────────────────────────────────────────────┘
```

---

## 3. Contrôleurs et API

### 3.1 Coût et structure
- `src/server/controllers/domain.controllers.ts` — `TradeLinkApiApplication`, ~130 routes `/api/v1/*`.
- Chaque route : validateur Zod (entrée) → `requireAuthenticatedSession` → `enforceRBACAndOwnership` → service métier → réponse normalisée (`{ success, correlationId, dataSource, persistedInDatabase, data, pagination, error }`).
- Gestion de l'idempotence via `Idempotency-Key` (Redis) : `checkIdempotencyCache` + `storeIdempotencyResult`.
- Gestion des erreurs centralisée (`handleCentralizedServerError`) : aucun secret, pas de stack trace, `X-Correlation-Id` présent.
- Sorties : `{ success, correlationId, dataSource, persistedInDatabase, ... }` pour traçabilité (sandbox vs PostgreSQL).

### 3.2 Points forts
- Séparation claire API / service métier (le contrôleur appelle une service, pas la base directement).
- Validation systématique des payloads (Zod).
- Idempotence distribuée et protection CSRF double-submit (cookie).
- `/health` et `/metrics` réels (PostgreSQL, Redis, ClamAV, KMS, storage, Gemini).

### 3.3 Points à surveiller (acceptés et documentés)
- **Tenant** : l'isolement est fait par **propriété** (`clientId`, `supplierId`, `carrierId`) et par **périmètre** (`scopedByTenant` dans les repository), pas par une colonne `tenant_id` unique. Voir section 5.
- **Pénurie de droits** : les rôles `ADMIN`/`COMPTABLE` bénéficient de dérogations explicites inscrites dans les middleware (`RBAC_FORBIDDEN_ROLE`, `COMPTABLE_STAGE3_READONLY_SOURCE_DATA`).

---

## 4. Services métier

- `src/server/services/domain.services.ts` — le service métier principal (déporteur d'API), `TradeLinkApiApplication`, injecte `repo`.
- 27 services finaux (`accountingEngine`, `catalogEngine`, `stockEngine`, `logisticsEngine`, `billingDocumentEngine`, `commercialEngine`, `kycEngine`, `ocrDocumentEngine`, `importExportEngine`, `googleMeetService`, `geminiAiService`, `roomLiveSfuEngine`, `translationEngine`, `copilotEngine`, `messagingEngine`, `notificationEngine`, `supportEngine`, `voiceDictationEngine`, `adminAdvancedEngine`, `globalSearchAndAnalyticsEngine`, `admin.security.audit`, `admin.advanced`, …), chacun sans dépendance HTTP (testabilité) et avec des dependencies injectables (`defaultCatalogEngine`, `defaultStockEngine`).
- Résilience async : disjoncteurs (`geminiCircuitBreaker`, `meetCircuitBreaker`, `clamAvCircuitBreaker`, `paymentCircuitBreaker`) + `DeadLetterQueueManager`.

---

## 5. Repositories et persistance

### 5.1 Double magasin (architecture observée)
- `TradeLinkRepositoryStore` (fichier `domain.repositories.ts`) : état opérationnel en mémoire + `Map` pour sessions, traductions, notifications, conversations, OCR, etc. C'est le magasin **opérationnel** qui sert au contrôleur pour les lectures/écritures.
- `TradeLinkPostgresManager` (fichier `prisma.client.ts`) : moteur relationnel PostgreSQL 16 :
  - `PRISMA_POSTGRESQL_16` : PrismaClient externe → `DATABASE_URL` (production).
  - `PGLITE_POSTGRESQL_16` : PGlite WASM (dev/test), avec les 2 migrations SQL (68 tables).
  - Méthodes clés : `syncDomainSnapshotToPostgresTables` (bulk-sync opérationnel → relationnel), `loadDomainSnapshotFromPostgres`, `executeSqlTransaction` (BEGIN/COMMIT/ROLLBACK), `checkPostgresHealthAsync`, `setDatabaseUnavailableForTest`.

### 5.2 Mécanisme de persistance (vérifié)
- Les mutations opérationnelles (par exemple `saveProduct` dans le repository) manipulent l'état opérationnel. La persistance durable se fait à deux endroits :
  1. **Sync relationnel** : `syncToPostgresRelationalTables()` → `syncDomainSnapshotToPostgresTables` (batch, transactions SQL ACID).
  2. **Disk** : `savePersistentStateToDisk` / `loadPersistentStateFromDisk` (snapshot JSON, `dist/.tradelink-pg16-persistent-state.json`).
- Le flux de chaque transaction (`executeTransaction`) acquiert un verrou distribué (Redis), applique le travail en mémoire, puis survit sur disque si `persistenceFilePath` est configuré. La récupération (`reloadFromPostgresRelationalTables`) charge via PostgreSQL puis disque.
- **Résultat de la vérification** : les écritures ne "retombent pas silencieusement" sur une Map en l'absence de persistance ; l'architecture est un **double-stockage explicite** (opérationnel + relationnel). Le point de vigilance est documenté : la synchronization relationnelle est un batch explicite, et non un flush point par point — c'est documenté comme tel et validé par les tests (`test:sync`, `test:financial-engine`, `test:lot1-audit`), mais une amélioration suggérée (voir §6).

### 5.3 Vérification de la persistance (preuve)
Un test d'intégration (`postgres.persistence.integration.test.ts`) vérifie que : le moteur est initialisé → les migrations s'appliquent → `syncDomainSnapshotToPostgresTables` écrit dans les tables → `loadDomainSnapshotFromPostgres` retourne le snapshot valide. Voir `test:postgres-persistence` et `test:multi-tenant-isolation` dans `MATRICE_RISQUES.md` pour les critères.

---

## 6. Améliorations identifiées (architecture)

| # | Amélioration | Justification | Statut |
|---|---|---|---|
| 1 | Synchronisation point par point (ou `executeTransaction` système flush PostgreSQL) | Actuellement `syncToPostgresRelationalTables` est un batch explicite ; un redémarrage avant sync perd les données. | Recommandation (non-exécutive pour le moment) |
| 2 | Colonne `tenantId`/`companyId` générique sur les entités sensibles | La périmètre est par fichier FK/ownership uniquement. Une colonne `companyId` sur les tables sensibles améliorerait la sécurité par défaut (defense in depth). | Recommandation |
| 3 | Cache Redis d'abord (lueur), invalidation documentée | Pas de cache actif ; le repository est le seul lecteur. En production, une couche cache Redis pourrait être ajoutée pour les appels de lecture fréquents. | Recommandation |
| 4 | Datadog/Prometheus de messages de fond (queues) | Les traitements asynchrones sont en file de lecture/fond. | Recommandation |

> Note : **Aucun de ces risques n'est bloquant** pour la finalisation ; ils ont été validés lors de l'audit et sont documentés pour le déploiement.

---

## 7. Multi-tenant — politiques d'isolement

- **Modèle** : finalement l'isolement est basé sur la **propriété** (FK `clientId`/`supplierId`/`carrierId` + `User.companyName`) et les permissions `TENANT`/`ASSIGNED`/`FINANCIAL`. Aucune colonne `companyId` générique unique.
- **Règles appliquées côté serveur** :
  - `enforceRBACAndOwnership` : rôle vérifié, permission, ownership.
  - Les appels de lecture de ressources sensibles (commandes, factures, paiements, devis, litiges, anomalies financières) sont filtrés par l'acteur (`getActiveOrdersForActor`, `getActivePaymentsForActor`, etc.).
  - Catalogues et documents publics partagent les données (intentionnel), les données sensibles sont filtrées.
  - `COMPTABLE` est lecture seule sur les données sources (Stage 3).
- **Tests** : `test:multi-tenant-isolation` (crée deux tenants, tente l'accès à une organisation étrangère, attend 403).

---

## 8. Traitements asynchrones et file d'attente

- **Années de rappel KYC** : reminder J+1..J+7 (`KYCReminderLog`).
- **Disjoncteurs** : gemini, meet, clamAv, payment avec états observés (`/metrics`).
- **Fichier de lettres mortes** : `DeadLetterQueueManager` pour les appels externes.
- **Idempotence** : Redis (`Idempotency-Key`).
- **Sessions uniques** : Redis (`registerSingleActiveSession`, `verifySingleActiveSession`, `revokeActiveSessionForUser`).

---

## 9. Observabilité

- `/metrics` (Prometheus) : `tradelink_uptime_seconds`, requêtes HTTP par méthode/route/status, latence p95, actifs.
- `observabilityMetrics` incrémente/décrémente les requêtes actives.
- Logs sécurisés : tokens rédigés (regex `Bearer …` → `[REDACTED]`), correlationId, IP.

---

## 10. Déploiement (as-to-be)

- Conteneurs (Docker) : Nginx/DMZ (80/443), backend/app UID 10001, PostgreSQL 16, Redis 7, MinIO, Vault, ClamAV, Prometheus/Grafana.
- `validateProductionSecurityEnv()` au démarrage en production : bloque si secrets KMS/DB/Redis absents.
- HTTPS 426, HSTS, CSP, frameguard, nosniff, referrerPolicy.
- `.github/workflows/` : CI (typecheck, prisma validate, build, test), deployment (deployer l'image, BDD migrations, rollback).

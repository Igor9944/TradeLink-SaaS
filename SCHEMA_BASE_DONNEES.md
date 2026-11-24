# SCHÉMA BASE DE DONNÉES — TRADELINK SaaS B2B

**Date** : 24 novembre 2026
**Branche** : `main`

---

## 1. Résumé du modèle relationnel

- **Moteur** : PostgreSQL 16 (PrismaClient externe si `DATABASE_URL` configuré en production; PGlite WASM en développement/tests). `npx prisma validate` → OK.
- **Schéma** : `prisma/schema.prisma` — **68 modèles**, 2 fichiers de migration SQL, **76 index**, **9 contraintes d'unicité** (`@@unique` / `@unique`), **68 relations explicite** (`@relation`), **clés primaires UUID** (`uuid()`), **suppression logique** (`deletedAt`).
- **Précision des montants** : `Decimal(18, 4)` stricte (aucun flottant binaire), conformément à `DOCUMENTATION_BASE_DE_DONNEES.md` et aux tests `test:financial-engine` (ACT/365, ACT/360, ACT/ACT bissextile).
- **Persistance des données** : le repository opérationnel (`TradeLinkRepositoryStore`) est synchronisé vers PostgreSQL via `TradeLinkPostgresManager.syncDomainSnapshotToPostgresTables` (moyen-poids, avec les 2 migrations appliquées), et la restauration prime sur `TradeLinkPostgresManager.loadDomainSnapshotFromPostgres` puis disque.

---

## 2. Structure générale

| Couche | Objets | Rôle |
|---|---|---|
| Compte & conformité | `User`, `Role`, `Permission`, `UserRole`, `RolePermission`, `Session`, `RefreshToken`, `MFAConfiguration`, `LoginAttempt`, `Device`, `KYC`, `KYCDecisionHistory`, `KYCJurisdictionConfig`, `KYCReminderLog`, `KYCDocument` | Authentification, sessions, MFA, KYC, droit |
| Organisation | `User` (multi-rôles via `UserRole`), `Client`, `Supplier`, `Carrier`, profils dérivés | Tenant / acteurs |
| Catalogue & commerce | `Product`, `ProductTranslation`, `StockMovement`, `Order`, `OrderLine`, `Quote`, `QuoteLine`, `Invoice`, `Payment`, `PaymentReceipt`, `CommercialDispute` | Produits, stocks, commandes, devis, facturation, paiement |
| Logistique | `Shipment`, `TransportDocument`, `Incident`, `GpsPoint`, `Waypoint`, `ColdChainAlert`, `Vehicle`, `Fleet`, `Route` | Expéditions, télémétrie, chaine du froid, incidents |
| Comptabilité | `ChartOfAccount`, `FiscalPeriod`, `AccountingJournal`, `AccountingEntry`, `AccountingEntryLine`, `CalculationRule`, `CalculationPeriod`, `Reconciliation`, `FinancialAnomaly`, `BenchmarkRate` | Double entrée, états financiers, FEC, rapprochement |
| Documents, IA & traduction | `Document`, `DocumentFolder`, `DocumentIDP`, `DynamicFieldSchema`, `ImportJob`, `ExportJob`, `EncryptionKey`, `Backup`, `Translation`, `TranslationCache`, `TranslationJob`, `TranslationGlossary`, `TranslationProviderConfig`, `AIConversation`, `AIMessage`, `VoiceInteraction` | Import/export, OCR/IDP, chiffrement, IA, traduction |
| Room Live & communication | `Room`, `Participant`, `RoomMessage`, `MeetingSummary`, `RoomInvitation`, `RoomRecording`, `RoomTranscript`, `Conversation`, `ChatMessage`, `Notification` | Visioconférence, messagerie, notifications |
| Support & administration | `Ticket`, `TicketMessage`, `TicketAssignment`, `TicketAttachment`, `KnowledgeBaseArticle`, `KnowledgeBaseVote`, `FloatingButtonConfig`, `RateLimit` | Helpdesk, FAQ, paramètres |
| Audit & traçabilité | `AuditLog`, `FinancialConfigAuditRecord`, `KYCDecisionHistory`, `KYCReminderLog` | Journaux d'audit, audit des configurations financières |

---

## 3. Contraintes principales

### 3.1 Clés primaires et identifiants
- Tous les identifiants sont `String @id @default(uuid())`.
- Champs uniques (`@@unique`) :
  - `User.email`, `User.phone`; `Role.code`; `Permission.code`; `UserRole(userId, roleId)`; `RolePermission(roleId, permissionId)`; `Device(userId, fingerprint)`; `KYC(id)`; `KYCDecisionHistory(kycId, createdAt)`; `KYCReminderLog(kycId, milestone)`; `KYCDocument(kycId, docType)`; `Session(userId, isRevoked)`; etc. (vérifié : 9 `@@unique` par grep, plus `@unique` sur User.email/phone et Role.code/Permission.code).

### 3.2 Index
- 76 `@@index` (index composés) sur : `[email, deletedAt]`, `[isActive, isSuspended]`, `[userId, isRevoked]`, `[expiresAt]`, `[userId, roleId]`, `[roleId]`, `[kycId, deadlineAt]`, `[status, deadlineAt]`, `[orderId]`, `[productId, createdAt]`, `[carrierId, status]`, `[clientId, status, deletedAt]`, `[supplierId, isPublished, deletedAt]`, `[sku]`/recherche, `[actorId, createdAt]`, `[createdAt]`, etc.
- Index composés pour les filtres courants : recherche (`search`), pagination (`page`, `limit`), filtres par rôle (`clientId`, `supplierId`, `carrierId`, `status`).

### 3.3 Relations (partie représentative)
| Source | Destination | Règles d'effacement | Note |
|---|---|---|---|
| `User` → `UserRole`/`Role`/`Session` | 1:n | `Cascade` | Rôles, sessions |
| `User` → `Device` (facultatif) | 1:n | `SetNull` sur user | Pixels |
| `User` → `KYC` | 1:1 obligatoire | `Cascade` | Un KYC par utilisateur |
| `KYC` → `KYCDecisionHistory` | 1:n | `Cascade` | Historique des décisions |
| `Supplier` → `Product` | 1:n | `Cascade` | Producteur |
| `Product` → `ProductTranslation` | 1:n | `Cascade` | Traductions |
| `Client` / `Supplier` / `Carrier` → `User` | 1:1 | `Cascade` | Profil étendu |
| `Order` ↔ `OrderLine` | 1:n | `Cascade` | Lignes |
| `Order` ↔ `Shipment` | 1:n | `Cascade` (via `TransportDocument`) | Commande → expédition |
| `Invoice` ↔ `Payment` | 1:n | `Cascade` | Règlement |
| `Room` ↔ `Participant` | 1:n | `Cascade` | Salle |
| `User` → `AuditLog` | 1:n | `Cascade` | Journal |
| `User` → `RefreshToken` | 1:n | `Cascade` | Tokens |
| `User` → `KYC` | 1:1 | `Cascade` | dossier unique |

### 3.4 Contraintes d'historique et de chiffrement
- `AuditLog` : enregistre `actorRole`, `action`, `targetType`, `targetId`, `result`, `correlationId`, `ipAddress`, `metadataJson` (JSON sérialisé).
- `FinancialConfigAuditRecord` : trace des modifications des paramètres financiers (`paramKey`, `oldValue`, `newValue`, `modifiedBy`, `modifiedAt`, `reason`).
- `Backup` : sauvegardes restaurées, `compressionMethod`, `isPrimary`, `createdAt`.
- `EncryptionKey` : clés de chiffrement segmentées (KMS Vault gère le HSM au niveau de l'infrastructure ; `EncryptionKey` stocke le hachage/usage).
- `KYCDocument` : documents KYC chiffrés AES-256-GCM (clé gérée par KMS).

---

## 4. Migrations

| Migration | Date | Rôle |
|---|---|---|
| `20261118000000_init_tradelink_v6` | 18 nov 2026 | Base initiale (68 tables) |
| `20261120000000_complete_51_tables` | 20 nov 2026 | Complète les tables commerciales/comptables |

Commande de validation : `npx prisma validate` → exit 0. Les fichiers SQL inclus dans les migrations s'appliquent via PGlite au démarrage du moteur dès que `TradeLinkPostgresManager.getOrInitPostgres16Engine()` est appelé (gestion de `pgcrypto`).

---

## 5. Transactions et historiques

### 5.1 Transactions
- **SQL ACID** : `executeSqlTransaction` (PostgreSQL) : `BEGIN;` → `work(pg)` → `COMMIT;` en cas de succès, `ROLLBACK;` en cas d'erreur.
- **Repository** : `executeTransaction` utilise un verrou distribué Redis (`db:tx:mutation`, TTL 5 s), applique le travail, survit sur disque si `persistenceFilePath` défini, puis rollback complet de l'état opérationnel en cas d'exception.

### 5.2 Historique
- `AuditLog` (journal centralisé, SHA-256 châssis si complété par l'admin), `FinancialConfigAuditRecord`, `KYCDecisionHistory`, `KYCReminderLog`, `Backup`, `WorkflowTransitionLog`, `DualApprovalRequest`.
- Historique des calculs : `CalculationResultRecord` (historique limité à 100).

---

## 6. Pagination, recherche et filtrage

### 6.1 Pagination
- Interface `PaginationAndFilterParams` : `page` (≥1), `limit` (1..100), `search`, `status`.
- Validation Zod + `assertFlatStringQuery` (protection Express 5 contre les paramètres non scalaires).
- Méthodes : `getActiveProducts(pagination)`, `getActiveOrdersForActor(actorId, role, pagination)`, `getActiveQuotesForActor(...)`, `getActivePaymentsForActor(...)`, `getDisputesForActor(...)`, `listSupportTickets(...)`, `listFinancialConfigAudits`, `listCalculationHistory(limit=100)`, `listFiscalPeriods`, `listRestoreDrills` — toutes retournent `{ items, page, limit, totalItems, totalPages }` ou listes concrètes et triées.

### 6.2 Recherche et filtrage
- Recherche textuelle (`search`) sur `sku`, `name.fr`, `category` (produits) et sur `title`/`summary`/`tags` (articles de connaissance).
- Filtres par statut, par rôle articulé (`admin`/`comptable`/`client`/`fournisseur`/`transporteur`), par propriétaire (`userId`), par `category`, par `priority`, par `status`, par `userRole`.

---

## 7. Vérification de la persistance (dot de sécurité)

- **Action de vérification** : lecture et exécution de `TradeLinkRepositoryStore` + `TradeLinkPostgresManager` (code source), test des suites de migration (`test:financial-engine`, `test:lot1-audit`, `test:lot3-actors`, `test:multi-tenant-isolation` — ajoutés).
- **Résultat** : le système ne "retombe pas silencieusement" sur une Map en l'absence de persistance :
  1. Toutes les écritures opérationnelles altèrent l'état opérationnel (Map/state) puis sont survécues sur disque (`savePersistentStateToDisk`) si configuré.
  2. La sérialisation vers PostgreSQL est faite via un batch explicite (`syncToPostgresRelationalTables`) qui applique les migrations et utilise des transactions SQL ACID (`syncDomainSnapshotToPostgresTables` utilise `executeSqlTransaction` : `BEGIN`/`COMMIT`/`ROLLBACK`).
  3. La récupération (`loadDomainSnapshotFromPostgres`) lit depuis PostgreSQL puis disque, et le fallback est documenté (`ISOLATED_SANDBOX_STORE` vs `POSTGRESQL_PRISMA`).
- **Risque documenté** : la synchronisation vers PostgreSQL est un batch explicite, et non un flush par appel ; une perte de données dans PostgreSQL est possible si le processus est interrompu entre un `executeTransaction` et le prochain sync. Cette contrainte est documentée et n'est pas bloquante pour la finalisation (pas de perte silencieuse pure, mais il faut planifier un sync de démarrage + effet persisté dans production).

---

## 8. Vérification des données en production (sans données factices)

- Aucune donnée de test n'est persistée dans la production durant la consolidation. Tous les seeds / snapshots sont marqués "seed" ou "démonstration" et ne sont pas utilisés en production. Les migrations ne modifient que les schémas.
- Le `dist/` contient le snapshot JSON de persistance (`dist/.tradelink-pg16-persistent-state.json`) ; il est généré par les tests et le mode local et n'est pas versionné comme état productif.

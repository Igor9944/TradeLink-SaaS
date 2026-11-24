# CARTOGRAPHIE ACTEURS — TRADELINK SaaS B2B

**Date** : 24 novembre 2026
**Branche** : `main`

---

## 1. Méthodologie

Chaque profil est défini à partir de : (a) sa référence dans `src/types/index.ts` (`UserRoleCode`, `CompanyInternalRole`), (b) sa protection côté navigateur (`src/components/security/RouteGuards.tsx`), (c) ses permissions dans `src/services/securityCrypto.ts` (`PERMISSION_CATALOG`, `ROLE_GRANULAR_PERMISSIONS`), (d) ses routes servi par le backend, (e) l'isolation multi-tenant (`companyId`, `clientId`, `supplierId`, `carrierId`, `userId`) et (f) l'audit des logs de sécurité (`AuditLog`, `SecurityAlert`).

---

## 2. Profils plateforme

### 2.1 VISITEUR (pre-Account)
- **Périmètre** : visiteur non-inscrit, accès catalogue public et on-boarding.
- **Interfaces accessibles** : `/`, `/catalogue`, `/catalogue/:id`, `/about`, `/services`, `/how-it-works`, `/contact`, `/faq`, `/blog`, `/legal`, `/privacy`, `/cookies`, `/register`, `/login`, `/verify-otp`, `/forgot-password`.
- **Actions autorisées** : lire catalogue (produits `isPublished`), rechercher/filtrer, s'inscrire (rôle initial `VISITEUR`), vérifier OTP (email/phone), se connecter, demander réinitialisation mot de passe.
- **Actions interdites** : création de produits/stocks/commandes/factures, Room Live, KYC (en tant que tels), tout accès à `/admin/*`, `/client/*`, `/fournisseur/*`, `/transporteur/*`, `/comptable/*`, `/support/*`.
- **Limites** : aucun statut métier ; `VISITEUR` peut évoluer en CLIENT/FOURNISSEUR/TRANSPORTEUR après inscription + vérification OTP (déclenche l'onboarding + `KYC J+7`).
- **Responsabilités** : aucune. C'est un comportement de publicité/orientation.
- **Données accessibles** : seules les données publiques (produits publiés, articles institutionnels).
- **Opérations sensibles** : aucune (enregistrement d'un essai d'inscription est journalisé sous `VISITOR_REGISTRATION`, `AUTH_*`).

### 2.2 CLIENT / ACHETEUR B2B (CLIENT)
- **Périmètre** : organisation cliente immuable sous son propre `companyId`; soumis à KYC (`kyc:submit:own`), SLA 7j.
- **Interfaces accessibles** : `/client/dashboard`, `/client/kyc`, `/client/kyc/upload`, `/client/catalogue`, `/client/catalogue/:id`, `/client/panier`, `/client/checkout`, `/client/commandes`, `/client/commandes/:id`, `/client/devis`, `/client/devis/nouveau`, `/client/factures`, `/client/paiements`, `/client/logistique`, `/client/documents`, `/client/room-live`, `/client/parametres`.
- **Actions autorisées** : lire catalogue, rechercher/filtrer, ajouter au panier, valider commande (`orders.create`), gérer sa boîte de réception, créer/deviser des RFQ (`quotes.create`), accepter/refuser les offres de fournisseurs, consulter ses factures et paiements (`payments.initiate`), suivre sa logistique (`shipments:read:own`), télécharger ses documents (`documents:read:own`, `documents.export`), participer à une Room Live invitée, mettre à jour son profil et les collaborateurs de son entreprise, ses préférences linguistiques, activer son MFA, lancer des support tickets.
- **Actions interdites** : créer des produits/stocks, accepter/modifier les commandes des autres (`orders.approve` = fournisseur assigné), modifier les écritures/comptes clients d'autres entreprises, accéder aux données d'un autre client (anti-IDOR), créer/administrer Room Live (`CLIENT_ROOM_CREATION_FORBIDDEN`, `CLIENT_ROOM_ADMINISTRATION_FORBIDDEN`).
- **Limites** : lecture seule du catalogue externe, prix/quantités calculés côté serveur (anti-manipulation), quantité >= MOQ, stock >= quantité, paiement avec séquestre, quota de téléchargement <= 15 Mo par pièce, nombre limité de pièces KYC, fenêtres TOTP ±30s.
- **Responsabilités** : gérer sa propre entreprise B2B (membres, paramètres, sécurité), ses produits/acquisitions, ses adultes, ses factures et paiements, la conformité KYC et le suivi de ses commandes/logistique.
- **Données accessibles** : les siennes propres (`clientId === user.id`) : commandes, devis, factures, paiements, expéditions, documents, profil et membres de son entreprise, dossier KYC, notifications.
- **Opérations sensibles** : création de commande (gestion du stock, paiement), paiement (séquestre), soumission KYC (pièces chiffrées AES-256-GCM + clé KMS), export de documents (données personnelles/entreprises), modifications rôle/membres (contrôle d'accès d'entreprise).

### 2.3 FOURNISSEUR / EXPORTATEUR (FOURNISSEUR)
- **Périmètre** : organisation exportatrice, soumise à KYC, gère catalogue/stocks/devis/commandes/expéditions.
- **Interfaces accessibles** : `/fournisseur/dashboard`, `/fournisseur/kyc`, `/fournisseur/catalogue`, `/fournisseur/catalogue/nouveau`, `/fournisseur/catalogue/:id`, `/fournisseur/commandes`, `/fournisseur/devis`, `/fournisseur/documents`, `/fournisseur/paiements`, `/fournisseur/clients`, `/fournisseur/logistique`, `/fournisseur/ia`, `/fournisseur/room-live`, `/fournisseur/parametres`.
- **Actions autorisées** : créer/modifier/publier/archive des produits (`products.create` `products.publish`), gérer stocks (`stocks.manage`), répondre aux RFQ (`quotes.respond`), approuver/enprévoir des commandes (`orders.approve`), émettre factures/avoirs, suivre paiements, créer Room Live, utiliser l'IA copilot scopé.
- **Actions interdites** : modifier/supprimer les produits d'un autre fournisseur (anti-IDOR), accéder aux prix/marges d'un autre fournisseur, modifier les données comptables/client des autres, création de Room Live par `CLIENT`.
- **Limites** : modération des produits (`PENDING_REVIEW`, `isPublished`), soft-delete interdit si commandes actives (`PRODUCT_HAS_ACTIVE_ORDERS`), stock >= 0, incoterms/MOQ valides, numéros d'identification requis.
- **Responsabilités** : fournir les produits, gérer la chaîne d'approvisionnement, les stocks, les factures et paiements, la logistique, la conformité export (certificats ATP/CMR, EUR.1, documents).
- **Données accessibles** : ses produits, catégories, prix/marges, stocks, commandes reçues, devis, factures/transactions, son dossier KYC, ses documents, Room Live.
- **Opérations sensibles** : création/productions, émission de factures et avoirs (sceau SHA-256), paiements, export de documents, création Room Live.

### 2.4 TRANSPORTEUR / LOGISTICS (TRANSPORTEUR)
- **Périmètre** : prestataire logistique soumis à KYC; gère flotte, missions, GPS, chaine du froid, incidents.
- **Interfaces accessibles** : `/transporteur/dashboard`, `/transporteur/kyc`, `/transporteur/missions`, `/transporteur/missions/:id`, `/transporteur/expeditions`, `/transporteur/documents`, `/transporteur/incidents`, `/transporteur/communication`, `/transporteur/ia`, `/transporteur/room-live`, `/transporteur/parametres`.
- **Actions autorisées** : accepter/refuser missions, faire évoluer les 10 statuts (`PICKED_UP`, `IN_TRANSIT`, `CUSTOMS_CLEARANCE`, `DELIVERED`, …), envoyer télémétrie GPS (bornes lat/lng), soumettre POD signé, générer e-CMR et documents transport, déclarer/resoudre incidents, participer à Room Live, utiliser dictée vocale et IA copilot logistique, gérer ses collaborateurs.
- **Actions interdites** : accès aux prix/marges, aux expéditions non assignées, modifications produits/stocks,Room Live admin.
- **Limites** : commande assignée (`shipment.carrierId === user.id`), données du transporteur sur le site de l'expéditeur, consentement vocal requis, certificats ATP/CMR valides.
- **Responsabilités** : exécuter les livraisons, suivre les tournées, gérer la chaîne du froid et les incidents, des documents, des opérations de logistique.
- **Données accessibles** : missions/expéditions assignées, télémétrie, POD, incidents, documents de transport, statistiques de performance,Room Live.
- **Opérations sensibles** : export de documents de transport (e-CMR en attribut), soumission POD (preuve légale), incidents (arrêts d'exploitation), création Room Live.

### 2.5 COMPUTABLE / AUDITEUR FINANCIER (COMPTABLE)
- **Périmètre** : provisionné sans inscription publique, lecture stricte sur les données commerciales sources; gère le PCG, les écritures, journaux, rapprochements, états financiers, FEC.
- **Interfaces accessibles** : `/comptable/dashboard`, `/comptable/factures`, `/comptable/documents`, `/comptable/journaux`, `/comptable/grand-livre`, `/comptable/etats-financiers`, `/comptable/calcul`, `/comptable/ia`, `/comptable/parametres`.
- **Actions autorisées** : lire les journaux/grand livre/balance/bilan/états financiers, saisir écritures manuelles équilibrées, contre-passer une écriture (`/entries/:id/reverse`), rapprocher les comptes, calculer intérêts/amortissements, consulter IA financière, exporter le FEC.
- **Actions interdites** : toute écriture/modification/suppression de produits, stocks, commandes ou de données sources d'un autre client (`COMPTABLE_STAGE3_READONLY_SOURCE_DATA`, `403`); écritures dans une période verrouillée (`ACCOUNTING_ENTRY_IN_PERIOD_LOCKED`); suppression d'écritures validées (`403 ACCOUNTING_VALIDATED_ENTRY_IMMUTABLE`).
- **Limites** : double entrée équilibrée (`totalDebit === totalCredit` Decimal.js), `isImmutable=true` refus, période `LOCKED` refus, raison obligatoire sur contre-passation.
- **Responsabilités** : tenir la comptabilité admin, conformité FAS/IFRS/OHADA/PCM, le rapprochement bancaire, la présentation des états financiers.
- **Données accessibles** : ses propres écritures, journaux, comptes, et données de comptabilité des entreprises (via permission `accounting.read`), mais pas les données commerciales source (orders/products/stock) en écriture.
- **Opérations sensibles** : saisie/contre-passation des écritures (double validation, horodatage, audit), contre-passation (motif obligatoire), export FEC (scellement SHA-256).

### 2.6 AGENT SUPPORT / HELPDESK (SUPPORT)
- **Périmètre** : support B2B, gère tickets, base de connaissances, messagerie, Room Live support.
- **Interfaces accessibles** : `/support/dashboard`, `/support/tickets`, `/support/tickets/:id`, `/support/utilisateurs`, `/support/communication`, `/support/base-connaissances`, `/support/ia`, `/support/room-live`, `/support/parametres`.
- **Actions autorisées** : lire/assigner/reply/escalader/refermer/ouvrir des tickets, ajouter notes internes (`isInternal`), accéder aux articles KB (public/internes), générer des suggestions IA et résumés de tikets, laisser une Room Live support, consulter les profils utilisateurs.
- **Actions interdites** : accès aux clés KMS ou aux écritures comptables, notes internes des autres clients (masquage strict des notes `isInternal`), accès aux données commerciales/financiales d'autres organisations.
- **Limites** : notes internes jamais transmises au demandeur, réouverture d'un ticket limitée à 14 jours, escalade `N2/N3/LEGAL`, SLA chronométré.
- **Responsabilités** : aide client, résolution des demandes, documentation, suivi SLA.
- **Données accessibles** : ses tickets assignés, le contexte utilisateur (`/support/utilisateurs`), les articles de sa KB, les conversations avec ses clients (hors notes internes),Room Live support.
- **Opérations sensibles** : escalade juridique (`LEGAL`), note interne liée à une transaction, Room Live support (conformité RGPD), export de dossiers clients.

### 2.7 SUPERADMINISTRATEUR (ADMIN + MFA)
- **Périmètre** : super-admin plateforme; MFA TOTP RFC 6238 obligatoire pour tout accès `/admin/*`.
- **Interfaces accessibles** : `/admin/dashboard`, `/admin/users`, `/admin/users/:id`, `/admin/kyc`, `/admin/kyc/:id`, `/admin/commercial`, `/admin/finance`, `/admin/logistique`, `/admin/security`, `/admin/import-export`, `/admin/ai-config`, `/admin/room-live`, `/admin/floating-buttons`, `/admin/audit`, `/admin/backups`, `/admin/reports`, `/admin/parametres`.
- **Actions autorisées** : supervision globale (KPI, santé base/Redis/ClamAV/Vault/Gemini), gestion des utilisateurs/sessions/appareils/suspensions, décisions KYC (valider/rejeter/complément), arbitrage commercial (litiges), verrouillage périodes fiscales (`accounting.manage`), supervision logistique, sécurité (alerts, sessions, rotation KMS `kms:rotate`), import/export/sandbox 4-eyes, configuration IA, création salle Room Live, vérification chaîne audit SHA-256, sauvegardes et restauration (double approbation).
- **Actions interdites** : aucune (rôle `*`), sous réserve de l'authenticité MFA et de la politique de secret (fiscalité).
- **Limites** : pas de contournement des contrôles droits (toutes routes du code exécutent `enforceRBACAndOwnership`), pas de grants direct sans double vérification sur les opérations sensibles.
- **Responsabilités** : gouvernance plateforme, conformité, sécurité, supervision.
- **Données accessibles** : données globales (anonymisées ou scolles par tenant, audit logs, organisations, etc.) + ses propres données.
- **Opérations sensibles** : révocation sessions, rotation KMS, restauration sauvegardes, verification de la chaîne audit, suppression comptes, export de données de tous les acteurs.

### 2.8 COMPANY_OWNER / COMPANY_ADMIN (rôles d'organisation)
- **Périmètre** : les membres de l'organisation (entreprise) d'un tenant. `COMPANY_OWNER` = propriétaire légal ; `COMPANY_ADMIN` = administrateur de l'organisation.
- **Actions autorisées** : gérer les membres et invitations (`users.invite`, `users.manage` limité au tenant), modifier les paramètres de l'organisation, gérer les collaborateurs (`organization.update`), voir ses propres documents et signalements.
- **Actions interdites** : accès aux données des autres tenants, élévation de privilège vers `ADMIN` plateforme, personnalisation des permissions au-delà du périmètre de l'organisation, modification de données système.
- **Responsabilités** : gouvernance de l'entreprise en ligne, gestion du comité, sécurité et conformité interne.
- **Données accessibles** : les données de l'organisation (membres, profils, documents, opérations) liées à son `companyId`.
- **Opérations sensibles** : invitations, changement de rôle, suppression de membres, exports organisationnels.

### 2.9 COMPANY_BUYER / COMPANY_SALES / COMPANY_FINANCE / COMPANY_LOGISTICS / COMPANY_VIEWER
- **Périmètre** : rôles internes d'entreprise (tenant) pour la délégation de pouvoirs.
- **Actions** :
  - `COMPANY_BUYER` : achats, devis, commandes.
  - `COMPANY_SALES` : catalogue, devis, ventes.
  - `COMPANY_FINANCE` : paiements, factures, raccordement (lecture), export.
  - `COMPANY_LOGISTICS` : expéditions, livraisons, incidents.
  - `COMPANY_VIEWER` : lecture seule de certains domaines.
- **Actions interdites** : au-delà du périmètre de l'organisation, et aucun accès à `ADMIN` plateforme.
- **Responsabilités** : fonction interne déléguée.
- **Données accessibles** : celles de l'organisation pour ce profil.
- **Opérations sensibles** : les mêmes que les rôles cibles intra-organization.

---

## 3. Modèle d'organisation et d'isolement multi-tenant

- Chaque organisation possède un `companyId` gérée par la table `Company` + `CompanyMember` + `CompanyInternalRole` + permissions.
- L'isolation est au niveau API : toutes les requêtes filtrent les listes par `companyId`/`clientId`/`supplierId`/`carrierId` au serveur (`enforceRBACAndOwnership`), et les accès unitaires vérifient la propriété (`RESOURCE_OWNERSHIP_VIOLATION`, `403`).
- Les `VISITEUR` n'ont pas de `companyId` jusqu'à l'activation du profil métier.
- Les données des `ADMIN` plateforme ne sont pas accessibles à un `COMPANY_ADMIN` et vice-versa (caparation tenant/global).

---

## 4. Tableau récapitulatif des permissions par profil (non-exhaustive)

| Permission | VISITEUR | CLIENT | FOURNISSEUR | TRANSPORTEUR | COMPTABLE | SUPPORT | ADMIN | COMPANY_OWNER/ADMIN |
|---|---|---|---|---|---|---|---|---|
| `catalog:read` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `organization.read/update` | — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `users.invite` | — | ✅(org) | ✅(org) | ✅(org) | — | — | ✅ | ✅ |
| `products.create/publish` | — | — | ✅ | — | ❌ | — | ✅ | ✅ |
| `stocks.manage` | — | — | ✅ | — | ❌ | — | ✅ | ✅ |
| `orders.create` | — | ✅ | — | — | ❌ | — | ✅ | ✅ |
| `orders.approve` | — | — | ✅ | — | ❌ | — | ✅ | ✅ |
| `quotes.create/respond` | — | ✅ | ✅ | — | — | — | ✅ | ✅ |
| `invoices.read/validate` | — | ✅ | ✅ | — | ✅ | — | ✅ | ✅ |
| `payments.initiate` | — | ✅ | ❌(fournisseur via paiement fournisseur) | — | — | — | ✅ | ✅ |
| `logistics.manage` | — | — | — | ✅ | — | — | ✅ | ✅ |
| `documents.import/export` | — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `ocr.validate` | — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `rooms.create/join/manage` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `tickets:read:assigned/reply/close` | — | — | — | — | — | ✅ | ✅ | ✅ |
| `accountting.read/calculate/manage` | — | — | — | — | ✅ | — | ✅ | ✅ |
| `admin.*` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ | ❌ |
| `ai:chat:scoped` | — | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |

---

## 5. Sécurité, RGPD et traçabilité

- Toutes les opérations sensibles sont journalisées (`AuditLog` avec `actorRole`, `action`, `targetType`, `targetId`, `result`, `correlationId`, `ipAddress`, `metadataJson`).
- Les données sensibles sont chiffrées (KMS enveloppé AES-256-GCM) et les clés sont rotées (`kms:rotate`).
- Les exports sont scellés (`SHA-256`) et neutralisent les formules/arnaques CWE-1236.
- Chaque opération est rattachée à la session (`sessionId`, `jti`) et à la correlation.
- Le profil `CLIENT` est explicitement interdit de toute action de création/administrer de `Room Live` (`403 CLIENT_ROOM_CREATION_FORBIDDEN`).
- `COMPTABLE` est interdit d'écriture sur les données commerciales sources (`403 COMPTABLE_STAGE3_READONLY_SOURCE_DATA`).

---

## 6. État

- Le modèle d'acteurs est **TERMINÉ ET VALIDÉ** (documenté et testé, notamment `test:lot3-actors`, `test:lot9-security-regression`).
- Aucune fonctionnalité métier n'a été modifiée lors de la cartographie, conformément à la méthode (`audit/sécurisation uniquement si nécessaire`).

# Module 001 — Site public et présentation institutionnelle

## Périmètre et dépendances
- **Pages publiques gérées en base (`PublicEditorialPage`)** : `home`, `about`, `services`, `how-it-works`, `faq`, `blog`, `contact`, `legal`, `privacy`, `cookies`.
- **Demandes de contact publiques (`PublicContactInquiry`)** : soumission publique persistée via `POST /api/v1/public/contact` avec protection d'idempotence (`Idempotency-Key`), génération d'une référence `INQ-YYYY-XXXXXX`, journalisation `AuditLog` et notifications dédupliquées vers les comptes `ADMIN` et `SUPPORT` actifs de `org-tradelink-hq`.
- **Dépendances réutilisées** : `TradeLinkPostgresManager` (Prisma / PGlite PostgreSQL 16), `enforceRBACAndOwnership` & `requireAuthenticatedSession` (`errorAndSecurity.middleware.ts`), `defaultNotificationDispatcher`, `requestData()` + CSRF (`catalogApi.ts`), `i18next` (`fr`, `en`, `ar` avec RTL).

## Règles métier et sécurité
1. **Multilingue strict (`fr`, `en`, `ar`)** : tous les titres, sous-titres, métadonnées SEO (`seoTitle`, `seoDescription`), sections éditoriales et étiquettes UI sont exigés dans les trois langues officielles. Les liens CTA internes doivent être des chemins relatifs commençant par `/`.
2. **Visibilité publique & cycle de vie CMS** : seules les pages au statut `PUBLISHED` (non supprimées) sont exposées sur `/api/v1/public/institutional/*`. Les statuts `DRAFT` et `ARCHIVED` retournent `404 EDITORIAL_PAGE_NOT_FOUND` côté public. La page `home` ne peut jamais être archivée (`409 INSTITUTIONAL_HOME_PROTECTED`).
3. **RBAC + MFA + Organisation (`org-tradelink-hq`)** :
   - Gestion du CMS (`/api/v1/admin/institutional/pages*`) réservée exclusivement au rôle `ADMIN` avec MFA vérifiée et rattachement à `org-tradelink-hq`.
   - File des demandes de contact (`/api/v1/admin/institutional/inquiries*`) accessible à `ADMIN` (périmètre complet `org-tradelink-hq` + réaffectation) et `SUPPORT` (uniquement demandes non affectées ou affectées à soi-même ; prise en charge via `claimSelf`, passage à `RESPONDED` conditionné par une `resolutionNote` >= 5 caractères, interdiction de réaffecter à un tiers, interdiction de réouvrir `ARCHIVED -> NEW`).

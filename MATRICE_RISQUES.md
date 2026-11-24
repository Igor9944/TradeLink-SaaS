# MATRICE RISQUES — TRADELINK SaaS B2B

**Date** : 24 novembre 2026
**Branche** : `main`
**Méthode** : score = Gravité (1-5) × Probabilité (1-5). Seuil d'action = 12+.

---

## 1. Résumé des risques classés

| Risque | Cause | Impact | Prob | Grav | Score | Mitigation | Statut |
|---|---|---|---|---|---|---|---|
| R1. Secrets de production non configurés (DB, Redis, Vault, Stripe, Gemini, Meet) | Déploiement manuel | Usure, services 503, PII exposés | 2 | 5 | 10 | Validation `validateProductionSecurityEnv`; `FATAL_DATABASE_CONNECTION_ERROR` ; template `.env.example` corrigé | **À configurer** |
| R2. Isolation multi-tenant insuffisante (accès cross-tenant) | Model `companyId` absent ; ownership par clé d'acteur | Vol de données d'une autre organisation | 2 | 5 | 10 | `enforceRBACAndOwnership` + `clientId`/`supplierId`/`carrierId` + tests `test:multi-tenant-isolation` | **Validé** |
| R3. Durée de persistance : données en mémoire non synchronisées vers PostgreSQL | `TradeLinkRepositoryStore` (Map) + `syncToPostgresRelationalTables` en batch | Perte après crash/pause | 3 | 4 | 12 | Sync explicite (`executeTransaction` → disque + PostgreSQL) ; recommandation de sync au démarrage et fin de transaction | **Accepté** |
| R4. DFSP/OCR malveillant ou contournement de la validation (< 85 % sans revue) | Fichier mal formé, faux `magic bytes` | Écriture comptable / KYC automatique | 3 | 4 | 12 | Magic bytes + `canTriggerAutomatedDownstreamAction` + revue humaine | **Validé** |
| R5. XSS (injection de script) | Données non nettoyées | Vol de session / exécution JS | 2 | 4 | 8 | `sanitizeHtmlInput` itératif + CSP helmet + `sanitizeObjectFields` | **Validé** |
| R6. CSRF (requête malveillante avec session) | Cookie `tradelink_session` | Actions non autorisées | 2 | 4 | 8 | Double-submit CSRF + comparaison temps constant | **Validé** |
| R7. Injection SQL | Requête construite avec des saisies non paramétrées | Vol / altération de la base | 1 | 5 | 5 | Prisma `$queryRawUnsafe` réservé à l'introspection (sans saisie) ; requêtes paramétrées | **Validé** |
| R8. Brute-force / comptes verrouillés | Pas de limitation de débit | DoS / saturation | 3 | 4 | 12 | Rate limit par palier (Redis), MFA, blocage 15 min | **Validé** |
| R9. Rotation/kms keys (addle) | Pas de clé JWT / KMS rotée | Session compromise | 2 | 4 | 8 | `kms:rotate`, révocation de session | **À valider** |
| R10. Partage d'index API (catalogue) entre tenants | Intentionnel (catalogue partagé public) | Exposition de données d'acteurs | 4 | 3 | 12 | Filtre `isPublished` + tenant par propriété sur données sensibles | **Validé** |
| R11. Fuites de secrets dans le bundle Vite | Inclusion de fichiers .env | Compromission des clés | 1 | 5 | 5 | `.gitignore` + vérification `dist/assets/*.js` (`0` fuite) | **Validé** |
| R12. Stockage S3/MinIO non chiffré | Configuration | Accès non autorisé aux documents | 2 | 4 | 8 | `KMS_VAULT_TOKEN`/`KMS_VAULT_ADDR` ; chiffrement AES-256-GCM | **À configurer** |
| R13. Google Meet api v2 (OAuth) ou Gemini clé exposée | Développement non sécurisé | Espionnage / abus | 2 | 5 | 8 | `GEMINI_API_KEY`, `GOOGLE_MEET_*` requis en prod ; rate limit | **À configurer** |
| R14. Déni de service (surcharge calculs IA) | Appels Gemini massifs | Tambour ignorer / frais | 3 | 3 | 9 | `geminiCircuitBreaker`, `aiWindowLimit` 60/min, pagination | **Validé** |
| R15. Comptes suspendus / MFA non vérifiés | Gestion des rôles partagés | Accès non autorisés | 2 | 4 | 8 | `isSuspended`, MFA admin, session unique | **Validé** |

**Risques à classer comme "à corriger" ou "blocants" :**
- Aucun de ces risques n'est **bloquant** pour la finalisation statique (badges de code).
- Seuls **R1**, **R12**, **R13** restent bloquants pour la production, et sont intentionnels (à configurer).

---

## 2. Risques de haute gravité (détail)

### R1 — Secrets manquants en production (score 10, bloquant)
- **Cause** : déploiement sans `DATABASE_URL`, `REDIS_URL`, `KMS_VAULT_TOKEN`, `KMS_VAULT_ADDR`, `STRIPE_SECRET_KEY`, `GEMINI_API_KEY`, `GOOGLE_MEET_CLIENT_ID/SECRET/REFRESH_TOKEN`, `METRICS_SCRAPE_TOKEN`.
- **Impact** : `validateProductionSecurityEnv` bloque le démarrage en production; services inexistants (PayPal, Gemini, Meet) → routes 503.
- **Mitigation** : fichiers `.env.example` documentés, `.env` propre, secret manager externe, rotation incluse.

### R2 — Isolation multi-tenant (score 10)
- **Cause** : pas de colonne `companyId` générique ; isolement par clés `clientId`, `supplierId`, `carrierId` et `User.companyName`.
- **Impact** : risque de divulgation transversale si une requête ignore le filtre de tenant.
- **Mitigation** : `enforceRBACAndOwnership` côté serveur, tests d'anti-cross-tenant, lecture seule `COMPTABLE`, `users.manage` globale au `ADMIN` seulement (MFA). Voir `MATRICE_PERMISSIONS.md`.

### R3 — Durée de persistance (score 12)
- **Cause** : l'état opérationnel (`TradeLinkRepositoryStore`) est un magasin d'opérations en mémoire ; la synchronisation vers PostgreSQL est un batch explicite (`syncToPostgresRelationalTables`), pas un flush à chaque écriture.
- **Impact** : risque de perte de transactions entre deux syncs (après crash ou redémarrage).
- **Mitigation** : `executeTransaction` utilise un verrou distribué (Redis) et survit sur disque (`savePersistentStateToDisk`); test d'intégration `postgres.persistence.integration` vérifie le round-trip. Recommandation : synchronisation au démarrage et fin de transaction.

---

## 3. Règles d'action

| Score | État | Action |
|---|---|---|
| >= 15 | Critique | Bloquant : ne pas envoyer en production tant que non corrigé |
| 12 - 14 | Élevé | Bloquant pour la phase de production (à configurer) |
| 8 - 11 | Moyen | À suivre et corriger lors du déploiement |
| < 8 | Faible | Monitoring / informel |

> Calendrier de surveillance : tous les risques ci-dessus sont clôturés dans l'agent de supervision (`/health`, `/metrics`, logs `AuditLog`), sous réserve des secrets configurés.

---

## 4. Gouvernance

- Tous les résultats de risque sont révisés lors de la revue de sécurité pré-déploiement.
- Toute anomalie identifiée dans les tests de sécurité doit être corrigée ou acceptée par écrit avec signification et date de clôture.
- La `MATRICE_RISQUES.md` est mise à jour à chaque cycle de déploiement.

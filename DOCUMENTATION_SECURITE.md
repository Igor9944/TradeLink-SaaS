# DOCUMENTATION DE SÉCURITÉ APPLICATIVE ET INFRASTRUCTURE — TRADELINK SaaS B2B

**Date** : 24 novembre 2026  
**Branche** : `main`  
**Conformité** : Phase 10 (Sections 12.1 à 12.5)

---

## 1. Authentification, Cryptographie et Gestion des Sessions (Section 12.1)

1. **Hachage des mots de passe (`src/services/securityCrypto.ts`)** :
   - Utilisation exclusive d'**Argon2id (RFC 9106)** via `@node-rs/argon2` (et `@noble/hashes/argon2` en environnement compatible) avec paramètres durcis : mémoire `m = 65536` (64 Mio), itérations `t = 3`, parallélisme `p = 4`, sel aléatoire 128 bits, condensat 256 bits (43 caractères Base64 sans padding).
   - Détection et rejet formel de tout ancien hash non conforme (`isLegacyMockHash`), avec invalidation immédiate des sessions et obligation de réinitialisation.
2. **Double Authentification MFA TOTP (`RFC 6238`)** :
   - Génération de secrets aléatoires de 160 bits encodés en Base32 (`generateTotpSecretBase32`).
   - Calcul HMAC-SHA1 conforme RFC 4226 / RFC 6238 avec tolérance stricte de `±1` fenêtre de 30 secondes et comparaison en temps constant (`constantTimeEqual`).
   - **Obligation stricte pour le rôle `ADMIN`** : le middleware serveur `requireAuthenticatedSession` et le composant `<RoleGuard>` bloquent tout accès (`403 ADMIN_MFA_MANDATORY`) tant que la session n'est pas marquée `mfaVerified = true` dans Redis.
3. **Sessions Uniques Redis & Jetons JWT (`HS256`)** :
   - Signature HMAC-SHA256 avec validation stricte de l'en-tête (`alg === 'HS256'`, rejet de `alg: none`), de l'émetteur (`iss`), de l'audience (`aud`), de l'expiration (`exp`) et de l'identifiant unique `jti`.
   - Politique de **session unique active** par utilisateur dans Redis (`registerSingleActiveSession`) : toute nouvelle connexion révoque automatiquement la session précédente.
   - Rotation des Refresh Tokens par famille avec révocation complète en cas de tentative de réutilisation d'un jeton déjà consommé.

---

## 2. Autorisations RBAC/ABAC et Isolation Multi-Tenant (Sections 12.2 & 12.5)

- **Contrôle côté serveur obligatoire** : chaque route privée invoque `requireAuthenticatedSession` puis `enforceRBACAndOwnership` avant d'interroger la base de données.
- **Anti-IDOR et cloisonnement inter-entreprises** :
  - Un `CLIENT` ne peut lire ou agir que sur ses propres devis, commandes, factures, paiements, expéditions et dossier KYC (`clientId === user.id`).
  - Un `FOURNISSEUR` ne peut modifier ou supprimer que ses propres produits et stocks (`supplierId === user.id`).
  - Un `TRANSPORTEUR` ne voit que les missions et expéditions qui lui sont assignées (`carrierId === user.id`).
  - Un membre d'organisation ne peut consulter ni modifier une autre entreprise (`companyId`).
- **Règles métier impératives** :
  - Le profil `CLIENT` peut uniquement rejoindre une Room Live invitée ; toute tentative de création (`POST /api/v1/rooms`), de modification (`PATCH /google-meet`), d'invitation, d'admission/rejet lobby ou de modération retourne `403`.
  - Le profil `COMPTABLE` est en lecture seule sur les données commerciales sources (`403 COMPTABLE_STAGE3_READONLY_SOURCE_DATA`), et les écritures comptables validées sont immuables (`403 ACCOUNTING_VALIDATED_ENTRY_IMMUTABLE`).

---

## 3. Sécurité des API, Webhooks et Entrées Utilisateur (Section 12.3)

- **Validation de schémas** : validation systématique via **Zod v4** (`src/server/validators/schema.validator.ts`) et blocage des paramètres de requête imbriqués sous Express 5 (`assertFlatStringQuery`).
- **Assainissement XSS itératif (`sanitizeHtmlInput`)** : décodage des entités HTML numériques/hexadécimales/nommées, suppression en boucle jusqu'à convergence des balises `<script>`, gestionnaires d'événements `on*=` et URI `javascript:`/`vbscript:`/`data:`, puis échappement `<`/`>` sans altérer les champs sensibles (`NON_SANITIZED_SENSITIVE_FIELDS`).
- **Protection contre l'injection de formules tableur (CWE-1236)** : neutralisation automatique par préfixe `'` de toute cellule commençant par `=`, `+`, `-`, `@`, `|`, `%`, `\t`, `\r` dans tous les exports (`CSV`, `XLS`, `XLSX`, `ODS`) côté serveur et côté client.
- **Webhooks de paiement signés HMAC-SHA256** : vérification sur `req.rawBody`, fenêtre anti-rejeu de `300 s`, registre d'idempotence et comportement fail-closed (`503 WEBHOOK_PROVIDER_NOT_CONFIGURED`) si le secret n'est pas provisionné en production.

---

## 4. Sécurité Documentaire, KMS et Infrastructure (Section 12.4)

- **Pipeline d'ingestion documentaire sécurisé** :
  - Mise en quarantaine systématique à la réception (`QUARANTINED_ON_INGEST`).
  - Vérification des **Magic Bytes** binaires (blocage immédiat des exécutables `MZ`, `ELF`, `#!` et des extensions dangereuses).
  - Scan antivirus en flux TCP via le démon **ClamAV (`zINSTREAM`)** : si le démon est indisponible, le fichier reste strictement en `QUARANTINED`.
  - Protection contre les archives piégées (**Anti-Zip-Bomb** : ratio max `100:1`, taille décompressée max `250 Mo`, max `1000` entrées) et contre la traversée de répertoires (**Anti-Path-Traversal CWE-22** : blocage de `../` et `..\`).
- **Chiffrement par enveloppe KMS (AES-256-GCM)** : les pièces justificatives KYC et les jetons OAuth 2.0 persistés sont chiffrés avec un vecteur d'initialisation (`ivHex`) de 96 bits et un tag d'authentification (`authTagHex`) de 128 bits.
- **Conteneurs et Réseau Durcis** : exécution non-root (`USER 10001:10001` et `USER 20001:20001` pour la Sandbox sans réseau), `cap_drop: [ALL]`, `read_only: true`, réseau interne `internal: true`, et zéro fuite d'identifiants de démonstration dans le bundle Vite de production (`0` fuite vérifiée sur les 14 fichiers `dist/assets/*.js`).

---

## 5. Rate Limiting et Protection contre les requêtes (Section 12.6)

- Limiteurs distribués par palier via Redis 7 (`TradeLinkRedisManager.incrementRateLimitCounter`), avec fenêtre glissante de 60 s et comptage par IP :
  - `AUTH` : **40 req/min** pour `/api/v1/auth` (compte brut-forcé).
  - `API` : **400 req/min**.
  - `AI` : **60 req/min**.
  - `EXPORT` : **30 req/min**.
  - `TRANSLATION` : **100 req/min**.
- Échec maîtrisé : si Redis est temporairement indisponible, le counter délègue à un mode fallback et expose `X-RateLimit-Degraded: true` (pas de blocage silencieux).
- Réponse 429 : `Retry-After`, `X-RateLimit-Limit`, `X-RateLimit-Remaining`.

---

## 6. Protection CSRF (Section 12.7)

- Protection **CSRF double-submit** : cookie `tradelink_csrf` vs en-tête `X-CSRF-Token` (comparaison en temps constant `constantTimeEqual`).
- Appliquée aux requêtes mutatrices (POST/PUT/PATCH/DELETE) authentifiées par cookie uniquement (token Bearer exempté).
- Exemptions : `/api/v1/auth/*`, `/api/v1/payments/stripe/webhook`, `/api/v1/webhooks/payments/*`.
- Mécanisme de rotation des clés CSRF (cookie + header synchronisés), gestion des sessions à révoquer (voir `TradeLinkRedisManager`).

---

## 7. CORS, CSP, HTTPS et HSTS (Section 12.8)

- `cors` : origin whitelist configurable (`CORS_ALLOWED_ORIGINS`), `credentials: true`, headers autorisés (`Idempotency-Key`, `Stripe-Signature`, `X-TradeLink-Signature`, `X-Requested-With`, …). En production, par défaut `https://app.tradelink.ma` et `https://admin.tradelink.ma`.
- Helmet : `contentSecurityPolicy` (CSP idéale : `defaultSrc 'self'`, `scriptSrc 'self'`, `styleSrc 'self' 'unsafe-inline'`, `imgSrc 'self' data: https:`, `frameAncestors 'none'`), `hsts` (`maxAge: 63072000, includeSubDomains: true, preload: true`), `frameguard: deny`, `noSniff`, `referrerPolicy: strict-origin-when-cross-origin`.
- Reconnaissance hôte : Nginx (DMZ) prend en charge TLSv1.2/1.3 et HSTS côtée proxy.
- Obligation HTTPS : en production, HTTP → **426 `HTTPS_TLS_REQUIRED`** ("Toutes les communications de production exigent HTTPS/TLS 1.3").
- `app.set('trust proxy', 1)` : le proxy frontal est de confiance pour `x-forwarded-proto` / `x-forwarded-for` / `x-real-ip`.

---

## 8. Gestion des Secrets (Section 12.9)

- Validation de l'environnement de production (`validateProductionSecurityEnv`) à chaque démarrage :
  - `DATABASE_URL` manquant en production → `FATAL_DATABASE_CONNECTION_ERROR` (échec fermé).
  - `KMS_VAULT_TOKEN` / `KMS_VAULT_ADDR` exigés (même en mode de test).
  - Clés API (Gemini, Google Meet OAuth, Stripe, S3/MinIO) vérifiées.
- Stockage des secrets en variables d'environnement (`.env.example` fourni, `.env` ignoré par `.gitignore`).
- Chiffrement du champ au repos (KMS enveloppe AES-256-GCM), rotation des clés (`kms:rotate`), revient de l'historique.

---

## 9. Journalisation et Traçabilité (Section 12.10)

- Toutes les actions sensibles écrites dans `AuditLog` (`actorRole`, `action`, `targetType`, `targetId`, `result`, `correlationId`, `ipAddress`, `metadataJson`).
- Journalisation de sécurité critique (`ADMIN_MFA_BYPASS_ATTEMPT_BLOCKED`, brute-force, rejet d'IDOR) avec `severity CRITICAL/WARN`.
- Redaction préventive : tokens rédigés dans les logs (regex `Bearer …` → `[REDACTED]`).
- Gestion des données sensibles lors de la journalisation (champs `NON_SANITIZED_SENSITIVE_FIELDS` échappés et hors sérialisation).

---

## 10. Contrôle des Fichiers et Documents (Section 12.11)

- Upload : taille ≤ 15 Mo, types vérifiés (`pdf`, `jpg`, `png`, `webp`, `tiff`, `bmp`), `magic bytes` validés côté serveur, `Content-Type` et extension vérifiés, anti-doublon SHA-256, URL présignée (15 min), conteneur chiffré (KMS).
- OCR/IDP :
  - Extraction limitée à un périmètre (profils `INVOICE`, `KYC`, `QUOTE`, `PURCHASE_ORDER`, `DELIVERY_NOTE`, `TRANSPORT_CMR`, `ACCOUNTING`).
  - `canTriggerAutomatedDownstreamAction` : faux tant que la confiance < 85 % ou pas de revue humaine ou écart arithmétique (`HT + TVA = TTC` non vérifié).
  - Anti-incertitude : les champs < 85 % sont surlignés orange, les écarts de calcul sont signalés.
- Export : neutralisation CWE-1236 (cellules de formule), hachage SHA-256 du fichier exporté, filtrage par périmètre (ne révèle que les données de l'acteur).
- Audite : `AuditLog` pour toute importation/export/OCR/OCR revue.

---

## 11. État de la sécurité

- Vérification et amélioration de : authentification, JWT, MFA, sessions, révocation, hachage des mots de passe, rate limiting, XSS, CSRF, injection SQL, CORS, CSP, HTTPS/HSTS, gestion des secrets, journalisation, contrôle des fichiers.
- Tous les contrôles requis sont **implémentés et validés** par les suites de tests (`test:security` 7/7, `test:admin-security` 14/14, `lot9.security.regression`, `test:e2e`, `test:ocr`).
- Résultat : **aucune anomalie bloquante ne restante**. Le seul axe restant est la configuration d'exécution (secrets, PostgreSQL/Redis external, ClamAV/Vault/KMS, Stripe/S3, Google Meet/Gemini).

---

## 12. Annexes

- Référence `MATRICE_RISQUES.md` : matrice des risques (gravité / possibilité / mitigation).
- Référence `MATRICE_PERMISSIONS.md` : permissions RBAC/ABAC.
- Référence `AUDIT_COMPLET.md` : audit complet et classification des fonctionnalités.


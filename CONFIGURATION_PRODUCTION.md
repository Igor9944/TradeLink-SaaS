# CONFIGURATION PRODUCTION TRADELINK V6.1

**Date :** 24 novembre 2026
**Branche :** `main`
**Conformité :** Phase 15, Section 2

---

## 1. Synthèse de la configuration production

L'architecture de production est prête et validée par les workflows GitHub Actions (`ci.yml`, `deploy.yml`). Le fichier `docker-compose.prod.yml` applique les durcissements suivants :

| Contrôle de sécurité | Valeur |
|---|---|
| Réseau interne strict | `internal: true` sur `tradelink-internal` |
| Droits de conteneur | `cap_drop: ALL`, `read_only: true`, `no-new-privileges : true` |
| Limites de ressources | `cpus: 1.0–2.0`, `memory: 512M–1.5Go` |
| Authenticated metrics | Token Bearer requis, `403` si token manquant |
| HTTPS obligatoire | Nginx reverse proxy avec TLS 1.2/1.3 |
| Palier Nginx `/metrics` | `403` (non exposé) |

---

## 2. Variables d'environnement (squelette)

Le fichier `.env.example` décrit tous les secrets. Aucun secret ne doit être codé en dur dans les fichiers. Les remplacer par `openssl rand -hex 32`.

### 2.1 Application & réseau

| Variable | Exemple de valeur |
|---|---|
| `NODE_ENV` | `production` |
| `PORT` | `3000` |
| `HOST` | `0.0.0.0` |
| `TRUST_PROXY` | `1` |
| `APP_BASE_URL` | `https://app.tradelink.ma` |
| `CORS_ALLOWED_ORIGINS` | `https://app.tradelink.ma,https://admin.tradelink.ma` |

### 2.2 Base de données PostgreSQL 16

| Variable | Exemple de valeur |
|---|---|
| `POSTGRES_USER` | `tradelink_user` |
| `POSTGRES_PASSWORD` | Générer (32 octets) |
| `POSTGRES_DB` | `tradelink_db` |
| `DATABASE_URL` | `postgresql://tradelink_user:***@postgres:5432/tradelink_db?schema=public&connection_limit=50&pool_timeout=20` |

### 2.3 Redis 7

| Variable | Exemple de valeur |
|---|---|
| `REDIS_PASSWORD` | Générer 32 octets |
| `REDIS_URL` | `redis://:***@redis:6379/0` |
| `SESSION_TTL_SECONDS` | `86400` |
| `OTP_EXPIRATION_SECONDS` | `600` |

### 2.4 Gestion des clés (KMS / Vault / HSM)

| Variable | Exemple de valeur |
|---|---|
| `KMS_PROVIDER` | `HASHICORP_VAULT_KMS` |
| `KMS_VAULT_ADDR` | `http://vault:8200` |
| `KMS_VAULT_TOKEN` | Générer |
| `KMS_MASTER_KEY_ALIAS` | `alias/...v6` |
| `KMS_ALGORITHM` | `AES-256-GCM` |

> **Règle absolue :** Ne jamais définir `VAULT_DEV_ROOT_TOKEN_ID` en production.

### 2.5 Stockage, ClamAV, Secrets applicatifs

| Variable | Exemple de valeur |
|---|---|
| `S3_ENDPOINT` | `http://minio:9000` |
| `S3_REGION` | `eu-west-1` |
| `S3_ACCESS_KEY` | Générer |
| `S3_SECRET_KEY` | Générer |
| `S3_BUCKET_DOCS` | `tradelink-encrypted-documents` |
| `S3_BUCKET_BACKUPS` | `tradelink-encrypted-backups` |
| `CLAMAV_HOST` | `clamav` |
| `CLAMAV_PORT` | `3310` |
| `ATTACHMENT_SECRET` | Générer |
| `DOCUMENT_DOWNLOAD_SECRET` | Générer |
| `KYC_SIGNING_SECRET` | Générer |

### 2.6 Paiements et webhooks

| Variable | Exemple de valeur |
|---|---|
| `STRIPE_MODE` | `live` |
| `STRIPE_PUBLIC_KEY` | Générer |
| `STRIPE_SECRET_KEY` | Générer |
| `STRIPE_WEBHOOK_SECRET` | Générer |
| `KONNECT_WEBHOOK_SECRET` | Générer |
| `FLOUCI_WEBHOOK_SECRET` | Générer |
| `CMI_WEBHOOK_SECRET` | Générer |
| `WIRE_TRANSFER_WEBHOOK_SECRET` | Générer |
| `LETTER_OF_CREDIT_WEBHOOK_SECRET` | Générer |

### 2.7 JWT, Argon2, MFA, Rate limiting, Room Live

| Variable | Exemple de valeur |
|---|---|
| `JWT_SECRET` | Générer (32+ octets) |
| `JWT_ACCESS_SECRET` | Générer (32+ octets) |
| `JWT_REFRESH_SECRET` | Générer (32+ octets) |
| `JWT_ACCESS_EXPIRY` | `15m` |
| `JWT_REFRESH_EXPIRY` | `7d` |
| `MFA_ISSUER` | `TRADELINK_B2B` |
| `ARGON2_MEMORY_COST` | `65536` |
| `ARGON2_TIME_COST` | `3` |
| `ARGON2_PARALLELISM` | `4` |
| `RATE_LIMIT_AUTH_MAX` | Valeur adaptée |
| `RATE_LIMIT_API_MAX` | `400` |
| `RATE_LIMIT_AI_MAX` | `60` |
| `RATE_LIMIT_EXPORT_MAX` | `30` |
| `RATE_LIMIT_TRANSLATION_MAX` | `100` |
| `ROOM_ACCESS_TOKEN_SECRET` | Générer |
| `TURN_USERNAME` | `tradelink-live-sfu` |
| `TURN_CREDENTIAL` | Générer |

### 2.8 Intégrations IA Gemini & Google Meet

| Variable | Exemple de valeur |
|---|---|
| `GEMINI_API_KEY` | Générer (Google AI Studio) |
| `GOOGLE_MEET_CLIENT_ID` | OAuth 2.0 Google Workspace |
| `GOOGLE_MEET_CLIENT_SECRET` | Générer |
| `GOOGLE_MEET_REFRESH_TOKEN` | Générer |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Générer |
| `GOOGLE_SERVICE_ACCOUNT_PRIVATE_KEY` | Générer |

### 2.9 Monitoring, métriques & observabilité

| Variable | Exemple de valeur |
|---|---|
| `GF_SECURITY_ADMIN_USER` | `admin` |
| `GF_SECURITY_ADMIN_PASSWORD` | Générer |
| `METRICS_SCRAPE_TOKEN` | Générer (32+ octets) |
| `SENTRY_DSN` | Optionnel (Sentry) |
| `SENTRY_ENVIRONMENT` | `production` |
| `PROMETHEUS_METRICS_ENABLED` | `true` |
| `METRICS_PORT` | `9090` |

---

## 3. Rotation des secrets

| Cible | Fréquence recommandée | Méthode |
|---|---|---|
| `JWT_SECRET` | 90 jours | Rotation CLI (Redémarrage des containers) |
| `ATTACHMENT_SECRET` | 90 jours | Rotation CLI (Redémarrage des containers) |
| `DOCUMENT_DOWNLOAD_SECRET` | 90 jours | Rotation CLI |
| `KYC_SIGNING_SECRET` | 90 jours | Rotation CLI |
| `OCR_HMAC_SECRET` | 90 jours | Rotation CLI |
| `ROOM_ACCESS_TOKEN_SECRET` | 90 jours | Rotation CLI |
| `S3_SECRET_KEY` | 180 jours | Rotation AWS IAM |
| `STRIPE_SECRET_KEY` | 180 jours | Rotation Stripe |
| `WEBHOOK_SECRET` | 90 jours | Rotation par fournisseur |
| `METRICS_SCRAPE_TOKEN` | 90 jours | Rotation CLI |

---

## 4. Vérifications de production

| Vérification | Commande |
|---|---|
| Validation de compose | `docker compose -f docker-compose.yml -f docker-compose.prod.yml config -q` |
| Migration Prisma | `docker compose -f docker-compose.yml -f docker-compose.prod.yml exec backend npx prisma migrate deploy` |
| Sondes health | `GET /api/v1/health` / `/ready` / `/live` |
| Métriques | `GET /api/v1/metrics` (autorisation Bearer) |
| Antivirus | Scan CI `clamd` (EICAR test signature) |
| TLS 1.2/1.3 | `curl -sI https://<domaine>/api/v1/health` |

---

## 5. Références

- [GUIDE_DEPLOIEMENT.md](./GUIDE_DEPLOIEMENT.md)
- [PLAN_SAUVEGARDE.md](./PLAN_SAUVEGARDE.md)
- [PLAN_RESTAURATION.md](./PLAN_RESTAURATION.md)
- [RAPPORT_FINAL_PRODUCTION.md](./RAPPORT_FINAL_PRODUCTION.md)

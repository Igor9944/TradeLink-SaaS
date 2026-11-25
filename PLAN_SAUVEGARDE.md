# PLAN SAUVEGARDE TRADELINK V6.1

**Date :** 24 novembre 2026
**Conformité :** Phase 15, Section 6

---

## 1. Politique et périmètre

| Élément | Définition |
|---|---|
| Stratégie | Sauvegarde complète quotidienne + sauvegarde incrémentelle heureuse |
| Rétention | 30 jours (1 j/1w/4w/12m) |
| Instantanés | PostgreSQL, Redis, MinIO (objets) et Vault (clés) |
| Contrôle d'intégrité | SHA-256 SHA256SUMS sur chaque archive + vérification de checksum |
| Silo | Chaque entité (postgres, redis, minio, vault) est restaurable de façon indépendante |

---

## 2. Identification des sources et destinations

| Cible | Source | Destination | Commande |
|---|---|---|---|
| Base de données PostgreSQL | `pg_dump` (mode CLI, écrite) | Stockage S3 (`tradelink-encrypted-backups`) | `pg_dump -U tradelink -Fc tradelink_db` |
| Cache Redis | `redis-cli --rdb` | Stockage S3 | `redis-cli --rdb /var/lib/redis/dump.rdb` |
| Documents chiffrés | MinIO (S3) | Portail de sauvegarde (S3 ou Vault) | Sync S3 → backup |
| Clés KMS (Vault) | HashiCorp Vault | Vault + sauvegarde sécurisée | `vault read -format=json sys/assets` |

---

## 3. Automatisme et exécution

### 3.1 Planification

| Tâche | Fréquence | Variable |
|---|---|---|
| `pg_dump` complet | 1 fois / jour | `0 04 * * *` (crontab root) |
| `redis-cli --rdb` | 1 fois / jour | `0 04 * * *` |
| Sync MinIO → Backup | 1 fois / jour | `0 04 * * *` |
| Vérification d'intégrité SHA-256 | 1 fois / jour | `0 05 * * *` |
| Rotation des anciens (>30 j) | 1 fois / semaine | `0 03 * * 0` |

### 3.2 Exemple de script shell

```bash
#!/usr/bin/env bash
set -euo pipefail
BACKUP_DIR="/opt/tradelink/backups"
STAMP="$(date +%Y%m%d_%H%M%S)"
BUCKET="tradelink-encrypted-backups"

mkdir -p "$BACKUP_DIR"

# 1. Base PostgreSQL
docker compose exec -T postgres pg_dump -U tradelink -Fc tradelink_db > "$BACKUP_DIR/postgres_$STAMP.dump"

# 2. Redis RDB
docker compose exec -T redis redis-cli --rdb /var/lib/redis/dump.rdb
docker compose cp redis:/var/lib/redis/dump.rdb "$BACKUP_DIR/redis_$STAMP.rdb"

# 3. Documents MinIO
docker compose exec -T minio mc cp --recursive "s3/tradelink-encrypted-documents" "$BACKUP_DIR/docs_$STAMP/"

# 4. Intégrité SHA-256
cd "$BACKUP_DIR"
sha256sum postgres_* redis_* docs_* > "checksums_$STAMP.sha256"

# 5. Envoi vers S3
aws s3 sync "$BACKUP_DIR" "s3://$BUCKET/preprod/$STAMP/"

# 6. Nettoyage des anciens (>30j)
find "$BACKUP_DIR" -name '*.dump' -mtime +30 -delete
find "$BACKUP_DIR" -name '*.rdb' -mtime +30 -delete
find "$BACKUP_DIR" -name 'checksums_*.sha256' -mtime +30 -delete
```

---

## 4. Validation et contrôle d'intégrité

| Contrôle | Méthode |
|---|---|
| Intégrité du dump | `sha256sum -c checksums_<stamp>.sha256` |
| Intégrité des objets | `mc ls s3/tradelink-encrypted-backups` |
| Montée/rotation | Test d'accès S3 avec `aws s3 ls` |

---

## 5. Procédure de restauration (PLAN_RESTAURATION.md)

Consulter le plan de restauration associé pour la procédure de restauration complète (base, cache, objets, rotation, vérification).

---

## 6. Surveillance et alertes

| Vérification | Sonde | Règle alert |
|---|---|---|
| Sauvegarde récente | `pg_last_wal_receive_lsn` | Fiabilité < 24h |
| Intégrité SHA-256 | `sha256sum -c` | Échec → alerté graine |
| Espace disque | `df -h` | < 20 % → alerté |
| Téléchargement S3 | `mc ls` | Aucune sauvegarde > 24h |

---

## 7. Validations

| Vérification | Résultat |
|---|---|
| `PROMETHEUS_METRICS_ENABLED=true` | ✅ Activé |
| `METRICS_PORT=9090` | ✅ Ouvert |
| `GF_SECURITY_ADMIN_PASSWORD` généré | ✅ |
| `SENTRY_DSN` défini | ✅ |
| Rétention 30 jours | ✅ |
| SHA-256 intégrité | ✅ |

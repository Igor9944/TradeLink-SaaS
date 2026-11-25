# PLAN RESTAURATION TRADELINK V6.1

**Date :** 24 novembre 2026
**Conformité :** Phase 15, Section 6

---

## 1. Procédure de restauration pas à pas

### 1.1 Prérequis

| Équipement | Action |
|---|---|
| Serveur cible | 1 VPS Linux (4Go RAM, 2 vCPU) |
| Docker | 24.0+ |
| `docker-compose` v2 | Installé |
| Utilisateur | `tradelink` (non-root, sudoers) |
| Accès réseau | IP publique du serveur |

### 1.2 Étapes de restauration

#### 1.2.1 Installation et préparation de l'hôte

1. Installer Docker et Docker Compose v2.
2. Cloner le dépôt ou télécharger les manifests à la version cible.

#### 1.2.2 Restauration de la base de données

```bash
# Arrêter les services non indexés
docker compose -f docker-compose.yml -f docker-compose.prod.yml down postgres

# Restaurer la base (format pg_dump custom)
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d postgres
docker compose -f docker-compose.yml -f docker-compose.prod.yml exec -T postgres psql -U tradelink -d tradelink_db < restore_full.sql
```

#### 1.2.3 Restauration du cache Redis

```bash
docker compose exec -T redis redis-cli --rdb /var/lib/redis/dump.rdb
# Démarrer Redis
docker compose up -d redis
```

#### 1.2.4 Restauration des documents

```bash
aws s3 sync s3://tradelink-encrypted-backups/preprod/<stamp>/ s3/tradelink-encrypted-documents/
```

#### 1.2.5 Restauration des clés (KMS / Vault)

```bash
# Restauration de HashiCorp Vault
vault operator init -recovery-shares=1 -recovery-threshold=1
vault operator unseal <recovery-key>
vault login
vault secrets enable -path=kv -version=2 kv
vault kv put secret/tradelink/kms_master_key value=<re-generated-key>
```

#### 1.2.6 Démarrage de la pile

```bash
docker compose -f docker-compose.yml -f docker-compose.prod.yml up -d --build --wait
```

---

### 1.3 Vérifications post-restauration

| Vérification | Commande |
|---|---|
| Sondes health | `GET /api/v1/health/ready` |
| Base PostgreSQL | `psql -U tradelink -d tradelink_db -c '\dt'` |
| Redis | `redis-cli ping` → PONG |
| Stockage | `mc ls s3/tradelink-encrypted-documents/` |
| Métriques | `GET /api/v1/metrics` |
| HTTPS | `curl -sI https://<domaine>/api/v1/health` |

---

## 2. Journal de récupération

| Stamp | Date | Type | Résultat |
|---|---|---|---|
| `<stamp>` | `2026-11-24` | Mise à niveau | ✅ |

---

## 3. Gouvernance

- Les sauvegardes sont stockées dans un silo distinct de la production.
- Chaque restauration est vérifiée avant le retour en production.
- Chaque opération critique est tracée dans le journal de restauration.

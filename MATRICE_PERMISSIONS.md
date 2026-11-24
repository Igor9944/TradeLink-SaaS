# MATRICE DES PERMISSIONS — TRADELINK SaaS B2B

**Date** : 24 novembre 2026
**Branche** : `main`

---

## 1. Référentiel des permissions (RBAC/ABAC)

Le modèle est défini dans `src/services/securityCrypto.ts` (`PERMISSION_CATALOG`) et appliqué côté serveur par `requireAuthenticatedSession` + `enforceRBACAndOwnership` (middleware `src/server/middlewares/errorAndSecurity.middleware.ts`), ainsi que côté client par `src/components/security/RouteGuards.tsx`.

| Champ | Description |
|---|---|
| `id` | Identifiant canonique de la permission (ex. `orders.approve`) |
| `resource` | Ressource concernée (`orders`, `invoices`, `rooms`, …) |
| `action` | Action (`read`, `create`, `manage`, `validate`, `approve`, …) |
| `scope` | Périmètre : `PUBLIC`, `OWN`, `TENANT`, `ASSIGNED`, `FINANCIAL`, `GLOBAL` |
| `condition` | Condition contextuelle ABAC (ex. `order.supplierId == user.id || role == ADMIN`) |
| `sensitivityLevel` | `LOW` / `MEDIUM` / `HIGH` / `CRITICAL` |

### Référentiel canonique principal

| Identifiant canonique | Ressource | Action | Périmètre | Condition ABAC | Sensibilité |
|---|---|---|---|---|---|
| `organization.read` | organisation | read | TENANT | `memberOf(companyId) \|\| role == ADMIN` | MEDIUM |
| `organization.update` | organisation | update | TENANT | `internalRole in [COMPANY_OWNER, COMPANY_ADMIN] \|\| role == ADMIN` | HIGH |
| `users.invite` | membres organisation | invite | TENANT | `internalRole in [COMPANY_OWNER, COMPANY_ADMIN]` | HIGH |
| `users.manage` | utilisateurs | manage | GLOBAL | `role == ADMIN && mfaVerified == true` | CRITICAL |
| `products.create` | produits | create | TENANT | `role in [FOURNISSEUR, ADMIN] && role != COMPTABLE` | MEDIUM |
| `products.publish` | catalogue | publish | TENANT | `product.supplierId == user.id \|\| role == ADMIN` | MEDIUM |
| `orders.create` | commandes | create | TENANT | `role == CLIENT && quantity >= product.minOrderQuantity` | HIGH |
| `orders.approve` | commandes | approve | ASSIGNED | `order.supplierId == user.id \|\| role == ADMIN` | HIGH |
| `invoices.read` | factures | read | TENANT | `invoice.clientId == user.id \|\| invoice.supplierId == user.id \|\| role in [COMPTABLE, ADMIN]` | MEDIUM |
| `invoices.validate` | factures/avoirs | validate | FINANCIAL | `role in [FOURNISSEUR, COMPTABLE, ADMIN]` | HIGH |
| `documents.import` | système documentaire | import | ROLE_ENTITY | `antivirusScan == CLEAN && roleAuthorizedForEntity(role, entity)` | HIGH |
| `documents.export` | système documentaire | export | ROLE_ENTITY | `scopedToTenant(user.id) && roleAuthorizedForEntity(role, entity)` | HIGH |
| `rooms.create` | Room Live / Google Meet | create | AUTHORIZED_ROLES | `role in [FOURNISSEUR, TRANSPORTEUR, COMPTABLE, SUPPORT, ADMIN] && role != CLIENT` | HIGH |
| `rooms.join` | Room Live / Google Meet | join | ASSIGNED | `room.allowedUserIds.includes(user.id) \|\| !room.isPrivate` | MEDIUM |
| `rooms.manage` | Room Live / Google Meet | manage | OWN | `room.createdById == user.id \|\| role == ADMIN && role != CLIENT` | HIGH |
| `accounting.read` | comptabilité | read | FINANCIAL | `role in [COMPTABLE, ADMIN]` | HIGH |
| `accounting.manage` | comptabilité | manage | FINANCIAL | `role in [COMPTABLE, ADMIN] && entryBalanced == true` | CRITICAL |
| `admin.audit.read` | audit | read | GLOBAL | `role == ADMIN && mfaVerified == true` | CRITICAL |
| `ai:chat:scoped` | IA | chat | TENANT | `role in [FOURNISSEUR, TRANSPORTEUR, COMPTABLE, SUPPORT, ADMIN] \|\| role == CLIENT` | MEDIUM |

> Note : `PERMISSION_CATALOG` accepte aussi une alternative organisationnelle avec `:` au lieu de `.` (ex. `organization.read` ≈ `organization.read`), uniformisée par `hasGranularPermission`.

---

## 2. Matrice permissions × rôles (périmètres de base)

Le tableau ci-dessous est la représentation lisible de `ROLE_GRANULAR_PERMISSIONS` dans `securityCrypto.ts`. Un `✅` signifie que la permission est dans la liste de base du rôle.

| Permission | VISITEUR | CLIENT | FOURNISSEUR | TRANSPORTEUR | COMPTABLE | SUPPORT | ADMIN |
|---|---|---|---|---|---|---|---|
| `catalog:read` | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `organization.read` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `organization.update` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `users.invite` | ❌ | ✅ | ✅ | ✅ | ❌ | ❌ | ✅ |
| `users.manage` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| `products.create` | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| `products.publish` | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| `stocks.manage` | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| `orders.create` | ❌ | ✅ | ❌ | — | ❌ | ❌ | ✅ |
| `orders.approve` | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| `quotes.create` | ❌ | ✅ | ❌ | — | — | — | ✅ |
| `quotes.respond` | ❌ | ❌ | ✅ | ❌ | ❌ | ❌ | ✅ |
| `invoices.read` | ❌ | ✅ | ✅ | ❌ | ✅ | ✅ | ✅ |
| `invoices.validate` | ❌ | — | ✅ | — | ✅ | ❌ | ✅ |
| `payments.initiate` | ❌ | ✅ | ❌ | ❌ | — | — | ✅ |
| `logistics.manage` | ❌ | — | — | ✅ | — | — | ✅ |
| `documents.import/export` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `ocr.validate` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `rooms.create` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `rooms.join` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `rooms.manage` | ❌ | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `tickets:read:assigned` | — | — | — | — | — | ✅ | ✅ |
| `tickets:reply` | — | — | — | — | — | ✅ | ✅ |
| `tickets:close` | — | — | — | — | — | ✅ | ✅ |
| `accounting.read` | — | — | — | — | ✅ | — | ✅ |
| `accounting.manage` | — | — | — | — | ✅ | — | ✅ |
| `admin.audit.read` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| `ai:chat:scoped` | ❌ | ✅ | ✅ | ✅ | ✅ | ✅ | ✅ |
| `admin.*` | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |
| `*` (ADMIN) | ❌ | ❌ | ❌ | ❌ | ❌ | ❌ | ✅ |

---

## 3. Modèle relationnel des permissions (schéma Prisma)

| Table | Rôle | Colonnes clés |
|---|---|---|
| `Permission` | Permission système (catalogue) | `id` (uuid), `domain`, `resource`, `action`, `scope`, `condition`, `sensitivityLevel` |
| `Role` | Rôle plateforme | `id` (uuid), `code` (`UserRoleCode`), `labelFr`, `mfaMandatory`, `canCreateRoomLive` |
| `UserRole` | Lien User ↔ Role | `id`, `userId`, `roleId`, `mfaVerified`, `isSuspended` |
| `RolePermission` | Attributs d'un rôle aux permissions | `id`, `roleId`, `permissionId`, `isGranted`, `scope`, `condition`, `domains` |
| `User` | Utilisateur | `id` (uuid), `email`, `passwordHash`, `roleId`, `companyId`/`clientId`/`supplierId`/`carrierId` (FK), `mfaEnabled`, `isSuspended`, `createdAt`, `updatedAt` |
| `Session` | Session active | `id`, `userId`, `jti`, `refreshTokenHash`, `mfaVerified`, `ipAddress`, `expiresAt`, `isRevoked` |

- `RolePermission` implémente le schéma de gestion des droits par rôle (avec `domains` pour la séparation tenant/global).
- L'application côté serveur consomme les règles ABAC définies dans les conditions : propriété (`user.id == FK`), attribution (`order.supplierId == user.id`), périmètre (`CAN_CREATE_ROOM_LIVE`), MFA (`mfaVerified == true`), etc.

---

## 4. Règles d'application côté serveur

1. **Authentification** : tout accès non authentifié → `401`.
2. **RBAC global** : la permission doit être dans `ROLE_GRANULAR_PERMISSIONS[role]` ou dans `extraPermissions`.
3. **Authorization contextuelle (ABAC)** : conditions de la permission (ex. `product.supplierId == user.id`, `invoice.clientId == user.id`).
4. **Ownership (anti-IDOR)** : pour les accès unitaires, la ressource appartient nécessairement à l'acteur ou à son organisation (`RESOURCE_OWNERSHIP_VIOLATION`, `403`).
5. **Périmètre multi-tenant** : liste des ressources filtrée par `companyId`/`clientId`/`supplierId`/`carrierId` serveur.
6. **Règles spéciales** :
   - `ADMIN` : MFA obligatoire (`mfaVerified === true`) sur `/admin/*`.
   - `CLIENT` : interdit de créer/administrer Room Live (`403 CLIENT_ROOM_CREATION_FORBIDDEN`).
   - `COMPTABLE` : lecture seule des données sources (`403 COMPTABLE_STAGE3_READONLY_SOURCE_DATA`).
   - 4-yves : sandbox DB, restauration de sauvegardes (`initiatorId !== approverId`).
7. **Revocation** : JTI révoqué, session unique Redis, rotation des refresh tokens, invalidations.

---

## 5. Documentation complémentaire

Cette matrice est le résumé exécutif du référentiel détaillé de `ROLES_PERMISSIONS_POLITIQUES.md` (15+ pages) qui couvre : les périmètres, les exceptions, les filtres par entité (`enforceExportPermission`), les politiques `COMPANY_*`, et la sécurité d'exécution.

---

## 6. État

- **MODEL TERMINE ET VALIDÉ** : le catalogue et la matrice sont couverts par `test:security` (7/7), `test:admin-security` (14/14), `lot9.security.regression.test.ts`, et `test:auth-lifecycle`.
- Les 24 permissions principales requises par les 7 profils + les rôles internes d'organisation sont implémentées et cohérentes avec le schéma Prisma et le code de garde.

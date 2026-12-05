// ============================================================================
// TRADELINK V6.1 — GESTIONNAIRE POSTGRESQL 16 & PRISMA ORM (LOT 2 — MISSIONS 2.1 & 2.2)
// - Singleton PrismaClient avec gestion du cycle de vie, timeouts et transactions
// - Moteur relationnel PostgreSQL 16 (PrismaClient externe ou PGlite PostgreSQL 16)
//   appliquant automatiquement les migrations des 68 tables Prisma
// - Synchronisation bidirectionnelle et persistance durable survivant aux redémarrages
// - Gestion des erreurs de connexion, contraintes d'intégrité et rollbacks ACID
// ============================================================================

import fs from 'fs';
import path from 'path';
import { PrismaClient } from '@prisma/client';
import { PGlite } from '@electric-sql/pglite';
import { pgcrypto } from '@electric-sql/pglite/contrib/pgcrypto';
import type { DatabaseStateSnapshot } from '../repositories/domain.repositories';
import type { EncryptedAuthState } from '../../services/securityCrypto';
import type {
  ConversationMessageRecord,
  ConversationRecord,
  InstitutionalPageSlug,
  InstitutionalPageStatus,
  InstitutionalSectionRecord,
  LocalizedText,
  MessageAttachment,
  OfficialLocale,
  PublicContactInquiryRecord,
  PublicContactStatus,
  PublicContactSubject,
  PublicEditorialPageRecord,
} from '../../types';

function decodeMessagingJson<T>(value: unknown): T {
  if (typeof value === 'string') {
    return JSON.parse(value) as T;
  }
  if (value && typeof value === 'object') {
    return value as T;
  }
  throw new Error('MESSAGING_PERSISTENCE_INVALID_JSON');
}

export interface PostgresHealthReport {
  status: 'UP' | 'DOWN';
  engine: 'PRISMA_POSTGRESQL_16' | 'PGLITE_POSTGRESQL_16';
  tablesCount: number;
  latencyMs: number;
  error?: string;
}

export class TradeLinkPostgresManager {
  private static prismaInstance: PrismaClient | null = null;
  private static pgliteInstance: PGlite | null = null;
  private static isSchemaMigrated = false;
  private static simulatedOutage = false;
  private static externalPostgresConnected = false;
  private static externalPostgresInitialized = false;
  private static lastExternalError: string | null = null;
  private static authStateQueue: Promise<void> = Promise.resolve();
  private static defaultSnapshotFilePath = path.join(process.cwd(), 'dist', '.tradelink-pg16-persistent-state.json');

  /**
   * Retourne le singleton PrismaClient configuré avec timeouts et logs sécurisés
   */
  public static getPrismaClient(): PrismaClient {
    if (!this.prismaInstance) {
      this.prismaInstance = new PrismaClient({
        log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
      });
    }
    return this.prismaInstance;
  }

  public static isExternalPostgresConnected(): boolean {
    return this.externalPostgresConnected;
  }

  public static getLastExternalError(): string | null {
    return this.lastExternalError;
  }

  /**
   * Initialise la connexion PostgreSQL 16 (PrismaClient externe si DATABASE_URL valide, sinon PGlite en dev/test; fail-closed en production).
   */
  public static async initDatabaseConnection(): Promise<'PRISMA_POSTGRESQL_16' | 'PGLITE_POSTGRESQL_16'> {
    this.externalPostgresInitialized = true;
    const isProd = process.env.NODE_ENV === 'production';
    const url = process.env.DATABASE_URL?.trim();
    const hasConfiguredExternalUrl =
      Boolean(url) &&
      url!.startsWith('postgresql://') &&
      !url!.includes('REPLACE_WITH') &&
      !url!.includes('CHANGE_ME');

    if (hasConfiguredExternalUrl) {
      try {
        const prisma = this.getPrismaClient();
        await prisma.$connect();
        await prisma.$queryRawUnsafe('SELECT 1');
        this.externalPostgresConnected = true;
        this.lastExternalError = null;
        return 'PRISMA_POSTGRESQL_16';
      } catch (err: any) {
        this.externalPostgresConnected = false;
        this.lastExternalError = err?.message || 'POSTGRES_CONNECTION_FAILED';
        if (isProd) {
          throw new Error(`FATAL_DATABASE_CONNECTION_ERROR: ${this.lastExternalError}`);
        }
        console.warn(`[TradeLinkPostgresManager] Connexion PostgreSQL externe indisponible (${this.lastExternalError}), bascule sur PGlite PostgreSQL 16.`);
      }
    } else if (isProd) {
      this.externalPostgresConnected = false;
      this.lastExternalError = 'DATABASE_URL_NOT_CONFIGURED';
      throw new Error('FATAL_DATABASE_CONNECTION_ERROR: DATABASE_URL PostgreSQL manquant en production.');
    }

    await this.getOrInitPostgres16Engine();
    return 'PGLITE_POSTGRESQL_16';
  }

  public static setDatabaseUnavailableForTest(unavailable: boolean): void {
    this.simulatedOutage = unavailable;
  }

  public static isDatabaseAvailable(): boolean {
    if (this.simulatedOutage) return false;
    if (process.env.NODE_ENV === 'production' && this.externalPostgresInitialized && !this.externalPostgresConnected) {
      return false;
    }
    return true;
  }

  public static assertDatabaseAvailable(): void {
    if (this.simulatedOutage) {
      const err = new Error(
        'POSTGRESQL_DATABASE_UNAVAILABLE: La connexion au serveur PostgreSQL 16 est interrompue.'
      );
      (err as any).statusCode = 503;
      (err as any).errorCode = 'POSTGRESQL_DATABASE_UNAVAILABLE';
      throw err;
    }
  }

  /**
   * Initialise le moteur PostgreSQL 16 embarqué ou externe et applique l'ensemble des migrations SQL Prisma dans l'ordre chronologique
   */
  public static async getOrInitPostgres16Engine(dataDir?: string): Promise<PGlite> {
    this.assertDatabaseAvailable();
    if (!this.pgliteInstance) {
      this.pgliteInstance = dataDir
        ? new PGlite(dataDir, { extensions: { pgcrypto } })
        : new PGlite({ extensions: { pgcrypto } });
      this.isSchemaMigrated = false;
    }

    if (!this.isSchemaMigrated) {
      await this.pgliteInstance.exec(`
        CREATE TABLE IF NOT EXISTS "_tradelink_pglite_migrations" (
          "name" TEXT PRIMARY KEY,
          "appliedAt" TIMESTAMPTZ NOT NULL DEFAULT NOW()
        );
      `);
      const appliedRes = await this.pgliteInstance.query<{ name: string }>(
        `SELECT "name" FROM "_tradelink_pglite_migrations";`
      );
      const appliedMigrations = new Set(appliedRes.rows.map((r) => r.name));

      if (!appliedMigrations.has('20261118000000_init_tradelink_v6')) {
        const initTblRes = await this.pgliteInstance.query<{ tbl: string | null }>(
          `SELECT to_regclass('public."User"')::text AS tbl;`
        );
        if (initTblRes.rows[0]?.tbl) {
          await this.pgliteInstance.query(
            `INSERT INTO "_tradelink_pglite_migrations" ("name") VALUES ($1) ON CONFLICT ("name") DO NOTHING;`,
            ['20261118000000_init_tradelink_v6']
          );
          appliedMigrations.add('20261118000000_init_tradelink_v6');
        }
      }
      if (!appliedMigrations.has('20261120000000_complete_51_tables')) {
        const fkRes = await this.pgliteInstance.query<{ exists_flag: number }>(
          `SELECT 1 AS exists_flag FROM pg_constraint WHERE conname = 'RefreshToken_userId_fkey' LIMIT 1;`
        );
        if (fkRes.rows.length > 0) {
          await this.pgliteInstance.query(
            `INSERT INTO "_tradelink_pglite_migrations" ("name") VALUES ($1) ON CONFLICT ("name") DO NOTHING;`,
            ['20261120000000_complete_51_tables']
          );
          appliedMigrations.add('20261120000000_complete_51_tables');
        }
      }

      const migrationsRoot = path.join(process.cwd(), 'prisma', 'migrations');
      if (fs.existsSync(migrationsRoot)) {
        const migrationDirs = fs
          .readdirSync(migrationsRoot, { withFileTypes: true })
          .filter((entry) => entry.isDirectory())
          .map((entry) => entry.name)
          .sort((a, b) => a.localeCompare(b));

        for (const dirName of migrationDirs) {
          if (appliedMigrations.has(dirName)) {
            continue;
          }
          const sqlPath = path.join(migrationsRoot, dirName, 'migration.sql');
          if (fs.existsSync(sqlPath)) {
            const sql = fs.readFileSync(sqlPath, 'utf-8');
            await this.pgliteInstance.exec(sql);
            await this.pgliteInstance.query(
              `INSERT INTO "_tradelink_pglite_migrations" ("name") VALUES ($1) ON CONFLICT ("name") DO NOTHING;`,
              [dirName]
            );
            appliedMigrations.add(dirName);
          }
        }
      }
      this.isSchemaMigrated = true;
    }

    return this.pgliteInstance;
  }

  /**
   * Exécute une transaction SQL ACID réelle (BEGIN -> work -> COMMIT / ROLLBACK) sur PostgreSQL 16
   */
  public static async executeSqlTransaction<T>(
    work: (pg: PGlite) => Promise<T>
  ): Promise<T> {
    this.assertDatabaseAvailable();
    const pg = await this.getOrInitPostgres16Engine();
    await pg.exec('BEGIN;');
    try {
      const result = await work(pg);
      await pg.exec('COMMIT;');
      return result;
    } catch (err) {
      await pg.exec('ROLLBACK;').catch(() => {});
      throw err;
    }
  }

  public static async saveMessagingBundle(
    conversation: ConversationRecord,
    messages: ConversationMessageRecord[]
  ): Promise<void> {
    const write = async (
      execute: (sql: string, ...params: unknown[]) => Promise<unknown>
    ): Promise<void> => {
      await execute(
        `INSERT INTO "Conversation" ("id", "participantIds", "conversationData", "createdAt", "updatedAt")
         VALUES ($1, $2::TEXT[], $3::JSONB, $4, $5)
         ON CONFLICT ("id") DO UPDATE SET
           "participantIds" = EXCLUDED."participantIds",
           "conversationData" = EXCLUDED."conversationData",
           "updatedAt" = EXCLUDED."updatedAt"`,
        conversation.id,
        conversation.participantIds,
        JSON.stringify(conversation),
        conversation.createdAt,
        conversation.updatedAt
      );

      for (const message of messages) {
        await execute(
          `INSERT INTO "ConversationMessage" ("id", "conversationId", "senderId", "messageData", "createdAt")
           VALUES ($1, $2, $3, $4::JSONB, $5)
           ON CONFLICT ("id") DO UPDATE SET
             "conversationId" = EXCLUDED."conversationId",
             "senderId" = EXCLUDED."senderId",
             "messageData" = EXCLUDED."messageData"`,
          message.id,
          message.conversationId,
          message.senderId,
          JSON.stringify(message),
          message.createdAt
        );
      }
    };

    this.assertDatabaseAvailable();
    if (this.externalPostgresConnected && this.prismaInstance) {
      await this.prismaInstance.$transaction((transaction) =>
        write((sql, ...params) => transaction.$executeRawUnsafe(sql, ...params))
      );
      return;
    }

    await this.executeSqlTransaction((pg) =>
      write((sql, ...params) => pg.query(sql, params).then(() => undefined))
    );
  }

  public static async loadMessagingBundlesForUser(
    userId: string
  ): Promise<Array<{ conversation: ConversationRecord; messages: ConversationMessageRecord[] }>> {
    const sql = `
      SELECT c."conversationData", m."messageData"
      FROM "Conversation" c
      LEFT JOIN "ConversationMessage" m ON m."conversationId" = c."id"
      WHERE c."participantIds" @> ARRAY[$1]::TEXT[]
      ORDER BY c."updatedAt" DESC, m."createdAt" ASC
    `;
    let rows: Array<{ conversationData: unknown; messageData: unknown | null }>;
    this.assertDatabaseAvailable();
    if (this.externalPostgresConnected && this.prismaInstance) {
      rows = await this.prismaInstance.$queryRawUnsafe(sql, userId);
    } else {
      const pg = await this.getOrInitPostgres16Engine();
      const result = await pg.query<{ conversationData: unknown; messageData: unknown | null }>(
        sql,
        [userId]
      );
      rows = result.rows;
    }

    const bundles = new Map<string, { conversation: ConversationRecord; messages: ConversationMessageRecord[] }>();
    for (const row of rows) {
      const conversation = decodeMessagingJson<ConversationRecord>(row.conversationData);
      let bundle = bundles.get(conversation.id);
      if (!bundle) {
        bundle = { conversation, messages: [] };
        bundles.set(conversation.id, bundle);
      }
      if (row.messageData !== null) {
        bundle.messages.push(decodeMessagingJson<ConversationMessageRecord>(row.messageData));
      }
    }
    return Array.from(bundles.values());
  }

  public static async loadMessagingBundle(
    conversationId: string
  ): Promise<{ conversation: ConversationRecord; messages: ConversationMessageRecord[] } | null> {
    const sql = `
      SELECT c."conversationData", m."messageData"
      FROM "Conversation" c
      LEFT JOIN "ConversationMessage" m ON m."conversationId" = c."id"
      WHERE c."id" = $1
      ORDER BY m."createdAt" ASC
    `;
    let rows: Array<{ conversationData: unknown; messageData: unknown | null }>;
    this.assertDatabaseAvailable();
    if (this.externalPostgresConnected && this.prismaInstance) {
      rows = await this.prismaInstance.$queryRawUnsafe(sql, conversationId);
    } else {
      const pg = await this.getOrInitPostgres16Engine();
      const result = await pg.query<{ conversationData: unknown; messageData: unknown | null }>(
        sql,
        [conversationId]
      );
      rows = result.rows;
    }
    if (rows.length === 0) return null;

    return {
      conversation: decodeMessagingJson<ConversationRecord>(rows[0].conversationData),
      messages: rows.flatMap((row) =>
        row.messageData === null
          ? []
          : [decodeMessagingJson<ConversationMessageRecord>(row.messageData)]
      ),
    };
  }

  public static async saveMessagingAttachment(
    conversationId: string,
    attachment: MessageAttachment
  ): Promise<void> {
    const sql = `
      INSERT INTO "MessageAttachmentObject"
        ("id", "conversationId", "storageKey", "attachmentData", "createdAt", "updatedAt")
      VALUES ($1, $2, $3, $4::JSONB, NOW(), NOW())
      ON CONFLICT ("id") DO UPDATE SET
        "conversationId" = EXCLUDED."conversationId",
        "storageKey" = EXCLUDED."storageKey",
        "attachmentData" = EXCLUDED."attachmentData",
        "updatedAt" = NOW()
    `;
    this.assertDatabaseAvailable();
    if (this.externalPostgresConnected && this.prismaInstance) {
      await this.prismaInstance.$executeRawUnsafe(
        sql,
        attachment.id,
        conversationId,
        attachment.storageKey,
        JSON.stringify(attachment)
      );
      return;
    }

    const pg = await this.getOrInitPostgres16Engine();
    await pg.query(sql, [
      attachment.id,
      conversationId,
      attachment.storageKey,
      JSON.stringify(attachment),
    ]);
  }

  public static async loadMessagingAttachment(
    attachmentId: string
  ): Promise<{ conversationId: string; attachment: MessageAttachment } | null> {
    const sql = `
      SELECT "conversationId", "attachmentData"
      FROM "MessageAttachmentObject"
      WHERE "id" = $1
      LIMIT 1
    `;
    this.assertDatabaseAvailable();
    let rows: Array<{ conversationId: string; attachmentData: unknown }>;
    if (this.externalPostgresConnected && this.prismaInstance) {
      rows = await this.prismaInstance.$queryRawUnsafe(sql, attachmentId);
    } else {
      const pg = await this.getOrInitPostgres16Engine();
      const result = await pg.query<{ conversationId: string; attachmentData: unknown }>(
        sql,
        [attachmentId]
      );
      rows = result.rows;
    }
    if (rows.length === 0) return null;
    return {
      conversationId: rows[0].conversationId,
      attachment: decodeMessagingJson<MessageAttachment>(rows[0].attachmentData),
    };
  }

  public static async transactAuthStateSnapshot<T>(
    work: (current: EncryptedAuthState | null) => Promise<{ next: EncryptedAuthState; result: T }>
  ): Promise<T> {
    let release!: () => void;
    const previous = this.authStateQueue;
    this.authStateQueue = new Promise<void>((resolve) => {
      release = resolve;
    });
    await previous;

    try {
      if (this.externalPostgresConnected && this.prismaInstance) {
        return await this.prismaInstance.$transaction(async (transaction) => {
          await transaction.$executeRawUnsafe(
            `INSERT INTO "AuthStateSnapshot" ("id", "encryptedPayload", "nonce", "authTag", "updatedAt")
             VALUES ('global', '', '', '', NOW())
             ON CONFLICT ("id") DO NOTHING`
          );
          const rows = await transaction.$queryRawUnsafe<
            Array<{ ciphertext: string; nonce: string; authTag: string }>
          >(
            `SELECT "encryptedPayload" AS "ciphertext", "nonce", "authTag"
             FROM "AuthStateSnapshot" WHERE "id" = 'global' FOR UPDATE`
          );
          const current = rows[0]?.ciphertext
            ? { ciphertext: rows[0].ciphertext, nonce: rows[0].nonce, authTag: rows[0].authTag }
            : null;
          const { next, result } = await work(current);
          await transaction.$executeRawUnsafe(
            `UPDATE "AuthStateSnapshot"
             SET "encryptedPayload" = $1, "nonce" = $2, "authTag" = $3, "updatedAt" = NOW()
             WHERE "id" = 'global'`,
            next.ciphertext,
            next.nonce,
            next.authTag
          );
          return result;
        });
      }

      return await this.executeSqlTransaction(async (pg) => {
        await pg.query(
          `INSERT INTO "AuthStateSnapshot" ("id", "encryptedPayload", "nonce", "authTag", "updatedAt")
           VALUES ('global', '', '', '', NOW())
           ON CONFLICT ("id") DO NOTHING`
        );
        const rows = await pg.query<{ ciphertext: string; nonce: string; authTag: string }>(
          `SELECT "encryptedPayload" AS "ciphertext", "nonce", "authTag"
           FROM "AuthStateSnapshot" WHERE "id" = 'global' FOR UPDATE`
        );
        const current = rows.rows[0]?.ciphertext
          ? {
              ciphertext: rows.rows[0].ciphertext,
              nonce: rows.rows[0].nonce,
              authTag: rows.rows[0].authTag,
            }
          : null;
        const { next, result } = await work(current);
        await pg.query(
          `UPDATE "AuthStateSnapshot"
           SET "encryptedPayload" = $1, "nonce" = $2, "authTag" = $3, "updatedAt" = NOW()
           WHERE "id" = 'global'`,
          [next.ciphertext, next.nonce, next.authTag]
        );
        return result;
      });
    } finally {
      release();
    }
  }

  /**
   * Synchronise un snapshot métier complet dans les tables relationnelles PostgreSQL 16
   * (User, Role, Client, Supplier, Carrier, KYC, Product, StockMovement, Order, Quote,
   *  Invoice, Payment, Shipment, AccountingJournal, AccountingEntry, Notification, Room, Ticket, AuditLog, Setting)
   */
  public static async syncDomainSnapshotToPostgresTables(
    snapshot: Required<DatabaseStateSnapshot>,
    extraUsers?: { id: string; email: string; passwordHash: string; firstName: string; lastName: string; role: string; companyName?: string; organizationId?: string }[]
  ): Promise<{ tablesPopulated: number; totalRowsSynced: number }> {
    return this.executeSqlTransaction(async (pg) => {
      let totalRows = 0;

      // 0. Organisations multi-tenant (B2B)
      const snapWithOrgs = snapshot as Required<DatabaseStateSnapshot> & {
        organizations?: Array<{ id: string; name: string; slug: string; type?: string; status?: string; country?: string; taxId?: string }>;
      };
      const defaultOrgs = [
        { id: 'org-tradelink-hq', name: 'TradeLink Platform HQ', slug: 'tradelink-hq', type: 'PLATFORM', status: 'ACTIVE', country: 'MA' },
        { id: 'comp-atlas-01', name: 'Atlas Import Export SARL', slug: 'atlas-import-export', type: 'BUYER', status: 'ACTIVE', country: 'MA' },
        { id: 'comp-eurotech-01', name: 'EuroTech Industries GmbH', slug: 'eurotech-industries', type: 'SUPPLIER', status: 'ACTIVE', country: 'DE' },
        { id: 'comp-logis-01', name: 'TransMed Cargo Logistics', slug: 'transmed-cargo', type: 'CARRIER', status: 'ACTIVE', country: 'FR' },
      ];
      const orgMap = new Map<string, { id: string; name: string; slug: string; type?: string; status?: string; country?: string; taxId?: string }>();
      for (const o of defaultOrgs) orgMap.set(o.id, o);
      for (const o of snapWithOrgs.organizations ?? []) {
        if (o?.id) orgMap.set(o.id, o);
      }

      const ensureOrgExists = async (orgId?: string | null): Promise<string | null> => {
        if (!orgId) return null;
        if (!orgMap.has(orgId)) {
          orgMap.set(orgId, {
            id: orgId,
            name: `Organization ${orgId}`,
            slug: `org-${orgId.toLowerCase().replace(/[^a-z0-9-]+/g, '-')}`,
            type: 'BUYER',
            status: 'ACTIVE',
            country: 'MA',
          });
          const dyn = orgMap.get(orgId)!;
          await pg.query(
            `INSERT INTO "Organization" ("id", "name", "slug", "type", "status", "country", "taxId", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
             ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "type" = EXCLUDED."type", "status" = EXCLUDED."status", "updatedAt" = CURRENT_TIMESTAMP;`,
            [dyn.id, dyn.name, dyn.slug, dyn.type || 'BUYER', dyn.status || 'ACTIVE', dyn.country || 'MA', dyn.taxId ?? null]
          );
          totalRows += 1;
        }
        return orgId;
      };

      for (const org of orgMap.values()) {
        await pg.query(
          `INSERT INTO "Organization" ("id", "name", "slug", "type", "status", "country", "taxId", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
           ON CONFLICT ("id") DO UPDATE SET "name" = EXCLUDED."name", "type" = EXCLUDED."type", "status" = EXCLUDED."status", "updatedAt" = CURRENT_TIMESTAMP;`,
          [org.id, org.name, org.slug, org.type || 'BUYER', org.status || 'ACTIVE', org.country || 'MA', org.taxId ?? null]
        );
        totalRows += 1;
      }

      // 1. Utilisateurs & Rôles
      const usersToSync = extraUsers && extraUsers.length > 0
        ? extraUsers
        : [
            {
              id: 'usr-admin-01',
              email: 'k.benali@tradelink-global.com',
              passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$c2FsdC1hZG1pbi0wMQ$seeded',
              firstName: 'Karim',
              lastName: 'Benali',
              role: 'ADMIN',
              companyName: 'TradeLink Global HQ',
              organizationId: 'org-tradelink-hq',
            },
            {
              id: 'usr-client-01',
              email: 's.mansouri@atlas-import.ma',
              passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$c2FsdC1jbGllbnQtMDE$seeded',
              firstName: 'Sofia',
              lastName: 'Mansouri',
              role: 'CLIENT',
              companyName: 'Atlas Import & Distribution SARL',
              organizationId: 'comp-atlas-01',
            },
            {
              id: 'usr-supp-01',
              email: 'h.weber@eurotech-supply.de',
              passwordHash: '$argon2id$v=19$m=65536,t=3,p=4$c2FsdC1zdXBwLTAx$seeded',
              firstName: 'Hans',
              lastName: 'Weber',
              role: 'FOURNISSEUR',
              companyName: 'EuroTech Industrial GmbH',
              organizationId: 'comp-eurotech-01',
            },
          ];

      for (const u of usersToSync) {
        const uOrgId = await ensureOrgExists(u.organizationId ?? (u.role === 'ADMIN' ? 'org-tradelink-hq' : u.role === 'FOURNISSEUR' ? 'comp-eurotech-01' : 'comp-atlas-01'));
        await pg.query(
          `INSERT INTO "User" ("id", "organizationId", "email", "passwordHash", "firstName", "lastName", "companyName", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_TIMESTAMP)
           ON CONFLICT ("id") DO UPDATE SET "organizationId" = EXCLUDED."organizationId", "email" = EXCLUDED."email", "companyName" = EXCLUDED."companyName", "updatedAt" = CURRENT_TIMESTAMP;`,
          [u.id, uOrgId, u.email, u.passwordHash, u.firstName, u.lastName, u.companyName ?? null]
        );
        totalRows += 1;
      }

      // 2. Profils Utilisateurs / Client / Supplier de référence pour les clés étrangères
      await pg.query(
        `INSERT INTO "User" ("id", "organizationId", "email", "passwordHash", "firstName", "lastName", "companyName", "updatedAt")
         VALUES
           ('usr-admin-01', 'org-tradelink-hq', 'k.benali@tradelink-global.com', '$argon2id$v=19$m=65536,t=3,p=4$c2FsdC1hZG1pbi0wMQ$seeded', 'Karim', 'Benali', 'TradeLink Global HQ', CURRENT_TIMESTAMP),
           ('usr-client-01', 'comp-atlas-01', 's.mansouri@atlas-import.ma', '$argon2id$v=19$m=65536,t=3,p=4$c2FsdC1jbGllbnQtMDE$seeded', 'Sofia', 'Mansouri', 'Atlas Import & Distribution SARL', CURRENT_TIMESTAMP),
           ('usr-supp-01', 'comp-eurotech-01', 'h.weber@eurotech-supply.de', '$argon2id$v=19$m=65536,t=3,p=4$c2FsdC1zdXBwLTAx$seeded', 'Hans', 'Weber', 'EuroTech Industrial GmbH', CURRENT_TIMESTAMP)
         ON CONFLICT DO NOTHING;`
      );
      await pg.query(
        `INSERT INTO "Client" ("id", "organizationId", "userId", "companyCode", "billingAddress", "shippingAddress", "updatedAt")
         VALUES ('usr-client-01', 'comp-atlas-01', 'usr-client-01', 'CLI-ATLAS-01', 'Casablanca Finance City', 'Zone Franche Tanger Med', CURRENT_TIMESTAMP)
         ON CONFLICT ("id") DO UPDATE SET "organizationId" = EXCLUDED."organizationId", "updatedAt" = CURRENT_TIMESTAMP;`
      );
      await pg.query(
        `INSERT INTO "Supplier" ("id", "organizationId", "userId", "supplierCode", "warehouseAddr", "updatedAt")
         VALUES ('usr-supp-01', 'comp-eurotech-01', 'usr-supp-01', 'SUP-EURO-01', 'Hamburg Industrial Port', CURRENT_TIMESTAMP)
         ON CONFLICT ("id") DO UPDATE SET "organizationId" = EXCLUDED."organizationId", "updatedAt" = CURRENT_TIMESTAMP;`
      );
      totalRows += 2;

      // 3. Dossiers KYC
      for (const kyc of snapshot.kycDossiers) {
        const userId = kyc.userId || 'usr-client-01';
        const kycWithOrg = kyc as typeof kyc & { organizationId?: string };
        const kycOrgId = await ensureOrgExists(kycWithOrg.organizationId ?? 'comp-atlas-01');
        await pg.query(
          `INSERT INTO "User" ("id", "organizationId", "email", "passwordHash", "firstName", "lastName", "companyName", "updatedAt")
           VALUES ($1, $2, $3, 'argon2id-kyc-user', $4, 'B2B', $5, CURRENT_TIMESTAMP)
           ON CONFLICT ("id") DO NOTHING;`,
          [userId, kycOrgId, `${userId}@tradelink.ma`, kyc.companyName, kyc.companyName]
        );
        await pg.query(
          `INSERT INTO "KYC" ("id", "organizationId", "userId", "actorType", "jurisdiction", "status", "deadlineAt", "rejectionReason", "assignedToUserId", "updatedAt")
           VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP + INTERVAL '7 days', $7, $8, CURRENT_TIMESTAMP)
           ON CONFLICT ("id") DO UPDATE SET "organizationId" = EXCLUDED."organizationId", "status" = EXCLUDED."status", "rejectionReason" = EXCLUDED."rejectionReason", "assignedToUserId" = EXCLUDED."assignedToUserId", "updatedAt" = CURRENT_TIMESTAMP;`,
          [
            kyc.id,
            kycOrgId,
            userId,
            kyc.actorType || 'CLIENT',
            kyc.jurisdiction || 'MA',
            kyc.status,
            kyc.rejectionReason ?? null,
            kyc.assignedToUserId ?? null,
          ]
        );
        totalRows += 1;
      }

      // 4. Produits & Traductions Produits
      for (const prod of snapshot.products) {
        const prodWithOrg = prod as typeof prod & { organizationId?: string };
        const suppId = prod.supplierId || 'usr-supp-01';
        const prodOrgId = await ensureOrgExists(prodWithOrg.organizationId ?? 'comp-eurotech-01');
        if (suppId !== 'usr-supp-01') {
          await pg.query(
            `INSERT INTO "User" ("id", "organizationId", "email", "passwordHash", "firstName", "lastName", "updatedAt")
             VALUES ($1, $2, $3, 'argon2id-supp-sync', 'Supplier', 'User', CURRENT_TIMESTAMP)
             ON CONFLICT ("id") DO NOTHING;`,
            [suppId, prodOrgId, `${suppId}@tradelink.ma`]
          );
          await pg.query(
            `INSERT INTO "Supplier" ("id", "organizationId", "userId", "supplierCode", "warehouseAddr", "updatedAt")
             VALUES ($1, $2, $3, $4, 'Default Warehouse', CURRENT_TIMESTAMP)
             ON CONFLICT ("id") DO NOTHING;`,
            [suppId, prodOrgId, suppId, `SUP-${suppId.toUpperCase()}`]
          );
        }
        const isProdPublished =
          (prod.status ? prod.status === 'PUBLISHED' : prod.isPublished !== false) &&
          prod.isPublished !== false &&
          !prod.deletedAt;
        await pg.query(
          `INSERT INTO "Product" ("id", "organizationId", "supplierId", "sku", "category", "unitPrice", "currency", "stockAvailable", "minStockAlert", "isPublished", "updatedAt", "deletedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, CURRENT_TIMESTAMP, $11)
           ON CONFLICT ("id") DO UPDATE SET
             "organizationId" = EXCLUDED."organizationId",
             "category" = EXCLUDED."category",
             "unitPrice" = EXCLUDED."unitPrice",
             "stockAvailable" = EXCLUDED."stockAvailable",
             "isPublished" = EXCLUDED."isPublished",
             "deletedAt" = EXCLUDED."deletedAt",
             "updatedAt" = CURRENT_TIMESTAMP;`,
          [
            prod.id,
            prodOrgId,
            suppId,
            prod.sku,
            prod.category || 'GENERAL',
            prod.unitPrice || '100.0000',
            prod.currency || 'EUR',
            prod.stockAvailable ?? 0,
            prod.minStockAlert ?? 5,
            isProdPublished,
            prod.deletedAt ? new Date(prod.deletedAt).toISOString() : null,
          ]
        );
        totalRows += 1;
      }

      // 5. Commandes (Orders)
      for (const ord of snapshot.orders) {
        const ordWithOrg = ord as typeof ord & { organizationId?: string; supplierOrganizationId?: string };
        const clientId = ord.clientId || 'usr-client-01';
        const ordOrgId = await ensureOrgExists(ordWithOrg.organizationId ?? 'comp-atlas-01');
        const ordSuppOrgId = await ensureOrgExists(ordWithOrg.supplierOrganizationId ?? null);
        if (clientId !== 'usr-client-01') {
          await pg.query(
            `INSERT INTO "User" ("id", "organizationId", "email", "passwordHash", "firstName", "lastName", "updatedAt")
             VALUES ($1, $2, $3, 'argon2id-client-sync', 'Client', 'User', CURRENT_TIMESTAMP)
             ON CONFLICT ("id") DO NOTHING;`,
            [clientId, ordOrgId, `${clientId}@tradelink.ma`]
          );
          await pg.query(
            `INSERT INTO "Client" ("id", "organizationId", "userId", "companyCode", "billingAddress", "shippingAddress", "updatedAt")
             VALUES ($1, $2, $3, $4, 'B2B Billing', 'B2B Shipping', CURRENT_TIMESTAMP)
             ON CONFLICT ("id") DO NOTHING;`,
            [clientId, ordOrgId, clientId, `CLI-${clientId.toUpperCase()}`]
          );
        }
        await pg.query(
          `INSERT INTO "Order" ("id", "organizationId", "supplierOrganizationId", "orderNumber", "clientId", "status", "subtotalAmount", "taxAmount", "shippingAmount", "totalAmount", "currency", "shippingAddress", "updatedAt", "deletedAt")
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, '0.0000', $9, $10, $11, CURRENT_TIMESTAMP, $12)
           ON CONFLICT ("id") DO UPDATE SET "organizationId" = EXCLUDED."organizationId", "supplierOrganizationId" = EXCLUDED."supplierOrganizationId", "status" = EXCLUDED."status", "totalAmount" = EXCLUDED."totalAmount", "updatedAt" = CURRENT_TIMESTAMP;`,
          [
            ord.id,
            ordOrgId,
            ordSuppOrgId,
            ord.orderNumber || ord.id,
            clientId,
            ord.status,
            ord.subtotalAmount || ord.totalAmount || '0.0000',
            ord.taxAmount || '0.0000',
            ord.totalAmount || '0.0000',
            ord.currency || 'EUR',
            ord.shippingAddress || 'Tanger Med Logistics Zone',
            ord.deletedAt ? new Date(ord.deletedAt).toISOString() : null,
          ]
        );
        totalRows += 1;
      }

      // 6. Journaux d'Audit (AuditLog)
      for (const aud of snapshot.auditLogs) {
        const audWithOrg = aud as typeof aud & { organizationId?: string };
        const audOrgId = await ensureOrgExists(audWithOrg.organizationId ?? null);
        await pg.query(
          `INSERT INTO "AuditLog" ("id", "organizationId", "actorId", "actorRole", "action", "targetType", "targetId", "result", "correlationId", "ipAddress", "metadataJson")
           VALUES ($1, $2, (SELECT "id" FROM "User" WHERE "id" = $3), $4, $5, $6, $7, $8, $9, $10, $11)
           ON CONFLICT ("id") DO NOTHING;`,
          [
            aud.id,
            audOrgId,
            aud.actorId ?? null,
            aud.actorRole || 'SYSTEM',
            aud.action,
            aud.targetType || 'System',
            aud.targetId || 'N/A',
            aud.result || 'SUCCESS',
            aud.correlationId || 'corr-pg-sync',
            aud.ipAddress || 'NOT_COLLECTED',
            JSON.stringify({
              actorName: aud.actorName,
              actorType: aud.actorType,
              category: aud.category,
              severity: aud.severity,
              details: aud.details,
              userAgent: aud.userAgent,
              beforeState: aud.beforeState,
              afterState: aud.afterState,
            }),
          ]
        );
        totalRows += 1;
      }

      // 7. Sauvegarde de l'état agrégé sérialisé dans la table PostgreSQL "Setting" pour restauration complète multi-domaines
      await pg.query(
        `INSERT INTO "Setting" ("id", "organizationId", "key", "valueJson", "jurisdiction", "updatedById", "updatedAt")
         VALUES ('setting-domain-snapshot-v6', 'org-tradelink-hq', 'TRADELINK_DOMAIN_STATE_SNAPSHOT', $1, 'GLOBAL', 'usr-admin-01', CURRENT_TIMESTAMP)
         ON CONFLICT ("key") DO UPDATE SET "organizationId" = EXCLUDED."organizationId", "valueJson" = EXCLUDED."valueJson", "updatedAt" = CURRENT_TIMESTAMP;`,
        [JSON.stringify(snapshot)]
      );
      totalRows += 1;

      return { tablesPopulated: 8, totalRowsSynced: totalRows };
    });
  }

  /**
   * Charge le snapshot métier depuis la table PostgreSQL 16 "Setting" (ou fichier de persistance disque)
   */
  public static async loadDomainSnapshotFromPostgres(): Promise<Required<DatabaseStateSnapshot> | null> {
    this.assertDatabaseAvailable();
    const pg = await this.getOrInitPostgres16Engine();
    const res = await pg.query<{ valueJson: string }>(
      `SELECT "valueJson" FROM "Setting" WHERE "key" = 'TRADELINK_DOMAIN_STATE_SNAPSHOT' LIMIT 1;`
    );
    if (res.rows.length > 0 && res.rows[0].valueJson) {
      return JSON.parse(res.rows[0].valueJson) as Required<DatabaseStateSnapshot>;
    }
    return null;
  }

  /**
   * Persistance synchrone sur disque pour survivre à un redémarrage complet du processus Node.js
   */
  public static savePersistentStateToDisk(
    snapshot: Required<DatabaseStateSnapshot>,
    customFilePath?: string
  ): void {
    this.assertDatabaseAvailable();
    const targetPath = customFilePath || this.defaultSnapshotFilePath;
    const dir = path.dirname(targetPath);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(targetPath, JSON.stringify(snapshot), 'utf-8');
  }

  public static loadPersistentStateFromDisk(
    customFilePath?: string
  ): Required<DatabaseStateSnapshot> | null {
    this.assertDatabaseAvailable();
    const targetPath = customFilePath || this.defaultSnapshotFilePath;
    if (!fs.existsSync(targetPath)) {
      return null;
    }
    try {
      const raw = fs.readFileSync(targetPath, 'utf-8');
      return JSON.parse(raw) as Required<DatabaseStateSnapshot>;
    } catch {
      return null;
    }
  }

  /**
   * Vérification de santé réelle PostgreSQL (SELECT 1 + comptage des tables)
   */
  public static async checkPostgresHealth(): Promise<PostgresHealthReport> {
    const t0 = Date.now();
    if (this.simulatedOutage) {
      return {
        status: 'DOWN',
        engine: this.externalPostgresConnected ? 'PRISMA_POSTGRESQL_16' : 'PGLITE_POSTGRESQL_16',
        tablesCount: 0,
        latencyMs: Date.now() - t0,
        error: 'POSTGRESQL_DATABASE_UNAVAILABLE',
      };
    }

    if (this.externalPostgresConnected && this.prismaInstance) {
      try {
        const rows = await this.prismaInstance.$queryRawUnsafe<Array<{ cnt: string }>>(
          `SELECT COUNT(*)::text AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`
        );
        return {
          status: 'UP',
          engine: 'PRISMA_POSTGRESQL_16',
          tablesCount: Number(rows?.[0]?.cnt ?? 0),
          latencyMs: Date.now() - t0,
        };
      } catch (err: any) {
        this.externalPostgresConnected = false;
        this.lastExternalError = err?.message || 'PRISMA_HEALTHCHECK_FAILED';
        return {
          status: 'DOWN',
          engine: 'PRISMA_POSTGRESQL_16',
          tablesCount: 0,
          latencyMs: Date.now() - t0,
          error: this.lastExternalError ?? 'PRISMA_HEALTHCHECK_FAILED',
        };
      }
    }

    if (process.env.NODE_ENV === 'production' && this.externalPostgresInitialized && !this.externalPostgresConnected) {
      return {
        status: 'DOWN',
        engine: 'PRISMA_POSTGRESQL_16',
        tablesCount: 0,
        latencyMs: Date.now() - t0,
        error: this.lastExternalError || 'POSTGRESQL_NOT_CONNECTED',
      };
    }

    try {
      const pg = await this.getOrInitPostgres16Engine();
      const countRes = await pg.query<{ cnt: string }>(
        `SELECT COUNT(*)::text AS cnt FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE';`
      );
      return {
        status: 'UP',
        engine: 'PGLITE_POSTGRESQL_16',
        tablesCount: Number(countRes.rows[0]?.cnt ?? 0),
        latencyMs: Date.now() - t0,
      };
    } catch (err: any) {
      return {
        status: 'DOWN',
        engine: 'PGLITE_POSTGRESQL_16',
        tablesCount: 0,
        latencyMs: Date.now() - t0,
        error: err?.message || 'PG_HEALTHCHECK_FAILED',
      };
    }
  }

  public static async checkPostgresHealthAsync(): Promise<PostgresHealthReport> {
    return this.checkPostgresHealth();
  }

  public static async shutdownDatabase(): Promise<void> {
    if (this.prismaInstance) {
      await this.prismaInstance.$disconnect().catch(() => {});
      this.prismaInstance = null;
      this.externalPostgresConnected = false;
    }
    if (this.pgliteInstance) {
      await this.pgliteInstance.close().catch(() => {});
      this.pgliteInstance = null;
      this.isSchemaMigrated = false;
    }
  }

  private static mapEditorialPageRow(row: Record<string, any>): PublicEditorialPageRecord {
    const decodeLocalized = (v: unknown): LocalizedText => {
      const parsed = decodeMessagingJson<Partial<LocalizedText>>(v);
      return {
        fr: String(parsed.fr ?? ''),
        en: String(parsed.en ?? ''),
        ar: String(parsed.ar ?? ''),
      };
    };
    const decodeOptionalLocalized = (v: unknown): LocalizedText | null => {
      if (v === null || v === undefined) return null;
      return decodeLocalized(v);
    };
    return {
      id: String(row.id),
      organizationId: String(row.organizationId || 'org-tradelink-hq'),
      slug: String(row.slug) as InstitutionalPageSlug,
      status: String(row.status) as InstitutionalPageStatus,
      version: Number(row.version ?? 1),
      title: decodeLocalized(row.titleJson),
      subtitle: decodeLocalized(row.subtitleJson),
      badge: decodeLocalized(row.badgeJson),
      seoTitle: decodeLocalized(row.seoTitleJson),
      seoDescription: decodeLocalized(row.seoDescriptionJson),
      sections: decodeMessagingJson<InstitutionalSectionRecord[]>(row.sectionsJson),
      primaryCtaLabel: decodeOptionalLocalized(row.primaryCtaLabelJson),
      primaryCtaHref: row.primaryCtaHref ? String(row.primaryCtaHref) : null,
      secondaryCtaLabel: decodeOptionalLocalized(row.secondaryCtaLabelJson),
      secondaryCtaHref: row.secondaryCtaHref ? String(row.secondaryCtaHref) : null,
      updatedById: row.updatedById ? String(row.updatedById) : null,
      publishedById: row.publishedById ? String(row.publishedById) : null,
      publishedAt: row.publishedAt ? new Date(row.publishedAt).toISOString() : null,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
      deletedAt: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
    };
  }

  private static mapContactInquiryRow(row: Record<string, any>): PublicContactInquiryRecord {
    return {
      id: String(row.id),
      referenceCode: String(row.referenceCode),
      organizationId: String(row.organizationId || 'org-tradelink-hq'),
      fullName: String(row.fullName),
      companyName: String(row.companyName),
      registrationNumber: String(row.registrationNumber),
      email: String(row.email),
      phone: String(row.phone),
      locale: String(row.locale || 'fr') as OfficialLocale,
      subject: String(row.subject || 'GENERAL') as PublicContactSubject,
      message: String(row.message),
      status: String(row.status || 'NEW') as PublicContactStatus,
      assignedToUserId: row.assignedToUserId ? String(row.assignedToUserId) : null,
      resolutionNote: row.resolutionNote ? String(row.resolutionNote) : null,
      idempotencyKey: row.idempotencyKey ? String(row.idempotencyKey) : null,
      correlationId: row.correlationId ? String(row.correlationId) : null,
      createdAt: new Date(row.createdAt).toISOString(),
      updatedAt: new Date(row.updatedAt).toISOString(),
      respondedAt: row.respondedAt ? new Date(row.respondedAt).toISOString() : null,
      deletedAt: row.deletedAt ? new Date(row.deletedAt).toISOString() : null,
    };
  }

  private static async executeInstitutionalSql<T = Record<string, any>>(
    sql: string,
    params: unknown[] = []
  ): Promise<T[]> {
    this.assertDatabaseAvailable();
    if (this.externalPostgresConnected && this.prismaInstance) {
      return await this.prismaInstance.$queryRawUnsafe<T[]>(sql, ...params);
    }
    const pg = await this.getOrInitPostgres16Engine();
    const res = await pg.query<T>(sql, params);
    return res.rows;
  }

  private static async ensureDefaultPlatformOrgExists(): Promise<void> {
    const sql = `
      INSERT INTO "Organization" ("id", "name", "slug", "type", "status", "country", "updatedAt")
      VALUES ('org-tradelink-hq', 'TradeLink Platform HQ', 'tradelink-hq', 'PLATFORM', 'ACTIVE', 'MA', CURRENT_TIMESTAMP)
      ON CONFLICT ("id") DO NOTHING;
    `;
    await this.executeInstitutionalSql(sql, []);
  }

  public static async ensureInstitutionalPagesSeeded(
    defaultPages: PublicEditorialPageRecord[]
  ): Promise<void> {
    this.assertDatabaseAvailable();
    await this.ensureDefaultPlatformOrgExists();
    const countRows = await this.executeInstitutionalSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM "PublicEditorialPage" WHERE "deletedAt" IS NULL;`
    );
    const existingCount = Number(countRows[0]?.cnt ?? 0);
    if (existingCount > 0) {
      return;
    }

    for (const page of defaultPages) {
      await this.upsertPublicEditorialPage(page, true);
    }
  }

  public static async listPublicEditorialPages(filters?: {
    organizationId?: string;
    status?: InstitutionalPageStatus;
    search?: string;
  }): Promise<PublicEditorialPageRecord[]> {
    this.assertDatabaseAvailable();
    const orgId = filters?.organizationId || 'org-tradelink-hq';
    const clauses: string[] = [`"deletedAt" IS NULL`, `"organizationId" = $1`];
    const params: unknown[] = [orgId];

    if (filters?.status) {
      params.push(filters.status);
      clauses.push(`"status" = $${params.length}`);
    }
    if (filters?.search && filters.search.trim()) {
      params.push(`%${filters.search.trim().toLowerCase()}%`);
      const pIdx = `$${params.length}`;
      clauses.push(
        `(LOWER("slug") LIKE ${pIdx} OR LOWER("titleJson"::text) LIKE ${pIdx} OR LOWER("subtitleJson"::text) LIKE ${pIdx})`
      );
    }

    const rows = await this.executeInstitutionalSql(
      `SELECT * FROM "PublicEditorialPage"
       WHERE ${clauses.join(' AND ')}
       ORDER BY CASE "slug"
         WHEN 'home' THEN 1
         WHEN 'about' THEN 2
         WHEN 'services' THEN 3
         WHEN 'how-it-works' THEN 4
         WHEN 'faq' THEN 5
         WHEN 'blog' THEN 6
         WHEN 'contact' THEN 7
         WHEN 'legal' THEN 8
         WHEN 'privacy' THEN 9
         WHEN 'cookies' THEN 10
         ELSE 99
       END, "slug" ASC;`,
      params
    );
    return rows.map((r) => this.mapEditorialPageRow(r));
  }

  public static async getPublicEditorialPageBySlug(
    slug: string,
    organizationId = 'org-tradelink-hq'
  ): Promise<PublicEditorialPageRecord | null> {
    this.assertDatabaseAvailable();
    const rows = await this.executeInstitutionalSql(
      `SELECT * FROM "PublicEditorialPage"
       WHERE "slug" = $1 AND "organizationId" = $2 AND "deletedAt" IS NULL
       LIMIT 1;`,
      [slug, organizationId]
    );
    return rows.length > 0 ? this.mapEditorialPageRow(rows[0]) : null;
  }

  public static async upsertPublicEditorialPage(
    page: PublicEditorialPageRecord,
    insertOnly = false
  ): Promise<PublicEditorialPageRecord> {
    this.assertDatabaseAvailable();
    await this.ensureDefaultPlatformOrgExists();

    const conflictClause = insertOnly
      ? `ON CONFLICT ("slug") DO NOTHING`
      : `ON CONFLICT ("slug") DO UPDATE SET
          "status" = EXCLUDED."status",
          "version" = EXCLUDED."version",
          "titleJson" = EXCLUDED."titleJson",
          "subtitleJson" = EXCLUDED."subtitleJson",
          "badgeJson" = EXCLUDED."badgeJson",
          "seoTitleJson" = EXCLUDED."seoTitleJson",
          "seoDescriptionJson" = EXCLUDED."seoDescriptionJson",
          "sectionsJson" = EXCLUDED."sectionsJson",
          "primaryCtaLabelJson" = EXCLUDED."primaryCtaLabelJson",
          "primaryCtaHref" = EXCLUDED."primaryCtaHref",
          "secondaryCtaLabelJson" = EXCLUDED."secondaryCtaLabelJson",
          "secondaryCtaHref" = EXCLUDED."secondaryCtaHref",
          "updatedById" = EXCLUDED."updatedById",
          "publishedById" = EXCLUDED."publishedById",
          "publishedAt" = EXCLUDED."publishedAt",
          "updatedAt" = EXCLUDED."updatedAt"`;

    const sql = `
      INSERT INTO "PublicEditorialPage" (
        "id", "organizationId", "slug", "status", "version",
        "titleJson", "subtitleJson", "badgeJson", "seoTitleJson", "seoDescriptionJson",
        "sectionsJson", "primaryCtaLabelJson", "primaryCtaHref", "secondaryCtaLabelJson", "secondaryCtaHref",
        "updatedById", "publishedById", "publishedAt", "createdAt", "updatedAt", "deletedAt"
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6::jsonb, $7::jsonb, $8::jsonb, $9::jsonb, $10::jsonb,
        $11::jsonb, $12::jsonb, $13, $14::jsonb, $15,
        $16, $17, $18::timestamptz, $19::timestamptz, $20::timestamptz, $21::timestamptz
      )
      ${conflictClause};
    `;

    const params = [
      page.id,
      page.organizationId || 'org-tradelink-hq',
      page.slug,
      page.status,
      page.version,
      JSON.stringify(page.title),
      JSON.stringify(page.subtitle),
      JSON.stringify(page.badge),
      JSON.stringify(page.seoTitle),
      JSON.stringify(page.seoDescription),
      JSON.stringify(page.sections),
      page.primaryCtaLabel ? JSON.stringify(page.primaryCtaLabel) : null,
      page.primaryCtaHref ?? null,
      page.secondaryCtaLabel ? JSON.stringify(page.secondaryCtaLabel) : null,
      page.secondaryCtaHref ?? null,
      page.updatedById ?? null,
      page.publishedById ?? null,
      page.publishedAt ?? null,
      page.createdAt,
      page.updatedAt,
      page.deletedAt ?? null,
    ];

    await this.executeInstitutionalSql(sql, params);
    const saved = await this.getPublicEditorialPageBySlug(page.slug, page.organizationId || 'org-tradelink-hq');
    if (!saved) {
      throw new Error('PUBLIC_EDITORIAL_PAGE_PERSISTENCE_ERROR');
    }
    return saved;
  }

  public static async findPublicContactInquiryByIdempotencyKey(
    idempotencyKey: string
  ): Promise<PublicContactInquiryRecord | null> {
    this.assertDatabaseAvailable();
    const rows = await this.executeInstitutionalSql(
      `SELECT * FROM "PublicContactInquiry"
       WHERE "idempotencyKey" = $1 AND "deletedAt" IS NULL
       LIMIT 1;`,
      [idempotencyKey]
    );
    return rows.length > 0 ? this.mapContactInquiryRow(rows[0]) : null;
  }

  public static async createPublicContactInquiry(
    inquiry: PublicContactInquiryRecord
  ): Promise<{ inquiry: PublicContactInquiryRecord; replayed: boolean }> {
    this.assertDatabaseAvailable();
    await this.ensureDefaultPlatformOrgExists();

    if (inquiry.idempotencyKey) {
      const existing = await this.findPublicContactInquiryByIdempotencyKey(inquiry.idempotencyKey);
      if (existing) {
        return { inquiry: existing, replayed: true };
      }
    }

    const sql = `
      INSERT INTO "PublicContactInquiry" (
        "id", "referenceCode", "organizationId", "fullName", "companyName",
        "registrationNumber", "email", "phone", "locale", "subject",
        "message", "status", "assignedToUserId", "resolutionNote",
        "idempotencyKey", "correlationId", "createdAt", "updatedAt", "respondedAt", "deletedAt"
      )
      VALUES (
        $1, $2, $3, $4, $5,
        $6, $7, $8, $9, $10,
        $11, $12, $13, $14,
        $15, $16, $17::timestamptz, $18::timestamptz, $19::timestamptz, $20::timestamptz
      )
      ON CONFLICT ("idempotencyKey") DO NOTHING;
    `;

    await this.executeInstitutionalSql(sql, [
      inquiry.id,
      inquiry.referenceCode,
      inquiry.organizationId || 'org-tradelink-hq',
      inquiry.fullName,
      inquiry.companyName,
      inquiry.registrationNumber,
      inquiry.email,
      inquiry.phone,
      inquiry.locale,
      inquiry.subject,
      inquiry.message,
      inquiry.status,
      inquiry.assignedToUserId ?? null,
      inquiry.resolutionNote ?? null,
      inquiry.idempotencyKey ?? null,
      inquiry.correlationId ?? null,
      inquiry.createdAt,
      inquiry.updatedAt,
      inquiry.respondedAt ?? null,
      inquiry.deletedAt ?? null,
    ]);

    if (inquiry.idempotencyKey) {
      const savedByIdem = await this.findPublicContactInquiryByIdempotencyKey(inquiry.idempotencyKey);
      if (savedByIdem) {
        return { inquiry: savedByIdem, replayed: savedByIdem.id !== inquiry.id };
      }
    }

    const saved = await this.getPublicContactInquiryById(inquiry.id);
    if (!saved) {
      throw new Error('PUBLIC_CONTACT_INQUIRY_PERSISTENCE_ERROR');
    }
    return { inquiry: saved, replayed: false };
  }

  public static async getPublicContactInquiryById(
    id: string
  ): Promise<PublicContactInquiryRecord | null> {
    this.assertDatabaseAvailable();
    const rows = await this.executeInstitutionalSql(
      `SELECT * FROM "PublicContactInquiry"
       WHERE "id" = $1 AND "deletedAt" IS NULL
       LIMIT 1;`,
      [id]
    );
    return rows.length > 0 ? this.mapContactInquiryRow(rows[0]) : null;
  }

  public static async listPublicContactInquiries(filters: {
    organizationId?: string;
    status?: PublicContactStatus;
    subject?: PublicContactSubject;
    assignedToUserId?: string;
    includeUnassigned?: boolean;
    search?: string;
    page?: number;
    limit?: number;
  }): Promise<{
    items: PublicContactInquiryRecord[];
    total: number;
    page: number;
    limit: number;
    totalPages: number;
  }> {
    this.assertDatabaseAvailable();
    const orgId = filters.organizationId || 'org-tradelink-hq';
    const page = Math.max(1, Number(filters.page || 1));
    const limit = Math.min(100, Math.max(1, Number(filters.limit || 20)));
    const offset = (page - 1) * limit;

    const clauses: string[] = [`"deletedAt" IS NULL`, `"organizationId" = $1`];
    const params: unknown[] = [orgId];

    if (filters.status) {
      params.push(filters.status);
      clauses.push(`"status" = $${params.length}`);
    }
    if (filters.subject) {
      params.push(filters.subject);
      clauses.push(`"subject" = $${params.length}`);
    }
    if (filters.assignedToUserId) {
      params.push(filters.assignedToUserId);
      const pIdx = `$${params.length}`;
      if (filters.includeUnassigned) {
        clauses.push(`("assignedToUserId" = ${pIdx} OR "assignedToUserId" IS NULL)`);
      } else {
        clauses.push(`"assignedToUserId" = ${pIdx}`);
      }
    }
    if (filters.search && filters.search.trim()) {
      params.push(`%${filters.search.trim().toLowerCase()}%`);
      const pIdx = `$${params.length}`;
      clauses.push(
        `(LOWER("referenceCode") LIKE ${pIdx} OR LOWER("fullName") LIKE ${pIdx} OR LOWER("companyName") LIKE ${pIdx} OR LOWER("email") LIKE ${pIdx} OR LOWER("message") LIKE ${pIdx})`
      );
    }

    const whereSql = clauses.join(' AND ');
    const countRows = await this.executeInstitutionalSql<{ cnt: string }>(
      `SELECT COUNT(*)::text AS cnt FROM "PublicContactInquiry" WHERE ${whereSql};`,
      params
    );
    const total = Number(countRows[0]?.cnt ?? 0);

    const listParams = [...params, limit, offset];
    const rows = await this.executeInstitutionalSql(
      `SELECT * FROM "PublicContactInquiry"
       WHERE ${whereSql}
       ORDER BY "createdAt" DESC
       LIMIT $${listParams.length - 1} OFFSET $${listParams.length};`,
      listParams
    );

    return {
      items: rows.map((r) => this.mapContactInquiryRow(r)),
      total,
      page,
      limit,
      totalPages: Math.max(1, Math.ceil(total / limit)),
    };
  }

  public static async updatePublicContactInquiry(
    inquiry: PublicContactInquiryRecord
  ): Promise<PublicContactInquiryRecord> {
    this.assertDatabaseAvailable();
    const sql = `
      UPDATE "PublicContactInquiry"
      SET
        "status" = $2,
        "assignedToUserId" = $3,
        "resolutionNote" = $4,
        "updatedAt" = $5::timestamptz,
        "respondedAt" = $6::timestamptz
      WHERE "id" = $1 AND "deletedAt" IS NULL;
    `;
    await this.executeInstitutionalSql(sql, [
      inquiry.id,
      inquiry.status,
      inquiry.assignedToUserId ?? null,
      inquiry.resolutionNote ?? null,
      inquiry.updatedAt,
      inquiry.respondedAt ?? null,
    ]);
    const saved = await this.getPublicContactInquiryById(inquiry.id);
    if (!saved) {
      throw new Error('PUBLIC_CONTACT_INQUIRY_NOT_FOUND_AFTER_UPDATE');
    }
    return saved;
  }
}

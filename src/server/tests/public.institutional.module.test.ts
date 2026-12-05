// ============================================================================
// TRADELINK V6.2 — SUITE DE TESTS MODULE 001 : SITE PUBLIC, CMS & CONTACT
// Vérifie de bout en bout (PostgreSQL PGlite + Services + Contrôleurs) :
// 1. Catalogue des pages institutionnelles publiées (FR / EN / AR) et masquage DRAFT/ARCHIVED
// 2. Formulaire /contact : validation Zod, persistance PostgreSQL, Idempotency-Key, audit & notifications
// 3. RBAC + MFA + isolation organisationnelle HQ sur la gestion éditoriale
// 4. Protection de la page d'accueil ('home') contre l'archivage + cycle de vie DRAFT/PUBLISHED/ARCHIVED
// 5. ABAC & contrôle d'affectation sur la file /api/v1/admin/institutional/inquiries
// ============================================================================

import assert from 'node:assert/strict';
import { TradeLinkPostgresManager } from '../database/prisma.client';
import { TradeLinkRepositoryStore } from '../repositories/domain.repositories';
import { TradeLinkApiApplication } from '../controllers/domain.controllers';
import {
  registerSingleActiveSession,
  ServerRequestContext,
} from '../middlewares/errorAndSecurity.middleware';
import { loginWithMfa } from './helpers/authTestHelper';

async function runPublicInstitutionalTests() {
  console.log('\n====================================================================');
  console.log('TRADELINK V6.2 — TESTS MODULE 001 : SITE PUBLIC & CMS INSTITUTIONNEL');
  console.log('====================================================================\n');

  // Démarrage PostgreSQL 16 (PGlite en mémoire pour exécution isolée et déterministe)
  await TradeLinkPostgresManager.initDatabaseConnection();

  const repo = new TradeLinkRepositoryStore(
    {
      products: [],
      orders: [],
      kycDossiers: [],
      backups: [],
      rooms: [],
      calcHistory: [],
      auditLogs: [],
    },
    true
  );
  const app = new TradeLinkApiApplication(repo);

  const adminMfa = loginWithMfa(app, {
    email: 'k.benali@tradelink-global.com',
    password: 'AdminTradeLink!2026',
    correlationId: 'mod001-admin-login',
  });

  const unMfaAdmin: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-admin-01',
    email: 'k.benali@tradelink-global.com',
    role: 'ADMIN',
    companyName: 'TradeLink Global HQ',
    organizationId: 'org-tradelink-hq',
    companyId: 'org-tradelink-hq',
    sessionId: 'sess-mod001-admin-unmfa',
    mfaVerified: false,
  };

  const foreignOrgAdmin: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-admin-foreign',
    email: 'foreign.admin@other-org.com',
    role: 'ADMIN',
    companyName: 'Other Tenant Org',
    organizationId: 'comp-atlas-01',
    companyId: 'comp-atlas-01',
    sessionId: 'sess-mod001-admin-foreign',
    mfaVerified: true,
  };
  registerSingleActiveSession(foreignOrgAdmin.id, foreignOrgAdmin.sessionId);

  const supportUser: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-supp-rep-01',
    email: 's.lefevre@tradelink-support.com',
    role: 'SUPPORT',
    companyName: 'TradeLink Global Support',
    organizationId: 'org-tradelink-hq',
    companyId: 'org-tradelink-hq',
    sessionId: 'sess-mod001-support',
    mfaVerified: true,
  };
  registerSingleActiveSession(supportUser.id, supportUser.sessionId);

  const clientUser: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-client-01',
    email: 's.mansouri@atlas-import.ma',
    role: 'CLIENT',
    companyName: 'Atlas Import & Distribution SARL',
    organizationId: 'comp-atlas-01',
    companyId: 'comp-atlas-01',
    sessionId: 'sess-mod001-client',
    mfaVerified: true,
  };
  registerSingleActiveSession(clientUser.id, clientUser.sessionId);

  const accountantUser: NonNullable<ServerRequestContext['user']> = {
    id: 'usr-compt-01',
    email: 'c.dupont@tradelink-audit.fr',
    role: 'COMPTABLE',
    companyName: 'TradeLink Finance & Audit',
    organizationId: 'org-tradelink-hq',
    companyId: 'org-tradelink-hq',
    sessionId: 'sess-mod001-comptable',
    mfaVerified: true,
  };
  registerSingleActiveSession(accountantUser.id, accountantUser.sessionId);

  // --------------------------------------------------------------------------
  // 1. Lecture publique des pages publiées FR / EN / AR
  // --------------------------------------------------------------------------
  console.log('🔹 [MOD001-01] Pages institutionnelles publiques FR/EN/AR...');
  {
    const listRes = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/public/institutional/pages',
      headers: {},
      query: {},
      params: {},
      correlationId: 'mod001-pub-list',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(listRes.statusCode, 200);
    const data = listRes.body.data as { pages: any[]; total: number };
    assert.strictEqual(data.total, 10, 'Les 10 pages institutionnelles publiées doivent être retournées');

    const homeRes = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/public/institutional/pages/home',
      headers: {},
      query: {},
      params: {},
      correlationId: 'mod001-pub-home',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(homeRes.statusCode, 200);
    const homePage = (homeRes.body.data as any).page;
    assert.ok(homePage.title.fr && homePage.title.en && homePage.title.ar, 'Titres FR/EN/AR requis');
    assert.ok(homePage.seoTitle.ar && homePage.seoDescription.ar, 'SEO AR requis');

    const unknownRes = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/public/institutional/pages/nonexistent-slug',
      headers: {},
      query: {},
      params: {},
      correlationId: 'mod001-pub-404',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(unknownRes.statusCode, 404);
  }
  console.log('  ✅ [MOD001-01] Validé.');

  // --------------------------------------------------------------------------
  // 2. Formulaire /contact : Validation, Persistance, Idempotency-Key & Notifications
  // --------------------------------------------------------------------------
  console.log('🔹 [MOD001-02] Contact /api/v1/public/contact : validation, persistance, idempotence...');
  let createdInquiryId = '';
  let createdReferenceCode = '';
  {
    const invalidRes = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/public/contact',
      headers: {},
      query: {},
      params: {},
      body: {
        fullName: 'A',
        companyName: 'X',
        registrationNumber: '1',
        email: 'not-an-email',
        phone: '12',
        locale: 'es', // Langue non officielle interdite
        subject: 'COMMERCIAL',
        message: 'trop court',
      },
      correlationId: 'mod001-contact-invalid',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(invalidRes.statusCode, 400);

    const idemKey = 'idem-contact-mod001-001';
    const validPayload = {
      fullName: 'Nadia El Fassi',
      companyName: 'Maghreb Cold Logistics SARL',
      registrationNumber: 'RC-445566',
      email: 'n.elfassi@maghreb-cold.ma',
      phone: '+212 6 61 12 34 56',
      locale: 'ar',
      subject: 'LOGISTICS',
      message: 'Nous souhaitons connecter notre flotte frigorifique internationale avec TradeLink.',
    };

    const submit1 = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/public/contact',
      headers: { 'idempotency-key': idemKey },
      query: {},
      params: {},
      body: validPayload,
      correlationId: 'mod001-contact-1',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(submit1.statusCode, 201);
    const data1 = submit1.body.data as any;
    assert.strictEqual(data1.replayed, false);
    assert.ok(data1.referenceCode.startsWith('INQ-'));
    createdInquiryId = data1.inquiry.id;
    createdReferenceCode = data1.referenceCode;

    // Rejeu idempotent : même ID, HTTP 200, replayed=true, aucune nouvelle notification
    const notifCountBefore = repo.listNotifications().length;
    const auditCountBefore = repo.listAuditLogs().length;

    const submit2 = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/public/contact',
      headers: { 'Idempotency-Key': idemKey },
      query: {},
      params: {},
      body: validPayload,
      correlationId: 'mod001-contact-2',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(submit2.statusCode, 200);
    const data2 = submit2.body.data as any;
    assert.strictEqual(data2.replayed, true);
    assert.strictEqual(data2.inquiry.id, createdInquiryId);
    assert.strictEqual(repo.listNotifications().length, notifCountBefore);
    assert.strictEqual(repo.listAuditLogs().length, auditCountBefore);

    // Deuxième demande distincte pour tests de pagination & affectation
    const submitSecond = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/public/contact',
      headers: { 'idempotency-key': 'idem-contact-mod001-002' },
      query: {},
      params: {},
      body: {
        ...validPayload,
        fullName: 'Jean-Luc Moreau',
        companyName: 'EuroFret SAS',
        email: 'jl.moreau@eurofret.fr',
        locale: 'fr',
        subject: 'COMPLIANCE',
        message: 'Demande de vérification conformité KYC et facturation européenne pour 2026.',
      },
      correlationId: 'mod001-contact-3',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(submitSecond.statusCode, 201);
  }
  console.log('  ✅ [MOD001-02] Validé.');

  // --------------------------------------------------------------------------
  // 3. RBAC + MFA + Isolation HQ sur le CMS
  // --------------------------------------------------------------------------
  console.log('🔹 [MOD001-03] RBAC, MFA et isolation organisationnelle CMS...');
  {
    for (const deniedUser of [undefined, clientUser, accountantUser, supportUser, unMfaAdmin, foreignOrgAdmin]) {
      const res = await app.handleAsyncRequest({
        method: 'GET',
        path: '/api/v1/admin/institutional/pages',
        headers: {},
        query: {},
        params: {},
        user: deniedUser,
        correlationId: 'mod001-rbac-cms-deny',
        ipAddress: '127.0.0.1',
      });
      assert.ok(
        res.statusCode === 401 || res.statusCode === 403,
        `Accès CMS doit être refusé pour ${deniedUser?.role ?? 'ANONYMOUS'} (mfa=${deniedUser?.mfaVerified}, org=${deniedUser?.organizationId}) — reçu ${res.statusCode}`
      );
    }

    const adminPagesRes = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/admin/institutional/pages',
      headers: {},
      query: {},
      params: {},
      user: adminMfa.user,
      correlationId: 'mod001-rbac-cms-ok',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(adminPagesRes.statusCode, 200);
  }
  console.log('  ✅ [MOD001-03] Validé.');

  // --------------------------------------------------------------------------
  // 4. Édition CMS, cycle de vie DRAFT/PUBLISHED/ARCHIVED & protection 'home'
  // --------------------------------------------------------------------------
  console.log('🔹 [MOD001-04] Édition CMS, masquage DRAFT, et protection de "home"...');
  {
    const homeArchiveRes = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/admin/institutional/pages/home/archive',
      headers: {},
      query: {},
      params: {},
      body: {},
      user: adminMfa.user,
      correlationId: 'mod001-home-archive',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(homeArchiveRes.statusCode, 409);
    assert.strictEqual((homeArchiveRes.body.error as any).code, 'INSTITUTIONAL_HOME_PROTECTED');

    // Passage en DRAFT de 'blog' -> invisible publiquement (404), visible en admin
    const draftBlogRes = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/admin/institutional/pages/blog/draft',
      headers: {},
      query: {},
      params: {},
      body: {},
      user: adminMfa.user,
      correlationId: 'mod001-blog-draft',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(draftBlogRes.statusCode, 200);

    const pubBlogHidden = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/public/institutional/pages/blog',
      headers: {},
      query: {},
      params: {},
      correlationId: 'mod001-blog-hidden',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(pubBlogHidden.statusCode, 404);

    // Re-publication de 'blog'
    const pubBlogAgain = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/admin/institutional/pages/blog/publish',
      headers: {},
      query: {},
      params: {},
      body: {},
      user: adminMfa.user,
      correlationId: 'mod001-blog-publish',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(pubBlogAgain.statusCode, 200);

    // Mise à jour du contenu multilingue de 'about'
    const aboutGet = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/admin/institutional/pages/about',
      headers: {},
      query: {},
      params: {},
      user: adminMfa.user,
      correlationId: 'mod001-about-get',
      ipAddress: '127.0.0.1',
    });
    const aboutPage = (aboutGet.body.data as any).page;
    const nextTitleFr = `${aboutPage.title.fr} — Édition Certifiée`;

    const aboutUpdate = await app.handleAsyncRequest({
      method: 'PUT',
      path: '/api/v1/admin/institutional/pages/about',
      headers: {},
      query: {},
      params: {},
      body: {
        title: { ...aboutPage.title, fr: nextTitleFr },
        subtitle: aboutPage.subtitle,
        badge: aboutPage.badge,
        seoTitle: aboutPage.seoTitle,
        seoDescription: aboutPage.seoDescription,
        sections: aboutPage.sections,
        primaryCtaLabel: aboutPage.primaryCtaLabel,
        primaryCtaHref: aboutPage.primaryCtaHref,
        secondaryCtaLabel: aboutPage.secondaryCtaLabel,
        secondaryCtaHref: aboutPage.secondaryCtaHref,
      },
      user: adminMfa.user,
      correlationId: 'mod001-about-put',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(aboutUpdate.statusCode, 200);
    assert.strictEqual((aboutUpdate.body.data as any).page.version, aboutPage.version + 1);

    const aboutPub = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/public/institutional/pages/about',
      headers: {},
      query: {},
      params: {},
      correlationId: 'mod001-about-pub',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual((aboutPub.body.data as any).page.title.fr, nextTitleFr);
  }
  console.log('  ✅ [MOD001-04] Validé.');

  // --------------------------------------------------------------------------
  // 5. File /inquiries : ABAC, affectation, transitions & pagination
  // --------------------------------------------------------------------------
  console.log('🔹 [MOD001-05] Demandes /contact : ABAC SUPPORT/ADMIN, affectation & transitions...');
  {
    const clientDenied = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/admin/institutional/inquiries',
      headers: {},
      query: {},
      params: {},
      user: clientUser,
      correlationId: 'mod001-inq-client-deny',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(clientDenied.statusCode, 403);

    // Pagination ADMIN (limit=1)
    const adminPaged = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/admin/institutional/inquiries',
      headers: {},
      query: { page: '1', limit: '1' },
      params: {},
      user: adminMfa.user,
      correlationId: 'mod001-inq-paged',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(adminPaged.statusCode, 200);
    const pagedData = adminPaged.body.data as any;
    assert.strictEqual(pagedData.items.length, 1);
    assert.ok(pagedData.total >= 2);
    assert.ok(pagedData.totalPages >= 2);

    // SUPPORT prend en charge la première demande
    const claimRes = await app.handleAsyncRequest({
      method: 'PATCH',
      path: `/api/v1/admin/institutional/inquiries/${createdInquiryId}`,
      headers: {},
      query: {},
      params: {},
      body: { claimSelf: true, status: 'IN_REVIEW' },
      user: supportUser,
      correlationId: 'mod001-inq-claim',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(claimRes.statusCode, 200);
    assert.strictEqual((claimRes.body.data as any).inquiry.assignedToUserId, supportUser.id);

    // SUPPORT ne peut pas passer à RESPONDED sans note >= 5 caractères
    const noNoteRes = await app.handleAsyncRequest({
      method: 'PATCH',
      path: `/api/v1/admin/institutional/inquiries/${createdInquiryId}`,
      headers: {},
      query: {},
      params: {},
      body: { status: 'RESPONDED', resolutionNote: 'ok' },
      user: supportUser,
      correlationId: 'mod001-inq-nonote',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(noNoteRes.statusCode, 400);
    assert.strictEqual((noNoteRes.body.error as any).code, 'RESOLUTION_NOTE_REQUIRED');

    // SUPPORT ne peut pas réaffecter à quelqu'un d'autre
    const reassignDeny = await app.handleAsyncRequest({
      method: 'PATCH',
      path: `/api/v1/admin/institutional/inquiries/${createdInquiryId}`,
      headers: {},
      query: {},
      params: {},
      body: { assignedToUserId: adminMfa.user.id },
      user: supportUser,
      correlationId: 'mod001-inq-reassign-deny',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(reassignDeny.statusCode, 403);
    assert.strictEqual((reassignDeny.body.error as any).code, 'SUPPORT_CANNOT_REASSIGN_TO_OTHERS');

    // SUPPORT répond avec note valide
    const respondedRes = await app.handleAsyncRequest({
      method: 'PATCH',
      path: `/api/v1/admin/institutional/inquiries/${createdInquiryId}`,
      headers: {},
      query: {},
      params: {},
      body: {
        status: 'RESPONDED',
        resolutionNote: 'Réponse transmise au client avec dossier logistique complet.',
      },
      user: supportUser,
      correlationId: 'mod001-inq-respond',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(respondedRes.statusCode, 200);
    assert.ok((respondedRes.body.data as any).inquiry.respondedAt);

    // ADMIN réassigne à lui-même -> SUPPORT bloqué en lecture/écriture sur cet élément
    const adminAssignRes = await app.handleAsyncRequest({
      method: 'PATCH',
      path: `/api/v1/admin/institutional/inquiries/${createdInquiryId}`,
      headers: {},
      query: {},
      params: {},
      body: { assignedToUserId: adminMfa.user.id },
      user: adminMfa.user,
      correlationId: 'mod001-inq-admin-assign',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(adminAssignRes.statusCode, 200);

    const supportBlocked = await app.handleAsyncRequest({
      method: 'PATCH',
      path: `/api/v1/admin/institutional/inquiries/${createdInquiryId}`,
      headers: {},
      query: {},
      params: {},
      body: { status: 'ARCHIVED' },
      user: supportUser,
      correlationId: 'mod001-inq-supp-blocked',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(supportBlocked.statusCode, 403);
    assert.strictEqual((supportBlocked.body.error as any).code, 'CONTACT_INQUIRY_ASSIGNED_TO_OTHER');

    const supportFiltered = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/admin/institutional/inquiries',
      headers: {},
      query: { search: createdReferenceCode },
      params: {},
      user: supportUser,
      correlationId: 'mod001-inq-supp-hidden',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(supportFiltered.statusCode, 200);
    assert.strictEqual((supportFiltered.body.data as any).items.length, 0);

    // Archivage puis blocage retour vers NEW
    const archiveRes = await app.handleAsyncRequest({
      method: 'PATCH',
      path: `/api/v1/admin/institutional/inquiries/${createdInquiryId}`,
      headers: {},
      query: {},
      params: {},
      body: { status: 'ARCHIVED' },
      user: adminMfa.user,
      correlationId: 'mod001-inq-archive',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(archiveRes.statusCode, 200);

    const reopenRes = await app.handleAsyncRequest({
      method: 'PATCH',
      path: `/api/v1/admin/institutional/inquiries/${createdInquiryId}`,
      headers: {},
      query: {},
      params: {},
      body: { status: 'NEW' },
      user: adminMfa.user,
      correlationId: 'mod001-inq-reopen-deny',
      ipAddress: '127.0.0.1',
    });
    assert.strictEqual(reopenRes.statusCode, 409);
    assert.strictEqual((reopenRes.body.error as any).code, 'INVALID_INQUIRY_STATUS_TRANSITION');
  }
  console.log('  ✅ [MOD001-05] Validé.');
  console.log('\n🎉 TOUS LES TESTS MODULE 001 ONT RÉUSSI.');
}

runPublicInstitutionalTests().catch((err) => {
  console.error('❌ Échec tests Module 001 :', err);
  process.exit(1);
});

// ============================================================================
// TRADELINK V6.0 — SUITE DE TESTS DU MODULE KYC COMPLET (PROMPT 6)
// Vérifie de bout en bout :
// 1. Liste des documents requis selon le profil (CLIENT, FOURNISSEUR, TRANSPORTEUR)
// 2. Upload sécurisé, rejet antivirus (.exe) & taille > 10 Mo, chiffrement AES-256-GCM (KMS) & SHA-256
// 3. Soumission explicite après dépôt complet, verrouillage et protection J+7
// 4. Prévisualisation KMS journalisée & Protection Anti-IDOR inter-entreprises
// 5. Tâche programmée KYCCronService : Relances J+1, J+3, J+5, J+6
// 6. Règle J+7 : Suspension UNIQUEMENT si non soumis ; Protection totale si soumis à temps en attente Admin
// 7. Exclusivité Admin (403 pour non-Admin) sur Validation, Rejet motivé, Demande de complément & Réactivation
// ============================================================================

import { createHash } from 'node:crypto';
import {
  DatabaseStateSnapshot,
  TradeLinkRepositoryStore,
} from '../repositories/domain.repositories';
import { TradeLinkApiApplication } from '../controllers/domain.controllers';
import { registerSingleActiveSession } from '../middlewares/errorAndSecurity.middleware';
import { computeCurrentTotpCode } from '../../services/securityCrypto';
import { loginWithMfa } from './helpers/authTestHelper';
import { translateStatus } from '../../i18n/translations';
import {
  KYC_CANONICAL_STATUSES,
  KYC_JURISDICTION_REGISTRY,
  KYC_REQUIRED_DOCUMENTS_BY_PROFILE,
  executeKycCronBatch,
} from '../../services/kycEngine';
import {
  KycDocumentStorageError,
  KycDocumentStorageService,
  KycObjectStore,
} from '../../services/integrations/kycDocumentStorage.service';

export interface KycTestAssertionResult {
  testId: string;
  title: string;
  passed: boolean;
  assertionSummary: string;
}

function createInitialKycTestSnapshot(): DatabaseStateSnapshot {
  return {
    products: [],
    orders: [],
    kycDossiers: [
      {
        id: 'kyc-client-ontime',
        userId: 'usr-client-01',
        organizationId: 'comp-atlas-01',
        userName: 'Youssef Berrada',
        companyName: 'Atlas Import & Distribution S.A.',
        actorType: 'CLIENT',
        jurisdiction: 'MA',
        status: 'PENDING_SUBMISSION',
        startedAt: '2026-11-15',
        deadlineAt: '2026-11-22',
        daysElapsed: 2,
        daysRemaining: 5,
        remindersSent: ['J+1'],
        documents: [],
        adminComments: [],
        history: [],
      },
      {
        id: 'kyc-carrier-incomplete',
        userId: 'usr-trans-01',
        userName: 'Nadia El Amrani',
        companyName: 'MedFreight Multimodal Carriers',
        actorType: 'TRANSPORTEUR',
        jurisdiction: 'INTL',
        status: 'PENDING_SUBMISSION',
        startedAt: '2026-11-12',
        deadlineAt: '2026-11-19',
        daysElapsed: 0,
        daysRemaining: 7,
        remindersSent: [],
        documents: [
          {
            id: 'doc-car-1',
            docType: 'PERMIS_CE_CARTE_GRISE',
            label: 'Permis Poids Lourd (C+E)',
            fileName: 'Permis_CE_MedFreight.pdf',
            uploadedAt: '2026-11-13 10:00',
            sha256: '7d865e959b2466918c9863afca942d0fb89d7c9ac0c99bafc3749504ded97730',
            encryptionKeyId: 'alias/tradelink-kyc-kek-v6 -> dek-aes256-7d865e959b24',
            status: 'UPLOADED',
          },
        ],
        adminComments: [],
        history: [],
      },
    ],
    backups: [],
    rooms: [],
    calcHistory: [],
    auditLogs: [],
  };
}

export async function runKycModuleTests(): Promise<{
  allPassed: boolean;
  totalTests: number;
  passedTests: number;
  results: KycTestAssertionResult[];
}> {
  const repo = new TradeLinkRepositoryStore(createInitialKycTestSnapshot(), false);
  const app = new TradeLinkApiApplication(repo);
  const results: KycTestAssertionResult[] = [];

  // Ouverture des sessions de test via /api/v1/auth/login (Argon2id + TOTP MFA Admin)
  const adminLogin = app.handleRequest({
    method: 'POST',
    path: '/api/v1/auth/login',
    headers: {},
    query: {},
    params: {},
    body: { email: 'k.benali@tradelink-global.com', password: 'AdminTradeLink!2026' },
    correlationId: 'kyc-corr-admin',
    ipAddress: '10.0.0.1',
  });
  const adminData = adminLogin.body.data as { userId: string; sessionId: string; email: string; companyName: string };
  const adminUser = {
    id: adminData.userId,
    email: adminData.email,
    role: 'ADMIN' as const,
    sessionId: adminData.sessionId,
    companyName: adminData.companyName,
    mfaVerified: true,
  };
  const adminMfaSetup = app.handleRequest({
    method: 'POST',
    path: '/api/v1/auth/mfa/setup',
    headers: {},
    query: {},
    params: {},
    body: {},
    correlationId: 'kyc-corr-admin-mfa-setup',
    ipAddress: '10.0.0.1',
    user: adminUser,
  });
  const adminMfaCode = computeCurrentTotpCode((adminMfaSetup.body.data as { secretBase32: string }).secretBase32);
  app.handleRequest({
    method: 'POST',
    path: '/api/v1/auth/mfa/verify',
    headers: {},
    query: {},
    params: {},
    body: { code: adminMfaCode },
    correlationId: 'kyc-corr-admin-mfa-verify',
    ipAddress: '10.0.0.1',
    user: adminUser,
  });

  const clientUser = loginWithMfa(app, {
    email: 's.mansouri@atlas-import.ma',
    password: 'ClientAtlas!2026',
    ipAddress: '41.214.0.10',
    correlationId: 'kyc-corr-client',
  }).user;

  const otherSessionId = 'sess-other-kyc-02';
  registerSingleActiveSession('usr-other-02', otherSessionId, true);
  const otherUser = {
    id: 'usr-other-02',
    email: 'other@intruder.com',
    role: 'CLIENT' as const,
    sessionId: otherSessionId,
    companyName: 'Intruder Corp',
    mfaVerified: true,
  };

  // TEST 1 : Référentiel des documents requis selon le profil (CLIENT, FOURNISSEUR, TRANSPORTEUR)
  {
    const reqRes = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/requirements',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t1',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    const data = reqRes.body.data as {
      profiles: Record<string, { docType: string; mandatory: boolean }[]>;
    };

    const clientMandatory = data.profiles.CLIENT.filter((d) => d.mandatory).length;
    const suppMandatory = data.profiles.FOURNISSEUR.filter((d) => d.mandatory).length;
    const carrMandatory = data.profiles.TRANSPORTEUR.filter((d) => d.mandatory).length;

    const passed =
      reqRes.statusCode === 200 &&
      clientMandatory === 3 &&
      suppMandatory === 3 &&
      carrMandatory === 3;

    results.push({
      testId: 'KYC-01',
      title: 'Référentiel des documents obligatoires et optionnels par profil (CLIENT, FOURNISSEUR, TRANSPORTEUR)',
      passed,
      assertionSummary: `CLIENT=${clientMandatory} obligatoires ; FOURNISSEUR=${suppMandatory} obligatoires ; TRANSPORTEUR=${carrMandatory} obligatoires`,
    });
  }

  // TEST 2 : Scan, chiffrement réel AES-256-GCM, stockage et intégrité des octets
  {
    const storedObjects = new Map<string, Buffer>();
    const objectStore: KycObjectStore = {
      async putObject(key, body) {
        storedObjects.set(key, Buffer.from(body));
      },
      async getObject(key) {
        const object = storedObjects.get(key);
        if (!object) throw new Error('test object missing');
        return Buffer.from(object);
      },
      async deleteObject(key) {
        storedObjects.delete(key);
      },
    };
    const scan = async () => ({
      status: 'CLEAN' as const,
      engine: 'ClamAV-test',
      scannedAt: '2026-11-18T12:00:00.000Z',
    });
    const wrapKey = async (dataKey: Buffer) => ({
      ciphertext: `test:${dataKey.toString('base64')}`,
      keyVersion: 1,
    });
    const unwrapKey = async (wrappedKey: string) =>
      Buffer.from(wrappedKey.replace(/^test:/, ''), 'base64');
    process.env.S3_BUCKET_DOCS = 'kyc-test-private';

    const storage = new KycDocumentStorageService(objectStore, scan, wrapKey, unwrapKey);
    const sourceFile = Buffer.from('%PDF-1.7\nTradeLink test document\n%%EOF', 'ascii');
    const document = await storage.storeDocument({
      dossierId: 'kyc-test',
      docType: 'CIN_DIRIGEANT',
      fileName: 'identity.pdf',
      file: sourceFile,
      allowedFormats: 'PDF',
      maxFileSizeBytes: 1024 * 1024,
    });
    const encryptedObject = storedObjects.get(document.objectKey);
    const restoredFile = await storage.decryptDocument({
      objectKey: document.objectKey,
      wrappedDataKey: document.wrappedDataKey,
      ivHex: document.ivHex,
      authTagHex: document.authTagHex,
      sha256: document.sha256,
    });
    const infectedStorage = new KycDocumentStorageService(
      objectStore,
      async () => ({
        status: 'INFECTED',
        engine: 'ClamAV-test',
        scannedAt: '2026-11-18T12:00:00.000Z',
        threatName: 'test-signature',
      }),
      wrapKey,
      unwrapKey
    );
    let infectionRejected = false;
    try {
      await infectedStorage.storeDocument({
        dossierId: 'kyc-test',
        docType: 'CIN_DIRIGEANT',
        fileName: 'infected.pdf',
        file: sourceFile,
      });
    } catch (error) {
      infectionRejected =
        error instanceof KycDocumentStorageError && error.code === 'KYC_FILE_INFECTED';
    }
    const invalidUpload = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-client-ontime/documents',
      headers: { 'content-type': 'application/octet-stream' },
      query: { docType: 'CIN_DIRIGEANT', fileName: 'identity.pdf' },
      params: {},
      body: Buffer.from('not a PDF file'),
      correlationId: 'kyc-t2-invalid-upload',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    const passed =
      document.sha256 === createHash('sha256').update(sourceFile).digest('hex') &&
      document.mimeType === 'application/pdf' &&
      document.virusScanEngine === 'ClamAV-test' &&
      document.virusScannedAt === '2026-11-18T12:00:00.000Z' &&
      encryptedObject !== undefined &&
      !encryptedObject.equals(sourceFile) &&
      restoredFile.equals(sourceFile) &&
      infectionRejected &&
      invalidUpload.statusCode === 415 &&
      invalidUpload.body.error?.code === 'KYC_FILE_TYPE_INVALID' &&
      storedObjects.size === 1;

    results.push({
      testId: 'KYC-02',
      title: 'Stockage KYC chiffré AES-256-GCM, ClamAV fail-closed et intégrité SHA-256',
      passed,
      assertionSummary: `Objet chiffré=${Boolean(encryptedObject)} ; déchiffrement/intégrité=${restoredFile.equals(sourceFile)} ; infecté refusé=${infectionRejected} ; octets invalides=${invalidUpload.statusCode}`,
    });

    // TEST 3 : Métadonnées héritées, IDOR et absence de secrets cryptographiques dans l'API.
    repo.executeTransaction((tx) => {
      const legacyDocument = tx.kycDossiers
        .find((dossier) => dossier.id === 'kyc-carrier-incomplete')
        ?.documents.find((document) => document.id === 'doc-car-1');
      if (!legacyDocument) throw new Error('Document KYC de test introuvable.');
      legacyDocument.storageObjectKey = 'kyc/private/test.enc';
      legacyDocument.wrappedDataKey = 'vault:v1:wrapped-test-key';
      const clientDossier = tx.kycDossiers.find((dossier) => dossier.id === 'kyc-client-ontime');
      if (!clientDossier) throw new Error('Dossier KYC client de test introuvable.');
      clientDossier.adminComments = [
        {
          id: 'private-test-note',
          authorEmail: adminUser.email,
          authorName: adminUser.email,
          createdAt: '2026-11-18 12:00:00',
          comment: 'INTERNAL_REVIEW_SECRET',
          visibility: 'INTERNAL_ADMIN_ONLY',
        },
      ];
      clientDossier.history = [
        {
          id: 'private-test-history',
          timestamp: '2026-11-18 12:00:00',
          actorName: adminUser.email,
          actorRole: adminUser.role,
          action: 'ADMIN_COMMENT_ADDED',
          summary: 'INTERNAL_REVIEW_SECRET',
        },
      ];
    });
    const statusResponse = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/status',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t3-status',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });
    const applicantStatus = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/status',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t3-applicant-status',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });
    const applicantHistory = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/kyc-client-ontime/history',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t3-applicant-history',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });
    const memberSessionId = 'sess-kyc-org-member';
    registerSingleActiveSession('dev-client', memberSessionId, true);
    const organizationMember = {
      ...clientUser,
      id: 'dev-client',
      sessionId: memberSessionId,
      companyId: 'comp-atlas-01',
      organizationId: 'comp-atlas-01',
    };
    const memberStatus = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/status',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t3-member-status',
      ipAddress: '41.214.0.10',
      user: organizationMember,
    });
    const memberUpload = await app.handleAsyncRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-client-ontime/documents',
      headers: { 'content-type': 'application/octet-stream' },
      query: { docType: 'CIN_DIRIGEANT', fileName: 'identity.pdf' },
      params: {},
      body: Buffer.from('not a PDF file'),
      correlationId: 'kyc-t3-member-upload',
      ipAddress: '41.214.0.10',
      user: organizationMember,
    });
    const ownerPreview = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/kyc/kyc-carrier-incomplete/documents/doc-car-1/preview',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t3-own',
      ipAddress: '41.214.0.10',
      user: adminUser,
    });

    const idorPreview = await app.handleAsyncRequest({
      method: 'GET',
      path: '/api/v1/kyc/kyc-client-ontime/documents/nonexistent/preview',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t3-idor',
      ipAddress: '34.10.0.5',
      user: otherUser,
    });

    const passedPreview =
      ownerPreview.statusCode === 409 &&
      ownerPreview.body.error?.code === 'KYC_DOCUMENT_STORAGE_UNAVAILABLE' &&
      idorPreview.statusCode === 403 &&
      idorPreview.body.error?.code === 'COMPANY_ISOLATION_IDOR_VIOLATION' &&
      applicantStatus.statusCode === 200 &&
      applicantHistory.statusCode === 200 &&
      memberStatus.statusCode === 200 &&
      JSON.stringify(memberStatus.body).includes('kyc-client-ontime') &&
      memberUpload.statusCode === 415 &&
      memberUpload.body.error?.code === 'KYC_FILE_TYPE_INVALID' &&
      !JSON.stringify(statusResponse.body).includes('wrappedDataKey') &&
      !JSON.stringify(statusResponse.body).includes('storageObjectKey') &&
      !JSON.stringify(applicantStatus.body).includes('INTERNAL_REVIEW_SECRET') &&
      !JSON.stringify(applicantHistory.body).includes('INTERNAL_REVIEW_SECRET');

    results.push({
      testId: 'KYC-03',
      title: 'Métadonnées héritées refusées et consultation KYC protégée contre IDOR',
      passed: passedPreview,
      assertionSummary: `Document simulé refusé=${ownerPreview.statusCode} ; accès tiers=${idorPreview.statusCode} ; membre organisation statut=${memberStatus.statusCode} upload=${memberUpload.statusCode}/${memberUpload.body.error?.code ?? 'OK'} ; clés et commentaires internes masqués=${!JSON.stringify(applicantStatus.body).includes('INTERNAL_REVIEW_SECRET')}`,
    });
  }

  // TEST 4 : Tâche programmée KYCCronService — Relances J+1, J+3, J+5, J+6 sur dossier incomplet
  {
    const cronJ6 = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/cron/run',
      headers: {},
      query: {},
      params: {},
      body: { simulatedDayOverride: 6 },
      correlationId: 'kyc-t4-j6',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const reportJ6 = cronJ6.body.data as {
      remindersTriggered: { dossierId: string; milestone: string }[];
      suspendedAtJ7: unknown[];
    };

    const carrierReminders = reportJ6.remindersTriggered
      .filter((r) => r.dossierId === 'kyc-carrier-incomplete')
      .map((r) => r.milestone);

    const passed =
      cronJ6.statusCode === 200 &&
      carrierReminders.includes('J+1') &&
      carrierReminders.includes('J+3') &&
      carrierReminders.includes('J+5') &&
      carrierReminders.includes('J+6') &&
      reportJ6.suspendedAtJ7.length === 0;

    results.push({
      testId: 'KYC-04',
      title: 'Tâche programmée KYCCronService : Émission automatique des relances J+1, J+3, J+5 et J+6',
      passed,
      assertionSummary: `Relances déclenchées pour Transporteur incomplet : [${carrierReminders.join(', ')}] ; Aucune suspension avant J+7`,
    });
  }

  // TEST 5 : Règle critique J+7 — Suspension du dossier incomplet vs Protection du dossier soumis à temps
  {
    repo.executeTransaction((tx) => {
      const submittedDossier = tx.kycDossiers.find((dossier) => dossier.id === 'kyc-client-ontime');
      if (!submittedDossier) throw new Error('Dossier KYC de test introuvable.');
      submittedDossier.status = 'SUBMITTED_IN_TIME_PENDING_REVIEW';
      submittedDossier.submittedAt = '2026-11-18 12:00:00';
    });
    const cronJ7 = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/cron/run',
      headers: {},
      query: {},
      params: {},
      body: { simulatedDayOverride: 7 },
      correlationId: 'kyc-t5-j7',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const reportJ7 = cronJ7.body.data as {
      suspendedAtJ7: { dossierId: string; companyName: string; missingDocs: string[] }[];
      protectedInTimeAtJ7: { dossierId: string; companyName: string; status: string }[];
    };

    const clientProtected = reportJ7.protectedInTimeAtJ7.find(
      (p) => p.dossierId === 'kyc-client-ontime'
    );
    const carrierSuspended = reportJ7.suspendedAtJ7.find(
      (s) => s.dossierId === 'kyc-carrier-incomplete'
    );

    const passed =
      cronJ7.statusCode === 200 &&
      Boolean(clientProtected) &&
      clientProtected?.status === 'SUBMITTED_IN_TIME_PENDING_REVIEW' &&
      Boolean(carrierSuspended) &&
      carrierSuspended!.missingDocs.includes('LICENCE_TRANSPORT_INT');

    results.push({
      testId: 'KYC-05',
      title: 'Règle J+7 : Dossier soumis à temps JAMAIS suspendu ; Dossier incomplet suspendu à J+7',
      passed,
      assertionSummary: `Soumis à temps protégé=${clientProtected?.companyName} (${clientProtected?.status}) ; Incomplet suspendu=${carrierSuspended?.companyName}`,
    });
  }

  // TEST 6 : Exclusivité Admin sur les décisions KYC, motif obligatoire, demande de complément & réactivation
  {
    const invalidTransition = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-carrier-incomplete/decision',
      headers: {},
      query: {},
      params: {},
      body: { decision: 'VALIDATED' },
      correlationId: 'kyc-t6-invalid-transition',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    // 6a. Un Client tente de valider lui-même son dossier -> 403 RBAC_FORBIDDEN_ROLE
    const clientSelfValidate = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-client-ontime/decision',
      headers: {},
      query: {},
      params: {},
      body: { decision: 'VALIDATED' },
      correlationId: 'kyc-t6-nonadmin',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    // 6b. Admin tente un rejet sans motif -> 400 VALIDATION_KYC_REJECTION_REASON_REQUIRED
    const rejectWithoutReason = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-carrier-incomplete/decision',
      headers: {},
      query: {},
      params: {},
      body: { decision: 'REJECTED', reason: '' },
      correlationId: 'kyc-t6-noreason',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    // 6c. Admin ajoute un commentaire, demande un complément, réactive le transporteur suspendu, et valide le client
    const commentRes = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-client-ontime/comments',
      headers: {},
      query: {},
      params: {},
      body: {
        comment: 'Vérification RNE et Patente ICE conforme aux registres officiels.',
        visibility: 'SHARED_WITH_APPLICANT',
      },
      correlationId: 'kyc-t6-comment',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const complementRes = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-carrier-incomplete/decision',
      headers: {},
      query: {},
      params: {},
      body: {
        decision: 'COMPLEMENT_REQUESTED',
        reason: 'Veuillez joindre la police d’assurance CMR signée pour l’année 2026.',
      },
      correlationId: 'kyc-t6-comp',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const reactivateRes = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-carrier-incomplete/decision',
      headers: {},
      query: {},
      params: {},
      body: {
        decision: 'REACTIVATE',
        reason: 'Compte réactivé par l’Administrateur suite à réception des pièces.',
      },
      correlationId: 'kyc-t6-react',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const validateRes = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-client-ontime/decision',
      headers: {},
      query: {},
      params: {},
      body: { decision: 'VALIDATED' },
      correlationId: 'kyc-t6-val',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const clientKycNotifications = repo.listNotifications({
      userId: clientUser.id,
      category: 'KYC',
    });
    const carrierKycNotifications = repo.listNotifications({
      userId: 'usr-trans-01',
      category: 'KYC',
    });
    const hasDecisionNotifications =
      clientKycNotifications.some((notification) => notification.title.includes('validé')) &&
      carrierKycNotifications.some((notification) => notification.title.includes('réactivé'));

    const passed =
      invalidTransition.statusCode === 409 &&
      invalidTransition.body.error?.code === 'KYC_INVALID_STATE_TRANSITION' &&
      clientSelfValidate.statusCode === 403 &&
      rejectWithoutReason.statusCode === 400 &&
      commentRes.statusCode === 201 &&
      complementRes.statusCode === 200 &&
      reactivateRes.statusCode === 200 &&
      validateRes.statusCode === 200 &&
      (validateRes.body.data as { dossier: { status: string } }).dossier.status === 'VALIDATED' &&
      hasDecisionNotifications;

    results.push({
      testId: 'KYC-06',
      title: 'Exclusivité Admin (403 non-Admin), Motif obligatoire, Commentaires, Demande de complément, Réactivation & Validation',
      passed,
      assertionSummary: `Transition invalide bloquée (${invalidTransition.statusCode}) ; Auto-validation bloquée (${clientSelfValidate.statusCode}) ; notifications serveur persistées=${hasDecisionNotifications}`,
    });
  }

  // TEST 7 : 8 États canoniques KYC et Parité Linguistique (FR / EN / AR)
  {
    const statuses = [
      'NON_COMMENCE',
      'EN_COURS',
      'DOCUMENTS_SOUMIS',
      'EN_VERIFICATION',
      'COMPLEMENT_DEMANDE',
      'VALIDE',
      'REJETE',
      'SUSPENDU',
    ];
    let allStatusTranslated = true;
    for (const st of statuses) {
      const fr = translateStatus(st, 'fr');
      const en = translateStatus(st, 'en');
      const ar = translateStatus(st, 'ar');
      if (!fr || fr === st || !en || en === st || !ar || ar === st) {
        allStatusTranslated = false;
        break;
      }
    }
    const has8Canonical = KYC_CANONICAL_STATUSES.length === 8;
    const passed = allStatusTranslated && has8Canonical;
    results.push({
      testId: 'KYC-07',
      title: '8 États canoniques KYC & Traduction Trilingue certifiée (FR/EN/AR)',
      passed,
      assertionSummary: `8 États canoniques définis=${has8Canonical} ; Parité linguistique complète sur les 8 statuts=${allStatusTranslated}`,
    });
  }

  // TEST 8 : Référentiel des Juridictions Documentaires (MA, FR, DE, ES, AE, INTL) & Contrôle RBAC
  {
    const listRes = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/jurisdictions',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t8-list',
      ipAddress: '10.0.0.1',
      user: clientUser,
    });

    const clientUpdateAttempt = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/jurisdictions/MA',
      headers: {},
      query: {},
      params: {},
      body: { gracePeriodDays: 10 },
      correlationId: 'kyc-t8-put-client',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    const adminUpdate = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/jurisdictions/MA',
      headers: {},
      query: {},
      params: {},
      body: { gracePeriodDays: 7 },
      correlationId: 'kyc-t8-put-admin',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const jurList = listRes.body.data as { countryCode: string }[];
    const hasRequiredCountries = ['MA', 'FR', 'DE', 'ES', 'AE', 'INTL'].every((c) =>
      jurList.some((j) => j.countryCode === c)
    );
    const registryMatches = Object.keys(KYC_JURISDICTION_REGISTRY).length === jurList.length;
    const passed =
      listRes.statusCode === 200 &&
      hasRequiredCountries &&
      registryMatches &&
      clientUpdateAttempt.statusCode === 403 &&
      adminUpdate.statusCode === 200;

    results.push({
      testId: 'KYC-08',
      title: 'Référentiel des Juridictions Documentaires (MA, FR, DE, ES, AE, INTL) & Contrôle RBAC',
      passed,
      assertionSummary: `Juridictions listées (${jurList.length}) ; Couverture MA/FR/DE/ES/AE/INTL=${hasRequiredCountries} ; Modif Client bloquée (${clientUpdateAttempt.statusCode}) ; Modif Admin (${adminUpdate.statusCode})`,
    });
  }

  // TEST 9 : Parcours KYC & Collecte des Informations Juridiques et du Représentant Légal
  {
    repo.executeTransaction((tx) => {
      const dossier = tx.kycDossiers.find((item) => item.id === 'kyc-client-ontime');
      if (!dossier) throw new Error('Dossier KYC de test introuvable.');
      dossier.status = 'PENDING_SUBMISSION';
      dossier.submittedAt = undefined;
      dossier.daysElapsed = 0;
    });
    const dossierBeforeProtectedUpdate = repo
      .getSnapshot()
      .kycDossiers.find((dossier) => dossier.id === 'kyc-client-ontime');
    const idorUpdate = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-client-ontime/profile',
      headers: {},
      query: {},
      params: {},
      body: { representativeName: 'Intruder Hack' },
      correlationId: 'kyc-t9-idor',
      ipAddress: '192.168.1.100',
      user: otherUser,
    });

    const protectedFieldUpdate = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-client-ontime/profile',
      headers: {},
      query: {},
      params: {},
      body: {
        representativeName: 'Updated representative',
        status: 'VALIDATED',
        organizationId: 'comp-attacker',
      },
      correlationId: 'kyc-t9-protected-fields',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });
    const protectedDossier = repo
      .getSnapshot()
      .kycDossiers.find((dossier) => dossier.id === 'kyc-client-ontime');

    const legitimateUpdate = app.handleRequest({
      method: 'PUT',
      path: '/api/v1/kyc/kyc-client-ontime/profile',
      headers: {},
      query: {},
      params: {},
      body: {
        representativeName: 'Youssef Berrada',
        representativeIdNumber: 'CIN-AB98214',
        representativeNationality: 'Marocaine',
        companyLegalType: 'SARL',
        registrationNumber: 'ICE-002948192000034',
        businessAddress: 'Zone Industrielle Ain Sebaâ, Boulevard Chefchaouni',
        city: 'Casablanca',
        postalCode: '20250',
        phoneNumber: '+212522998877',
        legalCapital: 500000,
      },
      correlationId: 'kyc-t9-legit',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    const updatedDossier = legitimateUpdate.body.data as { representativeName: string; registrationNumber: string };
    const passed =
      idorUpdate.statusCode === 403 &&
      protectedFieldUpdate.statusCode === 400 &&
      protectedDossier?.status === dossierBeforeProtectedUpdate?.status &&
      protectedDossier?.organizationId === 'comp-atlas-01' &&
      legitimateUpdate.statusCode === 200 &&
      updatedDossier.representativeName === 'Youssef Berrada' &&
      updatedDossier.registrationNumber === 'ICE-002948192000034';

    results.push({
      testId: 'KYC-09',
      title: 'Parcours KYC & Collecte des Coordonnées Légales / Représentant avec Anti-IDOR',
      passed,
      assertionSummary: `Tentative IDOR bloquée (${idorUpdate.statusCode}) ; champs non autorisés rejetés (${protectedFieldUpdate.statusCode}) ; mise à jour légale autorisée (${legitimateUpdate.statusCode}) — Représentant : ${updatedDossier.representativeName}`,
    });
  }

  // TEST 10 : Les faux liens présignés sont explicitement désactivés.
  {
    const disabledPresigned = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/kyc-client-ontime/documents/doc-client-legacy/presigned-url',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t10-ok',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });
    const passed =
      disabledPresigned.statusCode === 410 &&
      disabledPresigned.body.error?.code === 'KYC_PRESIGNED_DOWNLOAD_UNAVAILABLE';

    results.push({
      testId: 'KYC-10',
      title: 'Désactivation des URL présignées fictives vers les objets chiffrés',
      passed,
      assertionSummary: `Route legacy répond ${disabledPresigned.statusCode} (${disabledPresigned.body.error?.code}) au lieu de générer un lien de succès fictif.`,
    });
  }

  // TEST 11 : Demande Administrative de Complément avec Spécification des Pièces et Motif
  {
    const clientAttempt = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-carrier-incomplete/complements',
      headers: {},
      query: {},
      params: {},
      body: { complementDocs: ['ASSURANCE_MARCHANDISE_CMR'], reason: 'Attestation CMR périmée' },
      correlationId: 'kyc-t11-client',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    const missingReason = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-carrier-incomplete/complements',
      headers: {},
      query: {},
      params: {},
      body: { complementDocs: ['ASSURANCE_MARCHANDISE_CMR'], reason: '' },
      correlationId: 'kyc-t11-noreason',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const validComplement = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-carrier-incomplete/complements',
      headers: {},
      query: {},
      params: {},
      body: {
        complementDocs: ['ASSURANCE_MARCHANDISE_CMR'],
        reason: 'Attestation CMR expirée. Merci de téléverser une version récente.',
      },
      correlationId: 'kyc-t11-valid',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const resData = validComplement.body.data as { dossier: { status: string; complementReason: string } };
    const passed =
      clientAttempt.statusCode === 403 &&
      missingReason.statusCode === 400 &&
      validComplement.statusCode === 200 &&
      resData.dossier.status === 'COMPLEMENT_REQUESTED' &&
      resData.dossier.complementReason.includes('expirée');

    results.push({
      testId: 'KYC-11',
      title: 'Demande Administrative de Complément avec Spécification des Pièces et Motif Explicite',
      passed,
      assertionSummary: `Client non habilité bloqué (${clientAttempt.statusCode}) ; Motif obligatoire validé (${missingReason.statusCode}) ; Statut dossier passé à ${resData.dossier.status}`,
    });
  }

  // TEST 12 : Réactivation Administrative d’un Compte Suspendu & Journalisation Immuable
  {
    const unauthorizedReactivate = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-carrier-incomplete/reactivate',
      headers: {},
      query: {},
      params: {},
      body: { reason: 'Tentative illicite' },
      correlationId: 'kyc-t12-unauth',
      ipAddress: '192.168.1.100',
      user: otherUser,
    });

    const reactivationFromReview = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-client-ontime/reactivate',
      headers: {},
      query: {},
      params: {},
      body: { reason: 'Tentative de réactivation depuis la revue.' },
      correlationId: 'kyc-t12-invalid-state',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });
    repo.executeTransaction((tx) => {
      const dossier = tx.kycDossiers.find((item) => item.id === 'kyc-carrier-incomplete');
      if (!dossier) throw new Error('Dossier KYC transporteur de test introuvable.');
      dossier.status = 'SUSPENDED_J7_UNSUBMITTED';
    });

    const validReactivate = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-carrier-incomplete/reactivate',
      headers: {},
      query: {},
      params: {},
      body: { reason: 'Régularisation des licences de transport international et attestation CMR.' },
      correlationId: 'kyc-t12-admin',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const historyRes = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/kyc-carrier-incomplete/history',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t12-hist',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const histData = historyRes.body.data as { decisions: { action: string }[]; history: { action: string }[] };
    const passed =
      unauthorizedReactivate.statusCode === 403 &&
      reactivationFromReview.statusCode === 409 &&
      reactivationFromReview.body.error?.code === 'KYC_INVALID_STATE_TRANSITION' &&
      validReactivate.statusCode === 200 &&
      historyRes.statusCode === 200 &&
      histData.decisions.some((d) => d.action === 'REACTIVATE');

    results.push({
      testId: 'KYC-12',
      title: 'Réactivation Administrative d’un Compte Suspendu & Audit Trail Immuable',
      passed,
      assertionSummary: `Réactivation non-Admin bloquée (${unauthorizedReactivate.statusCode}) ; transition invalide refusée (${reactivationFromReview.statusCode}) ; état suspendu réactivé et journalisé (${histData.decisions.length} décision(s))`,
    });
  }

  // TEST 13 : Prise en charge administrative exclusive, idempotente et journalisée
  {
    const nonAdminAssignment = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-client-ontime/assign',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t13-non-admin',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    const assignment = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-client-ontime/assign',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t13-admin',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const repeatedAssignment = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-client-ontime/assign',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t13-admin-repeat',
      ipAddress: '10.0.0.1',
      user: adminUser,
    });

    const secondAdminSession = 'sess-admin-kyc-02';
    registerSingleActiveSession('usr-admin-kyc-02', secondAdminSession, true);
    const secondAdmin = {
      id: 'usr-admin-kyc-02',
      email: 'reviewer-2@tradelink-global.com',
      role: 'ADMIN' as const,
      sessionId: secondAdminSession,
      companyName: 'TRADELINK',
      mfaVerified: true,
    };
    const conflictingAssignment = app.handleRequest({
      method: 'POST',
      path: '/api/v1/kyc/kyc-client-ontime/assign',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t13-conflict',
      ipAddress: '10.0.0.2',
      user: secondAdmin,
    });
    const applicantStatus = app.handleRequest({
      method: 'GET',
      path: '/api/v1/kyc/status',
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t13-applicant-status',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });
    const applicantDossier = (
      applicantStatus.body.data as {
        dossier: { id: string; assignedToUserId?: string; history?: { action: string }[] };
      }[]
    ).find((entry) => entry.dossier.id === 'kyc-client-ontime')?.dossier;
    const dossier = repo.getSnapshot().kycDossiers.find((item) => item.id === 'kyc-client-ontime');
    const assignmentAuditCount = repo
      .getSnapshot()
      .auditLogs.filter((entry) => entry.action === 'KYC_DOSSIER_ASSIGNED' && entry.targetId === 'kyc-client-ontime')
      .length;
    const passed =
      nonAdminAssignment.statusCode === 403 &&
      assignment.statusCode === 200 &&
      repeatedAssignment.statusCode === 200 &&
      dossier?.assignedToUserId === adminUser.id &&
      dossier.history?.some((entry) => entry.action === 'KYC_ASSIGNED') === true &&
      conflictingAssignment.statusCode === 409 &&
      applicantStatus.statusCode === 200 &&
      applicantDossier !== undefined &&
      !Object.prototype.hasOwnProperty.call(applicantDossier, 'assignedToUserId') &&
      !(applicantDossier.history ?? []).some((entry) => entry.action === 'KYC_ASSIGNED') &&
      assignmentAuditCount === 1;

    results.push({
      testId: 'KYC-13',
      title: 'Prise en charge exclusive et journalisée des dossiers KYC',
      passed,
      assertionSummary: `Non-Admin refusé (${nonAdminAssignment.statusCode}), prise en charge admin (${assignment.statusCode}), réaffectation concurrente refusée (${conflictingAssignment.statusCode}), affectation masquée au demandeur, une entrée d’audit`,
    });
  }

  // TEST 14 : Soumission explicite, échéance, verrouillage et accès propriétaire
  {
    const dossier = repo.getSnapshot().kycDossiers.find((item) => item.id === 'kyc-client-ontime');
    if (!dossier) throw new Error('Dossier KYC de test introuvable.');
    repo.executeTransaction((tx) => {
      const mutable = tx.kycDossiers.find((item) => item.id === dossier.id);
      if (!mutable) throw new Error('Dossier KYC de test introuvable.');
      mutable.status = 'PENDING_SUBMISSION';
      mutable.submittedAt = undefined;
      mutable.documents = [];
    });

    const incompleteSubmission = app.handleRequest({
      method: 'POST',
      path: `/api/v1/kyc/${dossier.id}/submit`,
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t14-incomplete',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    const now = new Date();
    const startedAt = now.toISOString();
    const deadlineAt = new Date(now.getTime() + 7 * 86400 * 1000).toISOString();
    repo.executeTransaction((tx) => {
      const mutable = tx.kycDossiers.find((item) => item.id === dossier.id);
      if (!mutable) throw new Error('Dossier KYC de test introuvable.');
      mutable.startedAt = startedAt;
      mutable.deadlineAt = deadlineAt;
      mutable.daysElapsed = 0;
      mutable.documents = KYC_REQUIRED_DOCUMENTS_BY_PROFILE.CLIENT
        .filter((spec) => spec.mandatory)
        .map((spec, index) => ({
          id: `kyc-t14-doc-${index}`,
          docType: spec.docType,
          label: spec.labelFr,
          fileName: `document-${index}.pdf`,
          uploadedAt: now.toISOString(),
          sha256: 'a'.repeat(64),
          encryptionKeyId: 'test-key',
          status: 'UPLOADED' as const,
        }));
    });
    const completeDraft = structuredClone(
      repo.getSnapshot().kycDossiers.find((item) => item.id === dossier.id)!
    );
    const completeButUnsubmittedJ7 = executeKycCronBatch([completeDraft], 7);

    const unauthorizedSubmission = app.handleRequest({
      method: 'POST',
      path: `/api/v1/kyc/${dossier.id}/submit`,
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t14-unauthorized',
      ipAddress: '34.10.0.5',
      user: otherUser,
    });
    const expiredStartedAt = new Date(now.getTime() - 8 * 86400 * 1000).toISOString();
    repo.executeTransaction((tx) => {
      const mutable = tx.kycDossiers.find((item) => item.id === dossier.id);
      if (!mutable) throw new Error('Dossier KYC de test introuvable.');
      mutable.startedAt = expiredStartedAt;
    });
    const expiredSubmission = app.handleRequest({
      method: 'POST',
      path: `/api/v1/kyc/${dossier.id}/submit`,
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t14-expired',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });
    repo.executeTransaction((tx) => {
      const mutable = tx.kycDossiers.find((item) => item.id === dossier.id);
      if (!mutable) throw new Error('Dossier KYC de test introuvable.');
      mutable.startedAt = startedAt;
    });

    const dossierBeforeSubmit = structuredClone(
      repo.getSnapshot().kycDossiers.find((item) => item.id === dossier.id)!
    );
    const submission = app.handleRequest({
      method: 'POST',
      path: `/api/v1/kyc/${dossier.id}/submit`,
      headers: {},
      query: {},
      params: {},
      body: {},
      correlationId: 'kyc-t14-submit',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });
    const lockedDossier = repo.getSnapshot().kycDossiers.find((item) => item.id === dossier.id);
    const submissionData = submission.body.data as {
      dossier: { assignedToUserId?: string };
    };
    const lockedUpload = await app.handleAsyncRequest({
      method: 'POST',
      path: `/api/v1/kyc/${dossier.id}/documents`,
      headers: { 'content-type': 'application/octet-stream' },
      query: { docType: 'CIN_DIRIGEANT', fileName: 'late-upload.pdf' },
      params: {},
      body: Buffer.from('%PDF-1.7\nlate upload\n%%EOF', 'ascii'),
      correlationId: 'kyc-t14-locked-upload',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });
    const lockedProfileUpdate = app.handleRequest({
      method: 'PUT',
      path: `/api/v1/kyc/${dossier.id}/profile`,
      headers: {},
      query: {},
      params: {},
      body: { representativeName: 'Modification interdite' },
      correlationId: 'kyc-t14-locked-profile',
      ipAddress: '41.214.0.10',
      user: clientUser,
    });

    const checks = {
      incompleteRejected:
        incompleteSubmission.statusCode === 409 &&
        incompleteSubmission.body.error?.code === 'KYC_REQUIRED_DOCUMENTS_INCOMPLETE',
      nonOwnerRejected: unauthorizedSubmission.statusCode === 403,
      expiredRejected:
        expiredSubmission.statusCode === 409 &&
        expiredSubmission.body.error?.code === 'KYC_SUBMISSION_DEADLINE_PASSED',
      completeDraftStillUnsubmitted:
        completeButUnsubmittedJ7.protectedInTimeAtJ7.length === 0 &&
        completeButUnsubmittedJ7.suspendedAtJ7.some(
          (item) => item.submissionMissing && item.missingDocs.length === 0
        ),
      readyStatusPreserved:
        dossierBeforeSubmit.status === 'PENDING_SUBMISSION' && !dossierBeforeSubmit.submittedAt,
      explicitSubmitSucceeded:
        submission.statusCode === 200 &&
        !Object.prototype.hasOwnProperty.call(submissionData.dossier, 'assignedToUserId'),
      submittedAndAudited:
        lockedDossier?.status === 'SUBMITTED_IN_TIME_PENDING_REVIEW' &&
        Boolean(lockedDossier.submittedAt) &&
        lockedDossier.history?.some((event) => event.action === 'KYC_SUBMITTED') === true,
      documentLocked:
        lockedUpload.statusCode === 409 && lockedUpload.body.error?.code === 'KYC_DOSSIER_LOCKED',
      profileLocked:
        lockedProfileUpdate.statusCode === 409 &&
        lockedProfileUpdate.body.error?.code === 'KYC_DOSSIER_LOCKED',
    };
    const passed = Object.values(checks).every(Boolean);

    results.push({
      testId: 'KYC-14',
      title: 'Soumission KYC explicite, dans les délais et verrouillage des modifications',
      passed,
      assertionSummary: JSON.stringify(checks),
    });
  }

  const passedTests = results.filter((r) => r.passed).length;
  return {
    allPassed: passedTests === results.length,
    totalTests: results.length,
    passedTests,
    results,
  };
}

void runKycModuleTests()
  .then((kycSummary) => {
    console.log(
      `\n=== SUITE DE TESTS MODULE KYC COMPLET TRADELINK V6.0 (${kycSummary.passedTests}/${kycSummary.totalTests} RÉUSSIS) ===`
    );
    for (const r of kycSummary.results) {
      console.log(`${r.passed ? '✓' : '✗'} [${r.testId}] ${r.title}\n   -> ${r.assertionSummary}`);
    }
    if (!kycSummary.allPassed) process.exit(1);
  })
  .catch((error: unknown) => {
    console.error('Échec inattendu des tests KYC :', error);
    process.exit(1);
  });

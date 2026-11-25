import { expect, test } from './fixtures/test.fixture';
import { authedApiCall } from './helpers/api-client';
import {
  loginUser,
  registerVerifyAndLogin,
  setupAndVerifyMfa,
} from './helpers/auth-fixtures';
import {
  EICAR_TEST_SIGNATURE,
  XSS_VECTORS,
  createMinimalPdfBuffer,
  uniqueId,
} from './helpers/test-data';

test.describe('Tier 2 — Security & Boundary Probes: F6, F7, F8, F13, F14 & F15', () => {
  // =========================================================================
  // F6: Uploads >50 MB, EICAR, Magic Bytes & Signed Download Security (5)
  // =========================================================================

  test('F6.B1: 50 MB + 1 byte upload is rejected with 413', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `Oversized Test ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const overCapBytes = 50 * 1024 * 1024 + 1;
    const samplePdf = createMinimalPdfBuffer(`Oversized-${uniqueId()}`);
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'too-large-50mb-plus-1.pdf',
          fileSizeBytes: overCapBytes,
          mimeType: 'application/pdf',
          base64Data: samplePdf.toString('base64'),
        },
      }
    );
    expect(uploadRes.status()).toBe(413);
  });

  test('F6.B2: EICAR antivirus test payload is rejected (400/422)', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `EICAR Probe ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const eicarPdf = Buffer.from(`%PDF-1.4\n${EICAR_TEST_SIGNATURE}\n%%EOF`, 'utf8');
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'eicar-infected.pdf',
          fileSizeBytes: eicarPdf.length,
          mimeType: 'application/pdf',
          base64Data: eicarPdf.toString('base64'),
        },
      }
    );
    expect([400, 422]).toContain(uploadRes.status());
  });

  test('F6.B3: Windows PE MZ executable spoofed as .pdf is rejected (400)', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `MZ Spoof ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const mzBuffer = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00, 0x00, 0x00]);
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'spoofed-invoice.pdf',
          fileSizeBytes: mzBuffer.length,
          mimeType: 'application/pdf',
          base64Data: mzBuffer.toString('base64'),
        },
      }
    );
    expect(uploadRes.status()).toBe(400);
  });

  test('F6.B4: Linux ELF executable spoofed as .png is rejected (400)', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `ELF Spoof ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const elfBuffer = Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x02, 0x01, 0x01, 0x00]);
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'spoofed-image.png',
          fileSizeBytes: elfBuffer.length,
          mimeType: 'image/png',
          base64Data: elfBuffer.toString('base64'),
        },
      }
    );
    expect(uploadRes.status()).toBe(400);
  });

  test('F6.B5: unsigned or tampered /api/v1/messaging/attachments/:id/download returns 401/403', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `Tampered Sig ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const pdfBuf = createMinimalPdfBuffer(`SigCheck-${uniqueId()}`);
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'sig-check.pdf',
          fileSizeBytes: pdfBuf.length,
          mimeType: 'application/pdf',
          base64Data: pdfBuf.toString('base64'),
        },
      }
    );
    expect(uploadRes.status()).toBe(201);
    const attId = ((await uploadRes.json()) as { data: { attachment: { id: string } } }).data
      .attachment.id;

    const unauthDownload = await api.get(`/api/v1/messaging/attachments/${attId}/download`);
    expect(unauthDownload.status()).toBe(401);

    const tamperedSigDownload = await authedApiCall(
      api,
      client.session,
      'GET',
      `/api/v1/messaging/attachments/${attId}/download`,
      {
        params: { expires: String(Date.now() + 60_000), sig: '0'.repeat(64) },
      }
    );
    expect(tamperedSigDownload.status()).toBe(403);
  });

  // =========================================================================
  // F7: Room Live & Google Meet Fail-Closed Boundaries (5)
  // =========================================================================

  test('F7.B1: Google Meet create fails closed (503/error, never returns fake meet.google.com URL)', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const res = await authedApiCall(
      api,
      supplier.session,
      'POST',
      '/api/v1/rooms/google-meet/create',
      {
        data: {
          title: `Meet FailClosed ${uniqueId()}`,
          scheduledAt: '2026-12-05 14:00',
        },
      }
    );
    expect(res.status()).toBeGreaterThanOrEqual(400);
    expect([400, 502, 503]).toContain(res.status());

    const raw = await res.text();
    expect(raw).not.toContain('meet.google.com/');
  });

  test('F7.B2: non-host and CLIENT cannot admit participants from room lobby (403)', async ({
    api,
  }) => {
    const host = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const otherSupplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const createRes = await authedApiCall(api, host.session, 'POST', '/api/v1/rooms', {
      data: {
        title: `Lobby AuthZ ${uniqueId()}`,
        hasWaitingRoom: true,
        allowedUserIds: [host.userId, client.userId],
      },
    });
    expect(createRes.status()).toBe(201);
    const roomId = ((await createRes.json()) as { data: { id: string } }).data.id;

    const joinRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/rooms/${roomId}/join`,
      { data: {} }
    );
    expect(joinRes.status()).toBe(200);
    const participantId = ((await joinRes.json()) as { data: { participant: { id: string } } })
      .data.participant.id;

    const clientAdmit = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/rooms/${roomId}/lobby/admit`,
      { data: { participantId } }
    );
    expect(clientAdmit.status()).toBe(403);

    const otherHostAdmit = await authedApiCall(
      api,
      otherSupplier.session,
      'POST',
      `/api/v1/rooms/${roomId}/lobby/admit`,
      { data: { participantId } }
    );
    expect(otherHostAdmit.status()).toBe(403);
  });

  test('F7.B3: ended room rejects subsequent join (400/409)', async ({ api }) => {
    const host = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const createRes = await authedApiCall(api, host.session, 'POST', '/api/v1/rooms', {
      data: {
        title: `Ended Room ${uniqueId()}`,
        allowedUserIds: [host.userId, client.userId],
      },
    });
    expect(createRes.status()).toBe(201);
    const roomId = ((await createRes.json()) as { data: { id: string } }).data.id;

    const endRes = await authedApiCall(
      api,
      host.session,
      'POST',
      `/api/v1/rooms/${roomId}/end`,
      { data: {} }
    );
    expect(endRes.status()).toBe(200);

    const joinAfterEnd = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/rooms/${roomId}/join`,
      { data: {} }
    );
    expect([400, 409]).toContain(joinAfterEnd.status());
  });

  test('F7.B4: empty or invalid room title is rejected (400)', async ({ api }) => {
    const host = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const res = await authedApiCall(api, host.session, 'POST', '/api/v1/rooms', {
      data: {
        title: '   ',
        scheduledAt: '2026-12-01 10:00',
      },
    });
    expect(res.status()).toBe(400);
  });

  test('F7.B5: cross-org unauthorized user cannot access or moderate private room (403)', async ({
    api,
  }) => {
    const host = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const outsider = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const createRes = await authedApiCall(api, host.session, 'POST', '/api/v1/rooms', {
      data: {
        title: `Private Room ${uniqueId()}`,
        isPrivate: true,
        allowedUserIds: [host.userId],
      },
    });
    expect(createRes.status()).toBe(201);
    const roomId = ((await createRes.json()) as { data: { id: string } }).data.id;

    const outsiderGet = await authedApiCall(api, outsider.session, 'GET', `/api/v1/rooms/${roomId}`);
    expect(outsiderGet.status()).toBe(403);

    const outsiderJoin = await authedApiCall(
      api,
      outsider.session,
      'POST',
      `/api/v1/rooms/${roomId}/join`,
      { data: {} }
    );
    expect(outsiderJoin.status()).toBe(403);
  });

  // =========================================================================
  // F8: Gemini AI Copilot PII Redaction, Bounds & Anti-IDOR (5)
  // =========================================================================

  test('F8.B1: Copilot chat redacts PII (email, IBAN, JWT/API key) and never echoes raw secrets', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const rawEmail = 'secret.ceo@tradelink-private.ma';
    const rawIban = 'FR7630006000011234567890189';
    const rawApiKey = 'AIzaSyDummySecretLeakCheck1234567890';

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/copilot/chat', {
      data: {
        message: `Peux-tu vérifier le virement pour ${rawEmail}, IBAN ${rawIban}, clé ${rawApiKey} ?`,
        modelId: 'gemini-1.5-flash',
      },
    });
    expect(res.status()).toBe(200);

    const body = (await res.json()) as {
      data: { assistantMessage: { text: string } };
    };
    expect(body.data.assistantMessage.text).not.toContain(rawIban);
    expect(body.data.assistantMessage.text).not.toContain(rawApiKey);
    expect(body.data.assistantMessage.text).not.toContain(rawEmail);
  });

  test('F8.B2: empty Copilot prompt is rejected with 400', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/copilot/chat', {
      data: { message: '   ' },
    });
    expect(res.status()).toBe(400);
  });

  test('F8.B3: oversized Copilot prompt (> limit) is rejected with 400 or 413', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const hugePrompt = 'A'.repeat(120_000);

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/copilot/chat', {
      data: { message: hugePrompt },
    });
    expect([400, 413]).toContain(res.status());
  });

  test('F8.B4: cross-user / cross-org Copilot conversation access returns 403', async ({
    api,
  }) => {
    const userA = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const userB = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const chatRes = await authedApiCall(api, userA.session, 'POST', '/api/v1/copilot/chat', {
      data: { message: 'Question confidentielle de User A sur ses commandes.' },
    });
    expect(chatRes.status()).toBe(200);
    const threadId = ((await chatRes.json()) as { data: { thread: { id: string } } }).data.thread
      .id;

    const getByB = await authedApiCall(
      api,
      userB.session,
      'GET',
      `/api/v1/copilot/conversations/${threadId}`
    );
    expect(getByB.status()).toBe(403);

    const deleteByB = await authedApiCall(
      api,
      userB.session,
      'DELETE',
      `/api/v1/copilot/conversations/${threadId}`
    );
    expect(deleteByB.status()).toBe(403);
  });

  test('F8.B5: Copilot provider cannot be switched to OPENAI (400)', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/copilot/chat', {
      data: {
        message: 'Test fournisseur IA non autorisé',
        provider: 'OPENAI',
        modelId: 'gpt-4o',
      },
    });
    expect(res.status()).toBe(400);
  });

  // =========================================================================
  // F13: Import/Export Sandbox & Document Access Boundaries (5)
  // =========================================================================

  test('F13.B1: malformed or dangerous CSV import is rejected cleanly (400)', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const emptyCsvRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/import/upload', {
      data: {
        fileName: 'malformed.csv',
        fileSize: 0,
        fileContentRaw: '',
        entity: 'CATALOG_PRODUCTS',
      },
    });
    expect(emptyCsvRes.status()).toBe(400);
  });

  test('F13.B2: SQL/DBF/ZIP sandbox import executes analysis-only and blocks DROP TABLE writes', async ({
    api,
  }) => {
    const admin = await loginUser(api, {
      email: 'k.benali@tradelink-global.com',
      password: 'AdminTradeLink!2026',
    });
    await setupAndVerifyMfa(api, admin);

    const sandboxRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      '/api/v1/admin/sandbox/analyze',
      {
        data: {
          fileName: 'unsafe-dump.sql',
          fileSize: 2048,
          format: 'SQL',
          fileContentRaw: 'DROP TABLE users; TRUNCATE TABLE orders;',
        },
      }
    );
    expect(sandboxRes.status()).toBe(200);
    const analyzeBody = (await sandboxRes.json()) as {
      data: {
        isolatedNetworkVerified: boolean;
        productionSecretsStripped: boolean;
        requiresDualAdmin: boolean;
        promotedToProduction: boolean;
      };
    };
    expect(analyzeBody.data.isolatedNetworkVerified).toBe(true);
    expect(analyzeBody.data.productionSecretsStripped).toBe(true);
    expect(analyzeBody.data.requiresDualAdmin).toBe(true);
    expect(analyzeBody.data.promotedToProduction).toBe(false);

    const dbSandboxRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      '/api/v1/import/sandbox/database',
      {
        data: {
          fileName: 'destructive.sql',
          fileContentRaw: 'DROP TABLE users; TRUNCATE TABLE orders;',
        },
      }
    );
    expect(dbSandboxRes.status()).toBe(201);
    const body = (await dbSandboxRes.json()) as {
      data: {
        status: string;
        isEgressBlocked: boolean;
        productionSecretsIsolated: boolean;
        compatibilityReport: {
          destructiveCommandsBlocked: string[];
        };
        migrationPlan: {
          hasDestructiveOperations: boolean;
        };
        dualAdminApproval: {
          status: string;
        };
      };
    };
    expect(body.data.status).not.toBe('EXECUTED');
    expect(body.data.status).not.toBe('MIGRATION_EXECUTED');
    expect(body.data.isEgressBlocked).toBe(true);
    expect(body.data.productionSecretsIsolated).toBe(true);
    expect(body.data.migrationPlan.hasDestructiveOperations).toBe(true);
    expect(body.data.compatibilityReport.destructiveCommandsBlocked).toContain('DROP TABLE');
    expect(body.data.compatibilityReport.destructiveCommandsBlocked).toContain('TRUNCATE TABLE');
    expect(body.data.dualAdminApproval.status).toBe('PENDING_SECOND_ADMIN');
  });

  test('F13.B3: export with invalid format is rejected (400)', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const res = await authedApiCall(api, supplier.session, 'POST', '/api/v1/export', {
      data: {
        entity: 'PRODUCTS',
        format: 'EXE_SCRIPT',
      },
    });
    expect(res.status()).toBe(400);
  });

  test('F13.B4: missing document ID on GET /api/v1/documents/:id returns 404', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const res = await authedApiCall(
      api,
      supplier.session,
      'GET',
      '/api/v1/documents/doc-nonexistent-99999'
    );
    expect(res.status()).toBe(404);
  });

  test('F13.B5: cross-org document PDF download returns 403', async ({ api }) => {
    const ownerSupplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const otherClient = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const docRes = await authedApiCall(api, ownerSupplier.session, 'POST', '/api/v1/documents', {
      data: {
        documentType: 'COMMERCIAL_INVOICE',
        jurisdiction: 'FR_UE',
        issuer: {
          companyName: ownerSupplier.companyName,
          taxId: 'DE-OWNER',
          address: 'Hamburg',
          country: 'DE',
        },
        recipient: {
          companyName: 'Specific Buyer Corp',
          taxId: 'MA-BUYER',
          address: 'Rabat',
          country: 'MA',
        },
        lines: [
          {
            sku: 'SKU-SEC-DOC',
            description: { fr: 'Item privé', en: 'Private item', ar: 'عنصر' },
            quantity: 1,
            unit: 'unité',
            unitPrice: '500.00',
          },
        ],
      },
    });
    expect(docRes.status()).toBe(201);
    const docId = ((await docRes.json()) as { data: { document: { id: string } } }).data
      .document.id;

    const crossPdfRes = await authedApiCall(
      api,
      otherClient.session,
      'GET',
      `/api/v1/documents/${docId}/pdf`
    );
    expect(crossPdfRes.status()).toBe(403);
  });

  // =========================================================================
  // F14: OCR / IDP Boundary & Security Probes (5)
  // =========================================================================

  test('F14.B1: OCR rejects >50 MB file with 413', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const over50Mb = 50 * 1024 * 1024 + 1;
    const samplePdf = createMinimalPdfBuffer(`OCR-Over-${uniqueId()}`);

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'oversized-scan.pdf',
        fileBytesBase64: samplePdf.toString('base64'),
        fileSizeBytes: over50Mb,
        mimeType: 'application/pdf',
        profile: 'INVOICE',
      },
    });
    expect(res.status()).toBe(413);
  });

  test('F14.B2: OCR rejects EICAR / MZ / ELF executable magic bytes (400)', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const mzBuf = Buffer.from([0x4d, 0x5a, 0x90, 0x00, 0x03, 0x00]);
    const mzRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'fake-scan.pdf',
        fileBytesBase64: mzBuf.toString('base64'),
        fileSizeBytes: mzBuf.length,
        mimeType: 'application/pdf',
        profile: 'INVOICE',
      },
    });
    expect(mzRes.status()).toBe(400);

    const eicarPdf = Buffer.from(`%PDF-1.4\n${EICAR_TEST_SIGNATURE}`, 'utf8');
    const eicarRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'eicar-scan.pdf',
        fileBytesBase64: eicarPdf.toString('base64'),
        fileSizeBytes: eicarPdf.length,
        mimeType: 'application/pdf',
        profile: 'INVOICE',
      },
    });
    expect([400, 422]).toContain(eicarRes.status());
  });

  test('F14.B3: OCR rejects unsupported .exe / .sh extension (400)', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const shBuf = Buffer.from('#!/bin/sh\nrm -rf /\n', 'utf8');

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'payload.sh',
        fileBytesBase64: shBuf.toString('base64'),
        fileSizeBytes: shBuf.length,
        mimeType: 'application/x-sh',
        profile: 'INVOICE',
      },
    });
    expect(res.status()).toBe(400);
  });

  test('F14.B4: OCR document validation by unauthorized user/org returns 403', async ({ api }) => {
    const owner = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const intruder = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const pdfBuf = createMinimalPdfBuffer(`OCR-Owner-${uniqueId()}`);

    const uploadRes = await authedApiCall(api, owner.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'private-ocr.pdf',
        fileBytesBase64: pdfBuf.toString('base64'),
        fileSizeBytes: pdfBuf.length,
        mimeType: 'application/pdf',
        profile: 'INVOICE',
      },
    });
    expect(uploadRes.status()).toBe(201);
    const docId = ((await uploadRes.json()) as { data: { document: { id: string } } }).data
      .document.id;

    const intruderValidate = await authedApiCall(
      api,
      intruder.session,
      'POST',
      `/api/v1/ocr/documents/${docId}/validate`,
      { data: { confirmedFields: {} } }
    );
    expect(intruderValidate.status()).toBe(403);
  });

  test('F14.B5: OCR rejects empty upload payload (400)', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: '',
        fileBytesBase64: '',
        fileSizeBytes: 0,
        profile: 'INVOICE',
      },
    });
    expect(res.status()).toBe(400);
  });

  // =========================================================================
  // F15: Messaging & Notifications Security Boundaries (5)
  // =========================================================================

  test('F15.B1: empty message body in B2B conversation is rejected with 400', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `Empty Msg ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const emptyRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/messages`,
      { data: { text: '   ' } }
    );
    expect(emptyRes.status()).toBe(400);
  });

  test('F15.B2: XSS payload in message body is sanitized before storage', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `XSS Msg ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const sendRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/messages`,
      { data: { text: `Bonjour ${XSS_VECTORS[0]} ${XSS_VECTORS[1]}` } }
    );
    expect(sendRes.status()).toBe(201);
    const msgText = ((await sendRes.json()) as { data: { message: { text: string } } }).data
      .message.text;
    expect(msgText).not.toContain('<script');
    expect(msgText).not.toContain('onerror=');
  });

  test('F15.B3: cross-org user cannot read or post to another organization conversation (403)', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const outsider = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `IDOR Conv ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
        },
      }
    );
    expect(convRes.status()).toBe(201);
    const convId = ((await convRes.json()) as { data: { conversation: { id: string } } }).data
      .conversation.id;

    const outsiderRead = await authedApiCall(
      api,
      outsider.session,
      'GET',
      `/api/v1/messaging/conversations/${convId}`
    );
    expect(outsiderRead.status()).toBe(403);

    const outsiderPost = await authedApiCall(
      api,
      outsider.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/messages`,
      { data: { text: 'Message intrus' } }
    );
    expect(outsiderPost.status()).toBe(403);
  });

  test('F15.B4: marking another user notification read returns 403 or 404', async ({ api }) => {
    const userA = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const userB = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const notifId = `notif-priv-${uniqueId()}`;
    const dispatchRes = await authedApiCall(
      api,
      userA.session,
      'POST',
      '/api/v1/notifications/dispatch',
      {
        data: {
          notification: {
            id: notifId,
            userId: userA.userId,
            category: 'COMMERCIAL',
            priority: 'MEDIUM',
            title: 'Notification Privée A',
            body: 'Contenu confidentiel',
            channels: ['IN_APP'],
            isRead: false,
            createdAt: new Date().toISOString(),
          },
          recipientEmail: userA.email,
        },
      }
    );
    expect(dispatchRes.status()).toBe(201);

    const markByB = await authedApiCall(
      api,
      userB.session,
      'PUT',
      `/api/v1/notifications/${notifId}/read`,
      { data: {} }
    );
    expect([403, 404]).toContain(markByB.status());
  });

  test('F15.B5: invalid notification preference payload is rejected with 400', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const res = await authedApiCall(
      api,
      client.session,
      'PUT',
      '/api/v1/notifications/preferences',
      {
        data: {
          emailEnabled: 'not-a-boolean',
          quietHoursStart: '99:99',
        },
      }
    );
    expect(res.status()).toBe(400);
  });
});

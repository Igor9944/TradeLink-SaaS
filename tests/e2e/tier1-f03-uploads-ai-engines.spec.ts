import { expect, test } from './fixtures/test.fixture';
import { authedApiCall, extractPdfBufferFromResponse } from './helpers/api-client';
import { registerVerifyAndLogin } from './helpers/auth-fixtures';
import {
  createMinimalPdfBuffer,
  createMinimalPngBuffer,
  createOversizedBuffer,
  uniqueId,
} from './helpers/test-data';

function createMinimalTiffBuffer(tag = 'e2e'): Buffer {
  // Little-endian TIFF header: II*\0 + IFD offset 8 + tag bytes
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
  const payload = Buffer.from(`TradeLink TIFF OCR ${tag}`, 'utf8');
  return Buffer.concat([header, payload]);
}

function createMinimalBmpBuffer(tag = 'e2e'): Buffer {
  // BMP signature 'BM' + 12-byte DIB header stub + unique payload
  const header = Buffer.alloc(14, 0);
  header[0] = 0x42;
  header[1] = 0x4d;
  header.writeUInt32LE(32, 2);
  const payload = Buffer.from(`TradeLink BMP OCR ${tag}`, 'utf8');
  return Buffer.concat([header, payload]);
}

test.describe('Tier 1 — F6 (Uploads 50MB/AV), F7 (Room Live), F8 (Gemini Copilot), F13 (Docs/Import/Export), F14 (OCR/IDP) & F15 (Messaging/Notifications)', () => {
  // =========================================================================
  // F6: Uploads (50 MB), ClamAV & Messaging Attachments (5)
  // =========================================================================

  test('F6.1: upload valid PDF and PNG attachments in B2B messaging returns clean metadata', async ({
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
          title: `Négociation Pièces Jointes ${uniqueId()}`,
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

    const pdfBuf = createMinimalPdfBuffer(`Attachment-${uniqueId()}`);
    const pdfUpload = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'bon-commande.pdf',
          fileSizeBytes: pdfBuf.length,
          mimeType: 'application/pdf',
          base64Data: pdfBuf.toString('base64'),
        },
      }
    );
    expect(pdfUpload.status()).toBe(201);
    const pdfAtt = ((await pdfUpload.json()) as {
      data: { attachment: { id: string; fileName: string; sha256: string } };
    }).data.attachment;
    expect(pdfAtt.id).toBeTruthy();
    expect(pdfAtt.fileName).toBe('bon-commande.pdf');
    expect(pdfAtt.sha256).toMatch(/^[a-f0-9]{64}$/);

    const pngBuf = createMinimalPngBuffer();
    const pngUpload = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'emballage.png',
          fileSizeBytes: pngBuf.length,
          mimeType: 'image/png',
          base64Data: pngBuf.toString('base64'),
        },
      }
    );
    expect(pngUpload.status()).toBe(201);
  });

  test('F6.2: download messaging attachment via signed GET /api/v1/messaging/attachments/:id/download', async ({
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
          title: `Signed Download ${uniqueId()}`,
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

    const pdfBuf = createMinimalPdfBuffer(`SignedDL-${uniqueId()}`);
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'certificat-origine.pdf',
          fileSizeBytes: pdfBuf.length,
          mimeType: 'application/pdf',
          base64Data: pdfBuf.toString('base64'),
        },
      }
    );
    expect(uploadRes.status()).toBe(201);
    const att = ((await uploadRes.json()) as {
      data: { attachment: { id: string; presignedDownloadUrl?: string } };
    }).data.attachment;

    const downloadPath =
      att.presignedDownloadUrl && att.presignedDownloadUrl.startsWith('/api/v1/')
        ? att.presignedDownloadUrl
        : `/api/v1/messaging/attachments/${att.id}/download`;

    const downloadRes = await authedApiCall(api, supplier.session, 'GET', downloadPath);
    expect(downloadRes.status()).toBe(200);
  });

  test('F6.3: upload > 15 MB and <= 50 MB (16 MB PDF) succeeds under 50 MB limit', async ({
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
          title: `Large Upload 16MB ${uniqueId()}`,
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

    // 16 MB buffer (> old 10/15 MB cap, <= 50 MB new cap)
    const sixteenMb = 16 * 1024 * 1024;
    const largePdf = createOversizedBuffer(sixteenMb);
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'dossier-technique-16mb.pdf',
          fileSizeBytes: sixteenMb,
          mimeType: 'application/pdf',
          base64Data: largePdf.toString('base64'),
        },
      }
    );
    expect(uploadRes.status()).toBe(201);
    const att = ((await uploadRes.json()) as {
      data: { attachment: { fileSizeBytes: number; virusScanStatus: string } };
    }).data.attachment;
    expect(att.fileSizeBytes).toBe(sixteenMb);
    expect(att.virusScanStatus).toBe('CLEAN');
  });

  test('F6.4: attachment metadata records CLEAN antivirus scan status and SHA-256 digest', async ({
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
          title: `AV Status ${uniqueId()}`,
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

    const pdfBuf = createMinimalPdfBuffer(`CleanScan-${uniqueId()}`);
    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'clean-spec.pdf',
          fileSizeBytes: pdfBuf.length,
          mimeType: 'application/pdf',
          base64Data: pdfBuf.toString('base64'),
        },
      }
    );
    expect(uploadRes.status()).toBe(201);
    const att = ((await uploadRes.json()) as {
      data: { attachment: { virusScanStatus: string; sha256: string; expiresAt: string } };
    }).data.attachment;
    expect(att.virusScanStatus).toBe('CLEAN');
    expect(att.sha256).toHaveLength(64);
    expect(new Date(att.expiresAt).getTime()).toBeGreaterThan(Date.now());
  });

  test('F6.5: attachment upload and download restricted to conversation participants (403 otherwise)', async ({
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
          title: `Private Attachment ${uniqueId()}`,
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

    const pdfBuf = createMinimalPdfBuffer(`Restricted-${uniqueId()}`);
    const outsiderUpload = await authedApiCall(
      api,
      outsider.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'intruder.pdf',
          fileSizeBytes: pdfBuf.length,
          mimeType: 'application/pdf',
          base64Data: pdfBuf.toString('base64'),
        },
      }
    );
    expect(outsiderUpload.status()).toBe(403);

    const ownerUpload = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/messaging/conversations/${convId}/attachments`,
      {
        data: {
          fileName: 'private-doc.pdf',
          fileSizeBytes: pdfBuf.length,
          mimeType: 'application/pdf',
          base64Data: pdfBuf.toString('base64'),
        },
      }
    );
    expect(ownerUpload.status()).toBe(201);
    const attId = ((await ownerUpload.json()) as { data: { attachment: { id: string } } }).data
      .attachment.id;

    const outsiderDownload = await authedApiCall(
      api,
      outsider.session,
      'GET',
      `/api/v1/messaging/attachments/${attId}/download`
    );
    expect(outsiderDownload.status()).toBe(403);
  });

  // =========================================================================
  // F7: Room Live & Google Meet Integration (5)
  // =========================================================================

  test('F7.1: FOURNISSEUR creates Room Live via POST /api/v1/rooms cleanly', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const createRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/rooms', {
      data: {
        title: `Revue Contrat Fournisseur ${uniqueId()}`,
        scheduledAt: '2026-12-01 10:00',
        isImmediate: true,
        hasWaitingRoom: true,
      },
    });
    expect(createRes.status()).toBe(201);
    const room = ((await createRes.json()) as {
      data: { id: string; roomCode: string; status: string; securityToken: string };
    }).data;

    expect(room.id).toBeTruthy();
    expect(room.roomCode).toMatch(/^RM-LIVE-/);
    expect(room.status).toBe('LIVE');
    expect(room.securityToken).toBeTruthy();
  });

  test('F7.2: CLIENT receives 403 CLIENT_ROOM_CREATION_FORBIDDEN when creating a room', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/rooms', {
      data: { title: 'Tentative Client Non Autorisée' },
    });
    expect(res.status()).toBe(403);
    const body = (await res.json()) as { success: boolean; error: { code: string } };
    expect(body.success).toBe(false);
    expect(body.error.code).toBe('CLIENT_ROOM_CREATION_FORBIDDEN');
  });

  test('F7.3: host admits participant from waiting lobby via POST /api/v1/rooms/:id/lobby/admit', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const createRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/rooms', {
      data: {
        title: `Lobby Room ${uniqueId()}`,
        hasWaitingRoom: true,
        isPrivate: true,
        allowedUserIds: [supplier.userId, client.userId],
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
    const joinData = ((await joinRes.json()) as {
      data: { participantStatus: string; participant: { id: string } };
    }).data;
    expect(joinData.participantStatus).toBe('WAITING_ROOM');

    const admitRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/rooms/${roomId}/lobby/admit`,
      { data: { participantId: joinData.participant.id } }
    );
    expect(admitRes.status()).toBe(200);
    const admitData = ((await admitRes.json()) as { data: { admitted: boolean } }).data;
    expect(admitData.admitted).toBe(true);
  });

  test('F7.4: host shares document and generates AI summary on Room Live', async ({ api }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const createRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/rooms', {
      data: {
        title: `Docs & Summary Room ${uniqueId()}`,
        isImmediate: true,
      },
    });
    expect(createRes.status()).toBe(201);
    const roomId = ((await createRes.json()) as { data: { id: string } }).data.id;

    const shareRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/rooms/${roomId}/documents`,
      {
        data: {
          document: {
            id: `doc-room-${uniqueId()}`,
            title: 'Devis Chiffré CIP Tanger.pdf',
            type: 'QUOTE',
          },
        },
      }
    );
    expect(shareRes.status()).toBe(200);

    const summaryRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/rooms/${roomId}/ai-summary`,
      {
        data: { locale: 'fr' },
      }
    );
    expect(summaryRes.status()).toBe(200);
    const summaryJson = (await summaryRes.json()) as {
      success: boolean;
      data: { language: string; summary?: string };
    };
    expect(summaryJson.success).toBe(true);
    expect(summaryJson.data.language).toBe('fr');
  });

  test('F7.5: /room/:id browser page renders room session controls cleanly', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/room/RM-LIVE-2026');
    await expect(page.locator('h1, h2').first()).toBeVisible();
    await assertCleanPage(page);
  });

  // =========================================================================
  // F8: Assistant IA (Gemini Exclusif) (5)
  // =========================================================================

  test('F8.1: GET /api/v1/copilot/config returns Gemini-only provider (GOOGLE_GEMINI)', async ({
    api,
  }) => {
    const res = await api.get('/api/v1/copilot/config');
    expect(res.status()).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: {
        models: Array<{ id: string; provider: string }>;
        supportedFormats: string[];
      };
    };
    expect(body.success).toBe(true);
    expect(body.data.models.length).toBeGreaterThanOrEqual(2);
    for (const model of body.data.models) {
      expect(model.provider).toBe('GOOGLE_GEMINI');
      expect(model.id).not.toMatch(/gpt|claude|ollama/i);
    }
  });

  test('F8.2: POST /api/v1/copilot/chat responds cleanly or reports "assistant désactivé" fail-safe', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const res = await authedApiCall(api, client.session, 'POST', '/api/v1/copilot/chat', {
      data: {
        message: 'Quels documents sont requis pour le KYC Client ?',
        modelId: 'gemini-1.5-flash',
        context: { currentPath: '/client/kyc', locale: 'fr' },
      },
    });
    expect(res.status()).toBe(200);

    const body = (await res.json()) as {
      success: boolean;
      data: {
        thread: { id: string; modelId: string };
        assistantMessage: { text: string; modelUsed?: string };
      };
    };
    expect(body.success).toBe(true);
    expect(body.data.thread.id).toBeTruthy();
    expect(body.data.assistantMessage.text.length).toBeGreaterThan(5);
  });

  test('F8.3: POST /api/v1/copilot/summarize-document summarizes valid attachment safely', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const res = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/copilot/summarize-document',
      {
        data: {
          name: 'facture-export-ma.pdf',
          size: 204800,
          mimeType: 'application/pdf',
        },
      }
    );
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { ok: boolean; summary: string };
    };
    expect(body.success).toBe(true);
    expect(body.data.ok).toBe(true);
    expect(body.data.summary.length).toBeGreaterThan(10);
  });

  test('F8.4: copilot conversation history CRUD (GET list, GET :id, DELETE :id)', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const chatRes = await authedApiCall(api, client.session, 'POST', '/api/v1/copilot/chat', {
      data: { message: 'Comment suivre une commande en cours ?' },
    });
    expect(chatRes.status()).toBe(200);
    const threadId = ((await chatRes.json()) as { data: { thread: { id: string } } }).data.thread
      .id;

    const listRes = await authedApiCall(
      api,
      client.session,
      'GET',
      '/api/v1/copilot/conversations'
    );
    expect(listRes.status()).toBe(200);
    const listJson = (await listRes.json()) as {
      data: { conversations: Array<{ id: string }> };
    };
    expect(listJson.data.conversations.some((c) => c.id === threadId)).toBe(true);

    const getRes = await authedApiCall(
      api,
      client.session,
      'GET',
      `/api/v1/copilot/conversations/${threadId}`
    );
    expect(getRes.status()).toBe(200);

    const delRes = await authedApiCall(
      api,
      client.session,
      'DELETE',
      `/api/v1/copilot/conversations/${threadId}`
    );
    expect(delRes.status()).toBe(200);

    const afterDelRes = await authedApiCall(
      api,
      client.session,
      'GET',
      `/api/v1/copilot/conversations/${threadId}`
    );
    expect(afterDelRes.status()).toBe(404);
  });

  test('F8.5: browser AI Copilot floating widget opens and closes without error', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    const openBtn = page.getByRole('button', { name: /Ouvrir l’assistant IA TradeLink/i });
    await expect(openBtn).toBeVisible();
    await openBtn.click();

    await expect(page.getByText(/Assistant IA TRADELINK Copilot/i)).toBeVisible();
    const closeBtn = page.getByRole('button', { name: /Fermer l’assistant IA/i }).first();
    await closeBtn.click();

    await assertCleanPage(page);
  });

  // =========================================================================
  // F13: Documents Commerciaux, PDF Binaire, Import & Export (5)
  // =========================================================================

  test('F13.1: POST /api/v1/documents creates a commercial document with SHA-256 seal', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const res = await authedApiCall(api, supplier.session, 'POST', '/api/v1/documents', {
      data: {
        documentType: 'COMMERCIAL_INVOICE',
        jurisdiction: 'FR_UE',
        issuer: {
          companyName: supplier.companyName,
          taxId: 'DE-998877665',
          registrationNumber: 'DE-HRB-884120',
          address: 'Am Sandtorkai 54, Hamburg',
          country: 'DE',
        },
        recipient: {
          companyName: 'Atlas Import SARL',
          taxId: 'MA-ICE-002849100',
          registrationNumber: 'MA-RC-112233',
          address: 'Port Tanger Med',
          country: 'MA',
        },
        lines: [
          {
            sku: 'SKU-DOC-01',
            description: { fr: 'Compresseur Industriel', en: 'Industrial Compressor', ar: 'ضاغط' },
            quantity: 2,
            unit: 'unité',
            unitPrice: '1500.00',
            taxRatePct: '20.00',
          },
        ],
        currency: 'EUR',
      },
    });
    expect(res.status()).toBe(201);
    const body = (await res.json()) as {
      data: { document: { id: string; documentNumber: string; totalTtc: string } };
    };
    expect(body.data.document.id).toBeTruthy();
    expect(body.data.document.documentNumber).toMatch(/^FAC-FR-/);
    expect(Number(body.data.document.totalTtc)).toBeGreaterThan(0);
  });

  test('F13.2: GET /api/v1/documents/:id/pdf returns real binary PDF starting with %PDF-', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const createRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/documents', {
      data: {
        documentType: 'COMMERCIAL_INVOICE',
        jurisdiction: 'MA',
        issuer: {
          companyName: supplier.companyName,
          taxId: 'DE-998877665',
          address: 'Hamburg',
          country: 'DE',
        },
        recipient: {
          companyName: 'Client Maroc SARL',
          taxId: 'MA-ICE-123456',
          address: 'Casablanca',
          country: 'MA',
        },
        lines: [
          {
            sku: 'SKU-PDF-01',
            description: { fr: 'Groupe Froid', en: 'Cooling Unit', ar: 'وحدة تبريد' },
            quantity: 1,
            unit: 'unité',
            unitPrice: '2000.00',
          },
        ],
      },
    });
    expect(createRes.status()).toBe(201);
    const docId = ((await createRes.json()) as { data: { document: { id: string } } }).data
      .document.id;

    const pdfRes = await authedApiCall(
      api,
      supplier.session,
      'GET',
      `/api/v1/documents/${docId}/pdf`
    );
    expect(pdfRes.status()).toBe(200);
    const pdfBuf = await extractPdfBufferFromResponse(pdfRes);
    expect(pdfBuf.length).toBeGreaterThan(100);
    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');
  });

  test('F13.3: POST /api/v1/export exports products in CSV, JSON, and PDF formats cleanly', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku: `EXP-SKU-${uniqueId().toUpperCase()}`,
        category: 'INDUSTRIAL_EQUIPMENT',
        name: { fr: 'Module Export B2B', en: 'Export Module B2B', ar: 'وحدة تصدير' },
        description: { fr: 'Produit test export', en: 'Export test product', ar: 'اختبار' },
        unitPrice: '450.00',
        currency: 'EUR',
        unit: 'unité',
        stockAvailable: 10,
        originCountry: 'FR',
        incoterm: 'EXW',
        leadTimeDays: 3,
      },
    });
    expect(prodRes.status()).toBe(201);

    const csvRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/export', {
      data: {
        entity: 'PRODUCTS',
        format: 'CSV',
        preventFormulaInjection: true,
      },
    });
    expect(csvRes.status()).toBe(200);
    const csvJson = (await csvRes.json()) as {
      data: {
        fileName: string;
        mimeType: string;
        sha256: string;
        rowsCount: number;
        content: string;
      };
    };
    expect(csvJson.data.fileName).toMatch(/\.csv$/i);
    expect(csvJson.data.mimeType).toContain('text/csv');
    expect(csvJson.data.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(csvJson.data.rowsCount).toBeGreaterThanOrEqual(1);

    const jsonRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/export', {
      data: {
        entity: 'PRODUCTS',
        format: 'JSON',
      },
    });
    expect(jsonRes.status()).toBe(200);
    const jsonBody = (await jsonRes.json()) as {
      data: {
        fileName: string;
        mimeType: string;
        sha256: string;
        rowsCount: number;
      };
    };
    expect(jsonBody.data.fileName).toMatch(/\.json$/i);
    expect(jsonBody.data.mimeType).toContain('application/json');
    expect(jsonBody.data.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(jsonBody.data.rowsCount).toBeGreaterThanOrEqual(1);

    const pdfExportRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/export', {
      data: {
        entity: 'PRODUCTS',
        format: 'PDF',
      },
    });
    expect(pdfExportRes.status()).toBe(200);
    const pdfExportBody = (await pdfExportRes.json()) as {
      data: {
        fileName: string;
        mimeType: string;
        sha256: string;
        rowsCount: number;
        content: string;
      };
    };
    expect(pdfExportBody.data.fileName).toMatch(/\.pdf$/i);
    expect(pdfExportBody.data.mimeType).toContain('application/pdf');
    expect(pdfExportBody.data.sha256).toMatch(/^[a-f0-9]{64}$/);
    expect(pdfExportBody.data.rowsCount).toBeGreaterThanOrEqual(1);
    expect(pdfExportBody.data.content.startsWith('%PDF-')).toBe(true);
  });

  test('F13.4: POST /api/v1/import/upload + identify + validate CSV succeeds', async ({
    api,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const csvContent = 'sku,nom,prix,stock\nIMP-001,Compresseur Pro,1200.00,15\n';

    const uploadRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/import/upload', {
      data: {
        fileName: 'catalogue-fournisseur.csv',
        fileSize: Buffer.byteLength(csvContent, 'utf8'),
        fileContentRaw: csvContent,
        entity: 'CATALOG_PRODUCTS',
      },
    });
    expect(uploadRes.status()).toBe(201);
    const job = ((await uploadRes.json()) as { data: { id: string; format: string } }).data;
    expect(job.id).toBeTruthy();

    const identifyRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/import/${job.id}/identify`,
      { data: {} }
    );
    expect(identifyRes.status()).toBe(200);

    const validateRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/import/${job.id}/validate`,
      { data: {} }
    );
    expect(validateRes.status()).toBe(200);
  });

  test('F13.5: GET /api/v1/documents/jurisdictions returns tax jurisdiction rules', async ({
    api,
  }) => {
    const res = await api.get('/api/v1/documents/jurisdictions');
    expect(res.status()).toBe(200);
    const body = (await res.json()) as {
      success: boolean;
      data: { jurisdictions: Record<string, { code: string; currency: string }> };
    };
    expect(body.success).toBe(true);
    expect(body.data.jurisdictions.FR_UE).toBeTruthy();
    expect(body.data.jurisdictions.MA).toBeTruthy();
    expect(body.data.jurisdictions.MA.currency).toBe('MAD');
  });

  // =========================================================================
  // F14: OCR / IDP (PDF/PNG/TIFF/BMP, 50 MB, Extraction & Validation) (5)
  // =========================================================================

  test('F14.1: POST /api/v1/ocr/upload accepts valid PDF and PNG documents', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const pdfBuf = createMinimalPdfBuffer(`OCR-PDF-${uniqueId()}`);
    const pdfRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'facture-f14.pdf',
        fileBytesBase64: pdfBuf.toString('base64'),
        fileSizeBytes: pdfBuf.length,
        mimeType: 'application/pdf',
        profile: 'INVOICE',
      },
    });
    expect(pdfRes.status()).toBe(201);

    const uniquePng = Buffer.concat([createMinimalPngBuffer(), Buffer.from(uniqueId(), 'utf8')]);
    const pngRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'scan-f14.png',
        fileBytesBase64: uniquePng.toString('base64'),
        fileSizeBytes: uniquePng.length,
        mimeType: 'image/png',
        profile: 'INVOICE',
      },
    });
    expect(pngRes.status()).toBe(201);
  });

  test('F14.2: POST /api/v1/ocr/upload accepts TIFF and BMP images', async ({ api }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const tiffBuf = createMinimalTiffBuffer(uniqueId('tiff'));
    const tiffRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'cmr-scan.tiff',
        fileBytesBase64: tiffBuf.toString('base64'),
        fileSizeBytes: tiffBuf.length,
        mimeType: 'image/tiff',
        profile: 'TRANSPORT_CMR',
      },
    });
    expect(tiffRes.status()).toBe(201);

    const bmpBuf = createMinimalBmpBuffer(uniqueId('bmp'));
    const bmpRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'kyc-patente.bmp',
        fileBytesBase64: bmpBuf.toString('base64'),
        fileSizeBytes: bmpBuf.length,
        mimeType: 'image/bmp',
        profile: 'KYC',
      },
    });
    expect(bmpRes.status()).toBe(201);
  });

  test('F14.3: GET /api/v1/ocr/documents and :id list and detail extracted fields', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const pdfBuf = createMinimalPdfBuffer(`OCR-List-${uniqueId()}`);

    const uploadRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'invoice-list.pdf',
        fileBytesBase64: pdfBuf.toString('base64'),
        fileSizeBytes: pdfBuf.length,
        mimeType: 'application/pdf',
        profile: 'INVOICE',
      },
    });
    expect(uploadRes.status()).toBe(201);
    const docId = ((await uploadRes.json()) as { data: { document: { id: string } } }).data
      .document.id;

    const listRes = await authedApiCall(api, client.session, 'GET', '/api/v1/ocr/documents');
    expect(listRes.status()).toBe(200);
    const docs = ((await listRes.json()) as { data: Array<{ id: string }> }).data;
    expect(docs.some((d) => d.id === docId)).toBe(true);

    const detailRes = await authedApiCall(
      api,
      client.session,
      'GET',
      `/api/v1/ocr/documents/${docId}`
    );
    expect(detailRes.status()).toBe(200);
    const detail = ((await detailRes.json()) as {
      data: { id: string; fields: Array<{ key: string }> };
    }).data;
    expect(detail.id).toBe(docId);
    expect(Array.isArray(detail.fields)).toBe(true);
  });

  test('F14.4: PUT /api/v1/ocr/documents/:id/fields and POST .../validate complete human review', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const pdfBuf = createMinimalPdfBuffer(`OCR-Validate-${uniqueId()}`);

    const uploadRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: 'invoice-validate.pdf',
        fileBytesBase64: pdfBuf.toString('base64'),
        fileSizeBytes: pdfBuf.length,
        mimeType: 'application/pdf',
        profile: 'INVOICE',
      },
    });
    expect(uploadRes.status()).toBe(201);
    const doc = ((await uploadRes.json()) as {
      data: { document: { id: string; fields: Array<{ key: string }> } };
    }).data.document;

    const fieldKey = doc.fields[0]?.key || 'invoiceNumber';
    const editRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      `/api/v1/ocr/documents/${doc.id}/fields`,
      {
        data: {
          fieldKey,
          newValue: 'FAC-2026-CORRECTED',
          reason: 'Vérification manuelle E2E',
        },
      }
    );
    expect(editRes.status()).toBe(200);

    const validateRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/ocr/documents/${doc.id}/validate`,
      {
        data: {
          confirmedFields: { [fieldKey]: 'FAC-2026-CORRECTED' },
        },
      }
    );
    expect(validateRes.status()).toBe(200);
  });

  test('F14.5: /ocr-idp browser page renders uploader supporting 50 MB and TIFF/BMP', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/ocr-idp');
    await expect(page.getByRole('heading', { name: /Studio OCR \/ IDP/i })).toBeVisible();

    const uploadTab = page.getByRole('button', { name: /Téléversement Sécurisé/i });
    await uploadTab.click();

    await expect(page.getByText(/50\s*(Mo|MB)/i)).toBeVisible();
    await expect(page.getByText(/TIFF/i)).toBeVisible();
    await expect(page.getByText(/BMP/i)).toBeVisible();

    await assertCleanPage(page);
  });

  // =========================================================================
  // F15: Messagerie B2B & Notifications (5)
  // =========================================================================

  test('F15.1: POST /api/v1/messaging/conversations creates a B2B conversation', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });

    const res = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `Suivi Devis ${uniqueId()}`,
          participants: [
            { id: client.userId, name: client.email, role: 'CLIENT', email: client.email },
            { id: supplier.userId, name: supplier.email, role: 'FOURNISSEUR', email: supplier.email },
          ],
          relatedEntityType: 'QUOTE',
        },
      }
    );
    expect(res.status()).toBe(201);
    const conv = ((await res.json()) as { data: { conversation: { id: string; title: string } } })
      .data.conversation;
    expect(conv.id).toBeTruthy();
    expect(conv.title).toContain('Suivi Devis');
  });

  test('F15.2: send message in conversation and mark conversation as read', async ({ api }) => {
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
          title: `Chat E2E ${uniqueId()}`,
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
      {
        data: { text: 'Bonjour, merci de confirmer la disponibilité du lot.' },
      }
    );
    expect(sendRes.status()).toBe(201);

    const readRes = await authedApiCall(
      api,
      supplier.session,
      'PUT',
      `/api/v1/messaging/conversations/${convId}/read`,
      { data: {} }
    );
    expect(readRes.status()).toBe(200);
  });

  test('F15.3: GET /api/v1/messaging/conversations/:id/search finds matching messages', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const marker = `INCOTERM-${uniqueId().toUpperCase()}`;

    const convRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/messaging/conversations',
      {
        data: {
          type: 'DIRECT',
          title: `Search Chat ${uniqueId()}`,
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
      {
        data: { text: `Livraison demandée sous ${marker} port Tanger Med.` },
      }
    );
    expect(sendRes.status()).toBe(201);

    const searchRes = await authedApiCall(
      api,
      supplier.session,
      'GET',
      `/api/v1/messaging/conversations/${convId}/search`,
      { params: { q: marker } }
    );
    expect(searchRes.status()).toBe(200);
    const searchJson = (await searchRes.json()) as {
      data: { messages: Array<{ text: string }>; total: number };
    };
    expect(searchJson.data.total).toBeGreaterThanOrEqual(1);
    expect(searchJson.data.messages[0].text).toContain(marker);
  });

  test('F15.4: GET /api/v1/notifications lists notifications and PUT .../read-all marks all read', async ({
    api,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const dispatchRes = await authedApiCall(
      api,
      client.session,
      'POST',
      '/api/v1/notifications/dispatch',
      {
        data: {
          notification: {
            id: `notif-${uniqueId()}`,
            userId: client.userId,
            category: 'COMMERCIAL',
            priority: 'HIGH',
            title: 'Nouvelle cotation disponible',
            body: 'Un fournisseur a répondu à votre demande.',
            channels: ['IN_APP'],
            isRead: false,
            createdAt: new Date().toISOString(),
          },
          recipientEmail: client.email,
        },
      }
    );
    expect(dispatchRes.status()).toBe(201);

    const listRes = await authedApiCall(api, client.session, 'GET', '/api/v1/notifications');
    expect(listRes.status()).toBe(200);
    const listJson = (await listRes.json()) as {
      data: { notifications: Array<{ id: string; isRead: boolean }>; total: number };
    };
    expect(listJson.data.total).toBeGreaterThanOrEqual(1);

    const readAllRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      '/api/v1/notifications/read-all',
      { data: {} }
    );
    expect(readAllRes.status()).toBe(200);
  });

  test('F15.5: PUT /api/v1/notifications/preferences updates preferences and /notifications renders cleanly', async ({
    api,
    page,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const updateRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      '/api/v1/notifications/preferences',
      {
        data: {
          emailEnabled: true,
          smsEnabled: false,
          inAppEnabled: true,
        },
      }
    );
    expect(updateRes.status()).toBe(200);
    const prefJson = (await updateRes.json()) as {
      data: { preferences: { emailEnabled: boolean; inAppEnabled: boolean } };
    };
    expect(prefJson.data.preferences.emailEnabled).toBe(true);
    expect(prefJson.data.preferences.inAppEnabled).toBe(true);

    await page.goto('/notifications');
    await expect(page.getByText(/Centre de Notifications/i).first()).toBeVisible();
    await assertCleanPage(page);
  });
});

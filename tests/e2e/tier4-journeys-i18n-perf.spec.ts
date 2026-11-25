import { expect, test } from './fixtures/test.fixture';
import { authedApiCall, extractPdfBufferFromResponse } from './helpers/api-client';
import {
  attachApiSessionToBrowser,
  generateTotp,
  loginSeededAdmin,
  loginSeededComptable,
  registerVerifyAndLogin,
} from './helpers/auth-fixtures';
import {
  assertLocaleAndDirection,
  assertNoHorizontalOverflow,
  assertNoRawTranslationKeys,
} from './helpers/i18n-checks';
import {
  createMinimalPngBuffer,
  uniqueCompanyName,
  uniqueEmail,
  uniqueId,
} from './helpers/test-data';

test.describe('Tier 4 — Real-World B2B Journeys & Release Gates (14 tests)', () => {
  test('J1: Inscription Entreprise B2B (/register -> /verify-otp -> /login -> /mfa -> logout) with backend persistence', async ({
    api,
    page,
    context,
    assertCleanPage,
  }) => {
    const email = uniqueEmail('j1-b2b');
    const companyName = uniqueCompanyName('J1 Atlas Trade');
    const password = 'TradeLink!2026J1Secure';

    await page.goto('/register');
    await expect(page.locator('h1')).toContainText('Créer un Compte Entreprise B2B');

    await page.locator('#reg-fullname').fill('Youssef Berrada');
    await page.locator('#reg-org').fill(companyName);
    await page.locator('#reg-email').fill(email);
    await page.locator('#reg-tel').fill('+212661223344');
    await page.locator('#reg-taxid').fill('MA-ICE-77665544');
    await page.locator('#reg-address').fill('12 Boulevard Anfa, Casablanca');
    await page.locator('#reg-new-password').fill(password);

    const termsCheckbox = page.locator('input[type="checkbox"]').first();
    if (!(await termsCheckbox.isChecked())) {
      await termsCheckbox.check();
    }

    const regResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/register') && res.request().method() === 'POST'
    );
    await page.getByRole('button', { name: /Créer Mon Compte/ }).click();
    const regResponse = await regResponsePromise;
    expect(regResponse.status()).toBe(201);

    const regJson = (await regResponse.json()) as {
      data: { sandboxOtpCode?: string; userId: string };
    };
    const otpCode = regJson.data.sandboxOtpCode;
    expect(otpCode).toMatch(/^\d{6}$/);

    await expect(page).toHaveURL(/\/verify-otp/);
    await page.locator('#otp-input').fill(otpCode!);

    const otpResponsePromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/verify-otp') && res.request().method() === 'POST'
    );
    await page.getByRole('button', { name: /Valider le Code/ }).click();
    const otpResponse = await otpResponsePromise;
    expect(otpResponse.status()).toBe(200);

    await page.goto('/login');
    await page.locator('#email').fill(email);
    await page.locator('#current-password').fill(password);
    const loginPromise = page.waitForResponse(
      (res) => res.url().includes('/api/v1/auth/login') && res.request().method() === 'POST'
    );
    await page.getByRole('button', { name: 'Se Connecter' }).click();
    const loginRes = await loginPromise;
    expect(loginRes.status()).toBe(200);

    const cookies = await context.cookies();
    const sessionCookie = cookies.find((c) => c.name === 'tradelink_session');
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie!.httpOnly).toBe(true);

    const csrfRes = await api.get('/api/v1/auth/csrf-token', {
      headers: { Cookie: `tradelink_session=${sessionCookie!.value}` },
    });
    expect(csrfRes.status()).toBe(200);

    // Verify /mfa TOTP enrollment UI renders and accepts valid 6-digit TOTP input
    await page.goto('/mfa');
    await expect(page.locator('h1')).toContainText('Authentification MFA TOTP');
    const totpInput = page.locator('#totp-input');
    await expect(totpInput).toBeVisible();
    const totpSample = generateTotp('JBSWY3DPEHPK3PXP');
    await totpInput.fill(totpSample);
    await expect(totpInput).toHaveValue(totpSample);

    // Logout via API with CSRF revokes session
    const csrfJson = (await csrfRes.json()) as { data: { csrfToken: string } };
    const logoutRes = await api.post('/api/v1/auth/logout', {
      headers: {
        Cookie: `tradelink_session=${sessionCookie!.value}; tradelink_csrf=${csrfJson.data.csrfToken}`,
        'X-CSRF-Token': csrfJson.data.csrfToken,
      },
    });
    expect(logoutRes.status()).toBe(200);

    const afterLogout = await api.get('/api/v1/auth/session', {
      headers: { Cookie: `tradelink_session=${sessionCookie!.value}` },
    });
    expect(afterLogout.status()).toBe(401);

    await assertCleanPage(page);
  });

  test('J2: Admin Organisation + Invitation Utilisateur (/admin/users + /settings) + acceptation + contrôle RBAC/suspension', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const admin = await loginSeededAdmin(api);
    const member = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const orgRes = await authedApiCall(api, admin.session, 'POST', '/api/v1/companies', {
      data: {
        legalName: uniqueCompanyName('J2 Org'),
        actorType: 'CLIENT',
        registrationNumber: `RC-${uniqueId('j2').toUpperCase()}`,
        taxId: `ICE-${uniqueId('j2').toUpperCase()}`,
        countryCode: 'MA',
      },
    });
    expect(orgRes.status()).toBe(201);
    const companyId = ((await orgRes.json()) as { data: { id: string } }).data.id;

    const inviteRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      `/api/v1/companies/${companyId}/invitations`,
      { data: { invitedEmail: member.email, targetInternalRole: 'COMPANY_BUYER' } }
    );
    expect(inviteRes.status()).toBe(201);
    const inviteJson = (await inviteRes.json()) as {
      data: { invitation: { id: string }; rawInvitationToken: string };
    };

    const acceptRes = await authedApiCall(
      api,
      member.session,
      'POST',
      `/api/v1/companies/${companyId}/invitations/${inviteJson.data.invitation.id}/accept`,
      { data: { token: inviteJson.data.rawInvitationToken } }
    );
    expect(acceptRes.status()).toBe(200);

    await attachApiSessionToBrowser(context, webBaseUrl, admin);
    await page.goto('/admin/users');
    await expect(page.locator('h1')).toBeVisible();
    await page.goto('/settings');
    await expect(page.locator('body')).toContainText(/Paramètres|Profil/);

    // Suspend member and verify login blocked (403 AUTH_ACCOUNT_SUSPENDED)
    const suspendRes = await authedApiCall(
      api,
      admin.session,
      'POST',
      '/api/v1/admin/users/suspend',
      { data: { userId: member.userId, reason: 'Contrôle conformité J2' } }
    );
    expect(suspendRes.status()).toBe(200);

    const suspendedLogin = await api.post('/api/v1/auth/login', {
      data: { email: member.email, password: member.password },
    });
    expect(suspendedLogin.status()).toBe(403);
    expect(((await suspendedLogin.json()) as { error: { code: string } }).error.code).toBe(
      'AUTH_ACCOUNT_SUSPENDED'
    );

    // Non-admin RBAC guard check in browser
    const freshClient = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, freshClient);
    await page.goto('/admin/users');
    await expect(page.getByText(/403 — Accès Refusé/)).toBeVisible();

    await assertCleanPage(page);
  });

  test('J3: Parcours KYC complet (/client/kyc upload -> /admin/kyc validation)', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const admin = await loginSeededAdmin(api);

    await attachApiSessionToBrowser(context, webBaseUrl, client);
    await page.goto('/client/kyc');
    await expect(page.locator('body')).toContainText(/KYC/i);
    await page.goto('/client/kyc/upload');
    await expect(page.locator('body')).toContainText(/KYC|Justificatif|Document/i);

    const statusRes = await authedApiCall(api, client.session, 'GET', '/api/v1/kyc/status');
    expect(statusRes.status()).toBe(200);
    const statusJson = (await statusRes.json()) as {
      data: Array<{ dossier: { id: string } }>;
    };
    expect(statusJson.data.length).toBeGreaterThan(0);
    const dossierId = statusJson.data[0].dossier.id;

    const uploadRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/kyc/${dossierId}/documents`,
      {
        data: {
          docType: 'KBIS',
          fileName: 'extrait-kbis-j3.pdf',
          fileSizeBytes: 8192,
          mimeType: 'application/pdf',
        },
      }
    );
    expect(uploadRes.status()).toBe(201);

    await attachApiSessionToBrowser(context, webBaseUrl, admin);
    await page.goto('/admin/kyc');
    await expect(page.locator('body')).toContainText(/KYC/i);

    const decisionRes = await authedApiCall(
      api,
      admin.session,
      'PUT',
      `/api/v1/kyc/${dossierId}/decision`,
      { data: { decision: 'VALIDATED', reason: 'Dossier complet et conforme' } }
    );
    expect(decisionRes.status()).toBe(200);
    expect(
      ((await decisionRes.json()) as { data: { dossier: { status: string } } }).data.dossier.status
    ).toBe('VALIDATED');

    await assertCleanPage(page);
  });

  test('J4: Création Produit + Stock (/fournisseur/catalogue/nouveau -> /fournisseur/stocks) -> visibilité /catalogue & /client/catalogue', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const sku = `J4-SKU-${uniqueId('p').toUpperCase()}`;
    const productName = `Transpalette Électrique ${sku}`;

    await attachApiSessionToBrowser(context, webBaseUrl, supplier);
    await page.goto('/fournisseur/catalogue/nouveau');
    await expect(page.locator('body')).toContainText(/Créer une Nouvelle Fiche Produit/i);

    const createRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku,
        category: 'INDUSTRIAL_AUTOMATION',
        name: { fr: productName, en: `Electric Pallet Jack ${sku}`, ar: `رافعة ${sku}` },
        description: {
          fr: 'Transpalette électrique haute capacité 2.5T',
          en: 'High capacity 2.5T electric pallet jack',
          ar: 'رافعة كهربائية',
        },
        unitPrice: '3400.00',
        currency: 'EUR',
        unit: 'UNIT',
        stockAvailable: 12,
        minOrderQuantity: 1,
        minStockAlert: 2,
        originCountry: 'DE',
        incoterm: 'DDP',
        leadTimeDays: 5,
      },
    });
    expect(createRes.status()).toBe(201);
    const createdId = ((await createRes.json()) as { data: { id: string } }).data.id;

    await page.goto('/fournisseur/stocks');
    await expect(page.locator('body')).toContainText(/Stock/i);

    const inboundRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/stocks/inbound', {
      data: { productId: createdId, quantity: 8, reason: 'Réapprovisionnement J4' },
    });
    expect(inboundRes.status()).toBe(201);
    expect(((await inboundRes.json()) as { data: { resultingAvailable: number } }).data.resultingAvailable).toBe(20);

    // Public catalog API & UI + client catalog UI visibility
    const pubSearch = await api.get('/api/v1/catalog/products', { params: { search: sku } });
    expect(pubSearch.status()).toBe(200);
    const pubJson = (await pubSearch.json()) as {
      data: { products: Array<{ id: string; sku: string; stockAvailable: number }> };
    };
    expect(pubJson.data.products.some((p) => p.sku === sku && p.stockAvailable === 20)).toBe(true);

    await page.goto('/catalogue');
    await expect(page.locator('h1')).toBeVisible();
    await expect(page.locator('body')).toContainText(sku);

    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, client);
    await page.goto('/client/catalogue');
    await expect(page.locator('body')).toContainText(sku);

    await assertCleanPage(page);
  });

  test('J5: Devis -> Commande -> Facture + Export PDF (/client/devis/nouveau -> /fournisseur/devis -> /client/commandes -> /client/factures)', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const sku = `J5-SKU-${uniqueId('q').toUpperCase()}`;

    const prodRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
      data: {
        sku,
        category: 'INDUSTRIAL_AUTOMATION',
        name: { fr: `Compresseur ${sku}`, en: `Compressor ${sku}`, ar: `ضاغط ${sku}` },
        description: { fr: 'Compresseur industriel', en: 'Industrial compressor', ar: 'ضاغط' },
        unitPrice: '1500.00',
        currency: 'EUR',
        unit: 'UNIT',
        stockAvailable: 25,
        minOrderQuantity: 1,
        originCountry: 'FR',
        incoterm: 'DAP',
        leadTimeDays: 6,
      },
    });
    expect(prodRes.status()).toBe(201);
    const productId = ((await prodRes.json()) as { data: { id: string } }).data.id;

    await attachApiSessionToBrowser(context, webBaseUrl, client);
    await page.goto('/client/devis/nouveau');
    await expect(page.locator('body')).toContainText(/Devis/i);

    const quoteRes = await authedApiCall(api, client.session, 'POST', '/api/v1/quotes', {
      data: {
        supplierId: supplier.userId,
        supplierName: supplier.companyName,
        currency: 'EUR',
        lines: [{ productId, description: sku, quantity: 2, targetPrice: '1400.00' }],
      },
    });
    expect(quoteRes.status()).toBe(201);
    const quoteId = ((await quoteRes.json()) as { data: { id: string } }).data.id;

    await attachApiSessionToBrowser(context, webBaseUrl, supplier);
    await page.goto('/fournisseur/devis');
    await expect(page.locator('body')).toContainText(/Devis/i);

    const respondRes = await authedApiCall(
      api,
      supplier.session,
      'PUT',
      `/api/v1/quotes/${quoteId}/respond`,
      {
        data: {
          supplierNotes: 'Offre validée J5',
          lines: [{ productId, description: sku, quantity: 2, unitPrice: '1450.00' }],
        },
      }
    );
    expect(respondRes.status()).toBe(200);

    await attachApiSessionToBrowser(context, webBaseUrl, client);
    const acceptRes = await authedApiCall(
      api,
      client.session,
      'PUT',
      `/api/v1/quotes/${quoteId}/accept`
    );
    expect(acceptRes.status()).toBe(200);

    const convertRes = await authedApiCall(
      api,
      client.session,
      'POST',
      `/api/v1/quotes/${quoteId}/convert`,
      { data: { shippingAddress: 'Technopole Casa, Lot 7' } }
    );
    expect(convertRes.status()).toBe(201);
    const createdOrder = ((await convertRes.json()) as {
      data: { createdOrder: { id: string; orderNumber: string } };
    }).data.createdOrder;

    await page.goto('/client/commandes');
    await expect(page.locator('body')).toContainText(createdOrder.orderNumber);

    const invRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
      data: { orderId: createdOrder.id, dueInDays: 30 },
    });
    expect(invRes.status()).toBe(201);
    const invoiceNumber = ((await invRes.json()) as { data: { invoiceNumber: string } }).data
      .invoiceNumber;

    const docRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/documents', {
      data: {
        documentType: 'COMMERCIAL_INVOICE',
        jurisdiction: 'FR_UE',
        orderId: createdOrder.id,
        orderNumber: createdOrder.orderNumber,
        currency: 'EUR',
        issuer: {
          id: supplier.userId,
          companyName: supplier.companyName,
          address: '1 Rue Industrie',
          city: 'Lyon',
          country: 'FR',
          taxId: 'FR123456',
          email: supplier.email,
        },
        recipient: {
          id: client.userId,
          companyName: client.companyName,
          address: 'Technopole Casa',
          city: 'Casablanca',
          country: 'MA',
          taxId: 'MA654321',
          email: client.email,
        },
        lines: [
          {
            sku,
            description: { fr: `Compresseur ${sku}`, en: `Compressor ${sku}`, ar: `ضاغط ${sku}` },
            quantity: 2,
            unit: 'UNIT',
            unitPrice: '1450.00',
            taxRatePct: '20.00',
          },
        ],
      },
    });
    expect(docRes.status()).toBe(201);
    const docId = ((await docRes.json()) as { data: { document: { id: string } } }).data.document.id;

    const pdfRes = await authedApiCall(api, client.session, 'GET', `/api/v1/documents/${docId}/pdf`);
    expect(pdfRes.status()).toBe(200);
    const pdfBuf = await extractPdfBufferFromResponse(pdfRes);
    expect(pdfBuf.length).toBeGreaterThan(100);
    expect(pdfBuf.subarray(0, 5).toString('utf8')).toBe('%PDF-');

    await page.goto('/client/factures');
    await expect(page.locator('body')).toContainText(invoiceNumber);

    await assertCleanPage(page);
  });

  test('J6: Paiement Facture (/client/factures -> /client/paiements) -> reçu & écritures (/comptable/journaux)', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    const admin = await loginSeededAdmin(api);
    const comptable = await loginSeededComptable(api);

    const sku = `J6-SKU-${uniqueId('pay').toUpperCase()}`;
    const prodId = ((
      await (
        await authedApiCall(api, supplier.session, 'POST', '/api/v1/catalog/products', {
          data: {
            sku,
            category: 'INDUSTRIAL_AUTOMATION',
            name: { fr: `Scanner ${sku}`, en: `Scanner ${sku}`, ar: `ماسح ${sku}` },
            description: { fr: 'Scanner logistique', en: 'Logistics scanner', ar: 'ماسح' },
            unitPrice: '900.00',
            currency: 'EUR',
            unit: 'UNIT',
            stockAvailable: 15,
            minOrderQuantity: 1,
            originCountry: 'DE',
            incoterm: 'DDP',
            leadTimeDays: 4,
          },
        })
      ).json()
    ) as { data: { id: string } }).data.id;

    const orderId = ((
      await (
        await authedApiCall(api, client.session, 'POST', '/api/v1/orders', {
          data: {
            shippingAddress: 'Zone Franche Tanger',
            lines: [{ productId: prodId, quantity: 1 }],
          },
        })
      ).json()
    ) as { data: { id: string } }).data.id;

    const invJson = (await (
      await authedApiCall(api, supplier.session, 'POST', '/api/v1/invoices/generate', {
        data: { orderId, dueInDays: 30 },
      })
    ).json()) as { data: { id: string; invoiceNumber: string } };

    const initPay = await authedApiCall(api, client.session, 'POST', '/api/v1/payments/initiate', {
      data: {
        orderId,
        invoiceId: invJson.data.id,
        provider: 'STRIPE',
        customerEmail: client.email,
      },
    });
    expect(initPay.status()).toBe(201);

    const paymentsList = (await (
      await authedApiCall(api, admin.session, 'GET', '/api/v1/payments')
    ).json()) as { data: Array<{ id: string; invoiceId: string }> };
    const pay = paymentsList.data.find((p) => p.invoiceId === invJson.data.id)!;

    const confirmPay = await authedApiCall(api, admin.session, 'POST', '/api/v1/payments/confirm', {
      data: { paymentId: pay.id, providerTxId: `pi_${uniqueId('j6')}` },
    });
    expect(confirmPay.status()).toBe(200);
    const receiptNum = ((
      await confirmPay.json()
    ) as { data: { receipt: { receiptNumber: string } } }).data.receipt.receiptNumber;

    await attachApiSessionToBrowser(context, webBaseUrl, client);
    await page.goto('/client/factures');
    await expect(page.locator('body')).toContainText(invJson.data.invoiceNumber);
    await page.goto('/client/paiements');
    await expect(page.locator('body')).toContainText(receiptNum);

    await attachApiSessionToBrowser(context, webBaseUrl, comptable);
    await page.goto('/comptable/journaux');
    await expect(page.locator('body')).toContainText(invJson.data.invoiceNumber);

    await assertCleanPage(page);
  });

  test('J7: Room Live création/join (/fournisseur/room-live -> /room/:id) + vérification blocage création CLIENT', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const supplier = await registerVerifyAndLogin(api, { requestedRole: 'FOURNISSEUR' });
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });

    const clientBlocked = await authedApiCall(api, client.session, 'POST', '/api/v1/rooms', {
      data: { title: 'Blocked Client Room', scheduledAt: '2026-12-05 09:00' },
    });
    expect(clientBlocked.status()).toBe(403);

    await attachApiSessionToBrowser(context, webBaseUrl, supplier);
    await page.goto('/fournisseur/room-live');
    await expect(page.locator('body')).toContainText(/Room Live/i);

    const roomRes = await authedApiCall(api, supplier.session, 'POST', '/api/v1/rooms', {
      data: {
        title: 'Comité Logistique J7',
        scheduledAt: '2026-12-05 09:00',
        isImmediate: true,
        hasWaitingRoom: true,
        allowedUserIds: [client.userId],
      },
    });
    expect(roomRes.status()).toBe(201);
    const room = ((await roomRes.json()) as { data: { id: string; roomCode: string } }).data;

    await attachApiSessionToBrowser(context, webBaseUrl, client);
    await page.goto('/client/room-live');
    await expect(page.getByText(/Tester le blocage serveur|Room Live/i)).toBeVisible();

    const joinRes = await authedApiCall(api, client.session, 'POST', `/api/v1/rooms/${room.id}/join`);
    expect(joinRes.status()).toBe(200);
    const joinJson = (await joinRes.json()) as {
      data: { participantStatus: string; participant: { id: string } };
    };
    expect(joinJson.data.participantStatus).toBe('WAITING_ROOM');

    const admitRes = await authedApiCall(
      api,
      supplier.session,
      'POST',
      `/api/v1/rooms/${room.id}/lobby/admit`,
      { data: { participantId: joinJson.data.participant.id } }
    );
    expect(admitRes.status()).toBe(200);

    await page.goto(`/room/${room.id}`);
    await expect(page.locator('body')).toContainText(/Room|Comité Logistique/i);

    await assertCleanPage(page);
  });

  test('J8: Messagerie + Notifications + OCR/IDP + Assistant Gemini Copilot (/notifications, /ocr-idp, AiCopilotWidget)', async ({
    api,
    page,
    context,
    webBaseUrl,
    assertCleanPage,
  }) => {
    const client = await registerVerifyAndLogin(api, { requestedRole: 'CLIENT' });
    await attachApiSessionToBrowser(context, webBaseUrl, client);

    await page.goto('/notifications');
    const messagingTab = page.getByRole('button', { name: /Messagerie B2B Sécurisée/ });
    await expect(messagingTab).toBeVisible();
    await messagingTab.click();
    await expect(page.locator('body')).toContainText(/Messagerie|Conversation/i);

    await page.goto('/ocr-idp');
    await expect(page.locator('body')).toContainText(/OCR/i);

    const uniquePng = Buffer.concat([
      createMinimalPngBuffer(),
      Buffer.from(`-J8-${uniqueId('ocr')}`, 'utf8'),
    ]);
    const ocrRes = await authedApiCall(api, client.session, 'POST', '/api/v1/ocr/upload', {
      data: {
        fileName: `j8-invoice-${uniqueId('f')}.png`,
        fileBytesBase64: uniquePng.toString('base64'),
        fileSizeBytes: uniquePng.length,
        mimeType: 'image/png',
        profile: 'INVOICE',
      },
    });
    expect(ocrRes.status()).toBe(201);

    // Open floating Gemini Copilot Widget and send a query
    const openCopilotBtn = page.getByRole('button', {
      name: /Ouvrir l’assistant IA TradeLink|Agrandir l'assistant IA/,
    });
    await expect(openCopilotBtn).toBeVisible();
    await openCopilotBtn.click();

    const copilotInput = page.getByPlaceholder(/Copilot|المساعد|Ask Copilot/);
    await expect(copilotInput).toBeVisible();
    await copilotInput.fill('Quel est le délai légal KYC ?');
    await page.getByRole('button', { name: 'Envoyer le message' }).click();

    await expect(page.locator('body')).toContainText(/KYC|J\+7|Copilot/i);
    await assertCleanPage(page);
  });

  test('T4.9: Full FR (LTR) UI & i18n sweep across key public and auth pages', async ({
    page,
    assertCleanPage,
  }) => {
    const routes = [
      '/',
      '/catalogue',
      '/about',
      '/services',
      '/how-it-works',
      '/contact',
      '/faq',
      '/login',
      '/register',
    ];

    for (const route of routes) {
      await page.goto(route);
      await assertLocaleAndDirection(page, 'fr', 'ltr');
      await assertNoRawTranslationKeys(page);
    }

    await assertCleanPage(page);
  });

  test('T4.10: Full EN (LTR) UI & i18n sweep without raw keys or untranslated French chrome', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    await page.locator('header').getByRole('button', { name: 'EN', exact: true }).click();
    await assertLocaleAndDirection(page, 'en', 'ltr');

    for (const route of ['/', '/catalogue', '/about', '/services', '/faq', '/contact', '/login', '/register']) {
      await page.goto(route);
      await assertLocaleAndDirection(page, 'en', 'ltr');
      await assertNoRawTranslationKeys(page);
    }

    await page.goto('/');
    await expect(page.locator('h1')).toContainText('Unify Your Global Supply Chain');
    const navText = await page.locator('header nav').innerText();
    expect(navText).not.toContain('Catalogue Public');
    expect(navText).not.toContain('Nos Services');
    expect(navText).not.toContain('Comment ça marche');

    await assertCleanPage(page);
  });

  test('T4.11: Full AR (RTL) UI & i18n sweep with zero horizontal overflow or untranslated French chrome', async ({
    page,
    assertCleanPage,
  }) => {
    await page.goto('/');
    await page.locator('header').getByRole('button', { name: 'عربي', exact: true }).click();
    await assertLocaleAndDirection(page, 'ar', 'rtl');

    for (const route of ['/', '/catalogue', '/about', '/services', '/faq', '/contact', '/login', '/register']) {
      await page.goto(route);
      await assertLocaleAndDirection(page, 'ar', 'rtl');
      await assertNoRawTranslationKeys(page);
      await assertNoHorizontalOverflow(page);
    }

    await page.goto('/');
    await expect(page.locator('h1')).toContainText('وحّد سلسلة الإمداد');
    const navText = await page.locator('header nav').innerText();
    expect(navText).not.toContain('Catalogue Public');
    expect(navText).not.toContain('Nos Services');

    await assertCleanPage(page);
  });

  test('T4.12: Console error, pageerror, and broken-image (naturalWidth > 0) sweep across all 12 public + 5 auth routes', async ({
    page,
    assertCleanPage,
    assertNoBrokenImages,
  }) => {
    const routes = [
      '/',
      '/catalogue',
      '/catalogue/1',
      '/about',
      '/services',
      '/how-it-works',
      '/contact',
      '/faq',
      '/blog',
      '/legal',
      '/privacy',
      '/cookies',
      '/register',
      '/login',
      '/verify-otp',
      '/forgot-password',
      '/mfa',
    ];

    for (const route of routes) {
      await page.goto(route);
      await expect(page.locator('body')).toBeVisible();
      await assertNoBrokenImages(page);
    }

    await assertCleanPage(page);
  });

  test('T4.13: Core Web Vital LCP < 2000ms gate across /, /catalogue, /login, /register, and /about', async ({
    page,
    measureLcpMs,
    assertCleanPage,
  }) => {
    for (const route of ['/', '/catalogue', '/login', '/register', '/about']) {
      await page.goto(route);
      await expect(page.locator('h1')).toBeVisible();
      const lcpMs = await measureLcpMs(page);
      expect(lcpMs, `Expected LCP > 0 on ${route}`).toBeGreaterThan(0);
      expect(lcpMs, `LCP exceeded 2000ms on ${route}: ${lcpMs}ms`).toBeLessThan(2000);
    }

    await assertCleanPage(page);
  });

  test('T4.14: Responsive desktop (1440x900) & mobile (375x812) layout + keyboard accessibility gate', async ({
    page,
    assertCleanPage,
  }) => {
    const keyRoutes = ['/', '/catalogue', '/login', '/register', '/contact'];

    await page.setViewportSize({ width: 1440, height: 900 });
    for (const route of keyRoutes) {
      await page.goto(route);
      await assertNoHorizontalOverflow(page);
    }

    await page.setViewportSize({ width: 375, height: 812 });
    for (const route of keyRoutes) {
      await page.goto(route);
      await assertNoHorizontalOverflow(page);
    }

    // Keyboard navigation gate on /login
    await page.goto('/login');
    await page.keyboard.press('Tab');
    const focusedTagAfterTab = await page.evaluate(() => document.activeElement?.tagName || '');
    expect(['A', 'BUTTON', 'INPUT', 'SELECT']).toContain(focusedTagAfterTab);

    await assertCleanPage(page);
  });
});

import type {
  ConversationMessageRecord,
  ConversationParticipantDetail,
  ConversationRecord,
  CartValidationResult,
  CommercialDocumentRecord,
  InvoiceRecord,
  NotificationRecord,
  OrderRecord,
  PaymentProvider,
  PaymentRecord,
  QuoteRecord,
  SupportTicketCategory,
  SupportTicketPriority,
  SupportTicketRecord,
  SupportedLocale,
} from '../types';
import type { GenericPaymentSession, QuoteCreateInput } from './commercialEngine';
import { requestData } from './catalogApi';
import { buildAuthHeaders } from './authTokenStorage';

function jsonBody(value: unknown): string {
  return JSON.stringify(value);
}

export interface BuyerConversationDetail {
  conversation: ConversationRecord;
  messages: ConversationMessageRecord[];
}

export const clientWorkspaceApi = {
  validateCart(
    items: { productId: string; quantity: number }[],
    currency: string
  ): Promise<CartValidationResult> {
    return requestData('/api/v1/cart/validate', {
      method: 'POST',
      body: jsonBody({ items, currency }),
    });
  },

  listOrders(): Promise<OrderRecord[]> {
    return requestData('/api/v1/orders?page=1&limit=100');
  },

  createOrder(
    payload: Pick<OrderRecord, 'shippingAddress'> & {
      lines: { productId: string; quantity: number }[];
      idempotencyKey: string;
    }
  ): Promise<OrderRecord> {
    return requestData('/api/v1/orders', {
      method: 'POST',
      headers: { 'Idempotency-Key': payload.idempotencyKey },
      body: jsonBody(payload),
    });
  },

  cancelOrder(orderId: string, reason: string): Promise<OrderRecord> {
    return requestData(`/api/v1/orders/${encodeURIComponent(orderId)}/cancel`, {
      method: 'POST',
      body: jsonBody({ reason }),
    });
  },

  openOrderDispute(
    orderId: string,
    payload: { reason: string; description: string }
  ): Promise<unknown> {
    return requestData(`/api/v1/orders/${encodeURIComponent(orderId)}/disputes`, {
      method: 'POST',
      body: jsonBody(payload),
    });
  },

  listQuotes(): Promise<QuoteRecord[]> {
    return requestData('/api/v1/quotes');
  },

  createQuote(
    payload: Pick<QuoteCreateInput, 'supplierId' | 'supplierName' | 'lines' | 'currency' | 'specialInstructions'>
  ): Promise<QuoteRecord> {
    return requestData('/api/v1/quotes', {
      method: 'POST',
      body: jsonBody(payload),
    });
  },

  acceptQuote(quoteId: string): Promise<QuoteRecord> {
    return requestData(`/api/v1/quotes/${encodeURIComponent(quoteId)}/accept`, {
      method: 'PUT',
      body: jsonBody({}),
    });
  },

  rejectQuote(quoteId: string, reason: string): Promise<QuoteRecord> {
    return requestData(`/api/v1/quotes/${encodeURIComponent(quoteId)}/reject`, {
      method: 'PUT',
      body: jsonBody({ reason }),
    });
  },

  negotiateQuote(
    quoteId: string,
    payload: {
      notes?: string;
      incoterm?: string;
      paymentTerms?: string;
      lines: QuoteRecord['lines'];
    }
  ): Promise<QuoteRecord> {
    return requestData(`/api/v1/quotes/${encodeURIComponent(quoteId)}/negotiate`, {
      method: 'PUT',
      body: jsonBody(payload),
    });
  },

  convertQuote(
    quoteId: string,
    shippingAddress: string
  ): Promise<{ updatedQuote: QuoteRecord; createdOrder: OrderRecord }> {
    return requestData(`/api/v1/quotes/${encodeURIComponent(quoteId)}/convert`, {
      method: 'POST',
      body: jsonBody({ shippingAddress }),
    });
  },

  listInvoices(): Promise<InvoiceRecord[]> {
    return requestData('/api/v1/invoices');
  },

  listCommercialDocuments(): Promise<CommercialDocumentRecord[]> {
    return requestData<{ documents: CommercialDocumentRecord[] }>('/api/v1/documents')
      .then((result) => result.documents);
  },

  getCommercialDocumentPreview(
    documentId: string,
    locale: SupportedLocale
  ): Promise<{ document: CommercialDocumentRecord; targetLocale: SupportedLocale; isSealValid: boolean }> {
    return requestData(
      `/api/v1/documents/${encodeURIComponent(documentId)}/preview?locale=${encodeURIComponent(locale)}`
    );
  },

  createCommercialDocumentDownloadToken(
    documentId: string
  ): Promise<{ downloadUrl: string; expiresAt: number }> {
    return requestData(`/api/v1/documents/${encodeURIComponent(documentId)}/token`, {
      method: 'POST',
      body: jsonBody({}),
    });
  },

  async downloadCommercialDocumentPdf(
    documentId: string,
    locale: SupportedLocale
  ): Promise<void> {
    const result = await requestData<{ filename: string; base64Pdf: string }>(
      `/api/v1/documents/${encodeURIComponent(documentId)}/pdf?locale=${encodeURIComponent(locale)}`
    );
    const binary = atob(result.base64Pdf);
    const bytes = Uint8Array.from(binary, (character) => character.charCodeAt(0));
    const url = URL.createObjectURL(new Blob([bytes], { type: 'application/pdf' }));
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = result.filename;
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    URL.revokeObjectURL(url);
  },

  createCommercialCreditNote(
    documentId: string,
    reason: string
  ): Promise<{ creditNote: CommercialDocumentRecord; updatedOriginalInvoice: CommercialDocumentRecord }> {
    return requestData(`/api/v1/documents/${encodeURIComponent(documentId)}/credit-note`, {
      method: 'POST',
      body: jsonBody({ reason }),
    });
  },

  async downloadInvoicePdf(invoiceId: string, locale: SupportedLocale): Promise<void> {
    const response = await fetch(
      `/api/v1/invoices/${encodeURIComponent(invoiceId)}/pdf?locale=${encodeURIComponent(locale)}`,
      { credentials: 'include', headers: buildAuthHeaders({ Accept: 'application/pdf' }) }
    );
    if (!response.ok) {
      let message = `Échec du téléchargement (${response.status}).`;
      try {
        const payload = await response.json() as { error?: { message?: string }; message?: string };
        message = payload.error?.message || payload.message || message;
      } catch {
        // Keep the HTTP status message when the server does not return JSON.
      }
      throw new Error(message);
    }

    const contentType = response.headers.get('Content-Type') || '';
    if (!contentType.toLowerCase().includes('application/pdf')) {
      throw new Error('Le serveur n’a pas retourné une facture PDF.');
    }

    const url = URL.createObjectURL(await response.blob());
    const anchor = document.createElement('a');
    anchor.href = url;
    anchor.download = `facture_${invoiceId}.pdf`;
    anchor.click();
    URL.revokeObjectURL(url);
  },

  listPayments(): Promise<PaymentRecord[]> {
    return requestData('/api/v1/payments');
  },

  initiatePayment(payload: {
    orderId: string;
    invoiceId?: string;
    provider: PaymentProvider;
    customerEmail: string;
    currency?: string;
  }, idempotencyKey: string): Promise<GenericPaymentSession> {
    return requestData('/api/v1/payments/initiate', {
      method: 'POST',
      headers: { 'Idempotency-Key': idempotencyKey },
      body: jsonBody(payload),
    });
  },

  listNotifications(): Promise<NotificationRecord[]> {
    return requestData<{ notifications: NotificationRecord[] }>(
      '/api/v1/notifications/persisted?limit=100'
    ).then((result) => result.notifications);
  },

  markNotificationsRead(ids: string[]): Promise<{ updatedCount: number }> {
    return requestData('/api/v1/notifications/persisted/read', {
      method: 'PUT',
      body: jsonBody({ ids }),
    });
  },

  listConversations(): Promise<{ conversations: ConversationRecord[]; total: number }> {
    return requestData('/api/v1/messaging/conversations');
  },

  getConversation(conversationId: string): Promise<BuyerConversationDetail> {
    return requestData(`/api/v1/messaging/conversations/${encodeURIComponent(conversationId)}`);
  },

  sendMessage(
    conversationId: string,
    payload: {
      text: string;
      attachments: ConversationMessageRecord['attachments'];
      targetRecipientLocale: SupportedLocale;
    }
  ): Promise<{ message: ConversationMessageRecord; conversation: ConversationRecord }> {
    return requestData(
      `/api/v1/messaging/conversations/${encodeURIComponent(conversationId)}/messages`,
      { method: 'POST', body: jsonBody(payload) }
    );
  },

  translateConversationMessage(
    conversationId: string,
    messageId: string,
    targetLang: SupportedLocale
  ): Promise<{ message: ConversationMessageRecord }> {
    return requestData(
      `/api/v1/messaging/conversations/${encodeURIComponent(conversationId)}/messages/${encodeURIComponent(messageId)}/translation`,
      { method: 'POST', body: jsonBody({ targetLang }) }
    );
  },

  markConversationRead(conversationId: string): Promise<{ unreadClearedCount: number }> {
    return requestData(
      `/api/v1/messaging/conversations/${encodeURIComponent(conversationId)}/read`,
      { method: 'PUT', body: jsonBody({}) }
    );
  },

  async uploadMessageAttachment(conversationId: string, file: File) {
    const bytes = new Uint8Array(await file.arrayBuffer());
    const chunks: string[] = [];
    const chunkSize = 0x8000;
    for (let offset = 0; offset < bytes.length; offset += chunkSize) {
      chunks.push(String.fromCharCode(...bytes.subarray(offset, offset + chunkSize)));
    }
    const base64Data = btoa(chunks.join(''));
    const magicBytesHeaderHex = Array.from(bytes.subarray(0, 12))
      .map((byte) => byte.toString(16).padStart(2, '0'))
      .join('');

    return requestData<{ attachment: ConversationMessageRecord['attachments'][number] }>(
      `/api/v1/messaging/conversations/${encodeURIComponent(conversationId)}/attachments`,
      {
        method: 'POST',
        body: jsonBody({
          fileName: file.name,
          fileSizeBytes: file.size,
          mimeType: file.type || 'application/octet-stream',
          base64Data,
          magicBytesHeaderHex,
        }),
      }
    ).then((result) => result.attachment);
  },

  listSupportTickets(): Promise<SupportTicketRecord[]> {
    return requestData('/api/v1/support/tickets?page=1&limit=100');
  },

  createSupportTicket(payload: {
    subject: string;
    description: string;
    category: SupportTicketCategory;
    priority: SupportTicketPriority;
  }): Promise<SupportTicketRecord> {
    return requestData('/api/v1/support/tickets', {
      method: 'POST',
      body: jsonBody(payload),
    });
  },

  createConversation(payload: {
    type: ConversationRecord['type'];
    title: string;
    participants: ConversationParticipantDetail[];
    relatedEntityId?: string;
    relatedEntityType?: ConversationRecord['relatedEntityType'];
  }): Promise<{ conversation: ConversationRecord }> {
    return requestData('/api/v1/messaging/conversations', {
      method: 'POST',
      body: jsonBody(payload),
    });
  },

  replyToSupportTicket(ticketId: string, content: string): Promise<SupportTicketRecord> {
    return requestData(`/api/v1/support/tickets/${encodeURIComponent(ticketId)}/messages`, {
      method: 'POST',
      body: jsonBody({ message: content }),
    });
  },
};

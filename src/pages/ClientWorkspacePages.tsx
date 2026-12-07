// Vibe — TRADELINK V6.0 : Performance, Security & Reliability First.
// ============================================================================
// TRADELINK V6.0 — ESPACE CLIENT COMPLET & SOUVERAIN (PAGES 23 À 39)
// 8 PILIERS : Dashboard, Catalogue & Comparateur, Panier & Commandes (Annulation),
// Suivi Logistique (événements & incidents), Factures & Documents, Assistant IA & STT,
// Room Live (Invité strict), Profil & Paramètres (Thème 3 États & KYC J+7).
// ============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  ShoppingCart,
  Lock,
  Trash2,
  Plus,
  Minus,
  CheckCircle2,
  Heart,
  Scale,
  Download,
  AlertTriangle,
  Sparkles,
  Mic,
  MicOff,
  Send,
  FileCheck,
  X,
  Ban,
  QrCode,
  Building2,
  CreditCard,
  ShieldAlert,
  ShieldCheck,
  RefreshCw,
  FileText,
  MessageSquare,
  Home,
  Compass,
  UserRound,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { formatCurrency, downloadDataExport } from '../i18n/translations';
import { ActorKycWorkspaceView } from '../components/kyc/KycModuleViews';
import { Icon3D } from '../components/ui/Icon3D';
import { CommercialDocumentViewerModal } from '../components/CommercialDocumentViewerModal';
import {
  Badge,
  Button,
  Card,
  ConfirmDialog,
  DataTable,
  Drawer,
  Input,
  Modal,
  RadioGroup,
  SearchBar,
  Stepper,
} from '../components/ui/DesignSystem';
import { VoiceDictationButton } from '../components/voice/VoiceDictationButton';
import { CompanyManagementPanel } from '../components/company/CompanyManagementPanel';
import { B2BMessagingCenterView } from '../components/messaging/B2BMessagingCenterView';
import { RoomLiveDashboardPage } from './RoomLiveV2Pages';
import { clientWorkspaceApi } from '../services/clientWorkspaceApi';
import { logisticsApi, type ShipmentTrackingResult } from '../services/logisticsApi';
import {
  ProductItem,
  ThemeMode,
  IncidentRecord,
  CartValidationResult,
  DisputeReason,
  PaymentProvider,
  OrderRecord,
  QuoteRecord,
  InvoiceRecord,
  CommercialDocumentRecord,
  PaymentRecord,
  ShipmentRecord,
  ConversationRecord,
  ConversationMessageRecord,
  SupportTicketRecord,
  SupportTicketCategory,
  NotificationRecord,
} from '../types';

export const ClientWorkspacePage: React.FC<{
  section:
    | 'dashboard'
    | 'kyc'
    | 'kyc-upload'
    | 'catalogue'
    | 'favoris'
    | 'fournisseurs'
    | 'product-detail'
    | 'panier'
    | 'checkout'
    | 'commandes'
    | 'order-detail'
    | 'devis'
    | 'quote-new'
    | 'factures'
    | 'paiements'
    | 'logistique'
    | 'documents'
    | 'room-live'
    | 'messagerie'
    | 'entreprise'
    | 'notifications'
    | 'support'
    | 'parametres';
}> = ({ section }) => {
  const {
    locale,
    setLocale,
    theme,
    setTheme,
    currentUser,
    products,
    cart,
    addToCart,
    updateCartQuantity,
    removeFromCart,
    categories,
    catalogFavorites,
    toggleCatalogFavorite,
    comparisonProductIds,
    toggleComparisonProduct,
    clearComparison,
    sendAiAssistantQuery,
    isVoiceRecording,
    startVoiceDictation,
    stopVoiceDictation,
    voiceTranscript,
    notifyToast,
    activeDocumentPreview,
    setActiveDocumentPreview,
  } = useApp();

  const navigate = useNavigate();
  const params = useParams();
  const { t } = useTranslation();
  const i18nT = t;
  const translateStatus = (status: string) =>
    t(`buyer_workspace.statuses.${status}`, { defaultValue: status });
  const formatDate = (value: string) => {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(value) ? new Date(`${value}T00:00:00`) : new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleDateString(locale);
  };
  const formatDateTime = (value: string) => {
    const date = new Date(value);
    return Number.isNaN(date.getTime()) ? value : date.toLocaleString(locale);
  };

  const [myOrders, setMyOrders] = useState<OrderRecord[]>([]);
  const [myQuotes, setMyQuotes] = useState<QuoteRecord[]>([]);
  const [myInvoices, setMyInvoices] = useState<InvoiceRecord[]>([]);
  const [buyerCommercialDocuments, setBuyerCommercialDocuments] = useState<CommercialDocumentRecord[]>([]);
  const [payments, setPayments] = useState<PaymentRecord[]>([]);
  const [buyerNotifications, setBuyerNotifications] = useState<NotificationRecord[]>([]);
  const [buyerConversations, setBuyerConversations] = useState<ConversationRecord[]>([]);
  const [buyerShipments, setBuyerShipments] = useState<ShipmentRecord[]>([]);
  const [buyerIncidents, setBuyerIncidents] = useState<IncidentRecord[]>([]);
  const [shipmentTracking, setShipmentTracking] = useState<ShipmentTrackingResult | null>(null);
  const [shipmentTrackingLoading, setShipmentTrackingLoading] = useState(false);
  const [shipmentTrackingError, setShipmentTrackingError] = useState('');
  const [buyerMessages, setBuyerMessages] = useState<ConversationMessageRecord[]>([]);
  const [activeConversationId, setActiveConversationId] = useState('');
  const [messagingError, setMessagingError] = useState('');
  const [messagingLoading, setMessagingLoading] = useState(false);
  const [supportTickets, setSupportTickets] = useState<SupportTicketRecord[]>([]);
  const [buyerDataLoading, setBuyerDataLoading] = useState(true);
  const [buyerDataErrors, setBuyerDataErrors] = useState<string[]>([]);
  const [buyerRefreshVersion, setBuyerRefreshVersion] = useState(0);
  const [supportLoading, setSupportLoading] = useState(false);
  const [supportError, setSupportError] = useState('');
  const [supportSubject, setSupportSubject] = useState('');
  const [supportDescription, setSupportDescription] = useState('');
  const [supportCategory, setSupportCategory] = useState<SupportTicketCategory>('AUTRE');
  const [supportPriority, setSupportPriority] = useState<'LOW' | 'MEDIUM' | 'HIGH' | 'URGENT'>('MEDIUM');
  const [supportSubmitting, setSupportSubmitting] = useState(false);
  const [supportReply, setSupportReply] = useState('');
  const [supportReplySubmitting, setSupportReplySubmitting] = useState(false);
  const [selectedSupportTicket, setSelectedSupportTicket] = useState<string | null>(null);
  const [quoteToConvert, setQuoteToConvert] = useState<QuoteRecord | null>(null);
  const [quoteDeliveryAddress, setQuoteDeliveryAddress] = useState('');
  const [quoteConversionLoading, setQuoteConversionLoading] = useState(false);
  const [quoteToNegotiate, setQuoteToNegotiate] = useState<QuoteRecord | null>(null);
  const [quoteNegotiationNotes, setQuoteNegotiationNotes] = useState('');
  const [quoteNegotiationPrice, setQuoteNegotiationPrice] = useState('');
  const [quoteNegotiationQuantity, setQuoteNegotiationQuantity] = useState(1);
  const [quoteNegotiationLoading, setQuoteNegotiationLoading] = useState(false);
  const [paymentSubmittingId, setPaymentSubmittingId] = useState<string | null>(null);
  const [paymentIdempotencyKeys, setPaymentIdempotencyKeys] = useState<Record<string, string>>({});
  const [orderSubmitting, setOrderSubmitting] = useState(false);
  const [cartOrderIdempotencyKey, setCartOrderIdempotencyKey] = useState(() => crypto.randomUUID());

  useEffect(() => {
    let active = true;
    setMyOrders([]);
    setMyQuotes([]);
    setMyInvoices([]);
    setBuyerCommercialDocuments([]);
    setPayments([]);
    setBuyerNotifications([]);
    setBuyerConversations([]);
    setBuyerShipments([]);
    setBuyerIncidents([]);
    setBuyerMessages([]);
    setActiveConversationId('');
    setSelectedTrackingShipmentId('');
    setBuyerDataErrors([]);
    const asResult = async <T,>(
      load: () => Promise<T>
    ): Promise<{ ok: true; data: T } | { ok: false; error: string }> => {
      try {
        return { ok: true, data: await load() };
      } catch (error) {
        return {
          ok: false,
          error: error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.load_failure'),
        };
      }
    };

    const loadBuyerData = async () => {
      setBuyerDataLoading(true);
      const [
        ordersResult,
        quotesResult,
        invoicesResult,
        documentsResult,
        paymentsResult,
        notificationsResult,
        conversationsResult,
        shipmentsResult,
        incidentsResult,
      ] =
        await Promise.all([
          asResult(() => clientWorkspaceApi.listOrders()),
          asResult(() => clientWorkspaceApi.listQuotes()),
          asResult(() => clientWorkspaceApi.listInvoices()),
          asResult(() => clientWorkspaceApi.listCommercialDocuments()),
          asResult(() => clientWorkspaceApi.listPayments()),
          asResult(() => clientWorkspaceApi.listNotifications()),
          asResult(() => clientWorkspaceApi.listConversations()),
          asResult(() => logisticsApi.listShipments()),
          asResult(() => logisticsApi.listIncidents()),
        ]);
      if (!active) return;

      const errors: string[] = [];
      if (ordersResult.ok) setMyOrders(ordersResult.data);
      else { setMyOrders([]); errors.push(`${t('buyer_workspace.data_sources.orders')} : ${ordersResult.error}`); }
      if (quotesResult.ok) setMyQuotes(quotesResult.data);
      else { setMyQuotes([]); errors.push(`${t('buyer_workspace.data_sources.quotes')} : ${quotesResult.error}`); }
      if (invoicesResult.ok) setMyInvoices(invoicesResult.data);
      else { setMyInvoices([]); errors.push(`${t('buyer_workspace.data_sources.invoices')} : ${invoicesResult.error}`); }
      if (documentsResult.ok) setBuyerCommercialDocuments(documentsResult.data);
      else { setBuyerCommercialDocuments([]); errors.push(`${t('buyer_workspace.data_sources.documents')} : ${documentsResult.error}`); }
      if (paymentsResult.ok) setPayments(paymentsResult.data);
      else { setPayments([]); errors.push(`${t('buyer_workspace.data_sources.payments')} : ${paymentsResult.error}`); }
      if (notificationsResult.ok) setBuyerNotifications(notificationsResult.data);
      else { setBuyerNotifications([]); errors.push(`${t('buyer_workspace.data_sources.notifications')} : ${notificationsResult.error}`); }
      if (conversationsResult.ok) {
        setBuyerConversations(conversationsResult.data.conversations);
        setActiveConversationId((current) =>
          current || conversationsResult.data.conversations[0]?.id || ''
        );
      } else {
        setBuyerConversations([]);
        errors.push(`${t('buyer_workspace.data_sources.messaging')} : ${conversationsResult.error}`);
      }
      if (shipmentsResult.ok) setBuyerShipments(shipmentsResult.data);
      else { setBuyerShipments([]); errors.push(`${t('buyer_workspace.data_sources.shipments')} : ${shipmentsResult.error}`); }
      if (incidentsResult.ok) setBuyerIncidents(incidentsResult.data);
      else { setBuyerIncidents([]); errors.push(`${t('buyer_workspace.data_sources.incidents')} : ${incidentsResult.error}`); }
      setBuyerDataErrors(errors);
      setBuyerDataLoading(false);
    };

    void loadBuyerData();
    return () => { active = false; };
  }, [currentUser.id, buyerRefreshVersion, t]);

  useEffect(() => {
    if (section !== 'support') return;
    let active = true;
    setSupportTickets([]);
    setSelectedSupportTicket(null);
    setSupportLoading(true);
    setSupportError('');
    void clientWorkspaceApi.listSupportTickets()
      .then((tickets) => {
        if (!active) return;
        setSupportTickets(tickets);
        setSelectedSupportTicket((current) => current || tickets[0]?.id || null);
      })
      .catch((error: unknown) => {
        if (active) setSupportError(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.ticket_loading_failed'));
      })
      .finally(() => { if (active) setSupportLoading(false); });
    return () => { active = false; };
  }, [section, currentUser.id, t]);

  useEffect(() => {
    if (section !== 'messagerie' || !activeConversationId) return;
    let active = true;
    setMessagingLoading(true);
    setBuyerMessages([]);
    setMessagingError('');
    void clientWorkspaceApi.getConversation(activeConversationId)
      .then((result) => {
        if (!active) return;
        setBuyerMessages(result.messages);
        setBuyerConversations((previous) => previous.map((conversation) =>
          conversation.id === activeConversationId ? result.conversation : conversation
        ));
      })
      .catch((error: unknown) => {
        if (active) setMessagingError(
          error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.conversation_loading_failed')
        );
      })
      .finally(() => { if (active) setMessagingLoading(false); });
    return () => { active = false; };
  }, [section, activeConversationId, t]);

  const activeConversation = buyerConversations.find((conversation) => conversation.id === activeConversationId);

  const handleSelectConversation = (conversationId: string) => {
    setActiveConversationId(conversationId);
    setBuyerMessages([]);
    setMessagingError('');
  };

  const handleMarkConversationRead = useCallback(async (conversationId: string) => {
    try {
      await clientWorkspaceApi.markConversationRead(conversationId);
      setBuyerConversations((previous) => previous.map((conversation) =>
        conversation.id === conversationId
          ? {
              ...conversation,
              unreadCountByUser: { ...conversation.unreadCountByUser, [currentUser.id]: 0 },
            }
          : conversation
      ));
    } catch (error) {
      setMessagingError(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.conversation_mark_read_failed'));
    }
  }, [currentUser.id, t]);

  const handleSendBuyerMessage = async (
    text: string,
    attachments: ConversationMessageRecord['attachments'] = []
  ) => {
    if (!activeConversationId) return;
    try {
      const result = await clientWorkspaceApi.sendMessage(activeConversationId, {
        text,
        attachments,
        targetRecipientLocale: locale,
      });
      setBuyerMessages((previous) => [...previous, result.message]);
      setBuyerConversations((previous) => previous.map((conversation) =>
        conversation.id === result.conversation.id ? result.conversation : conversation
      ));
      setMessagingError('');
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.message_send_failed'), 'error');
      throw error;
    }
  };

  const handleTranslateBuyerMessage = async (
    messageId: string,
    targetLang: ConversationMessageRecord['sourceLang']
  ) => {
    if (!activeConversationId) return;
    const result = await clientWorkspaceApi.translateConversationMessage(
      activeConversationId,
      messageId,
      targetLang
    );
    setBuyerMessages((previous) =>
      previous.map((message) => message.id === result.message.id ? result.message : message)
    );
  };

  const handleUploadBuyerAttachment = async (file: File) => {
    if (!activeConversationId) return null;
    try {
      return await clientWorkspaceApi.uploadMessageAttachment(activeConversationId, file);
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.attachment_upload_failed'), 'error');
      return null;
    }
  };

  const handleCreateSupportTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!supportSubject.trim() || !supportDescription.trim()) return;
    setSupportSubmitting(true);
    setSupportError('');
    try {
      const ticket = await clientWorkspaceApi.createSupportTicket({
        subject: supportSubject.trim(),
        description: supportDescription.trim(),
        category: supportCategory,
        priority: supportPriority,
      });
      setSupportTickets((previous) => [ticket, ...previous]);
      setSelectedSupportTicket(ticket.id);
      setSupportSubject('');
      setSupportDescription('');
      notifyToast(t('buyer_workspace.feedback.ticket_sent'), 'success');
    } catch (error) {
      setSupportError(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.ticket_create_failed'));
    } finally {
      setSupportSubmitting(false);
    }
  };

  const handleRejectBuyerQuote = async () => {
    if (!quoteToRejectId || !quoteRejectReason.trim()) return;
    try {
      const rejected = await clientWorkspaceApi.rejectQuote(quoteToRejectId, quoteRejectReason.trim());
      setMyQuotes((previous) => previous.map((quote) => quote.id === rejected.id ? rejected : quote));
      notifyToast(t('buyer_workspace.feedback.quote_rejected', { quote: rejected.quoteNumber }), 'success');
      setRejectQuoteModalOpen(false);
      setQuoteToRejectId(null);
      setQuoteRejectReason('');
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.quote_reject_failed'), 'error');
    }
  };

  const handleNegotiateBuyerQuote = async () => {
    if (!quoteToNegotiate || !quoteNegotiationPrice.trim() || quoteNegotiationQuantity < 1) return;
    setQuoteNegotiationLoading(true);
    try {
      const updated = await clientWorkspaceApi.negotiateQuote(quoteToNegotiate.id, {
        notes: quoteNegotiationNotes.trim() || undefined,
        lines: quoteToNegotiate.lines.map((line) => ({
          productId: line.productId,
          description: line.description,
          quantity: quoteNegotiationQuantity,
          unitPrice: quoteNegotiationPrice.trim(),
          discountPct: line.discountPct,
          totalLine: (
            Number(quoteNegotiationPrice.trim()) * quoteNegotiationQuantity
          ).toFixed(2),
        })),
      });
      setMyQuotes((previous) => previous.map((quote) => quote.id === updated.id ? updated : quote));
      setQuoteToNegotiate(null);
      setQuoteNegotiationNotes('');
      notifyToast(t('buyer_workspace.feedback.counterproposal_sent', { quote: updated.quoteNumber }), 'success');
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.quote_negotiation_failed'), 'error');
    } finally {
      setQuoteNegotiationLoading(false);
    }
  };

  const handleReplyToSupportTicket = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!selectedSupportTicket || !supportReply.trim()) return;
    setSupportReplySubmitting(true);
    setSupportError('');
    try {
      const updated = await clientWorkspaceApi.replyToSupportTicket(
        selectedSupportTicket,
        supportReply.trim()
      );
      setSupportTickets((previous) => previous.map((ticket) => ticket.id === updated.id ? updated : ticket));
      setSupportReply('');
    } catch (error) {
      setSupportError(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.ticket_reply_failed'));
    } finally {
      setSupportReplySubmitting(false);
    }
  };

  const handleOpenBuyerOrderDispute = async () => {
    if (!disputeOrderId || !disputeDescription.trim()) return;
    try {
      await clientWorkspaceApi.openOrderDispute(disputeOrderId, {
        reason: disputeReason,
        description: disputeDescription.trim(),
      });
      notifyToast(t('buyer_workspace.feedback.dispute_sent'), 'success');
      setDisputeModalOpen(false);
      setDisputeOrderId(null);
      setDisputeDescription('');
      setBuyerRefreshVersion((version) => version + 1);
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.dispute_submit_failed'), 'error');
    }
  };

  const myCommercialDocuments = buyerCommercialDocuments;
  const handleDownloadCommercialDocument = async (documentId: string) => {
    try {
      await clientWorkspaceApi.downloadCommercialDocumentPdf(documentId, locale);
    } catch (error) {
      notifyToast(
        error instanceof Error ? error.message : t('buyer_workspace.billing.pdf_download_failed'),
        'error'
      );
    }
  };
  const myShipments = buyerShipments.filter(
    (s) => s.clientId === currentUser.id || currentUser.role === 'ADMIN'
  );
  const activeTrackingShipment =
    myShipments.find((shipment) => shipment.id === selectedTrackingShipmentId) ||
    myShipments[0];
  const activeTrackingShipmentId = activeTrackingShipment?.id;

  useEffect(() => {
    if (section !== 'logistique' || !activeTrackingShipmentId) {
      setShipmentTracking(null);
      setShipmentTrackingError('');
      setShipmentTrackingLoading(false);
      return;
    }

    let active = true;
    setShipmentTracking(null);
    setShipmentTrackingError('');
    setShipmentTrackingLoading(true);
    void logisticsApi.getShipmentTracking(activeTrackingShipmentId)
      .then((result) => {
        if (!active) return;
        setShipmentTracking(result);
        setBuyerShipments((previous) => previous.map((shipment) =>
          shipment.id === result.shipment.id ? result.shipment : shipment
        ));
      })
      .catch((error: unknown) => {
        if (active) setShipmentTrackingError(
          error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.tracking_load_failed')
        );
      })
      .finally(() => { if (active) setShipmentTrackingLoading(false); });
    return () => { active = false; };
  }, [section, activeTrackingShipmentId, t]);

  // États Catalogue & Filtres
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>('ALL');
  const [incotermFilter, setIncotermFilter] = useState<string>('ALL');
  const [showOnlyFavorites, setShowOnlyFavorites] = useState(false);
  const favorites = catalogFavorites;
  const toggleFavorite = toggleCatalogFavorite;
  const comparedProducts = products.filter((p) => comparisonProductIds.includes(p.id));
  const [isCompareDrawerOpen, setIsCompareDrawerOpen] = useState(false);
  const toggleCompare = (prod: ProductItem) => {
    toggleComparisonProduct(prod.id);
    setIsCompareDrawerOpen(true);
  };

  // États Cycle Commercial & Panier Multi-Devises
  const [cartCurrency, setCartCurrency] = useState<'EUR' | 'USD' | 'TND' | 'MAD'>('EUR');
  const [serverCartValidation, setServerCartValidation] = useState<CartValidationResult | null>(null);
  const [isValidatingCart, setIsValidatingCart] = useState(false);
  const [selectedProvider, setSelectedProvider] = useState<PaymentProvider>('STRIPE');
  const [activePaymentSession, setActivePaymentSession] = useState<import('../services/commercialEngine').GenericPaymentSession | null>(null);

  // États Refus de Devis
  const [rejectQuoteModalOpen, setRejectQuoteModalOpen] = useState(false);
  const [quoteToRejectId, setQuoteToRejectId] = useState<string | null>(null);
  const [quoteRejectReason, setQuoteRejectReason] = useState('');

  // États Litige Commercial
  const [disputeModalOpen, setDisputeModalOpen] = useState(false);
  const [disputeOrderId, setDisputeOrderId] = useState<string | null>(null);
  const [disputeReason, setDisputeReason] = useState<DisputeReason>('DAMAGED_GOODS');
  const [disputeDescription, setDisputeDescription] = useState('');

  // États Checkout & Commande
  const [checkoutStep, setCheckoutStep] = useState(0);
  const [shippingAddr, setShippingAddr] = useState('');
  const [cancelOrderTarget, setCancelOrderTarget] = useState<string | null>(null);

  // États Devis (RFQ)
  const [newQuoteDesc, setNewQuoteDesc] = useState('');
  const [newQuoteQty, setNewQuoteQty] = useState(1);
  const [newQuotePrice, setNewQuotePrice] = useState('');
  const [newQuoteSupplierId, setNewQuoteSupplierId] = useState('');
  const [newQuoteSubmitting, setNewQuoteSubmitting] = useState(false);

  // États Signalement Incident Logistique
  const [incidentModalOpen, setIncidentModalOpen] = useState(false);
  const [incidentShipmentId, setIncidentShipmentId] = useState('');
  const [incidentTitle, setIncidentTitle] = useState('');
  const [incidentDescription, setIncidentDescription] = useState('');
  const [incidentSeverity, setIncidentSeverity] = useState<IncidentRecord['severity']>('MEDIUM');
  const [incidentSubmitting, setIncidentSubmitting] = useState(false);
  const [selectedTrackingShipmentId, setSelectedTrackingShipmentId] = useState('');

  // États Assistant IA B2B Client
  const [aiQuery, setAiQuery] = useState('');
  const [aiLoading, setAiLoading] = useState(false);
  const [aiMessages, setAiMessages] = useState<
    { sender: 'USER' | 'ASSISTANT'; text: string; sources?: string[] }[]
  >([
    {
      sender: 'ASSISTANT',
      text: t('buyer_workspace.ai_assistant.welcome'),
    },
  ]);

  // Sélection Produit / Commande active
  const selectedProduct =
    products.find((p) => p.id === params.id);
  const similarProducts = products
    .filter((p) => p.id !== selectedProduct?.id)
    .slice(0, 3);
  const selectedOrder =
    myOrders.find((o) => o.id === params.id);
  const supplierOptions = Array.from(
    new Map(
      products
        .filter((product) => Boolean(product.supplierId && product.supplierName))
        .map((product) => [
          product.supplierId,
          { id: product.supplierId, name: product.supplierName, productId: product.id },
        ])
    ).values()
  );

  // Calculs financiers du Panier
  const successfulPayments = payments.filter((payment) => payment.status === 'SUCCEEDED');

  const handleValidateBuyerCart = async () => {
    if (cart.length === 0) {
      setServerCartValidation(null);
      return;
    }
    setIsValidatingCart(true);
    try {
      const validation = await clientWorkspaceApi.validateCart(
        cart.map((item) => ({ productId: item.product.id, quantity: item.quantity })),
        cartCurrency
      );
      setServerCartValidation(validation);
      notifyToast(
        validation.valid ? t('buyer_workspace.feedback.cart_recalculated') : validation.warnings.join(' '),
        validation.valid ? 'success' : 'warning'
      );
    } catch (error) {
      setServerCartValidation(null);
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.cart_validation_failed'), 'error');
    } finally {
      setIsValidatingCart(false);
    }
  };

  // KPIs du Tableau de bord
  const ordersPendingCount = myOrders.filter((o) =>
    ['PENDING', 'PENDING_VALIDATION'].includes(o.status)
  ).length;
  const ordersConfirmedCount = myOrders.filter((o) =>
    ['ACCEPTED', 'CONFIRMED', 'PENDING_PAYMENT', 'PAID', 'PREPARING', 'IN_PREPARATION', 'READY_FOR_PICKUP'].includes(o.status)
  ).length;
  const ordersInTransitCount = myOrders.filter((o) =>
    ['SHIPPED', 'IN_TRANSIT'].includes(o.status)
  ).length;
  const ordersCompletedCount = myOrders.filter((o) =>
    ['DELIVERED', 'COMPLETED'].includes(o.status)
  ).length;
  const quotesAwaitingResponseCount = myQuotes.filter((quote) => quote.status === 'SENT').length;
  const receivedQuotesCount = myQuotes.filter((quote) =>
    ['RESPONDED', 'NEGOTIATING', 'QUOTATION_ISSUED', 'ACCEPTED'].includes(quote.status)
  ).length;
  const negotiationsCount = myQuotes.filter((quote) => quote.status === 'NEGOTIATING').length;
  const unpaidInvoices = myInvoices.filter((i) => i.status !== 'PAID');
  const recentActivities = [
    ...myOrders.map((order) => ({
      id: `order-${order.id}`,
      text: t('buyer_workspace.activities.order', { order: order.orderNumber, status: translateStatus(order.status) }),
      time: order.createdAt,
      to: `/client/commandes/${order.id}`,
    })),
    ...myQuotes.map((quote) => ({
      id: `quote-${quote.id}`,
      text: t('buyer_workspace.activities.quote', { quote: quote.quoteNumber, status: translateStatus(quote.status) }),
      time: quote.createdAt,
      to: '/client/devis',
    })),
    ...myInvoices.map((invoice) => ({
      id: `invoice-${invoice.id}`,
      text: t('buyer_workspace.activities.invoice', { invoice: invoice.invoiceNumber, status: translateStatus(invoice.status) }),
      time: invoice.issuedAt,
      to: '/client/factures',
    })),
    ...payments.map((payment) => ({
      id: `payment-${payment.id}`,
      text: t('buyer_workspace.activities.payment', { payment: payment.paymentReference, status: translateStatus(payment.status) }),
      time: payment.createdAt,
      to: '/client/paiements',
    })),
    ...buyerConversations.filter((conversation) => conversation.lastMessageAt).map((conversation) => ({
      id: `message-${conversation.id}`,
      text: t('buyer_workspace.activities.message', { title: conversation.title }),
      time: conversation.lastMessageAt,
      to: '/client/messagerie',
    })),
  ].sort((a, b) => Date.parse(b.time) - Date.parse(a.time)).slice(0, 5);
  const unreadMessageCount = buyerConversations.reduce(
    (total, conversation) => total + (conversation.unreadCountByUser[currentUser.id] || 0),
    0
  );

  const handleInitiatePayment = async (orderId: string, invoiceId?: string) => {
    const keyId = `${orderId}:${selectedProvider}`;
    const idempotencyKey = paymentIdempotencyKeys[keyId] ?? crypto.randomUUID();
    setPaymentIdempotencyKeys((previous) => ({ ...previous, [keyId]: idempotencyKey }));
    setPaymentSubmittingId(invoiceId || orderId);
    try {
      const session = await clientWorkspaceApi.initiatePayment(
        {
          orderId,
          invoiceId,
          provider: selectedProvider,
          customerEmail: currentUser.email,
          currency: cartCurrency,
        },
        idempotencyKey
      );
      setActivePaymentSession(session);
      notifyToast(t('buyer_workspace.feedback.payment_session_created', { provider: session.provider }), 'info');
      void clientWorkspaceApi.listPayments()
        .then(setPayments)
        .catch((error: unknown) => notifyToast(
          error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.payment_refresh_failed'),
          'error'
        ));
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.payment_init_failed'), 'error');
    } finally {
      setPaymentSubmittingId(null);
    }
  };

  // Annulation de commande selon règles métier
  const handleConfirmCancelOrder = async () => {
    if (!cancelOrderTarget) return;
    const target = myOrders.find((o) => o.id === cancelOrderTarget);
    if (!target) return;

    if (target.status === 'SHIPPED' || target.status === 'DELIVERED') {
      notifyToast(t('buyer_workspace.feedback.order_cancellation_blocked'), 'error');
      setCancelOrderTarget(null);
      return;
    }

    try {
      const updated = await clientWorkspaceApi.cancelOrder(
        cancelOrderTarget,
        t('buyer_workspace.feedback.cancellation_reason')
      );
      setMyOrders((previous) => previous.map((order) => order.id === updated.id ? updated : order));
      notifyToast(t('buyer_workspace.feedback.order_cancelled', { order: target.orderNumber }), 'success');
      setCancelOrderTarget(null);
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.order_cancel_failed'), 'error');
    }
  };

  const handleCreateBuyerOrder = async () => {
    if (!shippingAddr.trim()) {
      notifyToast(t('buyer_workspace.feedback.shipping_address_required'), 'warning');
      return;
    }
    if (cart.length === 0) return;

    setOrderSubmitting(true);
    try {
      const validation = await clientWorkspaceApi.validateCart(
        cart.map((item) => ({ productId: item.product.id, quantity: item.quantity })),
        cartCurrency
      );
      setServerCartValidation(validation);
      if (!validation.valid) {
        notifyToast(validation.warnings.join(' ') || t('buyer_workspace.feedback.cart_correction_required'), 'warning');
        return;
      }
      const created = await clientWorkspaceApi.createOrder({
        shippingAddress: shippingAddr.trim(),
        lines: cart.map((item) => ({ productId: item.product.id, quantity: item.quantity })),
        idempotencyKey: cartOrderIdempotencyKey,
      });
      setMyOrders((previous) => [created, ...previous.filter((order) => order.id !== created.id)]);
      setCartOrderIdempotencyKey(crypto.randomUUID());
      cart.forEach((item) => removeFromCart(item.product.id));
      await handleInitiatePayment(created.id, created.invoiceId);
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.order_create_failed'), 'error');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleCreateBuyerQuote = async (event: React.FormEvent) => {
    event.preventDefault();
    const supplier = products.find((product) => product.supplierId === newQuoteSupplierId);
    if (!supplier || !newQuoteDesc.trim() || newQuoteQty < 1) {
      notifyToast(t('buyer_workspace.feedback.quote_details_required'), 'warning');
      return;
    }
    setNewQuoteSubmitting(true);
    try {
      const created = await clientWorkspaceApi.createQuote({
        supplierId: supplier.supplierId,
        supplierName: supplier.supplierName,
        currency: cartCurrency,
        specialInstructions: undefined,
        lines: [{
          productId: supplier.id,
          description: newQuoteDesc.trim(),
          quantity: newQuoteQty,
          ...(newQuotePrice.trim() ? { targetPrice: newQuotePrice.trim() } : {}),
        }],
      });
      setMyQuotes((previous) => [created, ...previous]);
      notifyToast(t('buyer_workspace.feedback.quote_sent', { quote: created.quoteNumber, supplier: created.supplierName }), 'success');
      navigate('/client/devis');
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.quote_create_failed'), 'error');
    } finally {
      setNewQuoteSubmitting(false);
    }
  };

  const handleAcceptBuyerQuote = async (quote: QuoteRecord) => {
    try {
      const accepted = await clientWorkspaceApi.acceptQuote(quote.id);
      setMyQuotes((previous) => previous.map((item) => item.id === accepted.id ? accepted : item));
      setQuoteToConvert(accepted);
      setQuoteDeliveryAddress('');
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.quote_accept_failed'), 'error');
    }
  };

  const handleConvertBuyerQuote = async () => {
    if (!quoteToConvert || !quoteDeliveryAddress.trim()) return;
    setQuoteConversionLoading(true);
    try {
      const result = await clientWorkspaceApi.convertQuote(
        quoteToConvert.id,
        quoteDeliveryAddress.trim()
      );
      setMyQuotes((previous) => previous.map((quote) =>
        quote.id === result.updatedQuote.id ? result.updatedQuote : quote
      ));
      setMyOrders((previous) => [result.createdOrder, ...previous]);
      setQuoteToConvert(null);
      setQuoteDeliveryAddress('');
      notifyToast(t('buyer_workspace.feedback.order_from_quote_created', { order: result.createdOrder.orderNumber }), 'success');
      navigate(`/client/commandes/${result.createdOrder.id}`);
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.quote_convert_failed'), 'error');
    } finally {
      setQuoteConversionLoading(false);
    }
  };

  const handleInitiateInvoicePayment = (invoice: InvoiceRecord) => {
    if (!invoice.orderId) {
      notifyToast(t('buyer_workspace.feedback.invoice_not_payable'), 'error');
      return;
    }
    void handleInitiatePayment(invoice.orderId, invoice.id);
  };

  const handleMarkNotificationRead = async (notificationId: string) => {
    try {
      await clientWorkspaceApi.markNotificationsRead([notificationId]);
      setBuyerNotifications((previous) => previous.map((notification) =>
        notification.id === notificationId ? { ...notification, isRead: true } : notification
      ));
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.notification_mark_read_failed'), 'error');
    }
  };

  const handleMarkAllNotificationsRead = async () => {
    const unreadIds = buyerNotifications.filter((notification) => !notification.isRead).map((notification) => notification.id);
    if (unreadIds.length === 0) return;
    try {
      await clientWorkspaceApi.markNotificationsRead(unreadIds);
      setBuyerNotifications((previous) => previous.map((notification) => ({ ...notification, isRead: true })));
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.notifications_refresh_failed'), 'error');
    }
  };

  // Soumission d'un signalement d'incident
  const handleSubmitIncident = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incidentShipmentId || !incidentTitle.trim()) {
      notifyToast(t('buyer_workspace.feedback.incident_details_required'), 'warning');
      return;
    }
    setIncidentSubmitting(true);
    try {
      const incident = await logisticsApi.reportIncident({
        shipmentId: incidentShipmentId,
        title: incidentTitle.trim(),
        description: incidentDescription.trim(),
        severity: incidentSeverity,
      });
      setBuyerIncidents((previous) => [incident, ...previous]);
      notifyToast(t('buyer_workspace.feedback.incident_sent', { shipment: incidentShipmentId }), 'success');
      setIncidentModalOpen(false);
      setIncidentTitle('');
      setIncidentDescription('');
    } catch (error) {
      notifyToast(error instanceof Error ? error.message : t('buyer_workspace.feedback.errors.incident_submit_failed'), 'error');
    } finally {
      setIncidentSubmitting(false);
    }
  };

  // Requête Assistant IA B2B
  const handleSendAiQuery = async (queryText?: string) => {
    const q = queryText || aiQuery;
    if (!q.trim() || aiLoading) return;
    const userMsg = q.trim();
    setAiQuery('');
    setAiMessages((prev) => [...prev, { sender: 'USER', text: userMsg }]);
    setAiLoading(true);

    try {
      const res = await sendAiAssistantQuery(userMsg);
      setAiMessages((prev) => [
        ...prev,
        {
          sender: 'ASSISTANT',
          text: res.answer,
          sources: res.sources?.map((s) => `${s.title} (${s.domain})`),
        },
      ]);
    } catch {
      setAiMessages((prev) => [
        ...prev,
        {
          sender: 'ASSISTANT',
          text: t('buyer_workspace.ai_assistant.network_error'),
        },
      ]);
    } finally {
      setAiLoading(false);
    }
  };

  return (
    <div className="space-y-6 pb-20 lg:pb-0">
      {/* ===================================================================== */}
      {/* EN-TÊTE ESPACE CLIENT & NAVIGATION MULTI-PAGES                       */}
      {/* ===================================================================== */}
      <div className="rounded-3xl bg-gradient-to-r from-[#0B3438] via-[#104348] to-[#0B3438] text-white p-6 shadow-lg border border-teal-700/60 flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-4">
          <Icon3D name="pallet-load" size="xl" withGlow />
          <div>
            <div className="flex items-center gap-2">
              <Badge variant="orange">{t('buyer_workspace.shell.buyer_area')}</Badge>
              <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-full text-xs font-semibold border bg-emerald-500/20 text-emerald-200 border-emerald-400/40">
                <span className="w-1.5 h-1.5 rounded-full bg-current" aria-hidden="true" />
                {t('buyer_workspace.shell.isolated_access')}
              </span>
            </div>
            <h1 className="text-2xl font-extrabold mt-1">{currentUser.companyName}</h1>
            <p className="text-xs text-teal-200 mt-0.5">
              {t('buyer_workspace.shell.buyer_contact')}: <strong>{currentUser.firstName} {currentUser.lastName}</strong> • {t('buyer_workspace.shell.session')}: <code className="ltr-preserve">{currentUser.activeSessionId}</code>
            </p>
          </div>
        </div>

        {/* Liens de navigation directe */}
        <div className="flex flex-wrap gap-1.5 text-xs">
          {[
            { to: '/client/dashboard', label: t('buyer_workspace.nav.dashboard') },
            { to: '/client/catalogue', label: t('buyer_workspace.nav.catalogue') },
            { to: '/client/fournisseurs', label: t('buyer_workspace.nav.suppliers') },
            { to: '/client/favoris', label: t('buyer_workspace.nav.favorites_count', { count: favorites.length }) },
            { to: '/client/panier', label: t('buyer_workspace.nav.cart_count', { count: cart.reduce((s, i) => s + i.quantity, 0) }) },
            { to: '/client/commandes', label: t('buyer_workspace.nav.orders_count', { count: myOrders.length }) },
            { to: '/client/devis', label: t('buyer_workspace.nav.quotes_count', { count: myQuotes.length }) },
            { to: '/client/logistique', label: t('buyer_workspace.nav.logistics') },
            { to: '/client/factures', label: t('buyer_workspace.nav.invoices_count', { count: myInvoices.length }) },
            { to: '/client/documents', label: t('buyer_workspace.nav.documents') },
            { to: '/client/room-live', label: t('buyer_workspace.nav.room_live') },
            { to: '/client/messagerie', label: t('buyer_workspace.nav.messaging') },
            { to: '/client/entreprise', label: t('buyer_workspace.nav.company') },
            { to: '/client/notifications', label: t('buyer_workspace.nav.notifications') },
            { to: '/client/support', label: t('buyer_workspace.nav.support') },
            { to: '/client/parametres', label: t('buyer_workspace.nav.settings') },
            { to: '/client/kyc', label: t('buyer_workspace.nav.kyc') },
          ].map((l) => (
            <Link
              key={l.to}
              to={l.to}
              className={`px-3 py-1.5 rounded-xl font-semibold transition-colors ${
                (section === 'dashboard' && l.to.includes('dashboard')) ||
                (section === 'catalogue' && l.to.includes('catalogue')) ||
                (section === 'fournisseurs' && l.to.includes('fournisseurs')) ||
                (section === 'favoris' && l.to.includes('favoris')) ||
                (section === 'panier' && l.to.includes('panier')) ||
                (section === 'commandes' && l.to.includes('commandes')) ||
                (section === 'devis' && l.to.includes('devis')) ||
                (section === 'logistique' && l.to.includes('logistique')) ||
                (section === 'factures' && l.to.includes('factures')) ||
                (section === 'documents' && l.to.includes('documents')) ||
                (section === 'room-live' && l.to.includes('room-live')) ||
                (section === 'messagerie' && l.to.includes('messagerie')) ||
                (section === 'entreprise' && l.to.includes('entreprise')) ||
                (section === 'notifications' && l.to.includes('notifications')) ||
                (section === 'support' && l.to.includes('support')) ||
                (section === 'parametres' && l.to.includes('parametres')) ||
                (section === 'kyc' && l.to.includes('kyc'))
                  ? 'bg-[#E85D22] text-white shadow-sm'
                  : 'bg-white/10 hover:bg-white/20 text-white'
              }`}
            >
              {l.label}
            </Link>
          ))}
        </div>
      </div>

      {buyerDataLoading && (
        <div role="status" aria-live="polite" className="rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-600 dark:border-teal-800 dark:bg-[#0B2E32] dark:text-slate-300">
          {t('buyer_workspace.loading_workspace')}
        </div>
      )}
      {buyerDataErrors.length > 0 && (
        <div role="alert" className="rounded-xl border border-amber-400/50 bg-amber-50 px-4 py-3 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <strong>{t('buyer_workspace.partial_load_error')}</strong>
              <ul className="mt-1 list-inside list-disc text-xs">
                {buyerDataErrors.map((error) => <li key={error}>{error}</li>)}
              </ul>
            </div>
            <Button size="sm" variant="secondary" onClick={() => setBuyerRefreshVersion((value) => value + 1)}>
              <RefreshCw className="h-3.5 w-3.5" /> {t('buyer_workspace.retry')}
            </Button>
          </div>
        </div>
      )}

      <nav aria-label={t('buyer_workspace.mobile_nav_aria')} className="fixed inset-x-0 bottom-0 z-40 grid grid-cols-5 border-t border-slate-200 bg-white/95 px-2 py-2 backdrop-blur lg:hidden dark:border-teal-800 dark:bg-[#071E22]/95">
        {[
          { to: '/client/dashboard', label: t('buyer_workspace.mobile.home'), icon: Home },
          { to: '/client/catalogue', label: t('buyer_workspace.mobile.explore'), icon: Compass },
          { to: '/client/favoris', label: t('buyer_workspace.mobile.favorites'), icon: Heart },
          { to: '/client/messagerie', label: t('buyer_workspace.mobile.messages'), icon: MessageSquare },
          { to: '/client/parametres', label: t('buyer_workspace.mobile.account'), icon: UserRound },
        ].map((item) => {
          const Icon = item.icon;
          const isActive = item.to === `/client/${section}` ||
            (item.to === '/client/catalogue' && section === 'product-detail') ||
            (item.to === '/client/parametres' && ['entreprise', 'notifications', 'support', 'kyc'].includes(section));
          return (
            <Link
              key={item.to}
              to={item.to}
              aria-current={isActive ? 'page' : undefined}
              className={`flex min-h-12 flex-col items-center justify-center gap-1 text-[10px] font-semibold ${
                isActive ? 'text-[#E85D22]' : 'text-slate-500 dark:text-slate-300'
              }`}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              {item.label}
            </Link>
          );
        })}
      </nav>

      {/* ===================================================================== */}
      {/* 1. TABLEAU DE BORD CLIENT (/client/dashboard)                         */}
      {/* ===================================================================== */}
      {section === 'dashboard' && (
        <div className="space-y-6">
          {/* BANDEAU BIENVENUE & STATUT KYC PROTÉGÉ */}
          <div className="p-4 rounded-2xl bg-teal-500/10 border border-teal-500/30 flex flex-wrap items-center justify-between gap-4 text-xs">
            <div className="space-y-1">
              <span className="font-bold text-teal-800 dark:text-teal-200 text-sm flex items-center gap-2">
                <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                {t('buyer_workspace.dashboard.kyc_status')}: {currentUser.kycStatus}
              </span>
              <p className="text-slate-600 dark:text-slate-300">
                {t('buyer_workspace.dashboard.kyc_help')}
              </p>
            </div>
            <Link to="/client/kyc">
              <Button size="sm" variant="secondary">{t('buyer_workspace.dashboard.view_kyc')}</Button>
            </Link>
          </div>

          {/* INDICATEURS CALCULÉS DEPUIS LES RESSOURCES AUTORISÉES */}
          <div className="grid grid-cols-2 sm:grid-cols-3 xl:grid-cols-5 gap-3.5">
            {[
              { label: t('buyer_workspace.dashboard.received_quotes'), count: receivedQuotesCount, sub: t('buyer_workspace.dashboard.supplier_proposals'), icon: 'checklist' as const, badge: 'orange' as const },
              { label: t('buyer_workspace.dashboard.pending_requests'), count: quotesAwaitingResponseCount, sub: t('buyer_workspace.dashboard.awaiting_supplier'), icon: 'checklist' as const, badge: 'neutral' as const },
              { label: t('buyer_workspace.dashboard.active_negotiations'), count: negotiationsCount, sub: t('buyer_workspace.dashboard.proposals_in_progress'), icon: 'checklist' as const, badge: 'warning' as const },
              { label: t('buyer_workspace.dashboard.orders'), count: myOrders.length, sub: t('buyer_workspace.dashboard.purchase_history'), icon: 'parcel-stack' as const, badge: 'orange' as const },
              { label: t('buyer_workspace.dashboard.orders_to_confirm'), count: ordersPendingCount, sub: t('buyer_workspace.dashboard.server_status'), icon: 'checklist' as const, badge: 'neutral' as const },
              { label: t('buyer_workspace.dashboard.confirmed'), count: ordersConfirmedCount, sub: t('buyer_workspace.dashboard.in_preparation'), icon: 'warehouse' as const, badge: 'info' as const },
              { label: t('buyer_workspace.dashboard.in_delivery'), count: ordersInTransitCount, sub: t('buyer_workspace.dashboard.in_transit'), icon: 'semi-truck' as const, badge: 'warning' as const },
              { label: t('buyer_workspace.dashboard.completed'), count: ordersCompletedCount, sub: t('buyer_workspace.dashboard.delivered'), icon: 'proof-of-delivery' as const, badge: 'success' as const },
              { label: t('buyer_workspace.dashboard.transactions'), count: payments.length, sub: t('buyer_workspace.dashboard.recorded_payments'), icon: 'payment' as const, badge: 'info' as const },
              { label: t('buyer_workspace.dashboard.invoices_available'), count: myInvoices.length, sub: t('buyer_workspace.dashboard.billing_documents'), icon: 'invoice' as const, badge: 'orange' as const },
              { label: t('buyer_workspace.dashboard.unread_messages'), count: unreadMessageCount, sub: t('buyer_workspace.dashboard.supplier_conversations'), icon: 'mailbox' as const, badge: 'info' as const },
            ].map((k) => (
              <Card key={k.label} className="p-4">
                <div className="flex items-start justify-between">
                  <div>
                    <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">{k.label}</p>
                    <p className="text-2xl font-black mt-1 text-slate-900 dark:text-white">{k.count}</p>
                    <p className="text-[10px] text-slate-400 mt-0.5">{k.sub}</p>
                  </div>
                  <Icon3D name={k.icon} size="md" withGlow />
                </div>
              </Card>
            ))}
          </div>

          {/* FACTURES IMPAYÉES & ACTION DIRECTE */}
          {unpaidInvoices.length > 0 && (
            <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 flex flex-wrap items-center justify-between gap-4 text-xs">
              <div className="flex items-center gap-3">
                <AlertTriangle className="w-5 h-5 text-amber-500 shrink-0" />
                <div>
                  <p className="font-bold text-sm text-amber-800 dark:text-amber-300">
                    {t('buyer_workspace.dashboard.unpaid_invoice_count', { count: unpaidInvoices.length })}
                  </p>
                  <p className="text-slate-600 dark:text-slate-300">
                    {t('buyer_workspace.dashboard.unpaid_invoice_help')}
                  </p>
                </div>
              </div>
              <Link to="/client/factures">
                <Button size="sm" variant="primary">{t('buyer_workspace.dashboard.view_invoices')}</Button>
              </Link>
            </div>
          )}

          {/* DERNIERS ACHATS & ACTIONS DIRECTES */}
          <Card
            title={t('buyer_workspace.dashboard.recent_orders')}
            subtitle={t('buyer_workspace.dashboard.orders_subtitle')}
            action={
              <Link to="/client/catalogue">
                <Button size="sm" variant="primary">{t('buyer_workspace.dashboard.new_order')}</Button>
              </Link>
            }
          >
            <DataTable
              caption={t('buyer_workspace.dashboard.recent_orders_caption')}
              keyExtractor={(o) => o.id}
              data={myOrders.slice(0, 5)}
              columns={[
                {
                  key: 'ref',
                  header: t('buyer_workspace.table.order_number'),
                  isRowHeader: true,
                  render: (o) => (
                    <Link to={`/client/commandes/${o.id}`} className="font-mono font-bold text-[#E85D22] hover:underline">
                      {o.orderNumber}
                    </Link>
                  ),
                },
                {
                  key: 'supp',
                  header: t('buyer_workspace.table.supplier'),
                  render: (o) => <span className="text-xs font-semibold">{o.supplierName}</span>,
                },
                {
                  key: 'date',
                  header: t('common.date'),
                  render: (o) => <span className="font-mono text-xs text-slate-400">{formatDateTime(o.createdAt)}</span>,
                },
                {
                  key: 'total',
                  header: t('buyer_workspace.table.total_incl_tax'),
                  render: (o) => (
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {formatCurrency(parseFloat(o.totalAmount))}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: t('common.status'),
                  render: (o) => (
                    <Badge
                      variant={
                        o.status === 'DELIVERED'
                          ? 'success'
                          : o.status === 'SHIPPED'
                          ? 'orange'
                          : o.status === 'CANCELLED'
                          ? 'danger'
                          : 'info'
                      }
                    >
                      {o.status}
                    </Badge>
                  ),
                },
                {
                  key: 'actions',
                  header: t('common.actions'),
                  render: (o) => (
                    <Link to={`/client/commandes/${o.id}`}>
                      <Button size="sm" variant="secondary">{t('buyer_workspace.dashboard.timeline_details')}</Button>
                    </Link>
                  ),
                },
              ]}
            />
          </Card>

          {/* NOTIFICATIONS & ACTIVITÉS RÉCENTES DU CLIENT */}
          <div className="grid md:grid-cols-2 gap-6 text-xs">
            <Card title={t('buyer_workspace.dashboard.delivery_alerts')}>
              <div className="space-y-2.5">
                {buyerNotifications.slice(0, 4).map((n) => (
                  <div
                    key={n.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 flex items-start gap-3"
                  >
                    <Icon3D name="mailbox" size="sm" />
                    <div className="flex-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold text-slate-900 dark:text-white">{n.title}</span>
                        <span className="text-[10px] text-slate-400 font-mono">{formatDateTime(n.createdAt)}</span>
                      </div>
                      <p className="text-slate-500 mt-0.5">{n.body}</p>
                    </div>
                  </div>
                ))}
                {buyerNotifications.length === 0 && !buyerDataLoading && (
                  <p className="py-4 text-center text-slate-500">{t('buyer_workspace.no_notifications')}</p>
                )}
              </div>
            </Card>

            <Card title={t('buyer_workspace.dashboard.recent_activity')}>
              <div className="space-y-2.5">
                {recentActivities.map((activity) => (
                  <Link
                    key={activity.id}
                    to={activity.to}
                    className="flex items-center justify-between gap-3 rounded-xl border border-slate-200 bg-slate-50 p-3 hover:border-[#E85D22] dark:border-teal-800 dark:bg-[#082225]"
                  >
                    <span className="text-slate-700 dark:text-slate-300">{activity.text}</span>
                    <time className="shrink-0 font-mono text-slate-400" dateTime={activity.time}>
                      {formatDateTime(activity.time)}
                    </time>
                  </Link>
                ))}
                {recentActivities.length === 0 && !buyerDataLoading && (
                  <p className="py-4 text-center text-slate-500">{t('buyer_workspace.dashboard.no_recent_activity')}</p>
                )}
              </div>
            </Card>
          </div>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 2. CATALOGUE PRODUITS & COMPARATEUR (/client/catalogue)               */}
      {/* ===================================================================== */}
      {section === 'catalogue' && (
        <div className="space-y-6">
          {/* BARRE DE RECHERCHE INTELLIGENTE & FILTRES MULTICRITÈRES */}
          <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex-1 min-w-[280px]">
                <SearchBar
                  value={search}
                  onChange={setSearch}
                  placeholder={t('buyer_workspace.catalog.search_placeholder')}
                />
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs">
                <Button
                  size="sm"
                  variant={showOnlyFavorites ? 'primary' : 'secondary'}
                  onClick={() => setShowOnlyFavorites(!showOnlyFavorites)}
                >
                  <Heart className={`w-3.5 h-3.5 ${showOnlyFavorites ? 'fill-current' : ''}`} />
                  {t('buyer_workspace.nav.favorites_count', { count: favorites.length })}
                </Button>

                <Button
                  size="sm"
                  variant={comparedProducts.length > 0 ? 'teal' : 'secondary'}
                  onClick={() => setIsCompareDrawerOpen(true)}
                >
                  <Scale className="w-3.5 h-3.5" />
                  {t('buyer_workspace.catalog.compare_count', { count: comparedProducts.length })}
                </Button>

                <Link to="/client/panier">
                  <Button size="sm" variant="primary">
                    <ShoppingCart className="w-3.5 h-3.5" />
                    {t('buyer_workspace.nav.cart_count', { count: cart.reduce((s, i) => s + i.quantity, 0) })}
                  </Button>
                </Link>
              </div>
            </div>

            {/* FILTRES PAR CATÉGORIES & INCOTERMS */}
            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3 text-xs">
              <div>
                <label className="font-bold text-slate-500 block mb-1">{t('buyer_workspace.catalog.category_label')}</label>
                <select
                  value={categoryFilter}
                  onChange={(e) => setCategoryFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                >
                  <option value="ALL">{t('buyer_workspace.catalog.all_categories')}</option>
                  {categories.map((c) => (
                    <option key={c.id} value={c.code}>
                      {c.name[locale] || c.name.fr}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-500 block mb-1">{t('buyer_workspace.catalog.incoterm_label')}</label>
                <select
                  value={incotermFilter}
                  onChange={(e) => setIncotermFilter(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                >
                  <option value="ALL">{t('buyer_workspace.catalog.all_incoterms')}</option>
                  <option value="DAP">DAP (Delivered At Place)</option>
                  <option value="CIF">CIF (Cost, Insurance & Freight)</option>
                  <option value="FOB">FOB (Free On Board)</option>
                  <option value="EXW">EXW (Ex Works)</option>
                </select>
              </div>

              <div className="flex items-end">
                <p className="text-[11px] text-slate-500 pb-2">
                  {t('buyer_workspace.catalog.certified_product_count', { count: products.length })}
                </p>
              </div>
            </div>
          </div>

          {/* GRILLE DES PRODUITS DU CATALOGUE */}
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {products
              .filter((p) => {
                const matchSearch =
                  p.name[locale]?.toLowerCase().includes(search.toLowerCase()) ||
                  p.name.fr.toLowerCase().includes(search.toLowerCase()) ||
                  p.sku.toLowerCase().includes(search.toLowerCase()) ||
                  p.category.toLowerCase().includes(search.toLowerCase());
                const matchCategory =
                  categoryFilter === 'ALL' || p.category.includes(categoryFilter);
                const matchIncoterm =
                  incotermFilter === 'ALL' || p.incoterm === incotermFilter;
                const matchFavorite = !showOnlyFavorites || favorites.includes(p.id);
                return matchSearch && matchCategory && matchIncoterm && matchFavorite;
              })
              .map((prod) => {
                const isFav = favorites.includes(prod.id);
                const isCompared = comparedProducts.some((cp) => cp.id === prod.id);

                return (
                  <Card key={prod.id} className="flex flex-col justify-between hover:border-[#E85D22] transition-all">
                    <div className="space-y-4">
                      <div className="flex items-start justify-between gap-3">
                        <Icon3D name={prod.icon3d} size="xl" withGlow />
                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => toggleFavorite(prod.id)}
                            className={`p-1.5 rounded-lg border transition-colors ${
                              isFav
                                ? 'bg-red-500/10 border-red-500/30 text-red-500'
                                : 'bg-slate-100 dark:bg-teal-900/60 border-slate-200 dark:border-teal-800 text-slate-400 hover:text-red-500'
                            }`}
                            title={t(isFav ? 'buyer_workspace.catalog.remove_favorite' : 'buyer_workspace.catalog.add_favorite')}
                          >
                            <Heart className={`w-4 h-4 ${isFav ? 'fill-current' : ''}`} />
                          </button>

                          <button
                            type="button"
                            onClick={() => toggleCompare(prod)}
                            className={`p-1.5 rounded-lg border transition-colors ${
                              isCompared
                                ? 'bg-[#E85D22]/10 border-[#E85D22]/30 text-[#E85D22]'
                                : 'bg-slate-100 dark:bg-teal-900/60 border-slate-200 dark:border-teal-800 text-slate-400 hover:text-[#E85D22]'
                            }`}
                            title={t(isCompared ? 'buyer_workspace.catalog.remove_comparison' : 'buyer_workspace.catalog.compare_product')}
                          >
                            <Scale className="w-4 h-4" />
                          </button>
                        </div>
                      </div>

                      <div>
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-[#E85D22]">{prod.category}</span>
                          <Badge variant="orange">{prod.incoterm}</Badge>
                        </div>
                        <Link
                          to={`/client/catalogue/${prod.id}`}
                          className="block text-base font-bold mt-1 text-slate-900 dark:text-white hover:text-[#E85D22]"
                        >
                          {prod.name[locale] || prod.name.fr}
                        </Link>
                        <p className="text-xs text-slate-500 mt-0.5">{t('buyer_workspace.table.supplier')}: {prod.supplierName}</p>
                        <p className="text-xs text-slate-600 dark:text-slate-300 mt-2 line-clamp-2 leading-relaxed">
                          {prod.description[locale] || prod.description.fr}
                        </p>
                      </div>
                    </div>

                    <div className="pt-4 mt-4 border-t border-slate-100 dark:border-teal-800/60 space-y-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <p className="text-lg font-black text-slate-900 dark:text-white">
                            {formatCurrency(parseFloat(prod.unitPrice))}
                          </p>
                          <p className="text-[11px] text-slate-500">
                            {t('buyer_workspace.catalog.price_excluding_tax')} / {prod.unit} • {t('buyer_workspace.catalog.in_stock')}: <strong className="text-emerald-600 dark:text-emerald-400">{prod.stockAvailable}</strong>
                          </p>
                          <p className="text-[10px] text-amber-600 dark:text-amber-400 font-bold">
                            {t('buyer_workspace.catalog.minimum_order_quantity')}: {prod.minOrderQuantity || 1} {prod.unit}
                          </p>
                        </div>
                        <div className="flex gap-1.5">
                          <Link to={`/client/catalogue/${prod.id}`}>
                            <Button size="sm" variant="secondary">{t('common.details')}</Button>
                          </Link>
                          <Button
                            size="sm"
                            variant="primary"
                            onClick={() => {
                              addToCart(prod, prod.minOrderQuantity || 1);
                            }}
                          >
                            {t('buyer_workspace.catalog.add_to_cart')}
                          </Button>
                        </div>
                      </div>
                    </div>
                  </Card>
                );
              })}
          </div>

          {/* TIROIR DU COMPARATEUR DE PRODUITS B2B */}
          <Drawer
            open={isCompareDrawerOpen}
            onClose={() => setIsCompareDrawerOpen(false)}
            title={t('buyer_workspace.catalog.comparison_title', { count: comparedProducts.length })}
            subtitle={t('buyer_workspace.catalog.comparison_subtitle')}
          >
            {comparedProducts.length === 0 ? (
              <div className="py-12 text-center text-xs text-slate-500 space-y-2">
                <Scale className="w-8 h-8 mx-auto text-slate-400" />
                <p>{t('buyer_workspace.catalog.no_products_to_compare')}</p>
                <p className="text-[11px]">{t('buyer_workspace.catalog.compare_help')}</p>
              </div>
            ) : (
              <div className="space-y-4 text-xs">
                <div className="grid grid-cols-2 gap-3">
                  {comparedProducts.map((p) => (
                    <div
                      key={p.id}
                      className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2 relative"
                    >
                      <button
                        type="button"
                        onClick={() => toggleCompare(p)}
                        className="absolute top-2 right-2 text-slate-400 hover:text-red-500 p-1"
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                      <Icon3D name={p.icon3d} size="md" />
                      <p className="font-bold text-slate-900 dark:text-white line-clamp-1">{p.name[locale] || p.name.fr}</p>
                      <p className="font-mono text-xs text-[#E85D22] font-extrabold">{formatCurrency(parseFloat(p.unitPrice))}</p>
                      <div className="space-y-1 text-[11px] text-slate-500 pt-1 border-t border-slate-200 dark:border-teal-800">
                        <p>{t('buyer_workspace.catalog.stock')}: <strong>{p.stockAvailable} {p.unit}</strong></p>
                        <p>{t('buyer_workspace.catalog.incoterm')}: <Badge variant="neutral">{p.incoterm}</Badge></p>
                        <p>{t('buyer_workspace.catalog.origin')}: {p.originCountry}</p>
                        <p>{t('buyer_workspace.catalog.lead_time', { count: p.leadTimeDays })}</p>
                      </div>
                      <Button
                        size="sm"
                        variant="primary"
                        className="w-full mt-2"
                        onClick={() => {
                          addToCart(p, 1);
                          notifyToast(t('buyer_workspace.catalog.added_to_cart', { name: p.name[locale] || p.name.fr }), 'success');
                        }}
                      >
                        {t('buyer_workspace.catalog.add_to_cart')}
                      </Button>
                    </div>
                  ))}
                </div>

                <div className="flex justify-between pt-2 border-t border-slate-200 dark:border-teal-800">
                  <Button size="sm" variant="secondary" onClick={() => clearComparison()}>
                    {t('buyer_workspace.catalog.reset_comparison')}
                  </Button>
                  <Button size="sm" variant="teal" onClick={() => setIsCompareDrawerOpen(false)}>
                    {t('buyer_workspace.catalog.close_comparison')}
                  </Button>
                </div>
              </div>
            )}
          </Drawer>
        </div>
      )}

      {section === 'favoris' && (
        <Card title={t('buyer_workspace.favorites.title')} subtitle={t('buyer_workspace.favorites.subtitle')}>
          {products.filter((product) => favorites.includes(product.id)).length === 0 ? (
            <div role="status" className="py-10 text-center text-sm text-slate-500">
              {t('buyer_workspace.favorites.empty')}
              <div className="mt-4"><Link to="/client/catalogue"><Button variant="primary">{t('buyer_workspace.favorites.explore_catalog')}</Button></Link></div>
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {products.filter((product) => favorites.includes(product.id)).map((product) => (
                <article key={product.id} className="rounded-xl border border-slate-200 p-4 dark:border-teal-800">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h2 className="font-bold text-slate-900 dark:text-white">
                        {product.name[locale] || product.name.fr}
                      </h2>
                      <p className="mt-1 text-xs text-slate-500">{product.supplierName}</p>
                    </div>
                    <Button
                      size="sm"
                      variant="secondary"
                      aria-label={t('buyer_workspace.favorites.remove_aria', { name: product.name[locale] || product.name.fr })}
                      onClick={() => toggleFavorite(product.id)}
                    >
                      <Heart className="h-4 w-4 fill-current text-[#E85D22]" />
                    </Button>
                  </div>
                  <div className="mt-4 flex items-center justify-between gap-3 text-sm">
                    <span className="font-mono font-semibold">{product.unitPrice} {product.currency}</span>
                    <Badge variant={product.status === 'PUBLISHED' ? 'success' : 'warning'}>
                      {t(product.status === 'PUBLISHED' ? 'buyer_workspace.favorites.available' : 'buyer_workspace.favorites.unavailable')}
                    </Badge>
                  </div>
                  <Link className="mt-4 inline-block text-sm font-semibold text-[#E85D22] hover:underline" to={`/client/catalogue/${product.id}`}>
                    {t('buyer_workspace.favorites.view_product')}
                  </Link>
                </article>
              ))}
            </div>
          )}
        </Card>
      )}

      {section === 'fournisseurs' && (
        <Card title={t('buyer_workspace.suppliers.title')} subtitle={t('buyer_workspace.suppliers.subtitle')}>
          {supplierOptions.length === 0 ? (
            <div role="status" className="py-10 text-center text-sm text-slate-500">
              {t('buyer_workspace.suppliers.empty')}
            </div>
          ) : (
            <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
              {supplierOptions.map((supplier) => (
                <article key={supplier.id} className="rounded-xl border border-slate-200 p-4 dark:border-teal-800">
                  <h2 className="font-bold text-slate-900 dark:text-white">{supplier.name}</h2>
                  <p className="mt-1 text-xs text-slate-500">
                    {t('buyer_workspace.suppliers.published_product_count', { count: products.filter((product) => product.supplierId === supplier.id).length })}
                  </p>
                  <Link className="mt-4 inline-block text-sm font-semibold text-[#E85D22] hover:underline" to={`/client/catalogue/${supplier.productId}`}>
                    {t('buyer_workspace.suppliers.view_product')}
                  </Link>
                </article>
              ))}
            </div>
          )}
        </Card>
      )}

      {/* ===================================================================== */}
      {/* 2B. FICHE PRODUIT DÉTAILLÉE (/client/catalogue/:id)                   */}
      {/* ===================================================================== */}
      {section === 'product-detail' && (
        selectedProduct ? (
        <div className="space-y-6">
          <Card
            title={t('buyer_workspace.product.title', { name: selectedProduct.name[locale] || selectedProduct.name.fr })}
            subtitle={t('buyer_workspace.product.subtitle', { sku: selectedProduct.sku, supplier: selectedProduct.supplierName, origin: selectedProduct.originCountry })}
            action={
              <Link to="/client/catalogue">
                <Button size="sm" variant="secondary">{t('buyer_workspace.product.back_to_catalog')}</Button>
              </Link>
            }
          >
            <div className="grid md:grid-cols-12 gap-8 items-start">
              <div className="md:col-span-5 flex flex-col items-center justify-center p-8 rounded-3xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-4">
                <Icon3D name={selectedProduct.icon3d} size="2xl" withGlow />
                <div className="flex items-center gap-2">
                  <Badge variant="orange">{selectedProduct.incoterm}</Badge>
                  <Badge variant="info">{t('buyer_workspace.catalog.origin')} {selectedProduct.originCountry}</Badge>
                </div>
              </div>

              <div className="md:col-span-7 space-y-4 text-xs">
                <div>
                  <span className="text-xs font-bold text-[#E85D22] uppercase tracking-wide">
                    {selectedProduct.category}
                  </span>
                  <h2 className="text-xl font-black mt-1 text-slate-900 dark:text-white">
                    {selectedProduct.name[locale] || selectedProduct.name.fr}
                  </h2>
                  <p className="text-slate-600 dark:text-slate-300 mt-2 leading-relaxed text-sm">
                    {selectedProduct.description[locale] || selectedProduct.description.fr}
                  </p>
                </div>

                <div className="grid grid-cols-3 gap-3 p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800">
                  <div>
                    <span className="text-slate-400 font-medium">{t('buyer_workspace.product.unit_price_excluding_tax')}</span>
                    <p className="text-xl font-black text-[#E85D22] mt-0.5">
                      {formatCurrency(parseFloat(selectedProduct.unitPrice))}
                    </p>
                    <p className="text-[10px] text-slate-400">{t('buyer_workspace.product.supplier_catalog_price')}</p>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium">{t('buyer_workspace.catalog.stock_available')}</span>
                    <p className="text-xl font-black text-emerald-600 dark:text-emerald-400 mt-0.5">
                      {selectedProduct.stockAvailable} {selectedProduct.unit}
                    </p>
                    <p className="text-[10px] text-slate-400">{t('buyer_workspace.product.reserved_stock', { count: selectedProduct.stockReserved })}</p>
                  </div>
                  <div>
                    <span className="text-slate-400 font-medium">{t('buyer_workspace.product.shipping_lead_time')}</span>
                    <p className="text-xl font-black text-slate-900 dark:text-white mt-0.5">
                      {t('buyer_workspace.catalog.lead_time', { count: selectedProduct.leadTimeDays })}
                    </p>
                    <p className="text-[10px] text-slate-400">{t('buyer_workspace.product.direct_freight')}</p>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-2">
                  <Button
                    variant="primary"
                    size="lg"
                    onClick={() => {
                      addToCart(selectedProduct, 1);
                      notifyToast(t('buyer_workspace.catalog.added_to_cart', { name: selectedProduct.name[locale] || selectedProduct.name.fr }), 'success');
                    }}
                  >
                    <ShoppingCart className="w-4 h-4" />
                    {t('buyer_workspace.product.add_to_b2b_cart')}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => toggleCompare(selectedProduct)}
                  >
                    <Scale className="w-4 h-4" />
                    {t('buyer_workspace.catalog.compare_product')}
                  </Button>
                  <Button
                    variant="secondary"
                    onClick={() => toggleFavorite(selectedProduct.id)}
                  >
                    <Heart className={`w-4 h-4 ${favorites.includes(selectedProduct.id) ? 'fill-current text-red-500' : ''}`} />
                    {t(favorites.includes(selectedProduct.id) ? 'buyer_workspace.catalog.favorite' : 'buyer_workspace.catalog.add_favorite')}
                  </Button>
                </div>
              </div>
            </div>
          </Card>

          {/* PRODUITS SIMILAIRES */}
          <Card title={t('buyer_workspace.product.related_products')}>
            <div className="grid sm:grid-cols-3 gap-4 text-xs">
              {similarProducts.map((sp) => (
                <div
                  key={sp.id}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 flex items-center justify-between gap-3"
                >
                  <div className="flex items-center gap-3">
                    <Icon3D name={sp.icon3d} size="md" withGlow />
                    <div>
                      <Link to={`/client/catalogue/${sp.id}`} className="font-bold text-slate-900 dark:text-white hover:text-[#E85D22]">
                        {sp.name[locale] || sp.name.fr}
                      </Link>
                      <p className="text-slate-500 font-mono mt-0.5">{formatCurrency(parseFloat(sp.unitPrice))}</p>
                    </div>
                  </div>
                  <Button
                    size="sm"
                    variant="primary"
                    onClick={() => {
                      addToCart(sp, 1);
                      notifyToast(t('buyer_workspace.catalog.added_to_cart', { name: sp.name[locale] || sp.name.fr }), 'success');
                    }}
                  >
                    +
                  </Button>
                </div>
              ))}
            </div>
          </Card>
        </div>
        ) : (
          <Card title={t('buyer_workspace.product.not_found')}>
            <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
              {t('buyer_workspace.product.unavailable')}
            </p>
            <Link to="/client/catalogue" className="mt-4 inline-block">
              <Button variant="secondary">{t('buyer_workspace.product.back_to_catalog')}</Button>
            </Link>
          </Card>
        )
      )}

      {/* ===================================================================== */}
      {/* 3. PANIER COMMERCIAL B2B (/client/panier)                             */}
      {/* ===================================================================== */}
      {section === 'panier' && (
        <Card
          title={t('buyer_workspace.cart.title')}
          subtitle={t('buyer_workspace.cart.subtitle')}
          action={
            <div className="flex items-center gap-2">
              <select
                value={cartCurrency}
                onChange={(e) => {
                  const newCurr = e.target.value as typeof cartCurrency;
                  setCartCurrency(newCurr);
                  setServerCartValidation(null);
                }}
                className="px-2.5 py-1 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 text-xs font-bold"
                title={t('buyer_workspace.cart.select_currency')}
              >
                <option value="EUR">EUR (€)</option>
                <option value="USD">USD ($)</option>
                <option value="TND">TND (DT)</option>
                <option value="MAD">MAD (DH)</option>
              </select>
              <Link to="/client/checkout">
                <Button size="sm" variant="primary" disabled={cart.length === 0}>
                  {t('buyer_workspace.cart.proceed_to_checkout')} →
                </Button>
              </Link>
            </div>
          }
        >
          {cart.length === 0 ? (
            <div className="text-center py-12 space-y-3">
              <Icon3D name="hand-truck" size="xl" />
              <p className="text-sm font-bold text-slate-600 dark:text-slate-300">{t('buyer_workspace.cart.empty')}</p>
              <Link to="/client/catalogue">
                <Button variant="primary">{t('buyer_workspace.cart.explore_catalog')}</Button>
              </Link>
            </div>
          ) : (
            <div className="space-y-4">
              {/* BANDEAU DE VALIDATION SERVEUR DES PRIX ET DES STOCKS */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-bold text-slate-800 dark:text-white flex items-center gap-1.5">
                    <ShieldCheck className="w-4 h-4 text-emerald-500" />
                    {t('buyer_workspace.cart.server_control')}
                  </span>
                  <p className="text-[11px] text-slate-500 mt-0.5">
                    {t('buyer_workspace.cart.server_control_help')}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="secondary"
                  disabled={isValidatingCart}
                  onClick={() => { void handleValidateBuyerCart(); }}
                >
                  <RefreshCw className={`w-3.5 h-3.5 ${isValidatingCart ? 'animate-spin' : ''}`} />
                  {t('buyer_workspace.cart.validate_stock')}
                </Button>
              </div>

              {/* ALERTES SERVEUR LE CAS ÉCHÉANT */}
              {serverCartValidation && !serverCartValidation.valid && (
                <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-xs space-y-2">
                  <div className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-400">
                    <AlertTriangle className="w-4 h-4" />
                    {t('buyer_workspace.cart.availability_alerts')}
                  </div>
                  <ul className="list-disc list-inside space-y-1 text-slate-700 dark:text-slate-300 text-[11px]">
                    {serverCartValidation.warnings.map((anom: string, idx: number) => (
                      <li key={idx}>{anom}</li>
                    ))}
                  </ul>
                </div>
              )}

              {cart.map((item) => (
                <div
                  key={item.product.id}
                  className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-4 text-xs"
                >
                  <div className="flex items-center gap-3">
                    <Icon3D name={item.product.icon3d} size="md" withGlow />
                    <div>
                      <p className="text-sm font-bold text-slate-900 dark:text-white">
                        {item.product.name[locale] || item.product.name.fr}
                      </p>
                      <p className="text-slate-500 font-mono">
                        SKU : {item.product.sku} • Prix catalogue : {item.product.unitPrice} {item.product.currency} / {item.product.unit}
                      </p>
                    </div>
                  </div>

                  <div className="flex items-center gap-4">
                    <div className="inline-flex items-center gap-2 bg-white dark:bg-[#0B2D31] border border-slate-200 dark:border-teal-800 rounded-xl px-2.5 py-1">
                      <button
                        type="button"
                        onClick={() => {
                          updateCartQuantity(item.product.id, -1);
                          setServerCartValidation(null);
                        }}
                        className="p-1 hover:text-[#E85D22]"
                        title={t('buyer_workspace.cart.decrease')}
                      >
                        <Minus className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-bold px-2">{item.quantity}</span>
                      <button
                        type="button"
                        onClick={() => {
                          updateCartQuantity(item.product.id, 1);
                          setServerCartValidation(null);
                        }}
                        className="p-1 hover:text-[#E85D22]"
                        title={t('buyer_workspace.cart.increase')}
                      >
                        <Plus className="w-3.5 h-3.5" />
                      </button>
                    </div>

                    <span className="font-black text-sm text-slate-900 dark:text-white min-w-[90px] text-end font-mono">
                      {(parseFloat(item.product.unitPrice) * item.quantity).toFixed(2)} {item.product.currency}
                    </span>

                    <button
                      type="button"
                      onClick={() => {
                        removeFromCart(item.product.id);
                        setServerCartValidation(null);
                      }}
                      className="p-1.5 text-red-500 hover:bg-red-500/10 rounded-lg"
                      title={t('buyer_workspace.cart.remove_item')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              ))}

              <div className="p-4 rounded-2xl bg-white dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2 text-xs">
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('buyer_workspace.cart.subtotal_excluding_tax')}</span>
                  <span className="font-mono font-bold">
                    {serverCartValidation ? `${serverCartValidation.subtotalAmount} ${serverCartValidation.currency}` : t('buyer_workspace.cart.to_validate')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('buyer_workspace.cart.tax')}</span>
                  <span className="font-mono">
                    {serverCartValidation ? `${serverCartValidation.taxAmount} ${serverCartValidation.currency}` : t('buyer_workspace.cart.to_validate')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">{t('buyer_workspace.cart.shipping_fees')}</span>
                  <span className="font-mono">
                    {serverCartValidation ? `${serverCartValidation.shippingAmount} ${serverCartValidation.currency}` : t('buyer_workspace.cart.to_validate')}
                  </span>
                </div>
                <div className="flex justify-between text-base font-black pt-2 border-t border-slate-200 dark:border-teal-800 text-[#E85D22]">
                  <span>{t('buyer_workspace.cart.total_including_tax')}</span>
                  <span className="font-mono">
                    {serverCartValidation ? `${serverCartValidation.totalAmount} ${serverCartValidation.currency}` : t('buyer_workspace.cart.to_validate')}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap justify-between gap-3 pt-2">
                <Link to="/client/devis/nouveau">
                  <Button variant="secondary">{t('buyer_workspace.cart.request_quote')}</Button>
                </Link>
                <Link to="/client/checkout">
                  <Button variant="primary" size="lg">
                    {t('buyer_workspace.cart.proceed_to_checkout')} →
                  </Button>
                </Link>
              </div>
            </div>
          )}
        </Card>
      )}

      {/* ===================================================================== */}
      {/* 3B. CHECKOUT VALIDATION & STEPPER (/client/checkout)                  */}
      {/* ===================================================================== */}
      {section === 'checkout' && (
        <Card
          title={t('buyer_workspace.checkout.title')}
          subtitle={t('buyer_workspace.checkout.subtitle')}
        >
          <div className="space-y-6">
            <Stepper
              currentStepIndex={checkoutStep}
              onStepClick={setCheckoutStep}
              steps={[
                { id: 'addr', label: t('buyer_workspace.checkout.step_destination'), description: t('buyer_workspace.checkout.step_destination_help') },
                { id: 'mode', label: t('buyer_workspace.checkout.step_transport'), description: t('buyer_workspace.checkout.step_transport_help') },
                { id: 'pay', label: t('buyer_workspace.checkout.step_payment'), description: t('buyer_workspace.checkout.step_payment_help') },
              ]}
            />

            <div className="grid md:grid-cols-2 gap-6 text-xs">
              <div className="space-y-4">
                <div>
                  <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
                    {t('buyer_workspace.checkout.delivery_address')}
                  </label>
                  <input
                    id="buyer-shipping-address"
                    type="text"
                    value={shippingAddr}
                    onChange={(e) => setShippingAddr(e.target.value)}
                    required
                    minLength={5}
                    autoComplete="street-address"
                    className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                  />
                </div>

                <div className="space-y-2">
                  <label className="font-bold text-slate-700 dark:text-slate-300 block">
                    {t('buyer_workspace.checkout.payment_provider')}
                  </label>
                  <div className="grid grid-cols-1 gap-2">
                    {[
                      {
                        id: 'STRIPE' as PaymentProvider,
                        title: t('buyer_workspace.checkout.providers.stripe_title'),
                        sub: t('buyer_workspace.checkout.providers.stripe_description'),
                        icon: CreditCard,
                      },
                      {
                        id: 'KONNECT' as PaymentProvider,
                        title: t('buyer_workspace.checkout.providers.konnect_title'),
                        sub: t('buyer_workspace.checkout.providers.konnect_description'),
                        icon: Building2,
                      },
                      {
                        id: 'FLOUCI' as PaymentProvider,
                        title: t('buyer_workspace.checkout.providers.flouci_title'),
                        sub: t('buyer_workspace.checkout.providers.flouci_description'),
                        icon: QrCode,
                      },
                      {
                        id: 'CMI' as PaymentProvider,
                        title: t('buyer_workspace.checkout.providers.cmi_title'),
                        sub: t('buyer_workspace.checkout.providers.cmi_description'),
                        icon: CreditCard,
                      },
                      {
                        id: 'WIRE_TRANSFER' as PaymentProvider,
                        title: t('buyer_workspace.checkout.providers.wire_title'),
                        sub: t('buyer_workspace.checkout.providers.wire_description'),
                        icon: Building2,
                      },
                    ].map((p) => {
                      const IconComp = p.icon;
                      const isSelected = selectedProvider === p.id;
                      return (
                        <button
                          type="button"
                          key={p.id}
                          aria-pressed={isSelected}
                          onClick={() => setSelectedProvider(p.id)}
                          className={`w-full p-3 rounded-xl border transition-all flex items-start gap-3 text-start ${
                            isSelected
                              ? 'border-[#E85D22] bg-[#E85D22]/10 ring-1 ring-[#E85D22]'
                              : 'border-slate-200 dark:border-teal-800 bg-white dark:bg-[#071E22] hover:border-slate-300'
                          }`}
                        >
                          <IconComp className={`w-5 h-5 mt-0.5 ${isSelected ? 'text-[#E85D22]' : 'text-slate-400'}`} />
                          <div className="flex-1">
                            <p className="font-bold text-slate-900 dark:text-white">{p.title}</p>
                            <p className="text-[11px] text-slate-500 mt-0.5">{p.sub}</p>
                          </div>
                          {isSelected && <CheckCircle2 className="w-4 h-4 text-[#E85D22] shrink-0" />}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>

              <div className="p-5 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-3">
                <p className="font-bold text-sm text-slate-900 dark:text-white">{t('buyer_workspace.checkout.server_summary')}</p>
                <div className="space-y-1.5 border-b border-slate-200 dark:border-teal-800 pb-3">
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('buyer_workspace.checkout.items_count', { count: cart.length })}</span>
                    <strong className="font-mono">
                      {serverCartValidation ? `${serverCartValidation.subtotalAmount} ${serverCartValidation.currency}` : t('buyer_workspace.cart.to_validate')}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('buyer_workspace.cart.tax')}</span>
                    <strong className="font-mono">
                      {serverCartValidation ? `${serverCartValidation.taxAmount} ${serverCartValidation.currency}` : t('buyer_workspace.cart.to_validate')}
                    </strong>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-slate-500">{t('buyer_workspace.cart.shipping_fees')}</span>
                    <strong className="font-mono">
                      {serverCartValidation ? `${serverCartValidation.shippingAmount} ${serverCartValidation.currency}` : t('buyer_workspace.cart.to_validate')}
                    </strong>
                  </div>
                </div>

                <div className="flex justify-between text-base font-black text-[#E85D22]">
                  <span>{t('buyer_workspace.cart.total_including_tax')}</span>
                  <span className="font-mono">
                    {serverCartValidation ? `${serverCartValidation.totalAmount} ${serverCartValidation.currency}` : t('buyer_workspace.cart.to_validate')}
                  </span>
                </div>

                <Button
                  variant="primary"
                  size="lg"
                  className="w-full mt-4"
                  disabled={cart.length === 0 || orderSubmitting}
                  onClick={() => { void handleCreateBuyerOrder(); }}
                >
                  <Lock className="w-4 h-4" />
                  {orderSubmitting ? t('buyer_workspace.checkout.creating_order') : t('buyer_workspace.checkout.create_and_pay')}
                </Button>

                {activePaymentSession && (
                  <div className="mt-4 p-4 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 space-y-2">
                    <div role="status" className="flex items-center gap-2 font-bold text-amber-700 dark:text-amber-300">
                      <RefreshCw className="w-4 h-4" />
                      {t('buyer_workspace.billing.payment_pending', { provider: activePaymentSession.provider })}
                    </div>
                    {activePaymentSession.qrCodeData && (
                      <div className="text-center py-2 space-y-2">
                        {activePaymentSession.qrCodeData.startsWith('data:image/') ? (
                          <img
                            src={activePaymentSession.qrCodeData}
                            alt={t('buyer_workspace.checkout.payment_qr_alt', { provider: activePaymentSession.provider })}
                            className="mx-auto h-40 w-40"
                          />
                        ) : (
                          <code className="block break-all text-[10px] text-slate-600 dark:text-slate-300">
                            {activePaymentSession.qrCodeData}
                          </code>
                        )}
                      </div>
                    )}
                    {activePaymentSession.virtualIban && (
                      <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-mono space-y-1">
                        <p><strong>{t('buyer_workspace.checkout.virtual_iban')}</strong> {activePaymentSession.virtualIban}</p>
                        <p><strong>{t('buyer_workspace.checkout.transfer_reference')}</strong> {activePaymentSession.sessionId}</p>
                      </div>
                    )}
                    {/^https?:\/\//i.test(activePaymentSession.checkoutUrl) && (
                      <a
                        href={activePaymentSession.checkoutUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex w-full items-center justify-center rounded-lg bg-[#E85D22] px-3 py-2 text-sm font-semibold text-white hover:bg-[#c94e1a]"
                      >
                        {t('buyer_workspace.checkout.continue_provider')}
                      </a>
                    )}
                    <p className="text-xs text-slate-500">
                      {t('buyer_workspace.checkout.payment_pending_note')}
                    </p>
                  </div>
                )}
              </div>
            </div>

            {/* COMMENTAIRES & ÉVALUATION CLIENT DE LA COMMANDE */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase text-slate-400">
                  {t('buyer_workspace.checkout.order_comments')}
                </p>
                <VoiceDictationButton
                  onTranscript={(t) => {
                    notifyToast(i18nT('buyer_workspace.feedback.dictated_comment', { text: t }), 'info');
                  }}
                  size="sm"
                />
              </div>
              <textarea
                rows={2}
                placeholder={t('buyer_workspace.checkout.order_comments_placeholder')}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 text-xs"
              />
            </div>
          </div>
        </Card>
      )}

      {/* ===================================================================== */}
      {/* 3C. MES COMMANDES B2B (/client/commandes)                             */}
      {/* ===================================================================== */}
      {section === 'commandes' && (
        <Card
          title={t('buyer_workspace.orders.title')}
          subtitle={t('buyer_workspace.orders.subtitle')}
        >
          <div className="space-y-3">
            {myOrders.map((ord) => (
              <div
                key={ord.id}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <Link to={`/client/commandes/${ord.id}`} className="text-sm font-bold text-[#E85D22] hover:underline font-mono">
                      {ord.orderNumber}
                    </Link>
                    <Badge
                      variant={
                        ord.status === 'DELIVERED'
                          ? 'success'
                          : ord.status === 'SHIPPED'
                          ? 'orange'
                          : ord.status === 'CANCELLED'
                          ? 'danger'
                          : 'info'
                      }
                    >
                      {translateStatus(ord.status)}
                    </Badge>
                  </div>
                  <p className="mt-1 text-slate-500">
                    {t('buyer_workspace.table.supplier')}: <strong>{ord.supplierName}</strong> • {t('common.date')}: {formatDateTime(ord.createdAt)}
                  </p>
                </div>

                <div className="flex items-center gap-3">
                  <span className="font-mono font-black text-sm text-slate-900 dark:text-white">
                    {formatCurrency(parseFloat(ord.totalAmount))}
                  </span>
                  <Link to={`/client/commandes/${ord.id}`}>
                    <Button size="sm" variant="secondary">{t('buyer_workspace.orders.detail_timeline')}</Button>
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* ===================================================================== */}
      {/* 3D. DÉTAIL COMMANDE & ANNULATION (/client/commandes/:id)              */}
      {/* ===================================================================== */}
      {section === 'order-detail' && (
        selectedOrder ? (
        <Card
          title={t('buyer_workspace.orders.detail_title', { order: selectedOrder.orderNumber })}
          subtitle={t('buyer_workspace.orders.detail_subtitle', { supplier: selectedOrder.supplierName, destination: selectedOrder.shippingAddress })}
          action={
            <div className="flex flex-wrap items-center gap-2">
              {/* BOUTON SIGNALEMENT DE LITIGE COMMERCIAL */}
              {selectedOrder.status !== 'CANCELLED' && selectedOrder.status !== 'REFUSED' && selectedOrder.status !== 'DISPUTED' && (
                <Button
                  size="sm"
                  variant="secondary"
                  className="text-amber-600 hover:text-amber-700"
                  onClick={() => {
                    setDisputeOrderId(selectedOrder.id);
                    setDisputeModalOpen(true);
                  }}
                >
                  <ShieldAlert className="w-3.5 h-3.5 text-amber-500" />
                  {t('buyer_workspace.orders.report_dispute')}
                </Button>
              )}

              {/* RÈGLE D'ANNULATION MÉTIER */}
              {selectedOrder.status === 'PENDING' || selectedOrder.status === 'PENDING_VALIDATION' || selectedOrder.status === 'ACCEPTED' ? (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => setCancelOrderTarget(selectedOrder.id)}
                >
                  <Ban className="w-3.5 h-3.5" />
                  {t('buyer_workspace.orders.cancel_order')}
                </Button>
              ) : (
                <span className="text-[11px] text-slate-400 italic">
                  {t('buyer_workspace.orders.cancellation_locked')}
                </span>
              )}

              <Button
                size="sm"
                variant="secondary"
                onClick={() => {
                  downloadDataExport(
                    `bon_commande_${selectedOrder.orderNumber}.json`,
                    JSON.stringify(selectedOrder, null, 2),
                    'application/json'
                  );
                  notifyToast(t('buyer_workspace.orders.order_exported', { order: selectedOrder.orderNumber }), 'success');
                }}
              >
                <Download className="w-3.5 h-3.5" />
                {t('buyer_workspace.orders.purchase_order_export')}
              </Button>

              <Link to="/client/commandes">
                <Button size="sm" variant="secondary">{t('buyer_workspace.orders.back_to_orders')}</Button>
              </Link>
            </div>
          }
        >
          <div className="space-y-6">
            {/* ARTICLES DE LA COMMANDE */}
            <div className="grid sm:grid-cols-2 gap-3">
              {selectedOrder.items.map((it) => (
                <div
                  key={it.sku}
                  className="p-3.5 rounded-xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 flex items-center justify-between text-xs"
                >
                  <div className="flex items-center gap-3">
                    <Icon3D name={it.icon3d} size="sm" />
                    <div>
                      <p className="font-bold text-slate-900 dark:text-white">{it.name}</p>
                      <p className="text-slate-400 font-mono text-[11px]">
                        SKU: {it.sku} • {t('buyer_workspace.orders.quantity_short')}: {it.quantity} × {formatCurrency(parseFloat(it.unitPrice))}
                      </p>
                    </div>
                  </div>
                  <span className="font-mono font-bold text-slate-900 dark:text-white">
                    {formatCurrency(parseFloat(it.totalLine))}
                  </span>
                </div>
              ))}
            </div>

            {/* BANDEAU LITIGE COMMERCIAL SI OUVERT */}
            {selectedOrder.status === 'DISPUTED' && (
              <div className="p-4 rounded-2xl bg-amber-500/10 border border-amber-500/30 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2 font-bold text-amber-600 dark:text-amber-400">
                    <ShieldAlert className="w-5 h-5" />
                    {t('buyer_workspace.orders.dispute_in_progress')}
                  </div>
                  <Badge variant="warning">{t('buyer_workspace.orders.in_progress')}</Badge>
                </div>
              </div>
            )}

            {/* TIMELINE DE SUIVI DU CYCLE COMMERCIAL COMPLET EN 9 ÉTAPES */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase text-slate-400">
                  {t('buyer_workspace.orders.commercial_cycle')}
                </p>
                <Badge variant={selectedOrder.status === 'COMPLETED' ? 'success' : selectedOrder.status === 'DISPUTED' ? 'warning' : 'info'}>
                  {t('common.status')}: {translateStatus(selectedOrder.status)}
                </Badge>
              </div>

              {/* GRILLE DES 9 ÉTAPES DU WORKFLOW */}
              <div className="grid grid-cols-3 sm:grid-cols-9 gap-1.5 text-xs">
                {[
                  { key: 'PANIER', label: t('buyer_workspace.order_steps.cart') },
                  { key: 'DEVIS', label: t('buyer_workspace.order_steps.quote') },
                  { key: 'VALIDATION', label: t('buyer_workspace.order_steps.validation') },
                  { key: 'COMMANDE', label: t('buyer_workspace.order_steps.order') },
                  { key: 'CONFIRMATION', label: t('buyer_workspace.order_steps.stock') },
                  { key: 'PREPARATION', label: t('buyer_workspace.order_steps.preparation') },
                  { key: 'EXPEDITION', label: t('buyer_workspace.order_steps.freight') },
                  { key: 'LIVRAISON', label: t('buyer_workspace.order_steps.delivery') },
                  { key: 'CLOTURE', label: t('buyer_workspace.order_steps.closed') },
                ].map((step, idx) => {
                  const statusOrder = [
                    'DRAFT',
                    'PENDING',
                    'PENDING_VALIDATION',
                    'ACCEPTED',
                    'CONFIRMED',
                    'IN_PREPARATION',
                    'SHIPPED',
                    'DELIVERED',
                    'COMPLETED',
                  ];
                  const currentIdx = statusOrder.indexOf(selectedOrder.status);
                  const isPastOrCurrent = currentIdx >= idx || (selectedOrder.status === 'PAID' && idx <= 4);
                  return (
                    <div
                      key={step.key}
                      className={`p-2 rounded-xl text-center border transition-all ${
                        isPastOrCurrent
                          ? 'bg-emerald-500/10 border-emerald-500/40 text-emerald-700 dark:text-emerald-400 font-bold'
                          : 'bg-white dark:bg-[#0B2D31] border-slate-200 dark:border-teal-800 opacity-50 text-slate-400'
                      }`}
                    >
                      <p className="text-[10px] truncate">{step.label}</p>
                    </div>
                  );
                })}
              </div>

              <div className="grid sm:grid-cols-5 gap-2.5 text-xs pt-2">
                {selectedOrder.timeline.map((step, i) => (
                  <div
                    key={i}
                    className={`p-3 rounded-xl border ${
                      step.completed
                        ? 'bg-emerald-500/10 border-emerald-500/40'
                        : 'bg-white dark:bg-[#0B2D31] border-slate-200 dark:border-teal-800 opacity-60'
                    }`}
                  >
                    <p className="font-bold text-slate-900 dark:text-white">{step.step}</p>
                    <p className="text-[11px] text-slate-500 mt-1 font-mono">{step.timestamp}</p>
                    <p className="text-[10px] font-mono text-[#E85D22] mt-0.5">{step.actor}</p>
                  </div>
                ))}
              </div>
            </div>

            {/* COMMENTAIRES & ÉVALUATION CLIENT DE LA COMMANDE */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs font-bold uppercase text-slate-400">
                  {t('buyer_workspace.checkout.order_comments')}
                </p>
                <VoiceDictationButton
                  onTranscript={(t) => {
                    notifyToast(i18nT('buyer_workspace.orders.dictated_comment', { text: t }), 'info');
                  }}
                  size="sm"
                />
              </div>
              <textarea
                rows={2}
                placeholder={i18nT('buyer_workspace.checkout.order_comments_placeholder')}
                className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 text-xs"
              />
            </div>
          </div>
        </Card>
        ) : (
          <Card title={i18nT('buyer_workspace.orders.not_found')}>
            <p role="status" className="text-sm text-slate-600 dark:text-slate-300">
              {i18nT('buyer_workspace.orders.unavailable')}
            </p>
            <Link to="/client/commandes" className="mt-3 inline-block font-semibold text-[#E85D22] underline">
              {i18nT('buyer_workspace.orders.back_to_orders')}
            </Link>
          </Card>
        )
      )}

      {/* CONFIRM DIALOG : ANNULATION DE COMMANDE */}
      <ConfirmDialog
        open={Boolean(cancelOrderTarget)}
        onClose={() => setCancelOrderTarget(null)}
        title={i18nT('buyer_workspace.orders.confirm_cancel_title')}
        description={i18nT('buyer_workspace.orders.confirm_cancel_description')}
        confirmLabel={i18nT('buyer_workspace.orders.confirm_cancel')}
        onConfirm={handleConfirmCancelOrder}
      />

      {/* ===================================================================== */}
      {/* 3E. MES DEVIS (RFQ) & CONVERSION (/client/devis & /client/devis/nouveau) */}
      {/* ===================================================================== */}
      {section === 'devis' && (
        <Card
          title={i18nT('buyer_workspace.quotes.title')}
          subtitle={i18nT('buyer_workspace.quotes.subtitle')}
          action={
            <Link to="/client/devis/nouveau">
              <Button size="sm" variant="primary">{i18nT('buyer_workspace.quotes.new_request')}</Button>
            </Link>
          }
        >
          <div className="space-y-3">
            {myQuotes.map((q) => (
              <div
                key={q.id}
                className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 flex flex-wrap items-center justify-between gap-4 text-xs"
              >
                <div>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-bold text-[#E85D22]">{q.quoteNumber}</span>
                    <Badge variant={q.status === 'ACCEPTED' ? 'success' : q.status === 'CONVERTED' ? 'neutral' : 'info'}>
                      {translateStatus(q.status)}
                    </Badge>
                  </div>
                  <p className="mt-1 font-medium">
                    {i18nT('buyer_workspace.table.supplier')}: <strong>{q.supplierName}</strong> • {i18nT('buyer_workspace.table.total')}{' '}
                    <strong className="font-mono">{q.totalAmount} {q.currency}</strong>
                  </p>
                  <p className="text-slate-400 italic text-[11px]">« {q.amountInWords} »</p>
                </div>

                <div className="flex items-center gap-2">
                  {['RESPONDED', 'NEGOTIATING', 'QUOTATION_ISSUED'].includes(q.status) && (
                    <>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => { void handleAcceptBuyerQuote(q); }}
                      >
                        {i18nT('buyer_workspace.quotes.accept')}
                      </Button>
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          setQuoteToNegotiate(q);
                          setQuoteNegotiationPrice(q.lines[0]?.unitPrice || '');
                          setQuoteNegotiationQuantity(q.lines[0]?.quantity || 1);
                        }}
                      >
                        {i18nT('buyer_workspace.quotes.propose_change')}
                      </Button>
                    </>
                  )}
                  {q.status === 'ACCEPTED' && (
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => {
                        setQuoteToConvert(q);
                        setQuoteDeliveryAddress('');
                      }}
                    >
                      {i18nT('buyer_workspace.quotes.create_order')}
                    </Button>
                  )}
                  {['SENT', 'RESPONDED', 'NEGOTIATING', 'QUOTATION_ISSUED', 'ACCEPTED'].includes(q.status) && (
                      <Button
                        size="sm"
                        variant="danger"
                        onClick={() => {
                          setQuoteToRejectId(q.id);
                          setQuoteRejectReason('');
                          setRejectQuoteModalOpen(true);
                        }}
                      >
                        {i18nT('buyer_workspace.quotes.reject')}
                      </Button>
                  )}
                  {q.status === 'REFUSED' && (
                    <Badge variant="danger">{i18nT('buyer_workspace.quotes.rejected_by_buyer')}</Badge>
                  )}
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => {
                      downloadDataExport(`devis_${q.quoteNumber}.json`, JSON.stringify(q, null, 2), 'application/json');
                      notifyToast(i18nT('buyer_workspace.quotes.downloaded', { quote: q.quoteNumber }), 'success');
                    }}
                  >
                    <Download className="w-3.5 h-3.5" />
                    {i18nT('buyer_workspace.quotes.download')}
                  </Button>
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}

      {/* 3F. FORMULAIRE DE CRÉATION DE DEVIS */}
      {section === 'quote-new' && (
        <Card
          title={i18nT('buyer_workspace.quotes.create_title')}
          subtitle={i18nT('buyer_workspace.quotes.create_subtitle')}
          action={
            <Link to="/client/devis">
              <Button size="sm" variant="secondary">{i18nT('buyer_workspace.quotes.back_to_quotes')}</Button>
            </Link>
          }
        >
          <form onSubmit={(event) => { void handleCreateBuyerQuote(event); }} className="space-y-4 text-xs">
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label htmlFor="buyer-quote-supplier" className="font-bold text-slate-500 block mb-1">{i18nT('buyer_workspace.quotes.recipient_supplier')}</label>
                <select
                  id="buyer-quote-supplier"
                  required
                  value={newQuoteSupplierId}
                  onChange={(event) => setNewQuoteSupplierId(event.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                >
                  <option value="">{i18nT('buyer_workspace.quotes.select_supplier')}</option>
                  {supplierOptions.map((supplier) => (
                    <option key={supplier.id} value={supplier.id}>{supplier.name}</option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="buyer-quote-currency" className="font-bold text-slate-500 block mb-1">{i18nT('buyer_workspace.table.currency')}</label>
                <select
                  id="buyer-quote-currency"
                  value={cartCurrency}
                  onChange={(event) => setCartCurrency(event.target.value as typeof cartCurrency)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                >
                  {['EUR', 'USD', 'TND', 'MAD'].map((currency) => <option key={currency} value={currency}>{currency}</option>)}
                </select>
              </div>
              <div className="sm:col-span-2">
                <div className="flex items-center justify-between mb-1">
                  <label htmlFor="buyer-quote-description" className="font-bold text-slate-500">{i18nT('buyer_workspace.quotes.need_or_dictation')}</label>
                  <VoiceDictationButton
                    onTranscript={(t) => setNewQuoteDesc((prev) => (prev ? `${prev} ${t}` : t))}
                    size="sm"
                  />
                </div>
                <textarea
                  id="buyer-quote-description"
                  required
                  rows={3}
                  value={newQuoteDesc}
                  onChange={(e) => setNewQuoteDesc(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                />
              </div>

              <div>
                <label htmlFor="buyer-quote-quantity" className="font-bold text-slate-500 block mb-1">{i18nT('commercial.quantity')}</label>
                <input
                  id="buyer-quote-quantity"
                  type="number"
                  min="1"
                  required
                  value={newQuoteQty}
                  onChange={(e) => setNewQuoteQty(Number(e.target.value))}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-bold"
                />
              </div>

              <div>
                <label htmlFor="buyer-quote-target-price" className="font-bold text-slate-500 block mb-1">{i18nT('buyer_workspace.quotes.target_unit_budget')}</label>
                <input
                  id="buyer-quote-target-price"
                  type="number"
                  min="0"
                  step="0.01"
                  value={newQuotePrice}
                  onChange={(e) => setNewQuotePrice(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-bold font-mono"
                />
              </div>
            </div>

            <div className="p-4 rounded-xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 flex justify-between items-center">
              <div>
                <p className="font-bold">{i18nT('buyer_workspace.quotes.sent_status_note')}</p>
                <p className="text-slate-400">{i18nT('buyer_workspace.quotes.amount_reply_note')}</p>
              </div>
              <Button type="submit" variant="primary" disabled={newQuoteSubmitting}>
                {newQuoteSubmitting ? i18nT('buyer_workspace.sending') : i18nT('buyer_workspace.quotes.submit_request')}
              </Button>
            </div>
          </form>
        </Card>
      )}

      {/* ===================================================================== */}
      {/* 4. SUIVI LOGISTIQUE & INCIDENTS (/client/logistique)                 */}
      {/* ===================================================================== */}
      {section === 'logistique' && (
        <div className="space-y-6">
          <Card title={t('buyer_workspace.logistics.shipment_timeline')}>
            {shipmentTrackingLoading ? (
              <p role="status" className="py-5 text-center text-sm text-slate-500">{t('buyer_workspace.logistics.loading_tracking')}</p>
            ) : shipmentTrackingError ? (
              <p role="alert" className="py-3 text-sm text-red-700 dark:text-red-300">{shipmentTrackingError}</p>
            ) : !shipmentTracking || shipmentTracking.events.length === 0 ? (
              <p role="status" className="py-5 text-center text-sm text-slate-500">{t('buyer_workspace.logistics.no_tracking_events')}</p>
            ) : (
              <ol className="space-y-3">
                {shipmentTracking.events.map((event) => (
                  <li key={event.id} className="border-s-2 border-[#E85D22]/50 ps-3">
                    <p className="font-semibold">{event.action}</p>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{event.description}</p>
                    <p className="mt-1 text-xs text-slate-500">
                      {formatDateTime(event.timestamp)} · {event.actorName}
                    </p>
                  </li>
                ))}
              </ol>
            )}
          </Card>
          <Card
            title={t('buyer_workspace.logistics.title')}
            subtitle={t('buyer_workspace.logistics.subtitle')}
            action={
              <Button size="sm" variant="danger" disabled={myShipments.length === 0} onClick={() => setIncidentModalOpen(true)}>
                <AlertTriangle className="w-3.5 h-3.5" />
                {t('buyer_workspace.logistics.report_incident')}
              </Button>
            }
          >
            {myShipments.length === 0 ? (
              <p role="status" className="py-8 text-center text-sm text-slate-500">
                {t('buyer_workspace.logistics.no_shipments')}
              </p>
            ) : (
            <div className="grid md:grid-cols-2 gap-4">
              {myShipments.map((s) => (
                <div
                  key={s.id}
                  className="p-5 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-3 text-xs"
                >
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Icon3D name={s.icon3d} size="md" withGlow />
                      <div>
                        <p className="text-sm font-bold text-slate-900 dark:text-white font-mono">{s.trackingNumber}</p>
                        <p className="text-slate-500">{s.carrierName} • {s.transportMode}</p>
                      </div>
                    </div>
                    <Badge variant={s.status === 'DELIVERED' ? 'success' : s.status === 'IN_TRANSIT' ? 'orange' : 'info'}>
                      {translateStatus(s.status)}
                    </Badge>
                  </div>

                  <div className="space-y-1 text-slate-600 dark:text-slate-300">
                    <p>
                      <strong>{t('buyer_workspace.logistics.route')}:</strong> {s.origin} → <strong>{s.destination}</strong>
                    </p>
                    <p>
                      <strong>{t('buyer_workspace.logistics.cargo')}:</strong> {s.weightKg} kg • {s.volumeM3} m³ ({s.palletsCount} {t('buyer_workspace.logistics.pallets')})
                    </p>
                    <p>
                      <strong>{t('buyer_workspace.logistics.estimated_arrival')}:</strong> {s.estimatedArrival} •{' '}
                      <span className={s.customsCleared ? 'text-emerald-600 font-semibold' : 'text-amber-600'}>
                        {t(s.customsCleared ? 'buyer_workspace.logistics.customs_cleared' : 'buyer_workspace.logistics.customs_in_transit')}
                      </span>
                    </p>
                    <p className="font-semibold">
                      {s.status === 'ARRIVED_AT_DESTINATION'
                        ? t('buyer_workspace.logistics.arrived_waiting_delivery')
                        : s.status === 'DELIVERED'
                        ? t('buyer_workspace.logistics.delivery_confirmed')
                        : null}
                    </p>
                  </div>

                  {s.podSigned && (
                    <div className="p-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-800 dark:text-emerald-300 space-y-1">
                      <div className="flex items-center justify-between">
                        <span className="font-bold flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" /> {t('buyer_workspace.logistics.certified_pod')}
                        </span>
                        <span className="text-[10px] text-slate-400">{s.podTimestamp}</span>
                      </div>
                        <p className="text-[11px]">{t('buyer_workspace.logistics.pod_recorded')}</p>
                    </div>
                  )}

                  <div className="flex flex-wrap gap-2 pt-2 border-t border-slate-200 dark:border-teal-800/60">
                    <Button
                      size="sm"
                      variant="secondary"
                      onClick={() => {
                          setSelectedTrackingShipmentId(s.id);
                      }}
                    >
                        <Compass className="w-3.5 h-3.5" />
                        {t('buyer_workspace.logistics.shipment_timeline')}
                    </Button>
                    {s.podSigned && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                            if (!s.podData) {
                              notifyToast(t('buyer_workspace.logistics.pod_details_unavailable'), 'error');
                              return;
                            }
                            downloadDataExport(`preuve_pod_${s.trackingNumber}.json`, JSON.stringify(s.podData, null, 2), 'application/json');
                            notifyToast(t('buyer_workspace.logistics.pod_downloaded', { tracking: s.trackingNumber }), 'success');
                        }}
                      >
                        <FileCheck className="w-3.5 h-3.5" />
                          {t('buyer_workspace.logistics.download_pod')}
                      </Button>
                    )}
                  </div>
                </div>
              ))}
            </div>
            )}
          </Card>

          <Card title={t('buyer_workspace.logistics.incidents')}>
            {buyerIncidents.length === 0 ? (
              <p role="status" className="py-6 text-center text-sm text-slate-500">{t('buyer_workspace.logistics.no_incidents')}</p>
            ) : (
              <ul className="space-y-2">
                {buyerIncidents.map((incident) => (
                    <li key={incident.id} className="rounded-lg border border-slate-200 p-3 dark:border-teal-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <strong>{incident.title}</strong>
                        <Badge variant={incident.status === 'RESOLVED' || incident.status === 'CLOSED' ? 'success' : 'warning'}>
                          {translateStatus(incident.status)}
                        </Badge>
                      </div>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{incident.description}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {incident.trackingNumber} · {t(`buyer_workspace.logistics.severity_${incident.severity.toLowerCase()}`)} · {formatDateTime(incident.reportedAt)}
                      </p>
                    </li>
                ))}
              </ul>
            )}
          </Card>

          {/* MODAL SIGNALEMENT INCIDENT LOGISTIQUE */}
          <Modal
            open={incidentModalOpen}
            onClose={() => setIncidentModalOpen(false)}
            title={t('buyer_workspace.logistics.incident_modal_title')}
            maxWidthClass="max-w-md"
          >
            <form onSubmit={handleSubmitIncident} className="space-y-4 text-xs">
              <div>
                <label className="font-bold text-slate-500 block mb-1">{t('buyer_workspace.logistics.select_shipment')}</label>
                <select
                  value={incidentShipmentId}
                  onChange={(e) => setIncidentShipmentId(e.target.value)}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                >
                  <option value="">{t('buyer_workspace.logistics.select_shipment_option')}</option>
                  {myShipments.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.trackingNumber} ({s.origin} → {s.destination})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-500 block mb-1">{t('buyer_workspace.logistics.incident_title')}</label>
                <input
                  type="text"
                  value={incidentTitle}
                  onChange={(e) => setIncidentTitle(e.target.value)}
                  placeholder={t('buyer_workspace.logistics.incident_title_placeholder')}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                />
              </div>

              <div>
                <label className="font-bold text-slate-500 block mb-1">{t('buyer_workspace.logistics.severity')}</label>
                <select
                  value={incidentSeverity}
                  onChange={(e) => setIncidentSeverity(e.target.value as IncidentRecord['severity'])}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
                >
                  <option value="LOW">{t('buyer_workspace.logistics.severity_low')}</option>
                  <option value="MEDIUM">{t('buyer_workspace.logistics.severity_medium')}</option>
                  <option value="HIGH">{t('buyer_workspace.logistics.severity_high')}</option>
                  <option value="CRITICAL">{t('buyer_workspace.logistics.severity_critical')}</option>
                </select>
              </div>

              <div>
                <label className="font-bold text-slate-500 block mb-1">{t('buyer_workspace.logistics.incident_description')}</label>
                <textarea
                  rows={3}
                  value={incidentDescription}
                  onChange={(e) => setIncidentDescription(e.target.value)}
                  placeholder={t('buyer_workspace.logistics.incident_description_placeholder')}
                  className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="secondary" onClick={() => setIncidentModalOpen(false)}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" variant="danger" disabled={incidentSubmitting || !incidentShipmentId || !incidentTitle.trim()}>
                  {incidentSubmitting ? t('buyer_workspace.sending') : t('buyer_workspace.logistics.submit_incident')}
                </Button>
              </div>
            </form>
          </Modal>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 5. FACTURES & HISTORIQUE DES PAIEMENTS (/client/factures)              */}
      {/* ===================================================================== */}
      {section === 'factures' && (
        <div className="space-y-6">
          {/* NOUVEAU : FACTURATION LÉGALE MULTI-JURIDICTIONS SCELLÉE SHA-256 */}
          <Card
            title={t('buyer_workspace.billing.legal_invoices_title')}
            subtitle={t('buyer_workspace.billing.legal_invoices_subtitle')}
            action={
              <Link to="/client/paiements">
                <Button size="sm" variant="secondary">{t('buyer_workspace.billing.payment_history')} →</Button>
              </Link>
            }
          >
            <DataTable
              caption={t('buyer_workspace.billing.sealed_documents_caption')}
              keyExtractor={(doc) => doc.id}
              data={myCommercialDocuments.filter(
                (d) => d.documentType === 'COMMERCIAL_INVOICE' || d.documentType === 'CREDIT_NOTE'
              )}
              columns={[
                {
                  key: 'num',
                  header: t('buyer_workspace.documents.document_number'),
                  isRowHeader: true,
                  render: (doc) => (
                    <div className="space-y-0.5">
                      <span className="font-mono font-bold text-[#E85D22] block">{doc.documentNumber}</span>
                      <span className="text-[10px] text-slate-400 font-mono">v{doc.version}</span>
                    </div>
                  ),
                },
                {
                  key: 'type',
                  header: t('buyer_workspace.documents.nature'),
                  render: (doc) => (
                    <Badge variant={doc.documentType === 'CREDIT_NOTE' ? 'danger' : 'info'}>
                      {t(doc.documentType === 'CREDIT_NOTE' ? 'buyer_workspace.documents.credit_note' : 'buyer_workspace.documents.invoice')}
                    </Badge>
                  ),
                },
                {
                  key: 'jur',
                  header: t('common.jurisdiction'),
                  render: (doc) => (
                    <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-slate-100 dark:bg-[#0E3A3F] text-slate-700 dark:text-slate-200">
                      {doc.jurisdiction}
                    </span>
                  ),
                },
                {
                  key: 'issuer',
                  header: t('buyer_workspace.documents.issuer'),
                  render: (doc) => <span className="text-xs font-semibold">{doc.issuer.companyName}</span>,
                },
                {
                  key: 'dates',
                  header: t('buyer_workspace.billing.issue_due_dates'),
                  render: (doc) => (
                    <div className="text-[11px] font-mono text-slate-500">
                      <div>{t('buyer_workspace.billing.issued')}: {formatDate(doc.issuedAt)}</div>
                      {doc.dueAt && <div className="text-slate-400">{t('buyer_workspace.billing.due')}: {formatDate(doc.dueAt)}</div>}
                    </div>
                  ),
                },
                {
                  key: 'tot',
                  header: t('buyer_workspace.table.total_incl_tax'),
                  render: (doc) => (
                    <span
                      className={`font-mono font-bold ${
                        doc.documentType === 'CREDIT_NOTE'
                          ? 'text-red-600 dark:text-red-400'
                          : 'text-slate-900 dark:text-white'
                      }`}
                    >
                      {doc.documentType === 'CREDIT_NOTE' ? '-' : ''}
                      {doc.totalTtc} {doc.currency}
                    </span>
                  ),
                },
                {
                  key: 'seal',
                  header: t('buyer_workspace.documents.sha256_seal'),
                  render: (doc) => (
                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate max-w-[100px]">{doc.digitalSealSha256.slice(0, 10)}...</span>
                    </div>
                  ),
                },
                {
                  key: 'status',
                  header: t('common.status'),
                  render: (doc) => (
                    <Badge
                      variant={
                        doc.status === 'PAID'
                          ? 'success'
                          : doc.status === 'CANCELLED'
                          ? 'danger'
                          : doc.status === 'ISSUED'
                          ? 'info'
                          : 'neutral'
                      }
                    >
                      {translateStatus(doc.status)}
                    </Badge>
                  ),
                },
                {
                  key: 'actions',
                  header: t('common.actions'),
                  render: (doc) => (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setActiveDocumentPreview(doc)}
                      >
                        <FileText className="w-3.5 h-3.5 text-teal-600" />
                        {t('buyer_workspace.documents.preview')}
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => void handleDownloadCommercialDocument(doc.id)}
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          </Card>

          {/* FACTURES DU COMPTE HISTORIQUES */}
          <Card
            title={t('buyer_workspace.billing.invoices_title')}
            subtitle={t('buyer_workspace.billing.invoices_subtitle')}
          >
            <DataTable
              caption={t('buyer_workspace.billing.invoice_list_caption')}
              keyExtractor={(inv) => inv.id}
              data={myInvoices}
              columns={[
                {
                  key: 'num',
                  header: t('buyer_workspace.billing.invoice_number'),
                  isRowHeader: true,
                  render: (inv) => <span className="font-mono font-bold text-[#E85D22]">{inv.invoiceNumber}</span>,
                },
                {
                  key: 'ord',
                  header: t('buyer_workspace.orders.order'),
                  render: (inv) => <span className="font-mono text-xs">{inv.orderNumber}</span>,
                },
                {
                  key: 'due',
                  header: t('buyer_workspace.billing.due_date'),
                  render: (inv) => <span className="font-mono text-xs text-slate-400">{formatDate(inv.dueAt)}</span>,
                },
                {
                  key: 'ht',
                  header: t('buyer_workspace.billing.amount_excluding_tax'),
                  render: (inv) => <span className="font-mono text-xs">{inv.subtotal} {inv.currency}</span>,
                },
                {
                  key: 'tot',
                  header: t('buyer_workspace.table.total_incl_tax'),
                  render: (inv) => (
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {inv.totalAmount} {inv.currency}
                    </span>
                  ),
                },
                {
                  key: 'status',
                  header: t('common.status'),
                  render: (inv) => (
                    <Badge variant={inv.status === 'PAID' ? 'success' : inv.status === 'OVERDUE' ? 'danger' : 'warning'}>
                      {translateStatus(inv.status)}
                    </Badge>
                  ),
                },
                {
                  key: 'actions',
                  header: t('common.actions'),
                  render: (inv) => (
                    <div className="flex items-center gap-1.5">
                      {inv.status !== 'PAID' ? (
                        <Button
                          size="sm"
                          variant="primary"
                          disabled={paymentSubmittingId === inv.id}
                          onClick={() => handleInitiateInvoicePayment(inv)}
                        >
                          {paymentSubmittingId === inv.id ? t('buyer_workspace.billing.payment_initializing') : t('buyer_workspace.billing.initiate_payment', { provider: selectedProvider })}
                        </Button>
                      ) : (
                        <span className="text-xs text-emerald-600 font-bold">{t('buyer_workspace.billing.paid')}</span>
                      )}
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => {
                          void clientWorkspaceApi.downloadInvoicePdf(inv.id, locale).catch((error: unknown) =>
                            notifyToast(error instanceof Error ? error.message : t('buyer_workspace.billing.pdf_download_failed'), 'error')
                          );
                        }}
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
            {activePaymentSession && (
              <div role="status" className="mt-4 rounded-xl border border-amber-400/40 bg-amber-50 p-4 text-sm text-amber-900 dark:bg-amber-950/30 dark:text-amber-100">
                {t('buyer_workspace.billing.payment_pending', { provider: activePaymentSession.provider })}
                {/^https?:\/\//i.test(activePaymentSession.checkoutUrl) && (
                  <a
                    className="ms-2 font-semibold underline"
                    href={activePaymentSession.checkoutUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    {t('buyer_workspace.checkout.continue_provider')}
                  </a>
                )}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* 5B. HISTORIQUE DES PAIEMENTS (/client/paiements) */}
      {section === 'paiements' && (
        <div className="space-y-6">
          <Card
            title={t('buyer_workspace.billing.payment_history_title')}
            subtitle={t('buyer_workspace.billing.payment_history_subtitle')}
          >
            <DataTable
              caption={t('buyer_workspace.billing.payment_registry_caption')}
              keyExtractor={(p) => p.id}
              data={payments}
              columns={[
                {
                  key: 'ref',
                  header: t('buyer_workspace.billing.payment_reference'),
                  isRowHeader: true,
                  render: (p) => <span className="font-mono font-bold text-xs">{p.paymentReference}</span>,
                },
                {
                  key: 'inv',
                  header: t('buyer_workspace.billing.target_invoice'),
                  render: (p) => <span className="font-mono text-xs text-[#E85D22]">{p.invoiceNumber}</span>,
                },
                {
                  key: 'method',
                  header: t('buyer_workspace.billing.payment_method'),
                  render: (p) => <Badge variant="neutral">{p.provider}</Badge>,
                },
                {
                  key: 'amount',
                  header: t('buyer_workspace.table.amount'),
                  render: (p) => (
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {p.amount} {p.currency}
                    </span>
                  ),
                },
                {
                  key: 'date',
                  header: t('common.date'),
                  render: (p) => <span className="font-mono text-xs text-slate-400">{formatDateTime(p.createdAt)}</span>,
                },
                {
                  key: 'status',
                  header: t('common.status'),
                  render: (p) => (
                    <Badge variant={p.status === 'SUCCEEDED' ? 'success' : p.status === 'FAILED' ? 'danger' : 'warning'}>
                      {translateStatus(p.status)}
                    </Badge>
                  ),
                },
              ]}
            />
          </Card>

          {/* REÇUS DE PAIEMENT CONFIRMÉS PAR LE SERVEUR */}
          <Card
            title={t('buyer_workspace.billing.receipts_title')}
            subtitle={t('buyer_workspace.billing.receipts_subtitle')}
          >
            {successfulPayments.length === 0 ? (
              <p className="text-xs text-slate-500 py-6 text-center">
                {t('buyer_workspace.billing.no_confirmed_payments')}
              </p>
            ) : (
              <div className="grid md:grid-cols-2 gap-4 text-xs">
                {successfulPayments.map((payment) => (
                  <div
                    key={payment.id}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-3"
                  >
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-2">
                        <FileCheck className="w-4 h-4 text-emerald-500" />
                        <span className="font-mono font-bold text-slate-900 dark:text-white">
                          {payment.receiptNumber || payment.paymentReference}
                        </span>
                      </div>
                      <Badge variant="success">{translateStatus(payment.status)}</Badge>
                    </div>

                    <div className="space-y-1 text-slate-600 dark:text-slate-300">
                      <p>
                        {t('buyer_workspace.billing.amount_paid')}: <strong className="font-mono font-bold text-slate-900 dark:text-white">{payment.amount} {payment.currency}</strong>
                      </p>
                      <p>{t('buyer_workspace.billing.provider')}: <Badge variant="neutral">{payment.provider}</Badge></p>
                    </div>

                    {payment.receiptUrl && (
                      <a href={payment.receiptUrl} target="_blank" rel="noopener noreferrer" className="font-semibold text-[#E85D22] underline">
                        {t('buyer_workspace.billing.view_receipt')}
                      </a>
                    )}
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}

      {/* ===================================================================== */}
      {/* 5C. DOCUMENTS GED & EXTRACTION OCR (/client/documents)                */}
      {/* ===================================================================== */}
      {section === 'documents' && (
        <div className="space-y-6">
          {/* REGISTRE CENTRAL DES DOCUMENTS COMMERCIAUX SCELLÉS (7 TYPES B2B) */}
          <Card
            title={t('buyer_workspace.documents.registry_title')}
            subtitle={t('buyer_workspace.documents.registry_subtitle')}
            action={
              <Link to="/ocr-idp">
                <Button size="sm" variant="primary">
                  <Sparkles className="w-3.5 h-3.5" />
                  {t('buyer_workspace.documents.ocr_studio')} →
                </Button>
              </Link>
            }
          >
            <DataTable
              caption={t('buyer_workspace.documents.registry_caption')}
              keyExtractor={(doc) => doc.id}
              data={myCommercialDocuments}
              columns={[
                {
                  key: 'num',
                  header: t('buyer_workspace.documents.document_number'),
                  isRowHeader: true,
                  render: (doc) => (
                    <div className="space-y-0.5">
                      <span className="font-mono font-bold text-[#E85D22] block">{doc.documentNumber}</span>
                      <span className="text-[10px] text-slate-400 font-mono">v{doc.version}</span>
                    </div>
                  ),
                },
                {
                  key: 'type',
                  header: t('buyer_workspace.documents.document_type'),
                  render: (doc) => {
                    const badgeVariants: Record<string, 'info' | 'success' | 'warning' | 'danger' | 'neutral'> = {
                      QUOTE: 'warning',
                      PURCHASE_ORDER: 'info',
                      ORDER_CONFIRMATION: 'info',
                      COMMERCIAL_INVOICE: 'neutral',
                      CREDIT_NOTE: 'danger',
                      PAYMENT_RECEIPT: 'success',
                      DELIVERY_NOTE: 'info',
                      TRANSPORT_DOCUMENT: 'info',
                    };
                    return (
                      <Badge variant={badgeVariants[doc.documentType] || 'neutral'}>
                        {t(`buyer_workspace.documents.types.${doc.documentType}`, { defaultValue: doc.documentType.replaceAll('_', ' ') })}
                      </Badge>
                    );
                  },
                },
                {
                  key: 'jur',
                  header: t('common.jurisdiction'),
                  render: (doc) => (
                    <span className="px-2 py-0.5 rounded font-mono text-[10px] font-bold bg-slate-100 dark:bg-[#0E3A3F] text-slate-700 dark:text-slate-200">
                      {doc.jurisdiction}
                    </span>
                  ),
                },
                {
                  key: 'parties',
                  header: t('buyer_workspace.documents.parties'),
                  render: (doc) => (
                    <div className="text-[11px] space-y-0.5">
                      <div>{t('buyer_workspace.documents.issuer')}: <strong>{doc.issuer.companyName}</strong></div>
                      <div className="text-slate-400">{t('buyer_workspace.documents.recipient_short')}: {doc.recipient.companyName}</div>
                    </div>
                  ),
                },
                {
                  key: 'total',
                  header: t('buyer_workspace.table.total_incl_tax'),
                  render: (doc) => (
                    <span className="font-mono font-bold text-slate-900 dark:text-white">
                      {doc.totalTtc} {doc.currency}
                    </span>
                  ),
                },
                {
                  key: 'seal',
                  header: t('buyer_workspace.documents.sha256_seal'),
                  render: (doc) => (
                    <div className="flex items-center gap-1.5 font-mono text-[10px] text-emerald-600 dark:text-emerald-400">
                      <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                      <span className="truncate max-w-[120px]">{doc.digitalSealSha256.slice(0, 12)}...</span>
                    </div>
                  ),
                },
                {
                  key: 'actions',
                  header: t('common.actions'),
                  render: (doc) => (
                    <div className="flex items-center gap-1.5">
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => setActiveDocumentPreview(doc)}
                      >
                        <FileText className="w-3.5 h-3.5 text-teal-600" />
                        {t('buyer_workspace.documents.preview')}
                      </Button>
                      <Button
                        size="sm"
                        variant="primary"
                        onClick={() => void handleDownloadCommercialDocument(doc.id)}
                      >
                        <Download className="w-3.5 h-3.5" />
                        PDF
                      </Button>
                    </div>
                  ),
                },
              ]}
            />
          </Card>

        </div>
      )}

      {/* ===================================================================== */}
      {/* 6. ASSISTANT IA & OUTILS INTELLIGENTS                                 */}
      {/* ===================================================================== */}
      <Card
        title={t('buyer_workspace.ai_assistant.title')}
        subtitle={t('buyer_workspace.ai_assistant.subtitle')}
      >
        <div className="space-y-4 text-xs">
          {/* SUGGESTIONS DE QUESTIONS RAPIDES */}
          <div className="flex flex-wrap gap-2">
            {[
              t('buyer_workspace.ai_assistant.quick_question_stock'),
              t('buyer_workspace.ai_assistant.quick_question_incoterms'),
              t('buyer_workspace.ai_assistant.quick_question_deliveries'),
              t('buyer_workspace.ai_assistant.quick_question_kyc'),
            ].map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => handleSendAiQuery(q)}
                className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 text-slate-700 dark:text-slate-300 hover:border-[#E85D22] transition-colors text-start"
              >
                💡 {q}
              </button>
            ))}
          </div>

          {/* HISTORIQUE DE CONVERSATION */}
          <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-3 max-h-72 overflow-y-auto">
            {aiMessages.map((m, i) => (
              <div
                key={i}
                className={`flex gap-3 ${m.sender === 'USER' ? 'justify-end' : 'justify-start'}`}
              >
                {m.sender === 'ASSISTANT' && <Icon3D name="warehouse-robot" size="sm" />}
                <div
                  className={`p-3 rounded-2xl max-w-lg leading-relaxed ${
                    m.sender === 'USER'
                      ? 'bg-[#E85D22] text-white rounded-tr-xs'
                      : 'bg-white dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 text-slate-800 dark:text-slate-100 rounded-tl-xs'
                  }`}
                >
                  <p>{m.text}</p>
                  {m.sources && m.sources.length > 0 && (
                    <div className="mt-2 pt-2 border-t border-slate-200/50 dark:border-teal-800/50 text-[10px] text-teal-600 dark:text-teal-300">
                      <strong>{t('buyer_workspace.ai_assistant.sources')}</strong> {m.sources.join(', ')}
                    </div>
                  )}
                </div>
              </div>
            ))}
            {aiLoading && (
              <div className="flex items-center gap-2 text-slate-400 italic">
                <Sparkles className="w-4 h-4 animate-spin text-[#E85D22]" />
                {t('buyer_workspace.ai_assistant.loading')}
              </div>
            )}
          </div>

          {/* BARRE DE SAISIE AVEC DICTÉE VOCALE */}
          <div className="flex gap-2">
            <input
              type="text"
              value={aiQuery}
              onChange={(e) => setAiQuery(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && handleSendAiQuery()}
              placeholder={t('buyer_workspace.ai_assistant.placeholder')}
              className="flex-1 px-4 py-2.5 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 text-xs focus:outline-none focus:ring-2 focus:ring-[#E85D22]"
            />
            <Button
              type="button"
              variant={isVoiceRecording ? 'danger' : 'secondary'}
              onClick={() => {
                if (isVoiceRecording) {
                  stopVoiceDictation();
                  if (voiceTranscript) setAiQuery(voiceTranscript);
                } else {
                  startVoiceDictation(locale === 'ar' ? 'ar-SA' : locale === 'en' ? 'en-US' : 'fr-FR');
                }
              }}
              title={t('buyer_workspace.ai_assistant.voice_title')}
              aria-label={t(isVoiceRecording ? 'buyer_workspace.ai_assistant.voice_stop' : 'buyer_workspace.ai_assistant.voice_start')}
            >
              {isVoiceRecording ? <MicOff className="w-4 h-4" /> : <Mic className="w-4 h-4" />}
            </Button>
            <Button
              variant="primary"
              onClick={() => handleSendAiQuery()}
              aria-label={t('buyer_workspace.ai_assistant.send_query')}
            >
              <Send className="w-4 h-4" />
            </Button>
          </div>
        </div>
      </Card>

      {/* ===================================================================== */}
      {/* 7. ROOM LIVE CLIENT (/client/room-live) — INVITÉ STRICT               */}
      {/* ===================================================================== */}
      {section === 'room-live' && (
        <RoomLiveDashboardPage
          locale={locale === 'en' || locale === 'ar' ? locale : 'fr'}
          userRole={currentUser.role}
          userId={currentUser.id}
        />
      )}

      {/* ===================================================================== */}
      {/* 8. PROFIL & PARAMÈTRES DU COMPTE (/client/parametres)                  */}
      {/* ===================================================================== */}
      {section === 'parametres' && (
        <Card
          title={t('buyer_workspace.settings.title')}
          subtitle={t('buyer_workspace.settings.subtitle')}
        >
          <div className="space-y-6 text-xs">
            {/* SÉLECTEUR DE THÈME 3 ÉTATS */}
            <RadioGroup
              label={t('buyer_workspace.settings.appearance_label')}
              name="themePref"
              value={theme}
              onChange={(val) => setTheme(val as ThemeMode)}
              options={[
                { value: 'system', label: t('buyer_workspace.settings.theme_system'), description: t('buyer_workspace.settings.theme_system_description') },
                { value: 'light', label: t('buyer_workspace.settings.theme_light'), description: t('buyer_workspace.settings.theme_light_description') },
                { value: 'dark', label: t('buyer_workspace.settings.theme_dark'), description: t('buyer_workspace.settings.theme_dark_description') },
              ]}
            />

            {/* CHOIX DE LA LANGUE */}
            <div>
              <label className="font-bold text-slate-700 dark:text-slate-300 block mb-2">
                {t('buyer_workspace.settings.language_label')}
              </label>
              <div className="flex flex-wrap gap-2">
                {[
                  { code: 'fr' as const, label: 'Français' },
                  { code: 'en' as const, label: 'English' },
                  { code: 'ar' as const, label: 'العربية' },
                ].map((l) => (
                  <Button
                    key={l.code}
                    size="sm"
                    variant={locale === l.code ? 'primary' : 'secondary'}
                    onClick={() => {
                      setLocale(l.code);
                      notifyToast(t('buyer_workspace.feedback.locale_switched', { locale: l.label }), 'info');
                    }}
                  >
                    {l.label}
                  </Button>
                ))}
              </div>
            </div>

          </div>
        </Card>
      )}

      {/* ===================================================================== */}
      {/* 8B. MON KYC & UPLOAD PIÈCES (/client/kyc & /client/kyc/upload)        */}
      {/* ===================================================================== */}
      {section === 'kyc' && <ActorKycWorkspaceView actorProfile="CLIENT" />}
      {section === 'kyc-upload' && (
        <ActorKycWorkspaceView actorProfile="CLIENT" focusUploadSection />
      )}

      <Modal
        open={Boolean(quoteToConvert)}
        onClose={() => setQuoteToConvert(null)}
        title={t('buyer_workspace.quote_modals.convert_title')}
      >
        <form onSubmit={(event) => { event.preventDefault(); void handleConvertBuyerQuote(); }} className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {quoteToConvert?.quoteNumber} · {quoteToConvert?.supplierName}
          </p>
          <label className="block text-sm font-semibold">
            {t('buyer_workspace.quote_modals.delivery_address')}
            <textarea
              required
              rows={3}
              value={quoteDeliveryAddress}
              onChange={(event) => setQuoteDeliveryAddress(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-teal-800 dark:bg-[#071E22]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setQuoteToConvert(null)}>{t('buyer_workspace.quote_modals.cancel')}</Button>
            <Button type="submit" variant="primary" disabled={quoteConversionLoading || !quoteDeliveryAddress.trim()}>
              {quoteConversionLoading ? t('buyer_workspace.quote_modals.creating') : t('buyer_workspace.quote_modals.create_order')}
            </Button>
          </div>
        </form>
      </Modal>

      <Modal
        open={Boolean(quoteToNegotiate)}
        onClose={() => setQuoteToNegotiate(null)}
        title={t('buyer_workspace.quote_modals.negotiate_title')}
      >
        <form onSubmit={(event) => { event.preventDefault(); void handleNegotiateBuyerQuote(); }} className="space-y-4">
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {quoteToNegotiate?.quoteNumber} · {quoteToNegotiate?.supplierName}
          </p>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm font-semibold">
              {t('buyer_workspace.quote_modals.proposed_unit_price')}
              <Input
                type="number"
                min="0"
                step="0.01"
                required
                value={quoteNegotiationPrice}
                onChange={(event) => setQuoteNegotiationPrice(event.target.value)}
              />
            </label>
            <label className="text-sm font-semibold">
              {t('buyer_workspace.quote_modals.proposed_quantity')}
              <Input
                type="number"
                min="1"
                step="1"
                required
                value={quoteNegotiationQuantity}
                onChange={(event) => setQuoteNegotiationQuantity(Number(event.target.value))}
              />
            </label>
          </div>
          <label className="block text-sm font-semibold">
            {t('buyer_workspace.quote_modals.optional_comment')}
            <textarea
              rows={3}
              value={quoteNegotiationNotes}
              onChange={(event) => setQuoteNegotiationNotes(event.target.value)}
              className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-teal-800 dark:bg-[#071E22]"
            />
          </label>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setQuoteToNegotiate(null)}>{t('buyer_workspace.quote_modals.cancel')}</Button>
            <Button type="submit" variant="primary" disabled={quoteNegotiationLoading || !quoteNegotiationPrice.trim() || quoteNegotiationQuantity < 1}>
              {quoteNegotiationLoading ? t('buyer_workspace.quote_modals.sending') : t('buyer_workspace.quote_modals.send_counterproposal')}
            </Button>
          </div>
        </form>
      </Modal>

      {/* MODAL : REFUS DE DEVIS (MOTIF OBLIGATOIRE) */}
      <Modal
        open={rejectQuoteModalOpen}
        onClose={() => setRejectQuoteModalOpen(false)}
        title={t('buyer_workspace.quote_modals.reject_title')}
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-300">
            {t('buyer_workspace.quote_modals.reject_description')}
          </p>
          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">
              {t('buyer_workspace.quote_modals.reject_reason')}
            </label>
            <textarea
              rows={3}
              value={quoteRejectReason}
              onChange={(e) => setQuoteRejectReason(e.target.value)}
              placeholder={t('buyer_workspace.quote_modals.reject_placeholder')}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800"
            />
          </div>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setRejectQuoteModalOpen(false)}>
              {t('buyer_workspace.quote_modals.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={!quoteRejectReason.trim()}
              onClick={() => { void handleRejectBuyerQuote(); }}
            >
              {t('buyer_workspace.quote_modals.confirm_rejection')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL : OUVERTURE D'UN LITIGE COMMERCIAL */}
      <Modal
        open={disputeModalOpen}
        onClose={() => setDisputeModalOpen(false)}
        title={t('buyer_workspace.quote_modals.dispute_title')}
      >
        <div className="space-y-4 text-xs">
          <p className="text-slate-600 dark:text-slate-300">
            {t('buyer_workspace.quote_modals.dispute_description')}
          </p>

          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{t('buyer_workspace.quote_modals.dispute_reason')}</label>
            <select
              value={disputeReason}
              onChange={(e) => setDisputeReason(e.target.value as DisputeReason)}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 font-semibold"
            >
              <option value="DAMAGED_GOODS">{t('buyer_workspace.quote_modals.reason_damaged_goods')}</option>
              <option value="LATE_DELIVERY">{t('buyer_workspace.quote_modals.reason_late_delivery')}</option>
              <option value="WRONG_ITEMS">{t('buyer_workspace.quote_modals.reason_wrong_items')}</option>
              <option value="MISSING_QUANTITY">{t('buyer_workspace.quote_modals.reason_missing_quantity')}</option>
              <option value="PRICE_MISMATCH">{t('buyer_workspace.quote_modals.reason_price_mismatch')}</option>
              <option value="OTHER">{t('buyer_workspace.quote_modals.reason_other')}</option>
            </select>
          </div>

          <div>
            <label className="font-bold text-slate-700 dark:text-slate-300 block mb-1">{t('buyer_workspace.quote_modals.detailed_facts')}</label>
            <textarea
              rows={3}
              value={disputeDescription}
              onChange={(e) => setDisputeDescription(e.target.value)}
              placeholder={t('buyer_workspace.quote_modals.dispute_placeholder')}
              className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#071E22] border border-slate-300 dark:border-teal-800"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setDisputeModalOpen(false)}>
              {t('buyer_workspace.quote_modals.cancel')}
            </Button>
            <Button
              variant="danger"
              disabled={!disputeDescription.trim()}
              onClick={() => { void handleOpenBuyerOrderDispute(); }}
            >
              {t('buyer_workspace.quote_modals.submit_dispute')}
            </Button>
          </div>
        </div>
      </Modal>

      {/* MODAL DE PRÉVISUALISATION ET GESTION DES DOCUMENTS COMMERCIAUX */}
      <CommercialDocumentViewerModal
        document={activeDocumentPreview}
        onClose={() => setActiveDocumentPreview(null)}
        onDocumentChanged={() => setBuyerRefreshVersion((version) => version + 1)}
        serverBacked
      />

      {/* =============================================================== */}
      {/* MESSAGERIE CLIENT — LOT 10 (Conversations B2B sécurisées)        */}
      {/* =============================================================== */}
      {section === 'messagerie' && (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">{t('buyer_workspace.messaging_title')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {t('buyer_workspace.messaging_desc')}
            </p>
          </div>
          {messagingError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">{messagingError}</p>}
          <B2BMessagingCenterView
            currentUser={currentUser}
            conversations={buyerConversations}
            activeConversation={activeConversation}
            messages={buyerMessages}
            messagesLoading={messagingLoading}
            onSelectConversation={handleSelectConversation}
            onSendMessage={handleSendBuyerMessage}
            onTranslateMessage={handleTranslateBuyerMessage}
            onUploadAttachment={handleUploadBuyerAttachment}
            onMarkConversationRead={(conversationId) => { void handleMarkConversationRead(conversationId); }}
            onTriggerVoiceDictation={() => {
              if (isVoiceRecording) stopVoiceDictation();
              else startVoiceDictation(locale === 'ar' ? 'ar-SA' : locale === 'en' ? 'en-US' : 'fr-FR');
            }}
            dictatedText={voiceTranscript}
          />
        </div>
      )}

      {/* =============================================================== */}
      {/* ENTREPRISE CLIENT — LOT 7 (Profil et membres de l'organisation) */}
      {/* =============================================================== */}
      {section === 'entreprise' && (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">{t('buyer_workspace.organization.title')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {t('buyer_workspace.organization.subtitle')}
            </p>
          </div>
          <CompanyManagementPanel actorId={currentUser.id} actorRole={currentUser.role} />
        </div>
      )}

      {/* =============================================================== */}
      {/* NOTIFICATIONS CLIENT — LOT 10                                    */}
      {/* =============================================================== */}
      {section === 'notifications' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">{t('buyer_workspace.notifications_title')}</h1>
              <p className="text-sm text-slate-500 dark:text-slate-400">{t('buyer_workspace.notifications_desc')}</p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              disabled={!buyerNotifications.some((notification) => !notification.isRead)}
              onClick={() => { void handleMarkAllNotificationsRead(); }}
            >
              {t('buyer_workspace.mark_all_read')}
            </Button>
          </div>
          {buyerDataLoading ? (
            <p role="status" className="py-8 text-center text-slate-500">{t('buyer_workspace.notifications.loading')}</p>
          ) : buyerNotifications.length === 0 ? (
            <p role="status" className="rounded-xl border border-slate-200 p-8 text-center text-slate-500 dark:border-teal-800">
              {t('buyer_workspace.no_notifications')}
            </p>
          ) : (
            <ul className="space-y-2">
              {buyerNotifications.map((notification) => (
                <li key={notification.id} className={`rounded-xl border p-4 ${notification.isRead ? 'border-slate-200 bg-white dark:border-teal-800 dark:bg-[#0B2E32]' : 'border-[#E85D22]/40 bg-orange-50 dark:bg-orange-950/20'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">{notification.title}</p>
                      <p className="mt-1 text-sm text-slate-600 dark:text-slate-300">{notification.body}</p>
                      <time className="mt-2 block text-xs text-slate-500" dateTime={notification.createdAt}>
                        {formatDateTime(notification.createdAt)}
                      </time>
                    </div>
                    {!notification.isRead && (
                      <Button size="sm" variant="secondary" onClick={() => { void handleMarkNotificationRead(notification.id); }}>
                        {t('buyer_workspace.mark_read')}
                      </Button>
                    )}
                  </div>
                  {notification.actionUrl?.startsWith('/client/') && (
                    <Link to={notification.actionUrl} className="mt-2 inline-block text-sm font-semibold text-[#E85D22] underline">
                      {t('buyer_workspace.open_resource')}
                    </Link>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {/* =============================================================== */}
      {/* SUPPORT CLIENT — LOT 9                                            */}
      {/* =============================================================== */}
      {section === 'support' && (
        <div className="space-y-4">
          <div>
            <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">{t('buyer_workspace.support_title')}</h1>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              {t('buyer_workspace.support_desc')}
            </p>
          </div>
          {supportError && <p role="alert" className="rounded-lg bg-red-50 p-3 text-sm text-red-800 dark:bg-red-950/30 dark:text-red-200">{supportError}</p>}
          <Card title={t('buyer_workspace.create_ticket')}>
            <form onSubmit={(event) => { void handleCreateSupportTicket(event); }} className="grid gap-3 sm:grid-cols-2">
              <label className="text-sm font-semibold">
                {t('buyer_workspace.subject')}
                <input required value={supportSubject} onChange={(event) => setSupportSubject(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-teal-800 dark:bg-[#071E22]" />
              </label>
              <label className="text-sm font-semibold">
                {t('buyer_workspace.category')}
                <select value={supportCategory} onChange={(event) => setSupportCategory(event.target.value as SupportTicketCategory)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-teal-800 dark:bg-[#071E22]">
                  {(['LOGISTIQUE', 'FACTURATION', 'PRODUITS', 'COMPTE', 'DOUANE', 'TECHNIQUE', 'COMMANDES', 'AUTRE'] as SupportTicketCategory[]).map((category) => <option key={category} value={category}>{t(`buyer_workspace.support_options.categories.${category}`)}</option>)}
                </select>
              </label>
              <label className="text-sm font-semibold sm:col-span-2">
                {t('buyer_workspace.description')}
                <textarea required rows={4} value={supportDescription} onChange={(event) => setSupportDescription(event.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-teal-800 dark:bg-[#071E22]" />
              </label>
              <label className="text-sm font-semibold">
                {t('buyer_workspace.priority')}
                <select value={supportPriority} onChange={(event) => setSupportPriority(event.target.value as typeof supportPriority)} className="mt-1 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-teal-800 dark:bg-[#071E22]">
                  {(['LOW', 'MEDIUM', 'HIGH', 'URGENT'] as const).map((priority) => <option key={priority} value={priority}>{t(`buyer_workspace.support_options.priorities.${priority}`)}</option>)}
                </select>
              </label>
              <div className="flex items-end justify-end">
                <Button type="submit" variant="primary" disabled={supportSubmitting}>
                  {supportSubmitting ? t('buyer_workspace.sending') : t('buyer_workspace.send_to_support')}
                </Button>
              </div>
            </form>
          </Card>
          <Card title={t('buyer_workspace.my_tickets')}>
            {supportLoading ? (
              <p role="status" className="py-6 text-center text-slate-500">{t('buyer_workspace.loading_tickets')}</p>
            ) : supportTickets.length === 0 ? (
              <p role="status" className="py-6 text-center text-slate-500">{t('buyer_workspace.no_tickets')}</p>
            ) : (
              <div className="grid gap-4 lg:grid-cols-[minmax(16rem,1fr)_2fr]">
                <ul className="space-y-2">
                  {supportTickets.map((ticket) => (
                    <li key={ticket.id}>
                      <button
                        type="button"
                        aria-expanded={selectedSupportTicket === ticket.id}
                        onClick={() => setSelectedSupportTicket(ticket.id)}
                        className={`w-full rounded-lg border p-3 text-start ${selectedSupportTicket === ticket.id ? 'border-[#E85D22]' : 'border-slate-200 dark:border-teal-800'}`}
                      >
                        <span className="block font-semibold">{ticket.subject}</span>
                        <span className="mt-1 block text-xs text-slate-500">{ticket.id} · {translateStatus(ticket.status)}</span>
                      </button>
                    </li>
                  ))}
                </ul>
                {supportTickets.filter((ticket) => ticket.id === selectedSupportTicket).map((ticket) => (
                  <section key={ticket.id} aria-label={t('buyer_workspace.ticket_conversation', { id: ticket.id })} className="space-y-3">
                    <h2 className="font-bold">{ticket.subject}</h2>
                    <p className="text-sm text-slate-600 dark:text-slate-300">{ticket.description}</p>
                    <ol className="max-h-80 space-y-2 overflow-y-auto rounded-lg bg-slate-50 p-3 dark:bg-[#071E22]">
                      {ticket.messages.map((message) => (
                        <li key={message.id} className="rounded-lg border border-slate-200 bg-white p-3 dark:border-teal-800 dark:bg-[#0B2E32]">
                          <p className="text-xs font-semibold">{message.authorName} · {formatDateTime(message.createdAt)}</p>
                          <p className="mt-1 text-sm">{message.content}</p>
                        </li>
                      ))}
                    </ol>
                    <form onSubmit={(event) => { void handleReplyToSupportTicket(event); }} className="flex gap-2">
                      <input aria-label={t('buyer_workspace.your_reply')} value={supportReply} onChange={(event) => setSupportReply(event.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 bg-white px-3 py-2 dark:border-teal-800 dark:bg-[#071E22]" />
                      <Button type="submit" variant="primary" disabled={supportReplySubmitting || !supportReply.trim()}>
                        {supportReplySubmitting ? t('buyer_workspace.replying') : t('buyer_workspace.reply')}
                      </Button>
                    </form>
                  </section>
                ))}
              </div>
            )}
          </Card>
        </div>
      )}
    </div>
  );
};

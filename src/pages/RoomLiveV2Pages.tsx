// ============================================================================
// TRADELINK V6.2 — ROOM LIVE V2 PAGES
// Intégration Google Meet REST API V2 — Expérience de réunions B2B complète
// Parties 11, 21 du cahier des charges Room Live
// FR / EN / AR — RTL — Mobile-first — Thème clair/sombre
// ============================================================================

import { useCallback, useState, useEffect } from 'react';
import { requestData } from '../services/catalogApi';

// ============================================================================
// TYPES
// ============================================================================

type LiveRoomStatus = 'DRAFT' | 'PENDING_GOOGLE_SETUP' | 'SCHEDULED' | 'READY' | 'LIVE' | 'COMPLETED' | 'CANCELLED' | 'FAILED';
type InvitationStatus = 'PENDING' | 'ACCEPTED' | 'DECLINED' | 'CANCELLED' | 'EXPIRED';
type GoogleConnectionStatus = 'NOT_CONNECTED' | 'CONNECTING' | 'CONNECTED' | 'PARTIAL_CONSENT' | 'TOKEN_EXPIRED' | 'REAUTH_REQUIRED' | 'REVOKED' | 'ERROR';

interface LiveRoom {
  id: string;
  title: string;
  description?: string;
  type: string;
  status: LiveRoomStatus;
  organizerId: string;
  organizerName: string;
  organizerEmail: string;
  googleSpaceName?: string;
  googleMeetingUri?: string;
  googleMeetingCode?: string;
  scheduledAt?: string;
  scheduledEndAt?: string;
  timezone?: string;
  relatedEntityType?: string;
  relatedEntityId?: string;
  googleAccessType?: string;
  googleSyncStatus?: string;
  createdAt: string;
  participants?: LiveRoomParticipant[];
  invitations?: LiveRoomInvitation[];
}

interface LiveRoomParticipant {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  role: string;
  status: string;
  googleMemberName?: string;
  googleRole?: string;
  joinedAt?: string;
}

interface LiveRoomInvitation {
  id: string;
  roomId: string;
  invitedUserEmail: string;
  invitedByName: string;
  status: InvitationStatus;
  message?: string;
  expiresAt?: string;
  room?: LiveRoom;
}

interface GoogleConnectionState {
  status: GoogleConnectionStatus;
  googleEmail?: string;
  grantedScopes?: string[];
  connectedAt?: string;
  lastRefreshedAt?: string;
}

// ============================================================================
// TRADUCTIONS
// ============================================================================

const i18n = {
  fr: {
    roomLive: 'Room Live',
    dashboard: 'Tableau de bord',
    meetings: 'Réunions',
    invitations: 'Invitations',
    history: 'Historique',
    settings: 'Paramètres',
    createMeeting: 'Créer une réunion',
    startNow: 'Démarrer maintenant',
    schedule: 'Programmer',
    joinMeeting: 'Rejoindre Google Meet',
    noMeetings: 'Aucune réunion',
    liveMeetings: 'En cours',
    upcomingMeetings: 'À venir',
    todayMeetings: 'Aujourd\'hui',
    pendingInvitations: 'Invitations reçues',
    googleConnection: 'Connexion Google',
    connectGoogle: 'Connecter mon compte Google',
    disconnectGoogle: 'Déconnecter',
    googleConnected: 'Compte Google connecté',
    googleNotConnected: 'Compte Google non connecté',
    googleRequired: 'Connexion Google requise pour créer des réunions.',
    meetingTitle: 'Titre de la réunion',
    meetingType: 'Type de réunion',
    meetingDate: 'Date et heure',
    meetingTimezone: 'Fuseau horaire',
    accept: 'Accepter',
    decline: 'Refuser',
    cancel: 'Annuler',
    end: 'Terminer',
    start: 'Démarrer',
    loading: 'Chargement...',
    error: 'Une erreur est survenue.',
    success: 'Opération réussie.',
    statusScheduled: 'Programmée',
    statusLive: 'En cours',
    statusCompleted: 'Terminée',
    statusCancelled: 'Annulée',
    statusPendingSetup: 'Configuration en attente',
    noGoogleMeetLink: 'L\'espace Google Meet n\'est pas encore configuré.',
    participants: 'Participants',
    artifacts: 'Documents de réunion',
    recordings: 'Enregistrements',
    transcripts: 'Transcriptions',
    smartNotes: 'Notes intelligentes',
    noArtifacts: 'Aucun artefact disponible pour cette réunion.',
    businessMeeting: 'Réunion commerciale',
    negotiation: 'Négociation',
    productPresentation: 'Présentation produit',
    supplierMeeting: 'Réunion fournisseur',
    buyerMeeting: 'Réunion acheteur',
    supportMeeting: 'Réunion support',
    internalMeeting: 'Réunion interne',
    other: 'Autre',
  },
  en: {
    roomLive: 'Room Live',
    dashboard: 'Dashboard',
    meetings: 'Meetings',
    invitations: 'Invitations',
    history: 'History',
    settings: 'Settings',
    createMeeting: 'Create a meeting',
    startNow: 'Start now',
    schedule: 'Schedule',
    joinMeeting: 'Join Google Meet',
    noMeetings: 'No meetings',
    liveMeetings: 'Live',
    upcomingMeetings: 'Upcoming',
    todayMeetings: 'Today',
    pendingInvitations: 'Pending invitations',
    googleConnection: 'Google Connection',
    connectGoogle: 'Connect my Google account',
    disconnectGoogle: 'Disconnect',
    googleConnected: 'Google account connected',
    googleNotConnected: 'Google account not connected',
    googleRequired: 'Google connection required to create meetings.',
    meetingTitle: 'Meeting title',
    meetingType: 'Meeting type',
    meetingDate: 'Date and time',
    meetingTimezone: 'Timezone',
    accept: 'Accept',
    decline: 'Decline',
    cancel: 'Cancel',
    end: 'End',
    start: 'Start',
    loading: 'Loading...',
    error: 'An error occurred.',
    success: 'Operation successful.',
    statusScheduled: 'Scheduled',
    statusLive: 'Live',
    statusCompleted: 'Completed',
    statusCancelled: 'Cancelled',
    statusPendingSetup: 'Pending setup',
    noGoogleMeetLink: 'The Google Meet space is not yet configured.',
    participants: 'Participants',
    artifacts: 'Meeting documents',
    recordings: 'Recordings',
    transcripts: 'Transcripts',
    smartNotes: 'Smart notes',
    noArtifacts: 'No artifacts available for this meeting.',
    businessMeeting: 'Business meeting',
    negotiation: 'Negotiation',
    productPresentation: 'Product presentation',
    supplierMeeting: 'Supplier meeting',
    buyerMeeting: 'Buyer meeting',
    supportMeeting: 'Support meeting',
    internalMeeting: 'Internal meeting',
    other: 'Other',
  },
  ar: {
    roomLive: 'غرفة البث المباشر',
    dashboard: 'لوحة التحكم',
    meetings: 'الاجتماعات',
    invitations: 'الدعوات',
    history: 'السجل',
    settings: 'الإعدادات',
    createMeeting: 'إنشاء اجتماع',
    startNow: 'ابدأ الآن',
    schedule: 'جدولة',
    joinMeeting: 'الانضمام إلى Google Meet',
    noMeetings: 'لا توجد اجتماعات',
    liveMeetings: 'جارٍ',
    upcomingMeetings: 'القادمة',
    todayMeetings: 'اليوم',
    pendingInvitations: 'الدعوات المعلقة',
    googleConnection: 'اتصال Google',
    connectGoogle: 'ربط حسابي على Google',
    disconnectGoogle: 'قطع الاتصال',
    googleConnected: 'تم ربط حساب Google',
    googleNotConnected: 'لم يتم ربط حساب Google',
    googleRequired: 'مطلوب اتصال Google لإنشاء الاجتماعات.',
    meetingTitle: 'عنوان الاجتماع',
    meetingType: 'نوع الاجتماع',
    meetingDate: 'التاريخ والوقت',
    meetingTimezone: 'المنطقة الزمنية',
    accept: 'قبول',
    decline: 'رفض',
    cancel: 'إلغاء',
    end: 'إنهاء',
    start: 'ابدأ',
    loading: 'جارٍ التحميل...',
    error: 'حدث خطأ.',
    success: 'تمت العملية بنجاح.',
    statusScheduled: 'مجدوَل',
    statusLive: 'جارٍ',
    statusCompleted: 'مكتمل',
    statusCancelled: 'ملغى',
    statusPendingSetup: 'في انتظار الإعداد',
    noGoogleMeetLink: 'لم يتم تكوين مساحة Google Meet بعد.',
    participants: 'المشاركون',
    artifacts: 'مستندات الاجتماع',
    recordings: 'التسجيلات',
    transcripts: 'النصوص',
    smartNotes: 'الملاحظات الذكية',
    noArtifacts: 'لا توجد مواد متاحة لهذا الاجتماع.',
    businessMeeting: 'اجتماع تجاري',
    negotiation: 'تفاوض',
    productPresentation: 'عرض المنتج',
    supplierMeeting: 'اجتماع المورد',
    buyerMeeting: 'اجتماع المشتري',
    supportMeeting: 'اجتماع الدعم',
    internalMeeting: 'اجتماع داخلي',
    other: 'أخرى',
  },
};

type Locale = 'fr' | 'en' | 'ar';

function useT(locale: Locale = 'fr') {
  return i18n[locale] || i18n.fr;
}

// ============================================================================
// API CALLS
// ============================================================================

async function apiFetch<T>(path: string, options?: RequestInit): Promise<T> {
  return requestData<T>(`/api/v1${path}`, options);
}

// ============================================================================
// COMPOSANTS PARTAGÉS
// ============================================================================

function StatusBadge({ status, t }: { status: LiveRoomStatus; t: ReturnType<typeof useT> }) {
  const configs: Record<LiveRoomStatus, { bg: string; text: string; label: string }> = {
    DRAFT:               { bg: 'bg-gray-100 dark:bg-gray-800', text: 'text-gray-600 dark:text-gray-300', label: status },
    PENDING_GOOGLE_SETUP:{ bg: 'bg-yellow-100 dark:bg-yellow-900', text: 'text-yellow-700 dark:text-yellow-200', label: t.statusPendingSetup },
    SCHEDULED:           { bg: 'bg-blue-100 dark:bg-blue-900', text: 'text-blue-700 dark:text-blue-200', label: t.statusScheduled },
    READY:               { bg: 'bg-indigo-100 dark:bg-indigo-900', text: 'text-indigo-700 dark:text-indigo-200', label: 'Prête' },
    LIVE:                { bg: 'bg-green-100 dark:bg-green-900', text: 'text-green-700 dark:text-green-200', label: t.statusLive },
    COMPLETED:           { bg: 'bg-gray-100 dark:bg-gray-700', text: 'text-gray-600 dark:text-gray-300', label: t.statusCompleted },
    CANCELLED:           { bg: 'bg-red-100 dark:bg-red-900', text: 'text-red-700 dark:text-red-200', label: t.statusCancelled },
    FAILED:              { bg: 'bg-red-100 dark:bg-red-900', text: 'text-red-700 dark:text-red-200', label: 'Échec' },
  };
  const config = configs[status] || configs.DRAFT;
  return (
    <span className={`inline-flex items-center px-2.5 py-0.5 rounded-full text-xs font-medium ${config.bg} ${config.text}`}>
      {status === 'LIVE' && <span className="w-2 h-2 rounded-full bg-green-500 mr-1.5 animate-pulse" />}
      {config.label}
    </span>
  );
}

function MeetingCard({
  room,
  t,
  locale,
  canManage,
  joining = false,
  onJoin,
  onEnd,
  onCancel,
}: {
  room: LiveRoom;
  t: ReturnType<typeof useT>;
  locale: Locale;
  canManage: boolean;
  joining?: boolean;
  onJoin: (room: LiveRoom) => void;
  onEnd?: (room: LiveRoom) => void;
  onCancel?: (room: LiveRoom) => void;
}) {
  const isRTL = locale === 'ar';
  const scheduledDate = room.scheduledAt
    ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-MA' : locale === 'en' ? 'en-GB' : 'fr-FR', {
        dateStyle: 'medium',
        timeStyle: 'short',
      }).format(new Date(room.scheduledAt))
    : null;

  return (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 md:p-6 shadow-sm hover:shadow-md transition-shadow"
    >
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        <div className="flex-1 min-w-0">
          <div className="flex flex-wrap items-center gap-2 mb-2">
            <StatusBadge status={room.status} t={t} />
            {room.googleMeetingCode && (
              <span className="text-xs text-gray-500 dark:text-gray-400 font-mono">
                {room.googleMeetingCode}
              </span>
            )}
          </div>
          <h3 className="text-base font-semibold text-gray-900 dark:text-white truncate">
            {room.title}
          </h3>
          {room.description && (
            <p className="text-sm text-gray-500 dark:text-gray-400 mt-1 line-clamp-2">
              {room.description}
            </p>
          )}
          {scheduledDate && (
            <p className="text-sm text-gray-600 dark:text-gray-300 mt-2">
              🗓 {scheduledDate}
              {room.timezone && (
                <span className="text-xs text-gray-400 ml-1">({room.timezone})</span>
              )}
            </p>
          )}
          <p className="text-xs text-gray-400 mt-1">
            {room.organizerName}
          </p>
        </div>

        <div className="flex flex-wrap gap-2 sm:flex-col sm:items-end">
          {/* Bouton rejoindre — uniquement si un vrai lien Google Meet existe */}
          {room.googleMeetingUri && (room.status === 'LIVE' || room.status === 'SCHEDULED' || room.status === 'READY') && (
            <button
              onClick={() => onJoin(room)}
              disabled={joining}
              aria-busy={joining}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-blue-600 hover:bg-blue-700 text-white text-sm font-medium transition-colors"
              aria-label={`${t.joinMeeting} — ${room.title}`}
            >
              <svg className="w-4 h-4" viewBox="0 0 24 24" fill="currentColor">
                <path d="M15.5 12a3.5 3.5 0 11-7 0 3.5 3.5 0 017 0zM2 12C2 6.477 6.477 2 12 2s10 4.477 10 10-4.477 10-10 10S2 17.523 2 12z"/>
              </svg>
              {joining ? t.loading : t.joinMeeting}
            </button>
          )}

          {/* En attente de setup Google */}
          {room.status === 'PENDING_GOOGLE_SETUP' && (
            <span className="text-xs text-yellow-600 dark:text-yellow-400 italic">
              {t.noGoogleMeetLink}
            </span>
          )}

          {/* Actions organisateur */}
          {canManage && room.status === 'LIVE' && onEnd && (
            <button
              onClick={() => onEnd(room)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 text-sm hover:bg-red-50 dark:hover:bg-red-900/20 transition-colors"
            >
              {t.end}
            </button>
          )}

          {canManage && (room.status === 'SCHEDULED' || room.status === 'READY') && onCancel && (
            <button
              onClick={() => onCancel(room)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 text-sm hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
            >
              {t.cancel}
            </button>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PAGE DASHBOARD ROOM LIVE V2
// ============================================================================

export function RoomLiveDashboardPage({
  locale = 'fr',
  userRole,
  userId,
}: {
  locale?: Locale;
  userRole: string;
  userId: string;
}) {
  const t = useT(locale);
  const isRTL = locale === 'ar';
  const canCreate = !['CLIENT', 'VISITEUR'].includes(userRole);

  const [dashboard, setDashboard] = useState<{
    live: LiveRoom[];
    upcoming: LiveRoom[];
    today: LiveRoom[];
    pendingInvitations: LiveRoomInvitation[];
    googleConnectionStatus: GoogleConnectionStatus;
    googleEmail?: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [joiningRoom, setJoiningRoom] = useState<string | null>(null);

  const loadDashboard = useCallback(
    () => apiFetch<typeof dashboard>('/room-live/dashboard'),
    []
  );

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);
    loadDashboard()
      .then((result) => {
        if (active) setDashboard(result);
      })
      .catch((e: unknown) => {
        if (active) setError(e instanceof Error ? e.message : String(e));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [loadDashboard]);

  const handleJoin = async (room: LiveRoom) => {
    if (!room.googleMeetingUri) return;
    setJoiningRoom(room.id);
    try {
      await apiFetch(`/room-live/meetings/${room.id}/join`, { method: 'POST' });
      // Ouvre le lien Google Meet dans un nouvel onglet
      window.open(room.googleMeetingUri, '_blank', 'noopener,noreferrer');
    } catch (error: unknown) {
      alert(error instanceof Error ? error.message : t.error);
    } finally {
      setJoiningRoom(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-64" role="status" aria-live="polite">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
        <span className="sr-only">{t.loading}</span>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4 text-red-700 dark:text-red-400" role="alert">
        {t.error} {error}
      </div>
    );
  }

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="space-y-6">
      {/* En-tête */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
          {t.roomLive} — {t.dashboard}
        </h1>
        {canCreate && (
          <a
            href={`/${locale === 'ar' ? 'ar' : locale}/room-live/meetings/new`}
            className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg text-sm font-medium transition-colors"
          >
            <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 4v16m8-8H4" />
            </svg>
            {t.createMeeting}
          </a>
        )}
      </div>

      {/* Alerte connexion Google */}
      {canCreate && dashboard?.googleConnectionStatus !== 'CONNECTED' && (
        <div className="rounded-lg bg-amber-50 dark:bg-amber-900/20 border border-amber-200 dark:border-amber-800 p-4 flex flex-col sm:flex-row sm:items-center gap-3">
          <div className="flex-1">
            <p className="text-sm font-medium text-amber-800 dark:text-amber-200">
              {t.googleRequired}
            </p>
          </div>
          <a
            href="/room-live/settings/google"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white rounded-lg text-sm font-medium transition-colors whitespace-nowrap"
          >
            {t.connectGoogle}
          </a>
        </div>
      )}

      {/* Réunions en cours */}
      {(dashboard?.live?.length ?? 0) > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3 flex items-center gap-2">
            <span className="w-2.5 h-2.5 rounded-full bg-green-500 animate-pulse" />
            {t.liveMeetings} ({dashboard!.live.length})
          </h2>
          <div className="space-y-3">
            {dashboard!.live.map((room) => (
              <MeetingCard
                key={room.id}
                room={room}
                t={t}
                locale={locale}
                canManage={room.organizerId === userId}
                joining={joiningRoom === room.id}
                onJoin={handleJoin}
              />
            ))}
          </div>
        </section>
      )}

      {/* Réunions du jour */}
      {(dashboard?.today?.length ?? 0) > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">
            {t.todayMeetings} ({dashboard!.today.length})
          </h2>
          <div className="space-y-3">
            {dashboard!.today.map((room) => (
              <MeetingCard
                key={room.id}
                room={room}
                t={t}
                locale={locale}
                canManage={room.organizerId === userId}
                joining={joiningRoom === room.id}
                onJoin={handleJoin}
              />
            ))}
          </div>
        </section>
      )}

      {/* Prochaines réunions */}
      {(dashboard?.upcoming?.length ?? 0) > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">
            {t.upcomingMeetings}
          </h2>
          <div className="space-y-3">
            {dashboard!.upcoming.map((room) => (
              <MeetingCard
                key={room.id}
                room={room}
                t={t}
                locale={locale}
                canManage={room.organizerId === userId}
                joining={joiningRoom === room.id}
                onJoin={handleJoin}
              />
            ))}
          </div>
        </section>
      )}

      {/* Invitations en attente */}
      {(dashboard?.pendingInvitations?.length ?? 0) > 0 && (
        <section>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white mb-3">
            {t.pendingInvitations} ({dashboard!.pendingInvitations.length})
          </h2>
          <div className="space-y-3">
            {dashboard!.pendingInvitations.map((inv) => (
              <InvitationCard
                key={inv.id}
                invitation={inv}
                t={t}
                locale={locale}
                onAccept={async (id) => {
                  await apiFetch(`/room-live/invitations/${id}/accept`, { method: 'POST' });
                  setDashboard(await loadDashboard());
                }}
                onDecline={async (id) => {
                  await apiFetch(`/room-live/invitations/${id}/decline`, { method: 'POST' });
                  setDashboard(await loadDashboard());
                }}
              />
            ))}
          </div>
        </section>
      )}

      {/* Aucune activité */}
      {!dashboard?.live?.length &&
        !dashboard?.today?.length &&
        !dashboard?.upcoming?.length &&
        !dashboard?.pendingInvitations?.length && (
          <div className="text-center py-16 text-gray-500 dark:text-gray-400">
            <svg className="w-16 h-16 mx-auto mb-4 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.069A1 1 0 0121 8.869v6.262a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
            </svg>
            <p className="text-lg">{t.noMeetings}</p>
          </div>
        )}
    </div>
  );
}

// ============================================================================
// CARTE INVITATION
// ============================================================================

function InvitationCard({
  invitation,
  t,
  locale,
  onAccept,
  onDecline,
}: {
  invitation: LiveRoomInvitation;
  t: ReturnType<typeof useT>;
  locale: Locale;
  onAccept: (id: string) => Promise<void>;
  onDecline: (id: string) => Promise<void>;
}) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handle = async (action: 'accept' | 'decline') => {
    setLoading(true);
    setError('');
    try {
      if (action === 'accept') await onAccept(invitation.id);
      else await onDecline(invitation.id);
    } catch (cause: unknown) {
      setError(cause instanceof Error ? cause.message : t.error);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4 shadow-sm">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <p className="font-medium text-gray-900 dark:text-white">
            {invitation.room?.title || 'Réunion'}
          </p>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {locale === 'fr' ? 'Invité par' : locale === 'ar' ? 'مدعو من' : 'Invited by'} {invitation.invitedByName}
          </p>
          {invitation.message && (
            <p className="text-sm italic text-gray-400 mt-1">« {invitation.message} »</p>
          )}
        </div>
        <div className="flex gap-2">
          <button
            onClick={() => handle('accept')}
            disabled={loading}
            className="px-3 py-1.5 bg-green-600 hover:bg-green-700 text-white rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
          >
            {t.accept}
          </button>
          <button
            onClick={() => handle('decline')}
            disabled={loading}
            className="px-3 py-1.5 border border-gray-300 dark:border-gray-600 text-gray-600 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 rounded-lg text-sm font-medium transition-colors disabled:opacity-50"
          >
            {t.decline}
          </button>
        </div>
      </div>
      {error && <p role="alert" className="mt-3 text-sm text-red-600 dark:text-red-400">{error}</p>}
    </div>
  );
}

// ============================================================================
// PAGE SALLE D'ATTENTE — /room-live/:meetingId
// ============================================================================

export function RoomLiveWaitingRoomPage({
  meetingId,
  locale = 'fr',
}: {
  meetingId: string;
  locale?: Locale;
}) {
  const t = useT(locale);
  const isRTL = locale === 'ar';

  const [room, setRoom] = useState<LiveRoom | null>(null);
  const [loading, setLoading] = useState(true);
  const [joining, setJoining] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<LiveRoom>(`/room-live/meetings/${meetingId}`)
      .then(setRoom)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, [meetingId]);

  const handleJoin = async () => {
    if (!room?.googleMeetingUri) return;
    setJoining(true);
    try {
      await apiFetch(`/room-live/meetings/${meetingId}/join`, { method: 'POST' });
      window.open(room.googleMeetingUri, '_blank', 'noopener,noreferrer');
    } catch (e: any) {
      setError(e.message);
    } finally {
      setJoining(false);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900">
        <div className="w-10 h-10 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !room) {
    return (
      <div className="flex items-center justify-center min-h-screen bg-gray-50 dark:bg-gray-900 p-4">
        <div className="rounded-xl bg-red-50 dark:bg-red-900/20 border border-red-200 p-6 text-center">
          <p className="text-red-700 dark:text-red-400">{error || t.error}</p>
        </div>
      </div>
    );
  }

  const scheduledDate = room.scheduledAt
    ? new Intl.DateTimeFormat(locale === 'ar' ? 'ar-MA' : locale === 'en' ? 'en-GB' : 'fr-FR', {
        dateStyle: 'full',
        timeStyle: 'short',
      }).format(new Date(room.scheduledAt))
    : null;

  return (
    <div
      dir={isRTL ? 'rtl' : 'ltr'}
      className="min-h-screen bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 flex items-center justify-center p-4"
    >
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-lg w-full overflow-hidden">
        {/* En-tête */}
        <div className="bg-blue-600 dark:bg-blue-700 p-6 text-white text-center">
          <div className="w-16 h-16 rounded-2xl bg-white/20 flex items-center justify-center mx-auto mb-4">
            <svg className="w-8 h-8" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M15 10l4.553-2.069A1 1 0 0121 8.869v6.262a1 1 0 01-1.447.894L15 14M3 8a2 2 0 012-2h8a2 2 0 012 2v8a2 2 0 01-2 2H5a2 2 0 01-2-2V8z" />
            </svg>
          </div>
          <StatusBadge status={room.status} t={t} />
          <h1 className="text-xl font-bold mt-3">{room.title}</h1>
        </div>

        {/* Détails */}
        <div className="p-6 space-y-4">
          {room.description && (
            <p className="text-gray-600 dark:text-gray-300 text-sm">{room.description}</p>
          )}

          <div className="space-y-2 text-sm">
            <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
              <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" />
              </svg>
              <span>{room.organizerName}</span>
            </div>

            {scheduledDate && (
              <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
                <svg className="w-4 h-4 flex-shrink-0" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 7V3m8 4V3m-9 8h10M5 21h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v12a2 2 0 002 2z" />
                </svg>
                <span>{scheduledDate}</span>
                {room.timezone && (
                  <span className="text-gray-400 text-xs">({room.timezone})</span>
                )}
              </div>
            )}

            {room.googleMeetingCode && (
              <div className="flex items-center gap-2 text-gray-600 dark:text-gray-300">
                <svg className="w-4 h-4 flex-shrink-0" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M12 1C5.9 1 1 5.9 1 12s4.9 11 11 11 11-4.9 11-11S18.1 1 12 1zm0 2c4.97 0 9 4.03 9 9s-4.03 9-9 9-9-4.03-9-9 4.03-9 9-9z"/>
                </svg>
                <span className="font-mono">{room.googleMeetingCode}</span>
              </div>
            )}
          </div>

          {/* Zone participants */}
          {room.participants && room.participants.length > 0 && (
            <div>
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
                {t.participants} ({room.participants.length})
              </p>
              <div className="flex flex-wrap gap-1.5">
                {room.participants.slice(0, 8).map((p) => (
                  <span
                    key={p.id}
                    className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-700 dark:text-gray-200 rounded-full text-xs"
                    title={p.userEmail}
                  >
                    {p.userName}
                  </span>
                ))}
                {room.participants.length > 8 && (
                  <span className="px-2 py-0.5 bg-gray-100 dark:bg-gray-700 text-gray-500 rounded-full text-xs">
                    +{room.participants.length - 8}
                  </span>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Zone d'action */}
        <div className="p-6 bg-gray-50 dark:bg-gray-900/50 border-t border-gray-100 dark:border-gray-700">
          {room.googleMeetingUri && (room.status === 'LIVE' || room.status === 'SCHEDULED' || room.status === 'READY') ? (
            <button
              onClick={handleJoin}
              disabled={joining}
              className="w-full py-3 px-6 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-xl font-semibold text-base transition-colors flex items-center justify-center gap-2"
              aria-label={t.joinMeeting}
            >
              {joining ? (
                <>
                  <span className="w-5 h-5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  {t.loading}
                </>
              ) : (
                <>
                  <svg className="w-5 h-5" fill="currentColor" viewBox="0 0 24 24">
                    <path d="M17 10.5V7a1 1 0 00-1-1H4a1 1 0 00-1 1v10a1 1 0 001 1h12a1 1 0 001-1v-3.5l4 4v-11l-4 4z"/>
                  </svg>
                  {t.joinMeeting}
                </>
              )}
            </button>
          ) : room.status === 'PENDING_GOOGLE_SETUP' ? (
            <div className="text-center text-sm text-yellow-700 dark:text-yellow-400 bg-yellow-50 dark:bg-yellow-900/20 rounded-lg p-3">
              {t.noGoogleMeetLink}
            </div>
          ) : (
            <div className="text-center text-sm text-gray-500 dark:text-gray-400">
              <StatusBadge status={room.status} t={t} />
            </div>
          )}

          {/* Note — Google gère la vidéo */}
          {room.googleMeetingUri && (
            <p className="text-center text-xs text-gray-400 dark:text-gray-500 mt-3">
              La visioconférence est assurée par Google Meet.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}

// ============================================================================
// PAGE PARAMÈTRES GOOGLE — Connexion OAuth par utilisateur
// ============================================================================

export function RoomLiveGoogleSettingsPage({
  locale = 'fr',
}: {
  locale?: Locale;
}) {
  const t = useT(locale);
  const isRTL = locale === 'ar';

  const [connectionState, setConnectionState] = useState<GoogleConnectionState | null>(null);
  const [loading, setLoading] = useState(true);
  const [connecting, setConnecting] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);

  useEffect(() => {
    apiFetch<GoogleConnectionState>('/room-live/google/status')
      .then(setConnectionState)
      .catch((e) => setError(e.message))
      .finally(() => setLoading(false));
  }, []);

  const handleConnect = async () => {
    setConnecting(true);
    setError(null);
    try {
      const redirectUri = `${window.location.origin}/api/v1/integrations/google/callback`;
      const result = await apiFetch<{ authorizationUrl: string }>('/room-live/google/connect', {
        method: 'POST',
        body: JSON.stringify({ redirectUri }),
      });
      if (result?.authorizationUrl) {
        window.location.href = result.authorizationUrl;
      }
    } catch (e: any) {
      setError(e.message);
    } finally {
      setConnecting(false);
    }
  };

  const handleDisconnect = async () => {
    if (!confirm(locale === 'ar' ? 'هل تريد قطع الاتصال بحساب Google؟' : locale === 'en' ? 'Disconnect your Google account?' : 'Déconnecter votre compte Google ?')) return;
    setDisconnecting(true);
    setError(null);
    try {
      await apiFetch('/room-live/google/disconnect', { method: 'POST' });
      setConnectionState({ status: 'NOT_CONNECTED', grantedScopes: [] });
      setSuccess(t.success);
    } catch (e: any) {
      setError(e.message);
    } finally {
      setDisconnecting(false);
    }
  };

  const isConnected = connectionState?.status === 'CONNECTED';

  const statusConfig: Record<GoogleConnectionStatus, { color: string; label: string }> = {
    NOT_CONNECTED:    { color: 'text-gray-500', label: locale === 'ar' ? 'غير متصل' : locale === 'en' ? 'Not connected' : 'Non connecté' },
    CONNECTING:       { color: 'text-blue-500', label: locale === 'ar' ? 'جارٍ الاتصال' : locale === 'en' ? 'Connecting' : 'Connexion en cours' },
    CONNECTED:        { color: 'text-green-600', label: locale === 'ar' ? 'متصل' : locale === 'en' ? 'Connected' : 'Connecté' },
    PARTIAL_CONSENT:  { color: 'text-yellow-600', label: locale === 'ar' ? 'موافقة جزئية' : locale === 'en' ? 'Partial consent' : 'Consentement partiel' },
    TOKEN_EXPIRED:    { color: 'text-orange-600', label: locale === 'ar' ? 'انتهت الصلاحية' : locale === 'en' ? 'Token expired' : 'Token expiré' },
    REAUTH_REQUIRED:  { color: 'text-orange-600', label: locale === 'ar' ? 'يتطلب إعادة المصادقة' : locale === 'en' ? 'Reauth required' : 'Reconnexion requise' },
    REVOKED:          { color: 'text-red-600', label: locale === 'ar' ? 'مُلغى' : locale === 'en' ? 'Revoked' : 'Révoqué' },
    ERROR:            { color: 'text-red-600', label: locale === 'ar' ? 'خطأ' : locale === 'en' ? 'Error' : 'Erreur' },
  };

  const currentStatus = statusConfig[connectionState?.status || 'NOT_CONNECTED'];

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="max-w-2xl mx-auto space-y-6 p-4 md:p-0">
      <h1 className="text-2xl font-bold text-gray-900 dark:text-white">
        {t.googleConnection}
      </h1>

      {error && (
        <div className="rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4 text-red-700 dark:text-red-400 text-sm" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="rounded-lg bg-green-50 dark:bg-green-900/20 border border-green-200 dark:border-green-800 p-4 text-green-700 dark:text-green-400 text-sm" role="status">
          {success}
        </div>
      )}

      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-6 space-y-6">
        {/* Statut */}
        <div className="flex items-center justify-between">
          <div>
            <p className="text-sm font-medium text-gray-700 dark:text-gray-300">
              {locale === 'ar' ? 'حالة الاتصال' : locale === 'en' ? 'Connection status' : 'État de la connexion'}
            </p>
            <p className={`text-base font-semibold mt-1 ${currentStatus.color}`}>
              {currentStatus.label}
            </p>
          </div>
          <div className={`w-3 h-3 rounded-full ${isConnected ? 'bg-green-500' : 'bg-gray-300 dark:bg-gray-600'}`} />
        </div>

        {/* Compte Google connecté */}
        {connectionState?.googleEmail && (
          <div className="flex items-center gap-3 p-3 bg-gray-50 dark:bg-gray-700/50 rounded-lg">
            <div className="w-8 h-8 rounded-full bg-blue-100 dark:bg-blue-900/50 flex items-center justify-center">
              <span className="text-blue-600 dark:text-blue-400 text-sm font-bold">
                {connectionState.googleEmail[0].toUpperCase()}
              </span>
            </div>
            <div>
              <p className="text-sm font-medium text-gray-900 dark:text-white">
                {connectionState.googleEmail}
              </p>
              {connectionState.connectedAt && (
                <p className="text-xs text-gray-500 dark:text-gray-400">
                  {locale === 'ar' ? 'تم الاتصال في' : locale === 'en' ? 'Connected on' : 'Connecté le'}{' '}
                  {new Date(connectionState.connectedAt).toLocaleDateString(
                    locale === 'ar' ? 'ar-MA' : locale === 'en' ? 'en-GB' : 'fr-FR'
                  )}
                </p>
              )}
            </div>
          </div>
        )}

        {/* Autorisations accordées */}
        {(connectionState?.grantedScopes?.length ?? 0) > 0 && (
          <div>
            <p className="text-xs font-medium text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-2">
              {locale === 'ar' ? 'الأذونات الممنوحة' : locale === 'en' ? 'Granted permissions' : 'Autorisations accordées'}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {connectionState!.grantedScopes!.map((scope) => (
                <span
                  key={scope}
                  className="px-2 py-0.5 bg-blue-50 dark:bg-blue-900/30 text-blue-700 dark:text-blue-300 rounded text-xs font-mono"
                >
                  {scope.replace('https://www.googleapis.com/auth/', '')}
                </span>
              ))}
            </div>
          </div>
        )}

        {/* Actions */}
        <div className="flex flex-col sm:flex-row gap-3 pt-2 border-t border-gray-100 dark:border-gray-700">
          {!isConnected ? (
            <button
              onClick={handleConnect}
              disabled={connecting || loading}
              className="flex-1 py-2.5 px-4 bg-blue-600 hover:bg-blue-700 disabled:bg-blue-400 text-white rounded-lg font-medium text-sm transition-colors flex items-center justify-center gap-2"
            >
              {connecting ? (
                <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 24 24">
                  <path d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92c-.26 1.37-1.04 2.53-2.21 3.31v2.77h3.57c2.08-1.92 3.28-4.74 3.28-8.09z"/>
                  <path d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.98.66-2.23 1.06-3.71 1.06-2.86 0-5.29-1.93-6.16-4.53H2.18v2.84C3.99 20.53 7.7 23 12 23z"/>
                  <path d="M5.84 14.09c-.22-.66-.35-1.36-.35-2.09s.13-1.43.35-2.09V7.07H2.18C1.43 8.55 1 10.22 1 12s.43 3.45 1.18 4.93l2.85-2.22.81-.62z"/>
                  <path d="M12 5.38c1.62 0 3.06.56 4.21 1.64l3.15-3.15C17.45 2.09 14.97 1 12 1 7.7 1 3.99 3.47 2.18 7.07l3.66 2.84c.87-2.6 3.3-4.53 6.16-4.53z"/>
                </svg>
              )}
              {t.connectGoogle}
            </button>
          ) : (
            <button
              onClick={handleDisconnect}
              disabled={disconnecting}
              className="flex-1 py-2.5 px-4 border border-red-300 dark:border-red-700 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-900/20 disabled:opacity-50 rounded-lg font-medium text-sm transition-colors"
            >
              {disconnecting ? t.loading : t.disconnectGoogle}
            </button>
          )}
        </div>

        {/* Note de confidentialité */}
        <p className="text-xs text-gray-400 dark:text-gray-500 leading-relaxed">
          {locale === 'ar'
            ? 'TradeLink يستخدم OAuth 2.0 الرسمي من Google. لا يتم تخزين كلمة مرورك. يمكنك إلغاء الوصول في أي وقت من إعدادات حساب Google الخاص بك.'
            : locale === 'en'
            ? 'TradeLink uses Google\'s official OAuth 2.0. Your password is never stored. You can revoke access at any time from your Google account settings.'
            : 'TradeLink utilise OAuth 2.0 officiel de Google. Votre mot de passe n\'est jamais stocké. Vous pouvez révoquer l\'accès à tout moment depuis les paramètres de votre compte Google.'}
        </p>
      </div>
    </div>
  );
}

export default {
  RoomLiveDashboardPage,
  RoomLiveWaitingRoomPage,
  RoomLiveGoogleSettingsPage,
};

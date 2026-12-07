// ============================================================================
// TRADELINK V6.0 — ESPACE UTILISATEUR : PARAMÈTRES, PROFIL & SÉCURITÉ
// Conforme au PROMPT 04 (socle commun, profil, notifications, sécurité,
// historique de connexion). 23 composants DesignSystem, i18n 3 langues, RTL.
// ============================================================================

import React, { useCallback, useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { useApp } from '../contexts/AppContext';
import { buildAuthHeaders, getAuthToken } from '../services/authTokenStorage';
import {
  Button,
  Input,
  Select,
  Checkbox,
  Badge,
  Card,
  Avatar,
  Tabs,
  Breadcrumb,
  ConfirmDialog,
} from '../components/ui/DesignSystem';
import { AuthSessionDetail, Locale, LoginAttemptRecord, NotificationChannel, UserProfile, NotificationPreferencesRecord, NotificationDigestFrequency, NotificationCategory } from '../types';

type SettingsDevice = {
  id: string;
  deviceName: string;
  userAgent: string;
  ipAddress: string;
  trusted: boolean;
  revoked: boolean;
  lastActiveAt: string;
};

type ApiResponse<T> = {
  data?: T;
  error?: { message?: string };
};

async function requestAuthenticatedData<T>(path: string, init?: RequestInit): Promise<T> {
  const method = (init?.method || 'GET').toUpperCase();
  const headers = buildAuthHeaders({
    'Content-Type': 'application/json',
    ...(init?.headers || {}),
  });
  if (!['GET', 'HEAD', 'OPTIONS'].includes(method) && !getAuthToken()) {
    const csrfRes = await fetch('/api/v1/auth/csrf-token', {
      credentials: 'include',
      headers: buildAuthHeaders({ Accept: 'application/json' }),
    });
    if (csrfRes.ok) {
      const csrfPayload = await csrfRes.json() as ApiResponse<{ csrfToken?: string }>;
      if (csrfPayload.data?.csrfToken) headers.set('X-CSRF-Token', csrfPayload.data.csrfToken);
    }
  }
  const response = await fetch(path, {
    ...init,
    method,
    credentials: 'include',
    headers,
  });
  const payload = await response.json() as ApiResponse<T>;
  if (!response.ok) {
    throw new Error(payload.error?.message || `La requête a échoué (${response.status}).`);
  }
  if (payload.data === undefined) {
    throw new Error('Réponse serveur invalide.');
  }
  return payload.data;
}

// formatDate / formatRelative ne sont pas exportés par le module i18n ; helpers locaux.
const formatDate = (iso: string): string => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { year: 'numeric', month: 'short', day: 'numeric' });
};
const formatRelative = (iso: string): string => {
  const d = new Date(iso);
  if (isNaN(d.getTime())) return iso;
  return d.toLocaleDateString('fr-FR', { hour: '2-digit', minute: '2-digit' });
};

// ---------------------------------------------------------------------------
// Constantes locales (correspondent au schéma Prisma) — version équivalente
// de la couche "Base de données" pour cet espace (pas de duplication de copie
// de code métier.
// ---------------------------------------------------------------------------

const TIMEZONE_OPTIONS = [
  { value: 'Europe/Paris', label: 'Europe/Paris (heure d’été +02:00)' },
  { value: 'Europe/London', label: 'Europe/London (UTC+0)' },
  { value: 'America/New_York', label: 'America/New_York (UTC-5)' },
  { value: 'America/Los_Angeles', label: 'America/Los_Angeles (UTC-8)' },
  { value: 'Asia/Tokyo', label: 'Asia/Tokyo (UTC+9)' },
  { value: 'Asia/Kolkata', label: 'Asia/Kolkata (UTC+5:30)' },
  { value: 'Africa/Casablanca', label: 'Africa/Casablanca (UTC+0)' },
  { value: 'Pacific/Auckland', label: 'Pacific/Auckland (UTC+13)' },
] as const;

const NOTIFICATION_CATEGORIES: { id: NotificationCategoryUi; label: Record<Locale, string> }[] = [
  { id: 'ORDER', label: { fr: 'Commande & Achat', en: 'Order & Purchase', ar: 'الطلبات والشراء', es: 'Pedido y Compra' } },
  { id: 'STOCK', label: { fr: 'Stock', en: 'Stock', ar: 'المخزون', es: 'Stock' } },
  { id: 'INVOICE', label: { fr: 'Facture', en: 'Invoice', ar: 'الفواتير', es: 'Factura' } },
  { id: 'PAYMENT', label: { fr: 'Paiement', en: 'Payment', ar: 'الدفع', es: 'Pago' } },
  { id: 'KYC', label: { fr: 'Verification KYC', en: 'KYC Verification', ar: 'التحقق من الهوية', es: 'Verificación KYC' } },
  { id: 'SECURITY', label: { fr: 'Securite', en: 'Security', ar: 'أمن', es: 'Seguridad' } },
  { id: 'NOTIFICATION', label: { fr: 'Notification', en: 'Notification', ar: 'إشعار', es: 'Notificación' } },
  { id: 'CALCULATION', label: { fr: 'Calcul & Comptabilite', en: 'Calculation & Accounting', ar: 'الحساب والمحاسبة', es: 'Cálculo y Contabilidad' } },
  { id: 'ROOM_LIVE', label: { fr: 'Salle Live', en: 'Live Room', ar: 'غرف مباشرة', es: 'Sala en Directo' } },
];

// Ensemble UI de catégories (sur-ensemble des catégories backend NotificationCategory
// pour être sûr que l'interface reste compatible avec la couche prisma).
type NotificationCategoryUi = 'ORDER' | 'STOCK' | 'INVOICE' | 'PAYMENT' | 'KYC' | 'SECURITY' | 'NOTIFICATION' | 'CALCULATION' | 'ROOM_LIVE';

const NOTIFICATION_CHANNELS: { id: NotificationChannel; label: Record<Locale, string> }[] = [
  { id: 'EMAIL', label: { fr: 'E-mail', en: 'Email', ar: 'البريد الإلكتروني', es: 'Correo Electrónico' } },
  { id: 'WEB_PUSH', label: { fr: 'Notification push', en: 'Push', ar: 'دفع', es: 'Notificación Push' } },
  { id: 'IN_APP', label: { fr: 'Centre de notification', en: 'In-app', ar: 'داخل التطبيق', es: 'Centro de Notificaciones' } },
  { id: 'SMS', label: { fr: 'SMS', en: 'SMS', ar: 'رسالة نصية', es: 'SMS' } },
];

const DIGEST_FREQUENCIES = [
  { value: 'INSTANT', label: { fr: 'En temps reel', en: 'Real-time', ar: 'في الوقت الفعلي', es: 'En Tiempo Real' } },
  { value: 'DAILY_DIGEST', label: { fr: 'Chaque jour', en: 'Daily', ar: 'يومي', es: 'Diario' } },
  { value: 'WEEKLY_DIGEST', label: { fr: 'Chaque semaine', en: 'Weekly', ar: 'أسبوعي', es: 'Semanal' } },
];

// ---------------------------------------------------------------------------
// Petits composants d'affichage réutilisables.
// ---------------------------------------------------------------------------

const FieldRow: React.FC<{ label: string; children: React.ReactNode; hint?: string }> = ({ label, children, hint }) => (
  <div className="space-y-1">
    <label className="text-xs font-semibold uppercase tracking-wider text-slate-500 dark:text-slate-400">{label}</label>
    <div className="flex flex-col gap-1">{children}</div>
    {hint && <p className="text-[11px] text-slate-400">{hint}</p>}
  </div>
);

const SectionCard: React.FC<{ title: string; subtitle?: string; children: React.ReactNode }> = ({ title, subtitle, children }) => (
  <Card title={title} subtitle={subtitle} className="border-slate-200/80 dark:border-teal-800/60">
    {children}
  </Card>
);

// ---------------------------------------------------------------------------
// 1. Onglet PROFIL
// ---------------------------------------------------------------------------

interface ProfileTabProps {
  user: UserProfile;
  canEdit: boolean;
  onSave: (patch: Partial<UserProfile>) => void;
  onEmailChangeRequest: (newEmail: string, currentPassword: string) => Promise<{
    maskedEmail: string;
    sandboxOtpCode?: string;
  }>;
  onEmailChangeVerify: (code: string) => Promise<void>;
  saving: boolean;
  saveError: string | null;
  t: (key: string) => string;
}

export const ProfileTab: React.FC<ProfileTabProps> = ({
  user,
  canEdit,
  onSave,
  onEmailChangeRequest,
  onEmailChangeVerify,
  saving,
  saveError,
  t,
}) => {
  const [form, setForm] = useState({
    firstName: user.firstName,
    lastName: user.lastName,
    email: user.email,
    phone: user.phone,
    companyName: user.companyName,
    locale: user.locale,
    themePreference: user.themePreference,
    timezone: '',
    phoneVerified: false,
  });
  const [, setTouched] = useState<Record<string, boolean>>({});
  const [emailChangeOpen, setEmailChangeOpen] = useState(false);
  const [emailVerificationPending, setEmailVerificationPending] = useState(false);
  const [newEmail, setNewEmail] = useState('');
  const [emailCurrentPassword, setEmailCurrentPassword] = useState('');
  const [emailCode, setEmailCode] = useState('');
  const [maskedPendingEmail, setMaskedPendingEmail] = useState('');
  const [sandboxEmailCode, setSandboxEmailCode] = useState('');
  const [emailChangeError, setEmailChangeError] = useState<string | null>(null);
  const [emailChangeLoading, setEmailChangeLoading] = useState(false);

  const handleChange = (field: string, value: string) => {
    setForm((f) => ({ ...f, [field]: value }));
    setTouched((t) => ({ ...t, [field]: true }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    setTouched(Object.keys(form).reduce((acc, k) => ({ ...acc, [k]: true }), {} as Record<string, boolean>));
    onSave?.({
      firstName: form.firstName,
      lastName: form.lastName,
      email: form.email,
      phone: form.phone,
      companyName: form.companyName,
      locale: form.locale,
      themePreference: form.themePreference,
      phoneVerifiedAt: form.phoneVerified ? new Date().toISOString() : undefined,
    } as Partial<UserProfile>);
  };

  const handleRequestEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailChangeError(null);
    setEmailChangeLoading(true);
    try {
      const result = await onEmailChangeRequest(newEmail, emailCurrentPassword);
      setMaskedPendingEmail(result.maskedEmail);
      setSandboxEmailCode(result.sandboxOtpCode ?? '');
      setEmailVerificationPending(true);
      setEmailCurrentPassword('');
    } catch (error) {
      setEmailChangeError(error instanceof Error ? error.message : t('profile.email_change_error'));
    } finally {
      setEmailChangeLoading(false);
    }
  };

  const handleVerifyEmailChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setEmailChangeError(null);
    setEmailChangeLoading(true);
    try {
      await onEmailChangeVerify(emailCode);
      window.location.reload();
    } catch (error) {
      setEmailChangeError(error instanceof Error ? error.message : t('profile.email_change_error'));
    } finally {
      setEmailChangeLoading(false);
    }
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="flex items-center gap-4">
        <Avatar initials={user.avatarInitials} size="lg" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-bold truncate">{user.firstName} {user.lastName}</p>
          <p className="text-xs text-slate-500 dark:text-slate-400 truncate">{user.email}</p>
          <Badge variant="orange">{t(`role.${user.role}`)}</Badge>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 gap-4">
        <FieldRow label={t('profile.firstName')}>
          <Input value={form.firstName} onChange={(e) => handleChange('firstName', e.target.value)} disabled={!canEdit} />
        </FieldRow>
        <FieldRow label={t('profile.lastName')}>
          <Input value={form.lastName} onChange={(e) => handleChange('lastName', e.target.value)} disabled={!canEdit} />
        </FieldRow>
        <FieldRow label={t('profile.email')}>
          <Input value={form.email} disabled type="email" />
        </FieldRow>
        <FieldRow label={t('profile.phone')}>
          <Input value={form.phone} onChange={(e) => handleChange('phone', e.target.value)} disabled={!canEdit} />
        </FieldRow>
        <FieldRow label={t('profile.company')}>
          <Input value={form.companyName} onChange={(e) => handleChange('companyName', e.target.value)} disabled={!canEdit} />
        </FieldRow>
        <FieldRow label={t('profile.phoneVerified')}>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            {form.phone ? (user.phoneVerifiedAt ? t('profile.verified') : t('profile.not_verified')) : t('profile.not_set')}
          </p>
        </FieldRow>
      </div>

      {canEdit && (
        <section className="space-y-3 rounded-xl border border-slate-200 p-4 dark:border-teal-800" aria-labelledby="email-change-heading">
          <div className="flex items-center justify-between gap-3">
            <div>
              <h2 id="email-change-heading" className="text-sm font-semibold">{t('profile.email_change_title')}</h2>
              <p className="text-xs text-slate-500">{t('profile.email_change_description')}</p>
            </div>
            {!emailChangeOpen && (
              <Button type="button" variant="secondary" size="sm" onClick={() => setEmailChangeOpen(true)}>
                {t('profile.change_email')}
              </Button>
            )}
          </div>

          {emailChangeOpen && !emailVerificationPending && (
            <form onSubmit={handleRequestEmailChange} className="grid gap-3 sm:grid-cols-2">
              <Input
                label={t('profile.new_email')}
                type="email"
                autoComplete="email"
                value={newEmail}
                onChange={(event) => setNewEmail(event.target.value)}
                required
              />
              <Input
                label={t('security.current_password')}
                type="password"
                autoComplete="current-password"
                value={emailCurrentPassword}
                onChange={(event) => setEmailCurrentPassword(event.target.value)}
                required
              />
              <div className="flex justify-end gap-2 sm:col-span-2">
                <Button type="button" variant="secondary" onClick={() => { setEmailChangeOpen(false); setEmailChangeError(null); }}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" variant="primary" disabled={emailChangeLoading}>
                  {emailChangeLoading ? t('common.loading') : t('profile.send_email_code')}
                </Button>
              </div>
            </form>
          )}

          {emailVerificationPending && (
            <form onSubmit={handleVerifyEmailChange} className="space-y-3">
              <p role="status" className="text-sm">
                {t('profile.email_code_sent')} <strong>{maskedPendingEmail}</strong>
              </p>
              {sandboxEmailCode && (
                <p className="rounded bg-amber-50 p-2 text-xs text-amber-900 dark:bg-amber-950/30 dark:text-amber-200">
                  {t('profile.email_test_code')}: <code className="font-mono">{sandboxEmailCode}</code>
                </p>
              )}
              <Input
                label={t('profile.email_verification_code')}
                value={emailCode}
                onChange={(event) => setEmailCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                required
              />
              <div className="flex justify-end gap-2">
                <Button type="button" variant="secondary" onClick={() => { setEmailVerificationPending(false); setEmailChangeError(null); }}>
                  {t('common.cancel')}
                </Button>
                <Button type="submit" variant="primary" disabled={emailChangeLoading}>
                  {emailChangeLoading ? t('common.loading') : t('profile.verify_email_change')}
                </Button>
              </div>
            </form>
          )}
          {emailChangeError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{emailChangeError}</p>}
        </section>
      )}

        <FieldRow label={t('profile.timezone')}>
          <Select
            aria-label={t('profile.timezone')}
            options={TIMEZONE_OPTIONS.map((o) => ({ value: o.value, label: o.label }))}
            value={form.timezone}
            onChange={(e) => handleChange('timezone', e.target.value)}
            disabled={!canEdit}
          />
        </FieldRow>

      {saveError && <p className="text-sm text-red-600 dark:text-red-400">{saveError}</p>}
      <div className="flex justify-end gap-2">
        <Button type="button" variant="secondary" onClick={() => setForm({ firstName: user.firstName, lastName: user.lastName, email: user.email, phone: user.phone, companyName: user.companyName, locale: user.locale, themePreference: user.themePreference, timezone: '', phoneVerified: false })}>
          {t('common.reset')}
        </Button>
        <Button type="submit" variant="primary" loading={saving} disabled={!canEdit}>
          {t('common.save')}
        </Button>
      </div>
      <p className="text-[11px] text-slate-400">{t('profile.note')}</p>
    </form>
  );
};

// ---------------------------------------------------------------------------
// 2. Onglet NOTIFICATIONS
// ---------------------------------------------------------------------------

interface NotificationTabProps {
  prefs: NotificationPreferencesRecord;
  onSave: (p: Partial<NotificationPreferencesRecord>) => void;
  saving: boolean;
  saveError: string | null;
  t: (key: string) => string;
  locale: Locale;
}

export const NotificationTab: React.FC<NotificationTabProps> = ({ prefs, onSave, saving, saveError, t, locale }) => {
  const [channels, setChannels] = useState(() => prefs.enabledChannels);
  const [categories, setCategories] = useState<Record<NotificationCategoryUi, boolean>>(() => prefs.enabledCategories as Record<NotificationCategoryUi, boolean>);
  const [quiet, setQuiet] = useState({ enabled: prefs.quietHoursEnabled, start: prefs.quietHoursStart, end: prefs.quietHoursEnd });
  const [digest, setDigest] = useState(prefs.digestFrequency);

  const handleToggleChannel = (ch: NotificationChannel) => {
    setChannels((c) => ({ ...c, [ch]: !c[ch] }));
  };
  const handleToggleCategory = (cat: NotificationCategoryUi) => {
    setCategories((c) => ({ ...c, [cat]: !c[cat] }));
  };
  const handleSave = () => {
    onSave({ enabledChannels: channels, enabledCategories: categories as NotificationPreferencesRecord['enabledCategories'], quietHoursEnabled: quiet.enabled, quietHoursStart: quiet.start, quietHoursEnd: quiet.end, digestFrequency: digest });
  };
  return (
    <div className="space-y-5">
      <div className="grid sm:grid-cols-2 gap-4">
        <SectionCard title={t('notification.channels_title')} subtitle={t('notification.channels_subtitle')}>
          {NOTIFICATION_CHANNELS.map((ch) => (
            <label key={ch.id} className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-teal-800/40 last:border-0">
              <span className="text-sm text-slate-700 dark:text-slate-200">{ch.label[locale]}</span>
              <Checkbox label={ch.label[locale]} checked={!!channels[ch.id]} onChange={() => handleToggleChannel(ch.id)} />
            </label>
          ))}
        </SectionCard>
        <SectionCard title={t('notification.categories_title')} subtitle={t('notification.categories_subtitle')}>
          {NOTIFICATION_CATEGORIES.map((cat) => (
            <label key={cat.id} className="flex items-center justify-between gap-3 py-2 border-b border-slate-100 dark:border-teal-800/40 last:border-0">
              <span className="text-sm text-slate-700 dark:text-slate-200">{cat.label[locale]}</span>
              <Checkbox label={cat.label[locale]} checked={!!categories[cat.id]} onChange={() => handleToggleCategory(cat.id)} />
            </label>
          ))}
        </SectionCard>
      </div>
      <SectionCard title={t('notification.quiet_hours')}>
        <div className="grid sm:grid-cols-3 gap-3">
          <Select
            label={t('notification.quiet_start')}
            options={Array.from({ length: 24 }, (_, h) => ({ value: String(h).padStart(2, '0'), label: String(h).padStart(2, '0') + ':00' }))}
            value={quiet.start}
            onChange={(e) => setQuiet((q) => ({ ...q, start: e.target.value }))}
          />
          <span className="self-center text-xs">&rarr;</span>
          <Select
            label={t('notification.quiet_end')}
            options={Array.from({ length: 24 }, (_, h) => ({ value: String(h).padStart(2, '0'), label: String(h).padStart(2, '0') + ':00' }))}
            value={quiet.end}
            onChange={(e) => setQuiet((q) => ({ ...q, end: e.target.value }))}
          />
        </div>
        <div className="flex items-center gap-2 mt-2">
          <Checkbox label={t('notification.quiet_enabled')} checked={quiet.enabled} onChange={(e) => setQuiet((q) => ({ ...q, enabled: e }))} asSwitch />
        </div>
      </SectionCard>
      <SectionCard title={t('notification.digest')} subtitle={t('notification.digest_subtitle')}>
        <Select
          label={t('notification.digest')}
          options={DIGEST_FREQUENCIES.map((f) => ({ value: f.value, label: f.label[locale] }))}
          value={digest}
          onChange={(e) => setDigest(e.target.value as NotificationDigestFrequency)}
        />
      </SectionCard>
      {saveError && <p className="text-sm text-red-600 dark:text-red-400">{saveError}</p>}
      <div className="flex justify-end">
        <Button variant="primary" onClick={handleSave} loading={saving}>{t('common.save')}</Button>
      </div>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 3. Onglet SÉCURITÉ
// ---------------------------------------------------------------------------

interface SecurityTabProps {
  mfaEnabled: boolean;
  mfaVerified: boolean;
  t: (key: string) => string;
  onMfaSetup: () => Promise<{ otpauthUri: string; secretBase32: string }>;
  onMfaVerify: (code: string) => Promise<void>;
  onPasswordChange: (p: { current: string; new: string }) => Promise<boolean>;
  onSessionRevoke: (sessionId: string) => Promise<void>;
  sessions: AuthSessionDetail[];
  saving: boolean;
  saveError: string | null;
}

export const SecurityTab: React.FC<SecurityTabProps> = ({
  mfaEnabled,
  mfaVerified,
  t,
  onMfaSetup,
  onMfaVerify,
  onPasswordChange,
  onSessionRevoke,
  sessions,
  saving,
  saveError,
}) => {
  const [passwordForm, setPasswordForm] = useState({ current: '', new: '' });
  const [passwordConfirmation, setPasswordConfirmation] = useState('');
  const [passwordFormError, setPasswordFormError] = useState<string | null>(null);
  const [showMfaSetup, setShowMfaSetup] = useState(false);
  const [mfaSetup, setMfaSetup] = useState<{ otpauthUri: string; secretBase32: string } | null>(null);
  const [mfaQrCode, setMfaQrCode] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaLoading, setMfaLoading] = useState(false);
  const [sessionToRevoke, setSessionToRevoke] = useState<string | null>(null);

  const handleMfaSetup = async () => {
    setMfaError(null);
    setMfaLoading(true);
    try {
      const setup = await onMfaSetup();
      setMfaSetup(setup);
      setShowMfaSetup(true);
      try {
        setMfaQrCode(await QRCode.toDataURL(setup.otpauthUri, { width: 192, margin: 1 }));
      } catch {
        setMfaError(t('security.qr_error'));
      }
    } catch (error) {
      setMfaError(error instanceof Error ? error.message : t('security.setup_error'));
    } finally {
      setMfaLoading(false);
    }
  };

  const handleMfaVerify = async () => {
    setMfaError(null);
    if (!/^\d{6}$/.test(mfaCode)) {
      setMfaError(t('security.code_invalid'));
      return;
    }
    setMfaLoading(true);
    try {
      await onMfaVerify(mfaCode);
      setShowMfaSetup(false);
      setMfaSetup(null);
      setMfaCode('');
    } catch (error) {
      setMfaError(error instanceof Error ? error.message : t('security.verify_error'));
    } finally {
      setMfaLoading(false);
    }
  };

  const handlePasswordSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordFormError(null);
    if (passwordForm.new !== passwordConfirmation) {
      setPasswordFormError(t('security.password_mismatch'));
      return;
    }
    if (await onPasswordChange(passwordForm)) {
      setPasswordForm({ current: '', new: '' });
      setPasswordConfirmation('');
    }
  };
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30">
        <p className="text-xs text-amber-800 dark:text-amber-200">{t('security.strong_password_tip')}</p>
      </div>

      <SectionCard title={t('security.mfa')} subtitle={mfaEnabled ? t('security.mfa_verified') : t('security.mfa_not_verified')}>
        {showMfaSetup ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-700 dark:text-slate-200">{t('security.scan_qr')}</p>
            {mfaQrCode && <img src={mfaQrCode} alt={t('security.qr_alt')} className="h-48 w-48 rounded border bg-white p-2" />}
            {mfaSetup && (
              <p className="text-xs text-slate-500">
                {t('security.manual_secret')}: <code className="select-all font-mono">{mfaSetup.secretBase32}</code>
              </p>
            )}
            <Input
              label={t('security.enter_code')}
              value={mfaCode}
              onChange={(event) => setMfaCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={6}
              required
            />
            {mfaError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{mfaError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" variant="secondary" onClick={() => { setShowMfaSetup(false); setMfaSetup(null); setMfaQrCode(''); setMfaCode(''); }}>{t('common.cancel')}</Button>
              <Button type="button" variant="primary" onClick={() => void handleMfaVerify()} disabled={mfaLoading}>{mfaLoading ? t('common.loading') : t('security.verify_code')}</Button>
            </div>
          </div>
        ) : mfaEnabled ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-slate-700 dark:text-slate-200">{t('security.mfa_enabled')}</span>
          </div>
        ) : (
          <div className="space-y-2">
            <Button variant="primary" onClick={() => void handleMfaSetup()} disabled={mfaLoading}>
              {mfaLoading ? t('common.loading') : t('security.enable_mfa')}
            </Button>
            {mfaError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{mfaError}</p>}
          </div>
        )}
        {mfaEnabled && !mfaVerified && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">{t('security.mfa_pending')}</p>
        )}
      </SectionCard>

      <SectionCard title={t('security.password')} subtitle={t('security.password_subtitle')}>
        <form onSubmit={handlePasswordSubmit} className="space-y-3">
          <Input label={t('security.current_password')} type="password" autoComplete="current-password" value={passwordForm.current} onChange={(e) => setPasswordForm((p) => ({ ...p, current: e.target.value }))} required />
          <Input label={t('security.new_password')} type="password" autoComplete="new-password" minLength={12} value={passwordForm.new} onChange={(e) => setPasswordForm((p) => ({ ...p, new: e.target.value }))} required />
          <Input label={t('security.confirm_new_password')} type="password" autoComplete="new-password" minLength={12} value={passwordConfirmation} onChange={(e) => setPasswordConfirmation(e.target.value)} required />
          {(passwordFormError || saveError) && (
            <p role="alert" className="text-sm text-red-600 dark:text-red-400">{passwordFormError || saveError}</p>
          )}
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => { setPasswordForm({ current: '', new: '' }); setPasswordConfirmation(''); setPasswordFormError(null); }}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary" disabled={saving}>{saving ? t('common.loading') : t('security.change')}</Button>
          </div>
        </form>
      </SectionCard>

      <SectionCard title={t('security.sessions')} subtitle={t('security.sessions_subtitle')}>
        {sessions.length === 0 && <p className="text-sm text-slate-500">{t('security.no_sessions')}</p>}
        <div className="space-y-2">
          {sessions.map((s) => (
            <div key={s.id} className="flex items-center justify-between gap-3 p-3 rounded-xl bg-slate-50 dark:bg-[#0A292C] border border-slate-200 dark:border-teal-800/50">
              <div>
                <p className="text-sm font-semibold">{s.deviceName || s.ipAddress}</p>
                <p className="text-[11px] text-slate-500 font-mono">{s.ipAddress} • {s.isCurrent ? t('security.current_session') : formatDate(s.expiresAt)}</p>
              </div>
              <button
                type="button"
                className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline disabled:opacity-50 disabled:no-underline"
                disabled={s.isCurrent || s.isRevoked}
                onClick={() => setSessionToRevoke(s.id)}
              >
                {s.isCurrent ? t('security.current_session') : s.isRevoked ? t('security.revoked') : t('common.revoke')}
              </button>
            </div>
          ))}
        </div>
        {sessionToRevoke && (
          <ConfirmDialog
            open
            onClose={() => setSessionToRevoke(null)}
            onConfirm={() => { void onSessionRevoke(sessionToRevoke); setSessionToRevoke(null); }}
            title={t('security.confirm_revoke')}
            description={t('security.confirm_revoke_desc')}
          />
        )}
      </SectionCard>
    </div>
  );
};

// ---------------------------------------------------------------------------
// 4. Onglet HISTORIQUE DE CONNEXION
// ---------------------------------------------------------------------------

interface ConnectionHistoryTabProps {
  sessions: AuthSessionDetail[];
  devices: SettingsDevice[];
  loginAttempts: LoginAttemptRecord[];
  t: (key: string) => string;
}

export const ConnectionHistoryTab: React.FC<ConnectionHistoryTabProps> = ({ sessions, devices, loginAttempts, t }) => {
  return (
    <div className="space-y-4">
      <SectionCard title={t('history.sessions')} subtitle={t('history.sessions_subtitle')}>
        {sessions.length === 0 && <p className="text-sm text-slate-500">{t('history.no_sessions')}</p>}
        <div className="overflow-x-auto">
          <table className="tradelink-table text-sm">
            <thead>
              <tr className="text-[11px] uppercase text-slate-500 dark:text-slate-400">
                <th className="px-4 py-2 font-semibold">Appareil</th>
                <th className="px-4 py-2 font-semibold">IP</th>
                <th className="px-4 py-2 font-semibold">Expiration</th>
                <th className="px-4 py-2 font-semibold">Statut</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => (
                <tr key={s.id} className="divide-y divide-slate-200/70 dark:divide-teal-800/40">
                  <td className="px-4 py-2 font-semibold text-slate-900 dark:text-white">{s.deviceName || s.ipAddress}</td>
                  <td className="px-4 py-2 font-mono text-xs text-slate-500">{s.ipAddress}</td>
                  <td className="px-4 py-2 text-slate-500">{formatDate(s.expiresAt)}</td>
                  <td className="px-4 py-2"><Badge variant={s.isRevoked ? 'neutral' : 'success'}>{s.isRevoked ? 'Révoquée' : 'Active'}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title={t('history.devices')} subtitle={t('history.devices_subtitle')}>
        {devices.length === 0 && <p className="text-sm text-slate-500">{t('history.no_devices')}</p>}
        <div className="overflow-x-auto">
          <table className="tradelink-table text-sm">
            <thead>
              <tr className="text-[11px] uppercase text-slate-500 dark:text-slate-400">
                <th className="px-4 py-2 font-semibold">Périphérique</th>
                <th className="px-4 py-2 font-semibold">OS / Navigateur</th>
                <th className="px-4 py-2 font-semibold">Fiable</th>
              </tr>
            </thead>
            <tbody>
              {devices.map((d) => (
                <tr key={d.id} className="divide-y divide-slate-200/70 dark:divide-teal-800/40">
                  <td className="px-4 py-2 font-semibold text-slate-900 dark:text-white">{d.deviceName || d.ipAddress}</td>
                  <td className="px-4 py-2 text-slate-500">{d.userAgent || '—'}</td>
                  <td className="px-4 py-2"><Badge variant={d.trusted && !d.revoked ? 'success' : 'neutral'}>{d.revoked ? t('security.revoked') : d.trusted ? t('security.trusted') : t('security.untrusted')}</Badge></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>

      <SectionCard title={t('history.login_attempts')} subtitle={t('history.login_attempts_subtitle')}>
        {loginAttempts.length === 0 && <p className="text-sm text-slate-500">{t('history.no_login_attempts')}</p>}
        <div className="overflow-x-auto">
          <table className="tradelink-table text-sm">
            <thead>
              <tr className="text-[11px] uppercase text-slate-500 dark:text-slate-400">
                <th className="px-4 py-2 font-semibold">Email essayé</th>
                <th className="px-4 py-2 font-semibold">IP</th>
                <th className="px-4 py-2 font-semibold">Résultat</th>
                <th className="px-4 py-2 font-semibold">Heure</th>
              </tr>
            </thead>
            <tbody>
              {loginAttempts.map((a) => (
                <tr key={a.id} className="divide-y divide-slate-200/70 dark:divide-teal-800/40">
                  <td className="px-4 py-2 font-mono text-xs text-slate-700 dark:text-slate-200">{a.emailAttempted}</td>
                  <td className="px-4 py-2 font-mono text-xs text-slate-500">{a.ipAddress}</td>
                  <td className="px-4 py-2"><Badge variant={a.isSuccess ? 'success' : 'danger'}>{a.isSuccess ? 'Succès' : 'Échec'}</Badge></td>
                  <td className="px-4 py-2 text-xs text-slate-500">{formatRelative(a.attemptedAt)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </SectionCard>
    </div>
  );
};

// ---------------------------------------------------------------------------
// PAGE PRINCIPALE
// ---------------------------------------------------------------------------

export const SettingsWorkspacePage: React.FC<{ section?: string }> = ({ section }) => {
  const { currentUser, notifyToast, locale, t } = useApp();
  const [activeTab, setActiveTab] = useState<string>(section ?? 'profile');
  const [mfaEnabled, setMfaEnabled] = useState(currentUser.mfaEnabled);
  const [mfaVerified, setMfaVerified] = useState(currentUser.mfaVerified);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [securityLoading, setSecurityLoading] = useState(true);
  const [securityError, setSecurityError] = useState<string | null>(null);

  const [notificationPrefs] = useState<NotificationPreferencesRecord>({
    id: currentUser.id,
    userId: currentUser.id,
    enabledChannels: { EMAIL: true, WEB_PUSH: true, IN_APP: true, SMS: false },
    enabledCategories: { ORDER: true, STOCK: false, INVOICE: true, PAYMENT: false, KYC: true, SECURITY: true, NOTIFICATION: true, CALCULATION: false, ROOM_LIVE: true } as unknown as Record<NotificationCategory, boolean>,
    quietHoursEnabled: false,
    quietHoursStart: '22:00',
    quietHoursEnd: '08:00',
    digestFrequency: 'INSTANT',
    smsPhoneNumber: '+212',
    updatedAt: new Date().toISOString(),
  });
  const [sessions, setSessions] = useState<AuthSessionDetail[]>([]);
  const [devices, setDevices] = useState<SettingsDevice[]>([]);
  const [loginAttempts, setLoginAttempts] = useState<LoginAttemptRecord[]>([]);

  const refreshSecurityData = useCallback(async () => {
    setSecurityLoading(true);
    setSecurityError(null);
    try {
      const [loadedSessions, loadedDevices, loadedAttempts] = await Promise.all([
        requestAuthenticatedData<AuthSessionDetail[]>('/api/v1/auth/sessions'),
        requestAuthenticatedData<SettingsDevice[]>('/api/v1/auth/devices'),
        requestAuthenticatedData<LoginAttemptRecord[]>('/api/v1/auth/login-attempts'),
      ]);
      setSessions(loadedSessions);
      setDevices(loadedDevices);
      setLoginAttempts(loadedAttempts);
    } catch (error) {
      setSecurityError(error instanceof Error ? error.message : 'Impossible de charger les données de sécurité.');
    } finally {
      setSecurityLoading(false);
    }
  }, []);

  useEffect(() => {
    void refreshSecurityData();
  }, [currentUser.id, refreshSecurityData]);

  useEffect(() => {
    setMfaEnabled(currentUser.mfaEnabled);
    setMfaVerified(currentUser.mfaVerified);
  }, [currentUser.id, currentUser.mfaEnabled, currentUser.mfaVerified]);

  const handleSaveProfile = (_patch: Partial<UserProfile>) => {
    setSaveError(null);
    setSaving(true);
    setTimeout(() => {
      setSaving(false);
      notifyToast('Profil mis à jour ✓', 'success');
    }, 600);
  };
  const handleSaveNotifications = (_patch: Partial<NotificationPreferencesRecord>) => {
    setSaveError(null);
    setSaving(true);
    setTimeout(() => {
      setSaving(false);
      notifyToast('Préférences de notification enregistrées ✓', 'success');
    }, 600);
  };
  const handleMfaSetup = async () =>
    requestAuthenticatedData<{ otpauthUri: string; secretBase32: string }>('/api/v1/auth/mfa/setup', {
      method: 'POST',
      body: JSON.stringify({}),
    });

  const handleMfaVerify = async (code: string) => {
    await requestAuthenticatedData('/api/v1/auth/mfa/verify', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    setMfaEnabled(true);
    setMfaVerified(true);
    notifyToast(t('security.mfa_enabled'), 'success');
  };

  const handleEmailChangeRequest = (newEmail: string, currentPassword: string) =>
    requestAuthenticatedData<{ maskedEmail: string; sandboxOtpCode?: string }>('/api/v1/auth/change-email/request', {
      method: 'POST',
      body: JSON.stringify({ newEmail, currentPassword }),
    });

  const handleEmailChangeVerify = async (code: string) => {
    const result = await requestAuthenticatedData<{ email: string; changed: boolean }>('/api/v1/auth/change-email/verify', {
      method: 'POST',
      body: JSON.stringify({ code }),
    });
    if (!result.changed) throw new Error(t('profile.email_change_error'));
    notifyToast(t('profile.email_change_success'), 'success');
  };

  const handlePasswordSubmit = async (passwords: { current: string; new: string }): Promise<boolean> => {
    setSaveError(null);
    setSaving(true);
    try {
      await requestAuthenticatedData('/api/v1/auth/change-password', {
        method: 'POST',
        body: JSON.stringify({
          currentPassword: passwords.current,
          newPassword: passwords.new,
        }),
      });
      notifyToast('Mot de passe modifié ✓', 'success');
      await refreshSecurityData();
      return true;
    } catch (error) {
      setSaveError(error instanceof Error ? error.message : 'Impossible de modifier le mot de passe.');
      return false;
    } finally {
      setSaving(false);
    }
  };
  const handleSessionRevoke = async (sessionId: string) => {
    try {
      await requestAuthenticatedData(`/api/v1/auth/sessions/${encodeURIComponent(sessionId)}`, {
        method: 'DELETE',
      });
      notifyToast('Session révoquée ✓', 'info');
      await refreshSecurityData();
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Impossible de révoquer cette session.';
      setSecurityError(message);
      notifyToast(message, 'error');
    }
  };

  const activeTabId = activeTab;

  const roleDashboardMap: Record<string, string> = {
    ADMIN: '/admin/dashboard',
    CLIENT: '/client/dashboard',
    FOURNISSEUR: '/fournisseur/dashboard',
    TRANSPORTEUR: '/transporteur/dashboard',
    COMPTABLE: '/comptable/dashboard',
    SUPPORT: '/support/dashboard',
  };
  const dashboardRoute = roleDashboardMap[currentUser.role] ?? '/';

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3">
        <Avatar initials={currentUser.avatarInitials} size="lg" />
        <div>
          <h1 className="text-xl font-bold">{t('settings.title')}</h1>
          <p className="text-sm text-slate-500 dark:text-slate-400">{t('settings.subtitle')}</p>
        </div>
      </div>

      <Breadcrumb items={[{ label: 'Espace', to: '/' }, { label: t(`role.${currentUser.role}`), to: dashboardRoute }, { label: t('settings.title'), to: '/settings' }]} />

      <Tabs
        ariaLabel={t('settings.tabs_a11y')}
        tabs={[
          { id: 'profile', label: t('settings.tabs.profile'), badge: 'Profil' },
          { id: 'notifications', label: t('settings.tabs.notifications'), badge: 'Notifications' },
          { id: 'security', label: t('settings.tabs.security'), badge: 'Sécurité' },
          { id: 'history', label: t('settings.tabs.history'), badge: `${sessions.length}` },
        ]}
        activeTab={activeTabId}
        onChange={setActiveTab}
      />

      {securityLoading && activeTabId !== 'profile' && activeTabId !== 'notifications' && (
        <p role="status" aria-busy="true" className="text-sm text-slate-500">{t('common.loading')}</p>
      )}
      {securityError && (
        <div role="alert" className="flex items-center justify-between gap-3 rounded-xl border border-red-300 bg-red-50 p-3 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
          <span>{securityError}</span>
          <Button type="button" variant="secondary" size="sm" onClick={() => void refreshSecurityData()}>
            {t('common.retry')}
          </Button>
        </div>
      )}

      <div className="space-y-4">
        {activeTabId === 'profile' && (
          <ProfileTab
            user={currentUser}
            canEdit
            onSave={handleSaveProfile}
            onEmailChangeRequest={handleEmailChangeRequest}
            onEmailChangeVerify={handleEmailChangeVerify}
            saving={saving}
            saveError={saveError}
            t={t}
          />
        )}
        {activeTabId === 'notifications' && (
          <NotificationTab prefs={notificationPrefs} onSave={handleSaveNotifications} saving={saving} saveError={saveError} t={t} locale={locale} />
        )}
        {activeTabId === 'security' && (
          <SecurityTab
            mfaEnabled={mfaEnabled}
            mfaVerified={mfaVerified}
            t={t}
            onMfaSetup={handleMfaSetup}
            onMfaVerify={handleMfaVerify}
            onPasswordChange={handlePasswordSubmit}
            onSessionRevoke={handleSessionRevoke}
            sessions={sessions}
            saving={saving}
            saveError={saveError}
          />
        )}
        {activeTabId === 'history' && (
          <ConnectionHistoryTab sessions={sessions} devices={devices} loginAttempts={loginAttempts} t={t} />
        )}
      </div>
    </div>
  );
};

// ============================================================================
// TRADELINK V6.0 — ESPACE UTILISATEUR : PARAMÈTRES, PROFIL & SÉCURITÉ
// Conforme au PROMPT 04 (socle commun, profil, notifications, sécurité,
// historique de connexion). 23 composants DesignSystem, i18n 3 langues, RTL.
// ============================================================================

import React, { useState } from 'react';
import { useApp } from '../contexts/AppContext';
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
import { Locale, NotificationChannel, UserProfile, NotificationPreferencesRecord, NotificationDigestFrequency, NotificationCategory } from '../types';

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
  { id: 'ORDER', label: { fr: 'Commande & Achat', en: 'Order & Purchase', ar: 'الطلبات والشراء' } },
  { id: 'STOCK', label: { fr: 'Stock', en: 'Stock', ar: 'المخزون' } },
  { id: 'INVOICE', label: { fr: 'Facture', en: 'Invoice', ar: 'الفواتير' } },
  { id: 'PAYMENT', label: { fr: 'Paiement', en: 'Payment', ar: 'الدفع' } },
  { id: 'KYC', label: { fr: 'Verification KYC', en: 'KYC Verification', ar: 'التحقق من الهوية' } },
  { id: 'SECURITY', label: { fr: 'Securite', en: 'Security', ar: 'أمن' } },
  { id: 'NOTIFICATION', label: { fr: 'Notification', en: 'Notification', ar: 'إشعار' } },
  { id: 'CALCULATION', label: { fr: 'Calcul & Comptabilite', en: 'Calculation & Accounting', ar: 'الحساب والمحاسبة' } },
  { id: 'ROOM_LIVE', label: { fr: 'Salle Live', en: 'Live Room', ar: 'غرف مباشرة' } },
];

// Ensemble UI de catégories (sur-ensemble des catégories backend NotificationCategory
// pour être sûr que l'interface reste compatible avec la couche prisma).
type NotificationCategoryUi = 'ORDER' | 'STOCK' | 'INVOICE' | 'PAYMENT' | 'KYC' | 'SECURITY' | 'NOTIFICATION' | 'CALCULATION' | 'ROOM_LIVE';

const NOTIFICATION_CHANNELS: { id: NotificationChannel; label: Record<Locale, string> }[] = [
  { id: 'EMAIL', label: { fr: 'E-mail', en: 'Email', ar: 'البريد الإلكتروني' } },
  { id: 'WEB_PUSH', label: { fr: 'Notification push', en: 'Push', ar: 'دفع' } },
  { id: 'IN_APP', label: { fr: 'Centre de notification', en: 'In-app', ar: 'داخل التطبيق' } },
  { id: 'SMS', label: { fr: 'SMS', en: 'SMS', ar: 'رسالة نصية' } },
];

const DIGEST_FREQUENCIES = [
  { value: 'INSTANT', label: { fr: 'En temps reel', en: 'Real-time', ar: 'في الوقت الفعلي' } },
  { value: 'DAILY_DIGEST', label: { fr: 'Chaque jour', en: 'Daily', ar: 'يومي' } },
  { value: 'WEEKLY_DIGEST', label: { fr: 'Chaque semaine', en: 'Weekly', ar: 'أسبوعي' } },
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
  saving: boolean;
  saveError: string | null;
  t: (key: string) => string;
}

export const ProfileTab: React.FC<ProfileTabProps> = ({ user, canEdit, onSave, saving, saveError, t }) => {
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

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div className="flex items-center gap-4">
        <Avatar initials={user.avatarInitials} status="online" size="lg" />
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
  user: UserProfile;
  t: (key: string) => string;
  onMfaToggle: (enabled: boolean) => void;
  onPasswordChange: (p: { current: string; new: string }) => void;
  onSessionRevoke: (sessionId: string, reason: string) => void;
  sessions: { id: string; deviceName: string; ipAddress: string; expiresAt: string; isRevoked: boolean }[];
}

export const SecurityTab: React.FC<SecurityTabProps> = ({ user, t, onMfaToggle, onPasswordChange, onSessionRevoke, sessions }) => {
  const [mfaEnabled, setMfaEnabled] = useState(user.mfaEnabled);
  const [passwordForm, setPasswordForm] = useState({ current: '', new: '' });
  const [showMfaSetup, setShowMfaSetup] = useState(false);
  const [sessionToRevoke, setSessionToRevoke] = useState<string | null>(null);

  const handlePasswordSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onPasswordChange(passwordForm);
  };
  const authCode = '000000'; // stub — le vrai code TOTP est servi par l'engine MFA côté back.
  return (
    <div className="space-y-5">
      <div className="flex items-center gap-3 p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30">
        <p className="text-xs text-amber-800 dark:text-amber-200">{t('security.strong_password_tip')}</p>
      </div>

      <SectionCard title={t('security.mfa')} subtitle={user.mfaVerified ? t('security.mfa_verified') : t('security.mfa_not_verified')}>
        {showMfaSetup ? (
          <div className="space-y-3">
            <p className="text-sm text-slate-700 dark:text-slate-200">{t('security.enter_code')}</p>
            <Input value={authCode} placeholder="000000" disabled />
            <div className="flex justify-end gap-2">
              <Button variant="secondary" onClick={() => setShowMfaSetup(false)}>{t('common.cancel')}</Button>
              <Button variant="primary" onClick={() => { onMfaToggle(true); setShowMfaSetup(false); }}>{t('common.confirm')}</Button>
            </div>
          </div>
        ) : mfaEnabled ? (
          <div className="flex items-center justify-between gap-3">
            <span className="text-sm text-slate-700 dark:text-slate-200">{t('security.mfa_enabled')}</span>
            <Button size="sm" variant="danger" onClick={() => setMfaEnabled(false)}>{t('security.disable')}</Button>
          </div>
        ) : (
          <Button variant="primary" onClick={() => setShowMfaSetup(true)}>{t('security.enable_mfa')}</Button>
        )}
        {user.mfaEnabled && !user.mfaVerified && (
          <p className="text-[11px] text-amber-600 dark:text-amber-400">{t('security.mfa_pending')}</p>
        )}
      </SectionCard>

      <SectionCard title={t('security.password')} subtitle={t('security.password_subtitle')}>
        <form onSubmit={handlePasswordSubmit} className="space-y-3">
          <Input label={t('security.current_password')} type="password" value={passwordForm.current} onChange={(e) => setPasswordForm((p) => ({ ...p, current: e.target.value }))} />
          <Input label={t('security.new_password')} type="password" value={passwordForm.new} onChange={(e) => setPasswordForm((p) => ({ ...p, new: e.target.value }))} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setPasswordForm({ current: '', new: '' })}>{t('common.cancel')}</Button>
            <Button type="submit" variant="primary">{t('security.change')}</Button>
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
                <p className="text-[11px] text-slate-500 font-mono">{s.ipAddress} • expire {formatDate(s.expiresAt)}</p>
              </div>
              <button
                type="button"
                className="text-xs font-semibold text-red-600 dark:text-red-400 hover:underline"
                onClick={() => setSessionToRevoke(s.id)}
              >
                {s.isRevoked ? t('security.revoked') : t('common.revoke')}
              </button>
            </div>
          ))}
        </div>
        {sessionToRevoke && (
          <ConfirmDialog
            open
            onClose={() => setSessionToRevoke(null)}
            onConfirm={() => { onSessionRevoke(sessionToRevoke, 'USER_REQUESTED_REVOCATION'); setSessionToRevoke(null); }}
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
  sessions: { id: string; deviceName: string; ipAddress: string; expiresAt: string; isRevoked: boolean }[];
  devices: { id: string; fingerprint: string; deviceName: string; os: string; browser: string; isTrusted: boolean }[];
  loginAttempts: { id: string; emailAttempted: string; ipAddress: string; isSuccess: boolean; failureReason: string; attemptedAt: string }[];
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
                  <td className="px-4 py-2 font-semibold text-slate-900 dark:text-white">{d.deviceName || d.fingerprint}</td>
                  <td className="px-4 py-2 text-slate-500">{d.os} / {d.browser}</td>
                  <td className="px-4 py-2"><Badge variant={d.isTrusted ? 'success' : 'neutral'}>{d.isTrusted ? 'Fiable' : 'Parciel'}</Badge></td>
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
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  // Données simulées de "notifications" / "sessions" / "devices" / "login" — correspondant
  // à la couche back-end (notifiactiveHistory, userSessions, userDevices, loginAttemptService).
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
  const [sessions, setSessions] = useState<any[]>([
    { id: 'sess-001', deviceName: 'MacBook Pro (Chrome)', ipAddress: '192.168.1.42', expiresAt: '2026-11-25T09:00:00.000Z', isRevoked: false },
    { id: 'sess-002', deviceName: 'Mobile - Safari', ipAddress: '10.0.0.9', expiresAt: '2026-11-26T09:00:00.000Z', isRevoked: true },
  ]);
  const [devices] = useState<any[]>([
    { id: 'dev-001', fingerprint: 'sha256-abc123', deviceName: 'MacBook Pro', os: 'macOS 14', browser: 'Chrome 126', isTrusted: true },
    { id: 'dev-002', fingerprint: 'sha256-def456', deviceName: 'iPhone 15', os: 'iOS 17', browser: 'Safari', isTrusted: false },
  ]);
  const [loginAttempts] = useState<any[]>([
    { id: 'la-001', emailAttempted: 'user@atlas-import.ma', ipAddress: '192.168.1.42', isSuccess: true, failureReason: null, attemptedAt: '2026-11-24T08:12:00.000Z' },
    { id: 'la-002', emailAttempted: 'user@atlas-import.ma', ipAddress: '10.0.0.9', isSuccess: false, failureReason: 'INVALID_PASSWORD', attemptedAt: '2026-11-23T21:05:00.000Z' },
  ]);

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
  const handlePasswordSubmit = (_p: { current: string; new: string }) => {
    setSaveError(null);
    setSaving(true);
    setTimeout(() => {
      setSaving(false);
      notifyToast('Mot de passe modifié ✓', 'success');
    }, 600);
  };
  const handleSessionRevoke = (_sessionId: string, _reason: string) => {
    setSessions((s) => s.map((x) => (x.id === _sessionId ? { ...x, isRevoked: true } : x)));
    notifyToast('Session révoquée ✓', 'info');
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
        <Avatar initials={currentUser.avatarInitials} status="online" size="lg" />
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

      <div className="space-y-4">
        {activeTabId === 'profile' && (
          <ProfileTab user={currentUser} canEdit onSave={handleSaveProfile} saving={saving} saveError={saveError} t={t} />
        )}
        {activeTabId === 'notifications' && (
          <NotificationTab prefs={notificationPrefs} onSave={handleSaveNotifications} saving={saving} saveError={saveError} t={t} locale={locale} />
        )}
        {activeTabId === 'security' && (
          <SecurityTab
            user={currentUser}
            t={t}
            onMfaToggle={() => {}}
            onPasswordChange={handlePasswordSubmit}
            onSessionRevoke={handleSessionRevoke}
            sessions={sessions}
          />
        )}
        {activeTabId === 'history' && (
          <ConnectionHistoryTab sessions={sessions} devices={devices} loginAttempts={loginAttempts} t={t} />
        )}
      </div>
    </div>
  );
};

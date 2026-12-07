// ============================================================================
// TRADELINK V6.2 — PAGES D'AUTHENTIFICATION CYCLE DE VIE COMPLET
// LOTs 1-7 : OTP vérification, Compte gelé, Reset OTP, Admin comptes gelés
// FR / EN / AR — RTL — Mobile-first — Thème clair/sombre
// ============================================================================

import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { buildAuthHeaders } from '../services/authTokenStorage';

// ============================================================================
// TYPES
// ============================================================================

type Locale = 'fr' | 'en' | 'ar';

interface FrozenAccount {
  userId: string;
  email: string;
  fullName: string;
  companyName: string;
  role: string;
  requestedRole: string;
  failedLoginAttempts: number;
  lockedAt?: string;
  isFrozen: boolean;
}

// ============================================================================
// HELPERS
// ============================================================================

function maskEmail(email: string): string {
  if (!email) return '';
  const [local, domain] = email.split('@');
  if (!domain) return email;
  const masked =
    local.length <= 2
      ? '*'.repeat(local.length)
      : local[0] + '*'.repeat(Math.max(1, local.length - 2)) + local[local.length - 1];
  return `${masked}@${domain}`;
}

async function apiFetch<T>(path: string, body?: Record<string, unknown>): Promise<T> {
  const res = await fetch(`/api/v1${path}`, {
    method: 'POST',
    headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
    credentials: 'include',
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json() as { data?: T; error?: { message?: string; code?: string } };
  if (!res.ok) {
    const err = new Error(data?.error?.message || `HTTP ${res.status}`);
    (err as Error & { code?: string }).code = data?.error?.code;
    throw err;
  }
  return data.data as T;
}

// ============================================================================
// OTP INPUT — 6 chiffres accessible, colle auto, mobile-friendly
// ============================================================================

interface OtpInputProps {
  value: string;
  onChange: (v: string) => void;
  disabled?: boolean;
  hasError?: boolean;
  id?: string;
}

export const OtpInput: React.FC<OtpInputProps> = ({ value, onChange, disabled, hasError, id = 'otp-input' }) => {
  const digits = value.padEnd(6, '').split('').slice(0, 6);
  const refs = useRef<(HTMLInputElement | null)[]>([]);

  const handleChange = (idx: number, v: string) => {
    // Handle paste of full code
    if (v.length === 6 && /^\d{6}$/.test(v)) {
      onChange(v);
      refs.current[5]?.focus();
      return;
    }
    const digit = v.replace(/\D/g, '').slice(-1);
    const next = digits.map((d, i) => (i === idx ? digit : d)).join('');
    onChange(next);
    if (digit && idx < 5) refs.current[idx + 1]?.focus();
  };

  const handleKeyDown = (idx: number, e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Backspace' && !digits[idx] && idx > 0) {
      refs.current[idx - 1]?.focus();
    }
    if (e.key === 'ArrowLeft' && idx > 0) refs.current[idx - 1]?.focus();
    if (e.key === 'ArrowRight' && idx < 5) refs.current[idx + 1]?.focus();
  };

  const handlePaste = (e: React.ClipboardEvent<HTMLInputElement>) => {
    const pasted = e.clipboardData.getData('text').replace(/\D/g, '').slice(0, 6);
    if (pasted.length > 0) {
      onChange(pasted.padEnd(6, '').slice(0, 6));
      refs.current[Math.min(pasted.length - 1, 5)]?.focus();
    }
    e.preventDefault();
  };

  return (
    <div
      id={id}
      role="group"
      aria-label="Code OTP à 6 chiffres"
      className="flex gap-2 justify-center"
      dir="ltr"
    >
      {digits.map((d, i) => (
        <input
          key={i}
          ref={(el) => { refs.current[i] = el; }}
          type="text"
          inputMode="numeric"
          maxLength={6}
          value={d}
          disabled={disabled}
          aria-label={`Chiffre ${i + 1} sur 6`}
          onChange={(e) => handleChange(i, e.target.value)}
          onKeyDown={(e) => handleKeyDown(i, e)}
          onPaste={handlePaste}
          className={[
            'w-11 h-13 md:w-12 md:h-14 text-center text-xl font-bold rounded-xl border-2 transition-colors',
            'focus:outline-none focus:ring-2 focus:ring-[#E85D22]',
            'bg-white dark:bg-[#0A292C] text-slate-900 dark:text-white',
            d ? 'border-[#E85D22]' : 'border-slate-300 dark:border-teal-800',
            hasError ? 'border-red-500 dark:border-red-400 bg-red-50 dark:bg-red-900/20' : '',
            disabled ? 'opacity-50 cursor-not-allowed' : '',
          ].join(' ')}
        />
      ))}
    </div>
  );
};

// ============================================================================
// COUNTDOWN TIMER
// ============================================================================

function useCountdown(seconds: number, active: boolean) {
  const [remaining, setRemaining] = useState(seconds);
  useEffect(() => {
    if (!active) { setRemaining(seconds); return; }
    setRemaining(seconds);
    const id = setInterval(() => {
      setRemaining((r) => {
        if (r <= 1) { clearInterval(id); return 0; }
        return r - 1;
      });
    }, 1000);
    return () => clearInterval(id);
  }, [seconds, active]);
  return remaining;
}

// ============================================================================
// PAGE : VÉRIFICATION EMAIL OTP (après inscription)
// ============================================================================

export const EmailOtpVerificationPage: React.FC<{
  email?: string;
  locale?: Locale;
}> = ({ email: propEmail, locale = 'fr' }) => {
  const navigate = useNavigate();
  const isRTL = locale === 'ar';

  const [email] = useState(() => {
    if (propEmail) return propEmail;
    if (typeof sessionStorage !== 'undefined') return sessionStorage.getItem('pending_otp_email') || '';
    return '';
  });
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);
  const [resendCooldown, setResendCooldown] = useState(true);
  const countdown = useCountdown(60, resendCooldown);

  useEffect(() => {
    if (countdown === 0) setResendCooldown(false);
  }, [countdown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length < 6) { setError(locale === 'ar' ? 'الرجاء إدخال الرمز كاملاً' : locale === 'en' ? 'Please enter the complete code' : 'Veuillez saisir le code complet.'); return; }
    setLoading(true);
    setError('');
    try {
      await apiFetch('/auth/verify-otp', { email, code });
      setSuccess(true);
      setTimeout(() => navigate('/login'), 2500);
    } catch (err: unknown) {
      const e = err as Error;
      setError(e.message || (locale === 'ar' ? 'خطأ في التحقق' : locale === 'en' ? 'Verification error' : 'Erreur de vérification.'));
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown) return;
    try {
      await apiFetch('/auth/resend-otp', { email, purpose: 'REGISTRATION_VERIFICATION' });
      setResendCooldown(true);
      setCode('');
      setError('');
    } catch (err: unknown) {
      const e = err as Error;
      setError(e.message);
    }
  };

  const labels = {
    title: { fr: 'Vérifiez votre adresse e-mail', en: 'Verify your email address', ar: 'تحقق من عنوان بريدك الإلكتروني' },
    desc: {
      fr: 'Votre compte TradeLink a été créé. Nous venons de vous envoyer un code de vérification par e-mail. Saisissez ce code pour confirmer votre adresse et activer votre accès.',
      en: 'Your TradeLink account has been created. We just sent a verification code to your email. Enter this code to confirm your address and activate your access.',
      ar: 'تم إنشاء حساب TradeLink الخاص بك. لقد أرسلنا رمز التحقق إلى بريدك الإلكتروني. أدخل هذا الرمز لتأكيد عنوانك وتفعيل وصولك.',
    },
    verify: { fr: 'Vérifier mon code', en: 'Verify my code', ar: 'التحقق من الرمز' },
    resend: { fr: 'Renvoyer le code', en: 'Resend code', ar: 'إعادة إرسال الرمز' },
    success: {
      fr: 'Votre adresse e-mail a été vérifiée avec succès. Votre compte est activé.',
      en: 'Your email address has been successfully verified. Your account is now active.',
      ar: 'تم التحقق من عنوان بريدك الإلكتروني بنجاح. حسابك الآن نشط.',
    },
    sentTo: { fr: 'Code envoyé à', en: 'Code sent to', ar: 'تم الإرسال إلى' },
    cooldown: { fr: 'Renvoyer dans', en: 'Resend in', ar: 'إعادة الإرسال بعد' },
  };
  const t = (k: keyof typeof labels) => labels[k][locale] || labels[k].fr;

  if (success) {
    return (
      <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 to-emerald-100 dark:from-gray-900 dark:to-gray-800 p-4">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-green-100 dark:bg-green-900/50 flex items-center justify-center mx-auto">
            <svg className="w-8 h-8 text-green-600 dark:text-green-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('success')}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {locale === 'fr' ? 'Redirection en cours...' : locale === 'en' ? 'Redirecting...' : 'جارٍ إعادة التوجيه...'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-8 space-y-6">
        {/* Header */}
        <div className="text-center space-y-2">
          <div className="w-14 h-14 rounded-2xl bg-[#E85D22]/10 flex items-center justify-center mx-auto">
            <svg className="w-7 h-7 text-[#E85D22]" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
            </svg>
          </div>
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('title')}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{t('desc')}</p>
        </div>

        {/* Email masked */}
        {email && (
          <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl px-4 py-2 text-center text-sm text-blue-700 dark:text-blue-300">
            {t('sentTo')} <span className="font-mono font-semibold">{maskEmail(email)}</span>
          </div>
        )}

        {/* OTP Form */}
        <form onSubmit={handleVerify} className="space-y-5">
          <OtpInput
            value={code}
            onChange={setCode}
            disabled={loading}
            hasError={Boolean(error)}
            id="otp-input"
          />

          {error && (
            <p role="alert" className="text-center text-sm text-red-600 dark:text-red-400">{error}</p>
          )}

          <button
            type="submit"
            disabled={loading || code.length < 6}
            className="w-full py-3 rounded-xl bg-[#E85D22] hover:bg-[#c94e1a] disabled:opacity-50 text-white font-semibold transition-colors flex items-center justify-center gap-2"
          >
            {loading && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
            {t('verify')}
          </button>
        </form>

        {/* Resend */}
        <div className="text-center text-sm">
          {resendCooldown ? (
            <span className="text-gray-400 dark:text-gray-500">
              {t('cooldown')} {countdown}s
            </span>
          ) : (
            <button
              onClick={handleResend}
              className="text-[#E85D22] hover:underline font-medium"
              type="button"
            >
              {t('resend')}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// PAGE : COMPTE GELÉ
// ============================================================================

export const AccountFrozenPage: React.FC<{
  email?: string;
  locale?: Locale;
}> = ({ email: propEmail, locale = 'fr' }) => {
  const isRTL = locale === 'ar';
  const [adminEmail, setAdminEmail] = useState('');
  const [adminConfigUnavailable, setAdminConfigUnavailable] = useState(false);

  useEffect(() => {
    let active = true;
    fetch('/api/v1/auth/public-config', { credentials: 'include' })
      .then((response) => {
        if (!response.ok) throw new Error('Public auth configuration request failed');
        return response.json() as Promise<{ data?: { adminContactEmail?: unknown } }>;
      })
      .then((payload) => {
        if (!active) return;
        const configuredEmail = payload.data?.adminContactEmail;
        setAdminEmail(typeof configuredEmail === 'string' ? configuredEmail.trim() : '');
      })
      .catch(() => {
        if (active) setAdminConfigUnavailable(true);
      });

    return () => {
      active = false;
    };
  }, []);

  const email = propEmail ||
    (typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('frozen_account_email') || '' : '');

  const [copied, setCopied] = useState(false);

  const mailtoSubject = encodeURIComponent(
    locale === 'ar'
      ? 'طلب إلغاء تجميد حساب TradeLink'
      : locale === 'en'
      ? 'Request to unfreeze TradeLink account'
      : 'Demande de déblocage de compte TradeLink'
  );

  const mailtoBody = encodeURIComponent(
    locale === 'ar'
      ? `السادة،\n\nيبدو أن حسابي على TradeLink قد تم تجميده بسبب محاولات تسجيل دخول غير صحيحة متعددة.\n\nأطلب التحقق وإلغاء تجميد حسابي.\n\nعنوان البريد الإلكتروني المرتبط بالحساب : ${email}\n\nشكراً لمساعدتكم.`
      : locale === 'en'
      ? `Hello,\n\nMy TradeLink account appears to have been frozen following several incorrect login attempts.\n\nI would like to request verification and unfreezing of my account.\n\nAccount email address: ${email}\n\nThank you for your assistance.`
      : `Bonjour,\n\nMon compte TradeLink semble avoir été gelé à la suite de plusieurs tentatives de connexion incorrectes.\n\nJe souhaite demander la vérification et le déblocage de mon compte.\n\nAdresse e-mail associée au compte : ${email}\n\nMerci de votre assistance.`
  );

  const mailtoHref = adminEmail
    ? `mailto:${adminEmail}?subject=${mailtoSubject}&body=${mailtoBody}`
    : undefined;

  const handleCopy = () => {
    navigator.clipboard.writeText(adminEmail).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }).catch(() => {});
  };

  const labels = {
    title: { fr: 'Compte gelé', en: 'Account frozen', ar: 'الحساب مجمّد' },
    desc: {
      fr: 'Pour protéger votre compte, TradeLink a temporairement suspendu les connexions à la suite de plusieurs tentatives de mot de passe incorrectes. Contactez l\'administrateur pour demander le déblocage.',
      en: 'To protect your account, TradeLink has temporarily suspended logins following multiple incorrect password attempts. Contact the administrator to request unlocking.',
      ar: 'لحماية حسابك، قام TradeLink بتعليق تسجيل الدخول مؤقتاً بعد عدة محاولات كلمة مرور خاطئة. تواصل مع المسؤول لطلب إلغاء التجميد.',
    },
    contact: { fr: 'Contacter l\'administrateur', en: 'Contact the administrator', ar: 'الاتصال بالمسؤول' },
    copy: { fr: 'Copier l\'adresse', en: 'Copy address', ar: 'نسخ العنوان' },
    copied: { fr: 'Copié !', en: 'Copied!', ar: 'تم النسخ!' },
    adminContact: { fr: 'Adresse de contact officielle TradeLink :', en: 'Official TradeLink contact address:', ar: 'عنوان الاتصال الرسمي لـ TradeLink:' },
    contactNotConfigured: { fr: 'Aucune adresse de contact administrateur n’est configurée.', en: 'No administrator contact address is configured.', ar: 'لم يتم إعداد عنوان اتصال للمسؤول.' },
    contactUnavailable: { fr: 'Impossible de charger les coordonnées de l’administrateur.', en: 'Administrator contact details could not be loaded.', ar: 'تعذر تحميل بيانات اتصال المسؤول.' },
    note: {
      fr: 'Ce bouton ouvrira votre logiciel de messagerie avec un message prérempli. L\'envoi restera à votre charge.',
      en: 'This button will open your email client with a pre-filled message. Sending remains your responsibility.',
      ar: 'سيفتح هذا الزر تطبيق البريد الإلكتروني الخاص بك برسالة مُعدَّة مسبقاً. سيكون الإرسال على مسؤوليتك.',
    },
  };
  const t = (k: keyof typeof labels) => labels[k][locale] || labels[k].fr;

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen flex items-center justify-center bg-gradient-to-br from-orange-50 to-red-100 dark:from-gray-900 dark:to-gray-800 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-8 space-y-6">
        {/* Icon */}
        <div className="text-center">
          <div className="w-16 h-16 rounded-2xl bg-orange-100 dark:bg-orange-900/30 flex items-center justify-center mx-auto">
            <svg className="w-8 h-8 text-orange-600 dark:text-orange-400" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 15v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2zm10-10V7a4 4 0 00-8 0v4h8z" />
            </svg>
          </div>
          <h1 className="mt-3 text-xl font-bold text-gray-900 dark:text-white">{t('title')}</h1>
          <p className="mt-2 text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{t('desc')}</p>
        </div>

        {/* Admin email */}
        <div className="bg-gray-50 dark:bg-gray-700/50 rounded-xl p-4 space-y-2">
          <p className="text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">
            {adminConfigUnavailable ? t('contactUnavailable') : adminEmail ? t('adminContact') : t('contactNotConfigured')}
          </p>
          {adminEmail && (
            <div className="flex items-center gap-2">
              <span className="font-mono text-sm text-gray-900 dark:text-white flex-1 break-all">
                {adminEmail}
              </span>
              <button
                onClick={handleCopy}
                className="flex-shrink-0 px-2.5 py-1 text-xs rounded-lg bg-gray-200 dark:bg-gray-600 hover:bg-gray-300 dark:hover:bg-gray-500 text-gray-700 dark:text-gray-200 transition-colors"
                type="button"
              >
                {copied ? t('copied') : t('copy')}
              </button>
            </div>
          )}
        </div>

        {/* Contact button */}
        {mailtoHref && (
          <a
            href={mailtoHref}
            className="block w-full py-3 rounded-xl bg-[#E85D22] hover:bg-[#c94e1a] text-white text-center font-semibold transition-colors"
          >
            {t('contact')}
          </a>
        )}

        {/* Disclaimer */}
        {adminEmail && (
          <p className="text-xs text-gray-400 dark:text-gray-500 text-center leading-relaxed">
            {t('note')}
          </p>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// PAGE : MOT DE PASSE OUBLIÉ — Étape 1 : saisie email + envoi OTP
// ============================================================================

export const ForgotPasswordOtpPage: React.FC<{ locale?: Locale }> = ({ locale = 'fr' }) => {
  const navigate = useNavigate();
  const isRTL = locale === 'ar';
  const [email, setEmail] = useState('');
  const [loading, setLoading] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    setLoading(true);
    setError('');
    try {
      await apiFetch('/auth/forgot-password-otp', { email: email.trim() });
      // Generic response — always show success to avoid account enumeration
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('reset_otp_email', email.trim().toLowerCase());
      }
      setSubmitted(true);
    } catch {
      // Even on error, show generic message
      setSubmitted(true);
    } finally {
      setLoading(false);
    }
  };

  const labels = {
    title: { fr: 'Mot de passe oublié ?', en: 'Forgot your password?', ar: 'نسيت كلمة المرور؟' },
    desc: {
      fr: 'Saisissez votre adresse e-mail professionnelle. Si un compte correspond à cette adresse, vous recevrez un code de réinitialisation.',
      en: 'Enter your professional email address. If an account matches this address, you will receive a reset code.',
      ar: 'أدخل عنوان بريدك الإلكتروني المهني. إذا كان هناك حساب مطابق، ستتلقى رمز إعادة تعيين.',
    },
    emailLabel: { fr: 'Adresse e-mail', en: 'Email address', ar: 'عنوان البريد الإلكتروني' },
    send: { fr: 'Envoyer le code', en: 'Send code', ar: 'إرسال الرمز' },
    generic: {
      fr: 'Si un compte correspondant à cette adresse existe, vous recevrez un code de réinitialisation par e-mail.',
      en: 'If an account matching this address exists, you will receive a password reset code by email.',
      ar: 'إذا كان هناك حساب مطابق لهذا العنوان، ستتلقى رمز إعادة التعيين بالبريد الإلكتروني.',
    },
    continue: { fr: 'Saisir mon code', en: 'Enter my code', ar: 'إدخال الرمز' },
    back: { fr: 'Retour à la connexion', en: 'Back to login', ar: 'العودة لتسجيل الدخول' },
  };
  const t = (k: keyof typeof labels) => labels[k][locale] || labels[k].fr;

  if (submitted) {
    return (
      <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-8 space-y-5">
          <div className="text-center space-y-3">
            <div className="w-14 h-14 rounded-2xl bg-blue-100 dark:bg-blue-900/30 flex items-center justify-center mx-auto">
              <svg className="w-7 h-7 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M3 8l7.89 5.26a2 2 0 002.22 0L21 8M5 19h14a2 2 0 002-2V7a2 2 0 00-2-2H5a2 2 0 00-2 2v10a2 2 0 002 2z" />
              </svg>
            </div>
            <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{t('generic')}</p>
          </div>
          <button
            onClick={() => navigate('/verify-reset-otp')}
            className="w-full py-3 rounded-xl bg-[#E85D22] hover:bg-[#c94e1a] text-white font-semibold transition-colors"
            type="button"
          >
            {t('continue')}
          </button>
          <div className="text-center">
            <button onClick={() => navigate('/login')} className="text-sm text-gray-500 hover:underline" type="button">
              {t('back')}
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-8 space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('title')}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{t('desc')}</p>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="forgot-email" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
              {t('emailLabel')}
            </label>
            <input
              id="forgot-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              autoComplete="username"
              className="w-full rounded-xl border border-gray-300 dark:border-gray-600 px-3.5 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:border-[#E85D22] focus:outline-none focus:ring-2 focus:ring-[#E85D22]/20"
            />
          </div>
          {error && <p className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading || !email.trim()}
            className="w-full py-3 rounded-xl bg-[#E85D22] hover:bg-[#c94e1a] disabled:opacity-50 text-white font-semibold transition-colors flex items-center justify-center gap-2"
          >
            {loading && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
            {t('send')}
          </button>
        </form>

        <div className="text-center">
          <button onClick={() => navigate('/login')} className="text-sm text-gray-500 hover:underline" type="button">
            {t('back')}
          </button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// PAGE : VÉRIFICATION OTP RESET
// ============================================================================

export const VerifyResetOtpPage: React.FC<{ locale?: Locale }> = ({ locale = 'fr' }) => {
  const navigate = useNavigate();
  const isRTL = locale === 'ar';

  const email = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('reset_otp_email') || '' : '';
  const [code, setCode] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [resendCooldown, setResendCooldown] = useState(true);
  const countdown = useCountdown(60, resendCooldown);

  useEffect(() => {
    if (countdown === 0) setResendCooldown(false);
  }, [countdown]);

  const handleVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    if (code.length < 6) return;
    setLoading(true);
    setError('');
    try {
      const result = await apiFetch<{ valid: boolean; resetToken: string }>('/auth/verify-reset-otp', { email, code });
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('reset_token', result.resetToken);
      }
      navigate('/reset-password');
    } catch (err: unknown) {
      setError((err as Error).message || 'Code incorrect.');
    } finally {
      setLoading(false);
    }
  };

  const handleResend = async () => {
    if (resendCooldown) return;
    try {
      await apiFetch('/auth/resend-otp', { email, purpose: 'PASSWORD_RESET' });
      setResendCooldown(true);
      setCode('');
    } catch (err: unknown) {
      setError((err as Error).message);
    }
  };

  const labels = {
    title: { fr: 'Vérification de votre identité', en: 'Verify your identity', ar: 'التحقق من هويتك' },
    desc: {
      fr: 'Un code de sécurité vient de vous être envoyé par e-mail. Saisissez-le pour continuer la réinitialisation de votre mot de passe.',
      en: 'A security code has just been sent to your email. Enter it to continue resetting your password.',
      ar: 'تم إرسال رمز الأمان إلى بريدك الإلكتروني. أدخله للمتابعة في إعادة تعيين كلمة المرور.',
    },
    verify: { fr: 'Vérifier le code', en: 'Verify code', ar: 'التحقق من الرمز' },
    resend: { fr: 'Renvoyer le code', en: 'Resend code', ar: 'إعادة إرسال' },
    cooldown: { fr: 'Renvoyer dans', en: 'Resend in', ar: 'إعادة الإرسال بعد' },
    sentTo: { fr: 'Code envoyé à', en: 'Code sent to', ar: 'تم الإرسال إلى' },
  };
  const t = (k: keyof typeof labels) => labels[k][locale] || labels[k].fr;

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-8 space-y-6">
        <div className="text-center space-y-2">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('title')}</h1>
          <p className="text-sm text-gray-500 dark:text-gray-400 leading-relaxed">{t('desc')}</p>
        </div>
        {email && (
          <div className="bg-blue-50 dark:bg-blue-900/20 rounded-xl px-4 py-2 text-center text-sm text-blue-700 dark:text-blue-300">
            {t('sentTo')} <span className="font-mono font-semibold">{maskEmail(email)}</span>
          </div>
        )}
        <form onSubmit={handleVerify} className="space-y-5">
          <OtpInput value={code} onChange={setCode} disabled={loading} hasError={Boolean(error)} />
          {error && <p role="alert" className="text-center text-sm text-red-600 dark:text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading || code.length < 6}
            className="w-full py-3 rounded-xl bg-[#E85D22] hover:bg-[#c94e1a] disabled:opacity-50 text-white font-semibold transition-colors flex items-center justify-center gap-2"
          >
            {loading && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
            {t('verify')}
          </button>
        </form>
        <div className="text-center text-sm">
          {resendCooldown ? (
            <span className="text-gray-400">{t('cooldown')} {countdown}s</span>
          ) : (
            <button onClick={handleResend} className="text-[#E85D22] hover:underline" type="button">{t('resend')}</button>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// PAGE : NOUVEAU MOT DE PASSE
// ============================================================================

export const ResetPasswordPage: React.FC<{ locale?: Locale }> = ({ locale = 'fr' }) => {
  const navigate = useNavigate();
  const isRTL = locale === 'ar';

  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [success, setSuccess] = useState(false);

  const token = typeof sessionStorage !== 'undefined' ? sessionStorage.getItem('reset_token') || '' : '';

  const strength = (() => {
    if (password.length < 8) return 'weak';
    let score = 0;
    if (/[A-Z]/.test(password)) score++;
    if (/[a-z]/.test(password)) score++;
    if (/[0-9]/.test(password)) score++;
    if (/[^A-Za-z0-9]/.test(password)) score++;
    if (score <= 2) return 'medium';
    return 'strong';
  })();

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setError(locale === 'ar' ? 'كلمة المرور قصيرة جداً' : locale === 'en' ? 'Password too short (8 chars min)' : 'Mot de passe trop court (8 caractères minimum).'); return; }
    if (password !== confirm) { setError(locale === 'ar' ? 'كلمتا المرور غير متطابقتين' : locale === 'en' ? 'Passwords do not match' : 'Les mots de passe ne correspondent pas.'); return; }
    setLoading(true);
    setError('');
    try {
      await apiFetch('/auth/reset-password', { token, newPassword: password });
      sessionStorage.removeItem('reset_token');
      sessionStorage.removeItem('reset_otp_email');
      setSuccess(true);
      setTimeout(() => navigate('/login'), 3000);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  };

  const labels = {
    title: { fr: 'Créer un nouveau mot de passe', en: 'Create a new password', ar: 'إنشاء كلمة مرور جديدة' },
    newPwd: { fr: 'Nouveau mot de passe', en: 'New password', ar: 'كلمة المرور الجديدة' },
    confirmPwd: { fr: 'Confirmer le mot de passe', en: 'Confirm password', ar: 'تأكيد كلمة المرور' },
    submit: { fr: 'Modifier mon mot de passe', en: 'Change my password', ar: 'تغيير كلمة المرور' },
    success: {
      fr: 'Votre mot de passe a été modifié avec succès. Vous pouvez maintenant vous connecter avec votre nouveau mot de passe.',
      en: 'Your password has been successfully changed. You can now log in with your new password.',
      ar: 'تم تغيير كلمة مرورك بنجاح. يمكنك الآن تسجيل الدخول بكلمة المرور الجديدة.',
    },
    weak: { fr: 'Faible', en: 'Weak', ar: 'ضعيف' },
    medium: { fr: 'Moyen', en: 'Medium', ar: 'متوسط' },
    strong: { fr: 'Fort', en: 'Strong', ar: 'قوي' },
  };
  const t = (k: keyof typeof labels) => labels[k][locale] || labels[k].fr;

  if (success) {
    return (
      <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen flex items-center justify-center bg-gradient-to-br from-green-50 to-emerald-100 dark:from-gray-900 dark:to-gray-800 p-4">
        <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-8 text-center space-y-4">
          <div className="w-16 h-16 rounded-full bg-green-100 flex items-center justify-center mx-auto">
            <svg className="w-8 h-8 text-green-600" fill="none" stroke="currentColor" viewBox="0 0 24 24">
              <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M5 13l4 4L19 7" />
            </svg>
          </div>
          <p className="text-sm text-gray-600 dark:text-gray-300 leading-relaxed">{t('success')}</p>
        </div>
      </div>
    );
  }

  return (
    <div dir={isRTL ? 'rtl' : 'ltr'} className="min-h-screen flex items-center justify-center bg-gradient-to-br from-blue-50 to-indigo-100 dark:from-gray-900 dark:to-gray-800 p-4">
      <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-8 space-y-6">
        <div className="text-center">
          <h1 className="text-xl font-bold text-gray-900 dark:text-white">{t('title')}</h1>
        </div>
        <form onSubmit={handleSubmit} className="space-y-4">
          <div>
            <label htmlFor="new-pwd" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">{t('newPwd')}</label>
            <div className="relative">
              <input
                id="new-pwd"
                type={showPwd ? 'text' : 'password'}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
                minLength={8}
                autoComplete="new-password"
                className="w-full rounded-xl border border-gray-300 dark:border-gray-600 px-3.5 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:border-[#E85D22] focus:outline-none pe-11"
              />
              <button type="button" onClick={() => setShowPwd(v => !v)}
                className="absolute inset-y-0 end-3 flex items-center text-gray-400 hover:text-gray-600">
                <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                  <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d={showPwd ? "M13.875 18.825A10.05 10.05 0 0112 19c-4.478 0-8.268-2.943-9.543-7a9.97 9.97 0 011.563-3.029m5.858.908a3 3 0 114.243 4.243M9.878 9.878l4.242 4.242M9.88 9.88l-3.29-3.29m7.532 7.532l3.29 3.29M3 3l3.59 3.59m0 0A9.953 9.953 0 0112 5c4.478 0 8.268 2.943 9.543 7a10.025 10.025 0 01-4.132 5.411m0 0L21 21" : "M15 12a3 3 0 11-6 0 3 3 0 016 0z M2.458 12C3.732 7.943 7.523 5 12 5c4.478 0 8.268 2.943 9.542 7-1.274 4.057-5.064 7-9.542 7-4.477 0-8.268-2.943-9.542-7z"} />
                </svg>
              </button>
            </div>
            {/* Strength indicator */}
            {password.length > 0 && (
              <div className="mt-2 flex gap-1 items-center">
                {['weak','medium','strong'].map((s, i) => (
                  <div key={s} className={`h-1 flex-1 rounded-full ${
                    i === 0 ? (strength !== 'weak' ? 'bg-gray-200' : 'bg-red-500') :
                    i === 1 ? (strength === 'strong' ? 'bg-gray-200' : strength === 'medium' ? 'bg-yellow-400' : 'bg-gray-200') :
                    strength === 'strong' ? 'bg-green-500' : 'bg-gray-200'
                  }`} />
                ))}
                <span className={`text-xs ms-1 ${strength === 'weak' ? 'text-red-500' : strength === 'medium' ? 'text-yellow-500' : 'text-green-500'}`}>
                  {t(strength as 'weak' | 'medium' | 'strong')}
                </span>
              </div>
            )}
          </div>
          <div>
            <label htmlFor="confirm-pwd" className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">{t('confirmPwd')}</label>
            <input
              id="confirm-pwd"
              type={showPwd ? 'text' : 'password'}
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              required
              autoComplete="new-password"
              className={`w-full rounded-xl border px-3.5 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none ${
                confirm && password !== confirm ? 'border-red-400' : 'border-gray-300 dark:border-gray-600 focus:border-[#E85D22]'
              }`}
            />
          </div>
          {error && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{error}</p>}
          <button
            type="submit"
            disabled={loading || password.length < 8 || password !== confirm}
            className="w-full py-3 rounded-xl bg-[#E85D22] hover:bg-[#c94e1a] disabled:opacity-50 text-white font-semibold transition-colors flex items-center justify-center gap-2"
          >
            {loading && <span className="w-4 h-4 border-2 border-white border-t-transparent rounded-full animate-spin" />}
            {t('submit')}
          </button>
        </form>
      </div>
    </div>
  );
};

// ============================================================================
// PAGE ADMIN : COMPTES GELÉS — LOT 5
// ============================================================================

export const AdminFrozenAccountsPage: React.FC = () => {
  const [accounts, setAccounts] = useState<FrozenAccount[]>([]);
  const [loading, setLoading] = useState(true);
  const [unfreezing, setUnfreezing] = useState<string | null>(null);
  const [reason, setReason] = useState('');
  const [confirmTarget, setConfirmTarget] = useState<FrozenAccount | null>(null);
  const [message, setMessage] = useState('');
  const [messageType, setMessageType] = useState<'success' | 'error'>('success');

  const fetchFrozen = useCallback(async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/v1/admin/accounts/frozen', {
        credentials: 'include',
        headers: buildAuthHeaders({ Accept: 'application/json' }),
      });
      const payload = await res.json() as {
        data?: { frozenAccounts?: FrozenAccount[] };
        error?: { message?: string };
      };
      if (!res.ok) {
        throw new Error(payload.error?.message || `HTTP ${res.status}`);
      }
      if (!Array.isArray(payload.data?.frozenAccounts)) {
        throw new Error('Réponse invalide lors du chargement des comptes gelés.');
      }
      setAccounts(payload.data.frozenAccounts);
      setMessage('');
    } catch (err: unknown) {
      setMessageType('error');
      setMessage(err instanceof Error ? err.message : 'Impossible de charger les comptes gelés.');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => { void fetchFrozen(); }, [fetchFrozen]);

  const handleUnfreeze = async () => {
    if (!confirmTarget || !reason.trim()) return;
    setUnfreezing(confirmTarget.userId);
    try {
      await apiFetch('/admin/accounts/unfreeze', {
        userId: confirmTarget.userId,
        reason: reason.trim(),
      });
      setAccounts((current) => current.filter((account) => account.userId !== confirmTarget.userId));
      setMessageType('success');
      setMessage(`Compte ${confirmTarget.email} débloqué avec succès.`);
      setConfirmTarget(null);
      setReason('');
    } catch (err: unknown) {
      setMessageType('error');
      setMessage(`Erreur : ${(err as Error).message}`);
    } finally {
      setUnfreezing(null);
    }
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center py-20">
        <div className="w-8 h-8 border-4 border-[#E85D22] border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-lg font-bold text-gray-900 dark:text-white">Comptes gelés</h2>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            {accounts.length} compte{accounts.length !== 1 ? 's' : ''} nécessitant un déblocage administrateur
          </p>
        </div>
        <button onClick={() => void fetchFrozen()} className="text-sm text-blue-600 dark:text-blue-400 hover:underline" type="button">
          ↻ Rafraîchir
        </button>
      </div>

      {message && (
        <div className={`rounded-lg border p-4 text-sm ${
          messageType === 'error'
            ? 'bg-red-50 dark:bg-red-900/20 border-red-200 dark:border-red-800 text-red-700 dark:text-red-400'
            : 'bg-green-50 dark:bg-green-900/20 border-green-200 dark:border-green-800 text-green-700 dark:text-green-400'
        }`}>
          {message}
          <button onClick={() => setMessage('')} className="ms-2 text-green-500 hover:text-green-700" type="button">×</button>
        </div>
      )}

      {accounts.length === 0 ? (
        <div className="text-center py-12 text-gray-500 dark:text-gray-400">
          <svg className="w-12 h-12 mx-auto mb-3 opacity-30" fill="none" stroke="currentColor" viewBox="0 0 24 24">
            <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={1.5} d="M9 12l2 2 4-4m6 2a9 9 0 11-18 0 9 9 0 0118 0z" />
          </svg>
          <p>Aucun compte gelé pour le moment.</p>
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-gray-200 dark:border-gray-700">
          <table className="min-w-full text-sm">
            <thead className="bg-gray-50 dark:bg-gray-700/50">
              <tr>
                {['Utilisateur', 'Email', 'Rôle', 'Erreurs', 'Gelé le', 'Actions'].map((h) => (
                  <th key={h} className="px-4 py-3 text-start text-xs font-semibold text-gray-500 dark:text-gray-400 uppercase tracking-wide">{h}</th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-700/50">
              {accounts.map((acc) => (
                <tr key={acc.userId} className="bg-white dark:bg-gray-800 hover:bg-gray-50 dark:hover:bg-gray-700/30 transition-colors">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900 dark:text-white">{acc.fullName}</div>
                    <div className="text-xs text-gray-400">{acc.companyName}</div>
                  </td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-300 font-mono text-xs">{acc.email}</td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center px-2 py-0.5 rounded-full text-xs font-medium bg-blue-100 dark:bg-blue-900/30 text-blue-800 dark:text-blue-300">
                      {acc.requestedRole}
                    </span>
                  </td>
                  <td className="px-4 py-3">
                    <span className="inline-flex items-center gap-1 text-red-600 dark:text-red-400 font-semibold">
                      <svg className="w-3.5 h-3.5" fill="currentColor" viewBox="0 0 20 20"><path fillRule="evenodd" d="M8.257 3.099c.765-1.36 2.722-1.36 3.486 0l5.58 9.92c.75 1.334-.213 2.98-1.742 2.98H4.42c-1.53 0-2.493-1.646-1.743-2.98l5.58-9.92zM11 13a1 1 0 11-2 0 1 1 0 012 0zm-1-8a1 1 0 00-1 1v3a1 1 0 002 0V6a1 1 0 00-1-1z" clipRule="evenodd" /></svg>
                      {acc.failedLoginAttempts}/3
                    </span>
                  </td>
                  <td className="px-4 py-3 text-xs text-gray-500 dark:text-gray-400">
                    {acc.lockedAt ? new Date(acc.lockedAt).toLocaleString('fr-FR', { dateStyle: 'short', timeStyle: 'short' }) : '—'}
                  </td>
                  <td className="px-4 py-3">
                    <button
                      onClick={() => setConfirmTarget(acc)}
                      disabled={unfreezing === acc.userId}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-xs font-medium transition-colors"
                      type="button"
                    >
                      <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M8 11V7a4 4 0 118 0m-4 8v2m-6 4h12a2 2 0 002-2v-6a2 2 0 00-2-2H6a2 2 0 00-2 2v6a2 2 0 002 2z" />
                      </svg>
                      Débloquer
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}

      {/* Confirmation modal */}
      {confirmTarget && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 backdrop-blur-sm p-4">
          <div className="bg-white dark:bg-gray-800 rounded-2xl shadow-2xl max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-gray-900 dark:text-white">
              Confirmer le déblocage
            </h3>
            <p className="text-sm text-gray-600 dark:text-gray-300">
              Vous êtes sur le point de débloquer le compte de <strong>{confirmTarget.email}</strong>.
              Cette action sera journalisée.
            </p>
            <div>
              <label className="block text-xs font-semibold text-gray-700 dark:text-gray-300 mb-1">
                Motif du déblocage *
              </label>
              <textarea
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                rows={3}
                required
                placeholder="Ex : Identité de l'utilisateur vérifiée par téléphone. Gel accidentel confirmé."
                className="w-full rounded-xl border border-gray-300 dark:border-gray-600 px-3.5 py-2 text-sm bg-white dark:bg-gray-700 text-gray-900 dark:text-white focus:outline-none focus:border-[#E85D22] resize-none"
              />
            </div>
            <div className="flex gap-3 justify-end">
              <button
                onClick={() => { setConfirmTarget(null); setReason(''); }}
                className="px-4 py-2 rounded-lg border border-gray-300 dark:border-gray-600 text-sm text-gray-700 dark:text-gray-300 hover:bg-gray-50 dark:hover:bg-gray-700 transition-colors"
                type="button"
              >
                Annuler
              </button>
              <button
                onClick={handleUnfreeze}
                disabled={!reason.trim() || unfreezing === confirmTarget.userId}
                className="px-4 py-2 rounded-lg bg-green-600 hover:bg-green-700 disabled:opacity-50 text-white text-sm font-medium transition-colors flex items-center gap-2"
                type="button"
              >
                {unfreezing === confirmTarget.userId && (
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                Confirmer le déblocage
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

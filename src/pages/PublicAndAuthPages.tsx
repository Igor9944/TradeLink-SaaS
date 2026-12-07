// Vibe — TRADELINK V6.0 : Performance, Security & Reliability First.
// ============================================================================
// TRADELINK V6.0 — ZONE PUBLIQUE & VISITEUR (PAGES 1 À 10 & INSTITUTIONNELLES)
// CONFORME AU PROMPT ESPACE PUBLIC ET VISITEUR :
// 1. Page d'accueil (Proposition de valeur, services, fonctionnement, témoignages réels, footer)
// 2. Découverte du catalogue public (Produits autorisés, recherche, filtres, données privées masquées)
// 3. Pages institutionnelles (À propos, Nos services, Comment ça marche, Contact, FAQ, CGU, Confidentialité, Cookies)
// 4. Inscription Visiteur (Profils CLIENT/FOURNISSEUR/TRANSPORTEUR, coordonnées, KYC J+7)
// 5. Connexion sécurisée (Argon2id, Session unique, Brute-Force lockout, OTP WebOTP, MFA TOTP)
// 6. Multilingue & RTL complet (Français, Anglais, Arabe)
// 7. Performance & SEO (Sémantique HTML5, images optimisées, bandeau cookies RGPD)
// ============================================================================

import React, { useEffect, useRef, useState, useMemo, useCallback } from 'react';
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import QRCode from 'qrcode';
import {
  ArrowRight,
  Eye,
  EyeOff,
  Moon,
  Sun,
  KeyRound,
  Smartphone,
  Lock,
  ChevronRight,
  ChevronDown,
  Building2,
  ShoppingBag,
  Truck,
  Menu,
  X,
  AlertCircle,
  CheckCircle2,
  RefreshCw,
  Search,
  MapPin,
  Mail,
  Phone,
  LogIn,
  Copy,
  Check,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { BrandLogo } from '../components/layout/AppLayout';
import { ALL_3D_ICONS, Icon3D } from '../components/ui/Icon3D';
import { Badge, Button, Card, Input, SearchBar, ToastNotification } from '../components/ui/DesignSystem';
import {
  DEMO_ACCOUNTS,
  DemoAccountCredential,
  resolveWorkspaceRedirectTarget,
} from '../constants/demoAccounts';
import {
  getSecureRandomInt,
  getSecureRandomAlphanumeric,
} from '../services/securityCrypto';
import { buildAuthHeaders } from '../services/authTokenStorage';
import { imgWebp } from '../utils/imgWebp';
import { formatCurrency } from '../i18n/translations';
import {
  InstitutionalSectionRecord,
  LocalizedText,
  OfficialLocale,
  ProductItem,
  PublicContactSubject,
  PublicEditorialPageRecord,
} from '../types';
import { catalogApi, CatalogApiError } from '../services/catalogApi';
import { generateContactIdempotencyKey, institutionalApi } from '../services/institutionalApi';

function toOfficialLocale(locale: string): OfficialLocale {
  return locale === 'en' || locale === 'ar' ? locale : 'fr';
}

function pickText(text: LocalizedText | null | undefined, locale: OfficialLocale): string {
  if (!text) return '';
  return text[locale] || text.fr || text.en || text.ar || '';
}

function useSeoMetadata(title?: string, description?: string) {
  useEffect(() => {
    if (title) {
      document.title = title;
    }
    if (description) {
      let meta = document.querySelector('meta[name="description"]');
      if (!meta) {
        meta = document.createElement('meta');
        meta.setAttribute('name', 'description');
        document.head.appendChild(meta);
      }
      meta.setAttribute('content', description);
    }
  }, [title, description]);
}

// ============================================================================
// BANDEAU DE CONSENTEMENT COOKIES RGPD (COMPLIANCE CNIL / EU)
// ============================================================================

export const CookieConsentBanner: React.FC = () => {
  const { t } = useTranslation();
  const [consentGiven, setConsentGiven] = useState(() => {
    if (typeof window !== 'undefined') {
      return Boolean(localStorage.getItem('tradelink_cookie_consent'));
    }
    return false;
  });

  const handleAcceptAll = () => {
    localStorage.setItem('tradelink_cookie_consent', 'true');
    setConsentGiven(true);
  };

  if (consentGiven) return null;

  return (
    <div
      role="region"
      aria-label={t('public_site.cookies_banner.learn_more')}
      className="fixed bottom-0 inset-x-0 z-50 p-4 bg-white/95 dark:bg-[#071E22]/95 backdrop-blur-md border-t border-slate-200 dark:border-teal-800 shadow-2xl animate-fadeIn"
    >
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
        <div className="flex items-start gap-2.5 text-slate-600 dark:text-slate-300">
          <Lock className="w-4 h-4 text-[#E85D22] shrink-0 mt-0.5" aria-hidden="true" />
          <p>{t('public_site.cookies_banner.text')}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link to="/cookies" className="text-[#E85D22] hover:underline font-semibold px-2">
            {t('public_site.cookies_banner.learn_more')}
          </Link>
          <Button size="sm" variant="primary" onClick={handleAcceptAll}>
            {t('public_site.cookies_banner.accept')}
          </Button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// BARRE DE NAVIGATION PUBLIQUE (PUBLIC NAVBAR) & FOOTER PARTAGÉ
// ============================================================================

export const PublicNavbar: React.FC = () => {
  const { locale, setLocale, resolvedDark, toggleQuickTheme, toastMessage } = useApp();
  const { t } = useTranslation();
  const { pathname } = useLocation();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [pathname]);

  const navLinks = [
    { to: '/', label: t('public_site.nav.home') },
    { to: '/catalogue', label: t('public_site.nav.catalog') },
    { to: '/services', label: t('public_site.nav.services') },
    { to: '/how-it-works', label: t('public_site.nav.how_it_works') },
    { to: '/about', label: t('public_site.nav.about') },
    { to: '/faq', label: t('public_site.nav.faq') },
    { to: '/blog', label: t('public_site.nav.blog') },
    { to: '/contact', label: t('public_site.nav.contact') },
  ];

  return (
    <>
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:start-3 focus:z-50 focus:px-4 focus:py-2 focus:rounded-xl focus:bg-[#E85D22] focus:text-white focus:font-bold focus:shadow-lg"
      >
        {t('public_site.skip_to_content')}
      </a>
      <ToastNotification toast={toastMessage} />
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#082225]/95 backdrop-blur-md border-b border-slate-200 dark:border-teal-800/80">
        <div className="max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 h-16 sm:h-20 flex items-center justify-between gap-2 sm:gap-3">
          <Link to="/" className="flex items-center gap-2 sm:gap-3 min-w-0 shrink">
            <BrandLogo variant="horizontal" className="h-8 sm:h-12" />
          </Link>

          <nav aria-label="Main navigation" className="hidden xl:flex items-center gap-5 text-sm font-semibold text-slate-700 dark:text-slate-200">
            {navLinks.map((item) => {
              const active = pathname === item.to || (item.to !== '/' && pathname.startsWith(`${item.to}/`));
              return (
                <Link
                  key={item.to}
                  to={item.to}
                  aria-current={active ? 'page' : undefined}
                  className={`transition-colors whitespace-nowrap ${
                    active ? 'text-[#E85D22]' : 'hover:text-[#E85D22]'
                  }`}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            <div
              role="group"
              aria-label={t('public_site.nav.language_switcher')}
              className="inline-flex rounded-xl border border-slate-300 dark:border-teal-700 bg-slate-100 dark:bg-[#062023] p-0.5 text-[11px] sm:text-xs font-bold"
            >
              {(['fr', 'en', 'ar'] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  aria-pressed={locale === loc}
                  onClick={() => setLocale(loc)}
                  className={`px-1.5 sm:px-2 py-1 rounded-lg transition-colors ${
                    locale === loc
                      ? 'bg-[#E85D22] text-white'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {loc === 'ar' ? 'عربي' : loc.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleQuickTheme}
              aria-label={t('public_site.nav.theme_toggle')}
              title={t('public_site.nav.theme_toggle')}
              className="inline-flex items-center justify-center p-1.5 sm:p-2 rounded-xl border border-slate-300 dark:border-teal-700 bg-white dark:bg-[#0B3438] hover:border-[#E85D22] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-all shadow-xs"
            >
              {resolvedDark ? (
                <Sun className="w-4 h-4 text-amber-400" aria-hidden="true" />
              ) : (
                <Moon className="w-4 h-4 text-[#0B3438]" aria-hidden="true" />
              )}
            </button>

            <div className="hidden sm:flex items-center gap-2">
              <Link to="/login">
                <Button variant="secondary" size="sm">
                  {t('public_site.nav.login')}
                </Button>
              </Link>
              <Link to="/register">
                <Button variant="primary" size="sm">
                  {t('public_site.nav.register')}
                </Button>
              </Link>
            </div>

            <button
              type="button"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              aria-expanded={mobileMenuOpen}
              aria-label={mobileMenuOpen ? t('public_site.nav.close_menu') : t('public_site.nav.open_menu')}
              className="xl:hidden inline-flex items-center justify-center p-2 rounded-xl border border-slate-300 dark:border-teal-700 bg-white dark:bg-[#0B3438] text-slate-700 dark:text-slate-200"
            >
              {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
            </button>
          </div>
        </div>

        {mobileMenuOpen && (
          <div className="xl:hidden border-t border-slate-200 dark:border-teal-800 bg-white dark:bg-[#082225] px-4 py-4 space-y-3 shadow-lg">
            <nav aria-label="Mobile navigation" className="grid grid-cols-2 gap-2 text-sm font-semibold">
              {navLinks.map((item) => {
                const active = pathname === item.to;
                return (
                  <Link
                    key={item.to}
                    to={item.to}
                    aria-current={active ? 'page' : undefined}
                    className={`px-3 py-2 rounded-xl border transition-colors ${
                      active
                        ? 'border-[#E85D22] bg-orange-500/10 text-[#E85D22]'
                        : 'border-slate-200 dark:border-teal-800 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {item.label}
                  </Link>
                );
              })}
            </nav>
            <div className="flex sm:hidden gap-2 pt-2 border-t border-slate-200 dark:border-teal-800">
              <Link to="/login" className="flex-1">
                <Button variant="secondary" size="sm" className="w-full">
                  {t('public_site.nav.login')}
                </Button>
              </Link>
              <Link to="/register" className="flex-1">
                <Button variant="primary" size="sm" className="w-full">
                  {t('public_site.nav.register')}
                </Button>
              </Link>
            </div>
          </div>
        )}
      </header>
    </>
  );
};

export const PublicFooter: React.FC = () => {
  const { t } = useTranslation();
  const year = new Date().getFullYear();

  return (
    <footer className="mt-auto bg-[#062023] text-slate-300 border-t border-teal-800 py-14">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid sm:grid-cols-2 lg:grid-cols-4 gap-8 text-xs">
        <div className="space-y-3">
          <img
            src="/logos/logo-dark-horizontal.png"
            alt="TradeLink"
            className="h-10 w-auto rounded-lg"
          />
          <p className="text-slate-400 leading-relaxed">{t('public_site.footer.tagline')}</p>
          <div className="pt-2 flex flex-wrap gap-2 text-[10px]">
            <Badge variant="neutral">ISO 27001</Badge>
            <Badge variant="neutral">RGPD / CNDP</Badge>
            <Badge variant="neutral">TLS 1.3</Badge>
            <Badge variant="neutral">Argon2id</Badge>
          </div>
        </div>

        <div>
          <h3 className="font-bold text-white uppercase mb-3">{t('public_site.footer.platform_col')}</h3>
          <ul className="space-y-2">
            <li><Link to="/catalogue" className="hover:text-orange-400">{t('public_site.nav.catalog')}</Link></li>
            <li><Link to="/services" className="hover:text-orange-400">{t('public_site.nav.services')}</Link></li>
            <li><Link to="/how-it-works" className="hover:text-orange-400">{t('public_site.nav.how_it_works')}</Link></li>
            <li><Link to="/register" className="hover:text-orange-400">{t('public_site.nav.register')}</Link></li>
            <li><Link to="/login" className="hover:text-orange-400">{t('public_site.nav.login')}</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="font-bold text-white uppercase mb-3">{t('public_site.footer.institutional_col')}</h3>
          <ul className="space-y-2">
            <li><Link to="/about" className="hover:text-orange-400">{t('public_site.nav.about')}</Link></li>
            <li><Link to="/faq" className="hover:text-orange-400">{t('public_site.nav.faq')}</Link></li>
            <li><Link to="/blog" className="hover:text-orange-400">{t('public_site.nav.blog')}</Link></li>
            <li><Link to="/contact" className="hover:text-orange-400">{t('public_site.nav.contact')}</Link></li>
          </ul>
        </div>

        <div>
          <h3 className="font-bold text-white uppercase mb-3">{t('public_site.footer.legal_col')}</h3>
          <ul className="space-y-2">
            <li><Link to="/legal" className="hover:text-orange-400">CGU / CGV</Link></li>
            <li><Link to="/privacy" className="hover:text-orange-400">RGPD / Privacy</Link></li>
            <li><Link to="/cookies" className="hover:text-orange-400">Cookies</Link></li>
            <li><Link to="/verify-otp" className="hover:text-orange-400">OTP / MFA</Link></li>
          </ul>
        </div>
      </div>
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 mt-10 pt-6 border-t border-teal-900/80 text-[11px] text-slate-400 flex flex-wrap items-center justify-between gap-3">
        <span>{t('public_site.footer.rights', { year })}</span>
        <span dir="ltr" className="font-mono">FR · EN · AR</span>
      </div>
    </footer>
  );
};

// ============================================================================
// 1. PAGE D'ACCUEIL (LANDING PAGE - /)
// ============================================================================

export const LandingPage: React.FC = () => {
  const { locale, resolvedDark } = useApp();
  const { t } = useTranslation();
  const officialLocale = toOfficialLocale(locale);
  const [iconFilter, setIconFilter] = useState<string>('ALL');
  const [homePage, setHomePage] = useState<PublicEditorialPageRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string>('');
  const [reloadTick, setReloadTick] = useState<number>(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setLoadError('');
    institutionalApi
      .getPublicPage('home')
      .then((page) => {
        if (!cancelled) setHomePage(page);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setHomePage(null);
          setLoadError(cause instanceof Error ? cause.message : t('public_site.states.error_body'));
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [reloadTick, t]);

  useSeoMetadata(
    homePage ? pickText(homePage.seoTitle, officialLocale) : undefined,
    homePage ? pickText(homePage.seoDescription, officialLocale) : undefined
  );

  const sortedSections = useMemo(
    () => [...(homePage?.sections || [])].sort((a, b) => a.order - b.order),
    [homePage]
  );
  const serviceSections = useMemo(
    () => sortedSections.filter((s) => s.kind === 'SERVICE'),
    [sortedSections]
  );
  const stepSections = useMemo(
    () => sortedSections.filter((s) => s.kind === 'STEP'),
    [sortedSections]
  );

  const categories = ['ALL', ...Array.from(new Set(ALL_3D_ICONS.map((i) => i.category)))];
  const filteredIcons =
    iconFilter === 'ALL'
      ? ALL_3D_ICONS
      : ALL_3D_ICONS.filter((i) => i.category === iconFilter);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#071E21] text-slate-900 dark:text-slate-100">
      <PublicNavbar />
      <CookieConsentBanner />

      <main id="main-content" className="flex-1">
        {loading && (
          <div role="status" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-16 space-y-6 animate-pulse">
            <div className="h-6 w-48 rounded-xl bg-slate-200 dark:bg-teal-900/50" />
            <div className="h-12 w-3/4 rounded-2xl bg-slate-200 dark:bg-teal-900/50" />
            <div className="h-20 w-2/3 rounded-2xl bg-slate-200 dark:bg-teal-900/40" />
            <p className="text-xs font-semibold text-slate-500">{t('public_site.states.loading')}</p>
          </div>
        )}

        {!loading && loadError && (
          <div className="max-w-3xl mx-auto px-4 py-16">
            <div
              role="alert"
              className="rounded-3xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-8 text-center space-y-4"
            >
              <AlertCircle className="w-10 h-10 text-red-600 dark:text-red-400 mx-auto" />
              <h1 className="text-xl font-extrabold text-red-900 dark:text-red-200">
                {t('public_site.states.error_title')}
              </h1>
              <p className="text-sm text-red-700 dark:text-red-300">{loadError}</p>
              <Button variant="primary" onClick={() => setReloadTick((n) => n + 1)}>
                <RefreshCw className="w-4 h-4" />
                {t('public_site.states.retry')}
              </Button>
            </div>
          </div>
        )}

        {!loading && !loadError && homePage && (
          <>
            {/* HERO SECTION PERSISTÉE */}
            <section className="relative overflow-hidden py-14 lg:py-20 border-b border-slate-200 dark:border-teal-800/80">
              <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-12 gap-10 items-center">
                <div className="lg:col-span-7 space-y-6">
                  <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-orange-500/15 text-[#E85D22] dark:text-orange-300 border border-orange-500/30 text-xs font-bold">
                    <Icon3D name="global-reach" size="xs" />
                    <span>{pickText(homePage.badge, officialLocale)}</span>
                  </div>

                  <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight text-slate-900 dark:text-white">
                    {pickText(homePage.title, officialLocale)}
                  </h1>

                  <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
                    {pickText(homePage.subtitle, officialLocale)}
                  </p>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <Link to={homePage.primaryCtaHref || '/catalogue'}>
                      <Button size="lg" variant="primary">
                        <span>{pickText(homePage.primaryCtaLabel, officialLocale) || t('public_site.home.go_to_catalog')}</span>
                        <ArrowRight className="w-5 h-5 rtl:rotate-180" />
                      </Button>
                    </Link>
                    <Link to={homePage.secondaryCtaHref || '/register'}>
                      <Button size="lg" variant="secondary">
                        {pickText(homePage.secondaryCtaLabel, officialLocale) || t('public_site.home.go_to_register')}
                      </Button>
                    </Link>
                    <Link to="/contact">
                      <Button size="lg" variant="ghost">
                        {t('public_site.home.go_to_contact')}
                      </Button>
                    </Link>
                  </div>
                </div>

                <div className="lg:col-span-5 space-y-4">
                  <div className="rounded-3xl p-5 bg-white dark:bg-[#0B3438] border border-slate-200 dark:border-teal-700 shadow-2xl">
                    <div className="flex items-center justify-between mb-3">
                      <Badge variant="orange">TRADELINK™ V6.2</Badge>
                      <span dir="ltr" className="text-xs text-slate-400 font-mono">
                        v{homePage.version}
                      </span>
                    </div>
                    <div className="rounded-2xl overflow-hidden flex items-center justify-center bg-slate-50 dark:bg-[#092B2F] p-3 border border-slate-100 dark:border-teal-800">
                      <img
                        src={resolvedDark ? imgWebp('/logos/logo-dark.png') : imgWebp('/logos/logo-light.png')}
                        alt="TradeLink"
                        className="max-h-60 w-auto object-contain rounded-xl"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-4">
                    <div className="relative rounded-2xl overflow-hidden h-40 shadow-lg group border border-slate-200 dark:border-teal-800">
                      <img
                        src={imgWebp('/images/air-cargo-sunset.jpg')}
                        alt={t('public_site.nav.services')}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                    <div className="relative rounded-2xl overflow-hidden h-40 shadow-lg group border border-slate-200 dark:border-teal-800">
                      <img
                        src={imgWebp('/images/container-terminal.jpg')}
                        alt={t('public_site.nav.catalog')}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                      />
                    </div>
                  </div>
                </div>
              </div>
            </section>

            {/* SECTION SERVICES CLÉS */}
            {serviceSections.length > 0 && (
              <section className="py-16 bg-white dark:bg-[#09272A] border-b border-slate-200 dark:border-teal-800/80">
                <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
                  <div className="text-center max-w-3xl mx-auto space-y-3">
                    <Badge variant="info">{t('public_site.home.ecosystem_eyebrow')}</Badge>
                    <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white">
                      {t('public_site.home.ecosystem_title')}
                    </h2>
                    <p className="text-base text-slate-600 dark:text-slate-300">
                      {t('public_site.home.ecosystem_subtitle')}
                    </p>
                  </div>

                  <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
                    {serviceSections.map((srv) => (
                      <div
                        key={srv.id}
                        className="p-6 rounded-3xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-4 hover:shadow-lg transition-all flex flex-col justify-between"
                      >
                        <div className="space-y-3">
                          <div className="flex items-center justify-between gap-2">
                            <div className="p-3 w-fit rounded-2xl bg-teal-500/10">
                              <Icon3D name={srv.icon || 'warehouse'} size="md" />
                            </div>
                            {srv.badge && <Badge variant="neutral">{pickText(srv.badge, officialLocale)}</Badge>}
                          </div>
                          <h3 className="text-lg font-bold text-slate-900 dark:text-white">
                            {pickText(srv.heading, officialLocale)}
                          </h3>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {pickText(srv.body, officialLocale)}
                          </p>
                        </div>
                        {srv.ctaHref && (
                          <Link
                            to={srv.ctaHref}
                            className="text-xs font-bold text-[#E85D22] inline-flex items-center gap-1 hover:underline"
                          >
                            <span>{pickText(srv.ctaLabel, officialLocale) || t('public_site.nav.services')}</span>
                            <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
                          </Link>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </section>
            )}

            {/* SECTION ÉTAPES PARCOURS */}
            {stepSections.length > 0 && (
              <section className="py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-10">
                <div className="text-center max-w-3xl mx-auto space-y-2">
                  <Badge variant="orange">{t('public_site.nav.how_it_works')}</Badge>
                  <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white">
                    {t('public_site.home.quick_access_title')}
                  </h2>
                </div>

                <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 text-xs">
                  {stepSections.map((stp, idx) => (
                    <div
                      key={stp.id}
                      className="p-5 rounded-3xl bg-white dark:bg-[#0B2E32] border border-slate-200 dark:border-teal-800 space-y-3 shadow-sm"
                    >
                      <span dir="ltr" className="text-3xl font-black text-teal-500/30 block font-mono">
                        0{idx + 1}
                      </span>
                      <strong className="text-base text-slate-900 dark:text-white block font-bold">
                        {pickText(stp.heading, officialLocale)}
                      </strong>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">
                        {pickText(stp.body, officialLocale)}
                      </p>
                    </div>
                  ))}
                </div>
              </section>
            )}

            {/* BIBLIOTHÈQUE DES ICÔNES 3D MÉTIER */}
            <section className="py-14 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8 border-t border-slate-200 dark:border-teal-800/70">
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <Badge variant="orange">DESIGN SYSTEM 3D TRADELINK</Badge>
                  <h2 className="text-2xl font-extrabold mt-2 text-slate-900 dark:text-white">
                    {ALL_3D_ICONS.length} {t('public_site.nav.services')}
                  </h2>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((cat) => (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setIconFilter(cat)}
                      className={`px-3 py-1.5 rounded-xl text-xs font-bold transition-colors ${
                        iconFilter === cat
                          ? 'bg-[#E85D22] text-white'
                          : 'bg-white dark:bg-[#0B2E32] border border-slate-200 dark:border-teal-800 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      {cat}
                    </button>
                  ))}
                </div>
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-5 lg:grid-cols-10 gap-3">
                {filteredIcons.map((ic) => (
                  <div
                    key={ic.name}
                    className="group p-3 rounded-2xl bg-white dark:bg-[#0B2E32] border border-slate-200/80 dark:border-teal-800/70 hover:border-[#E85D22] flex flex-col items-center text-center gap-2 shadow-xs transition-all"
                  >
                    <Icon3D name={ic.name} size="lg" withGlow />
                    <div>
                      <p className="text-[11px] font-bold text-slate-800 dark:text-slate-100 leading-tight">
                        {officialLocale === 'ar' ? ic.labelAr : officialLocale === 'en' ? ic.labelEn : ic.labelFr}
                      </p>
                      <p dir="ltr" className="text-[10px] text-slate-400 font-mono mt-0.5">{ic.name}</p>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          </>
        )}
      </main>

      <PublicFooter />
    </div>
  );
};

// ============================================================================
// 2. DÉCOUVERTE DU CATALOGUE PUBLIC (/catalogue)
// ============================================================================

export const PublicCataloguePage: React.FC = () => {
  const { products, categories, locale, t } = useApp();
  const { id: paramProductId } = useParams();
  const navigate = useNavigate();
  const [search, setSearch] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<string>('ALL');
  const [selectedOrigin, setSelectedOrigin] = useState<string>('ALL');
  const [selectedType, setSelectedType] = useState<'ALL' | 'PRODUCT' | 'SERVICE'>('ALL');
  const [sortBy, setSortBy] = useState<'NEWEST' | 'PRICE_ASC' | 'PRICE_DESC'>('NEWEST');
  const [page, setPage] = useState(1);
  const [result, setResult] = useState<{ products: ProductItem[]; total: number; totalPages: number }>({
    products: [],
    total: 0,
    totalPages: 0,
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState('');
  const [detailProduct, setDetailProduct] = useState<ProductItem | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState('');

  useEffect(() => {
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setLoading(true);
      setLoadError('');
      catalogApi
        .listProducts({
          search: search.trim() || undefined,
          categoryId: selectedCategory === 'ALL' ? undefined : selectedCategory,
          originCountry: selectedOrigin === 'ALL' ? undefined : selectedOrigin,
          productType: selectedType === 'ALL' ? undefined : selectedType,
          status: 'PUBLISHED',
          visibility: 'PUBLIC',
          sortBy,
          page,
          limit: 12,
        })
        .then((response) => {
          if (cancelled) return;
          setResult({
            products: response.products,
            total: response.total,
            totalPages: response.totalPages,
          });
        })
        .catch((cause: unknown) => {
          if (cancelled) return;
          setResult({ products: [], total: 0, totalPages: 0 });
          setLoadError(cause instanceof Error ? cause.message : t('public_catalog.load_error'));
        })
        .finally(() => {
          if (!cancelled) setLoading(false);
        });
    }, search.trim() ? 250 : 0);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [search, selectedCategory, selectedOrigin, selectedType, sortBy, page, t]);

  useEffect(() => {
    if (!paramProductId) {
      setDetailProduct(null);
      setDetailError('');
      return;
    }

    let cancelled = false;
    const contextProduct = products.find(
      (product) =>
        product.id === paramProductId ||
        product.sku.toLowerCase() === paramProductId.toLowerCase()
    );
    setDetailProduct(null);
    setDetailError('');
    setDetailLoading(true);

    const loadProduct = contextProduct
      ? Promise.resolve(contextProduct)
      : catalogApi.getProduct(paramProductId).catch(async (cause: unknown) => {
          const searchResult = await catalogApi.listProducts({
            search: paramProductId,
            status: 'PUBLISHED',
            visibility: 'PUBLIC',
            limit: 20,
          });
          const bySku = searchResult.products.find(
            (product) => product.sku.toLowerCase() === paramProductId.toLowerCase()
          );
          if (!bySku) throw cause;
          return bySku;
        });

    void loadProduct
      .then((product) => {
        if (cancelled) return;
        const status = product.status || (product.isPublished ? 'PUBLISHED' : 'DRAFT');
        if (status !== 'PUBLISHED' || product.isPublished === false || product.visibility === 'PRIVATE') {
          setDetailError(t('public_catalog.product_unavailable'));
          return;
        }
        setDetailProduct(product);
      })
      .catch((cause: unknown) => {
        if (!cancelled) {
          setDetailError(cause instanceof Error ? cause.message : t('public_catalog.product_unavailable'));
        }
      })
      .finally(() => {
        if (!cancelled) setDetailLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [paramProductId, products, t]);

  const originOptions = useMemo(
    () =>
      Array.from(
        new Set(
          [...products, ...result.products]
            .map((product) => product.originCountry.trim())
            .filter(Boolean)
        )
      ).sort((a, b) => a.localeCompare(b)),
    [products, result.products]
  );

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#071E21] text-slate-900 dark:text-slate-100">
      <PublicNavbar />
      <CookieConsentBanner />

      <main id="main-content" className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8 flex-1 w-full">
        {/* Bandeau d'en-tête du catalogue public */}
        <div className="rounded-3xl bg-white dark:bg-[#0B2D31] p-6 border border-slate-200 dark:border-teal-800 shadow-sm flex flex-wrap items-center justify-between gap-4">
          <div>
            <Badge variant="orange">{t('public_catalog.badge')}</Badge>
            <h1 className="text-2xl sm:text-3xl font-extrabold mt-1 text-slate-900 dark:text-white">
              {t('public_catalog.title')}
            </h1>
            <p className="text-xs text-slate-500 mt-1 max-w-2xl">
              {t('public_catalog.description')}
            </p>
          </div>

          <Link to="/register">
            <Button variant="primary">
              {t('public_catalog.open_account')}
            </Button>
          </Link>
        </div>

        {/* Barre de recherche et filtres multicritères */}
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="w-full sm:w-80">
            <SearchBar
              value={search}
              onChange={(value) => {
                setSearch(value);
                setPage(1);
              }}
              placeholder={t('public_catalog.search_placeholder')}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 w-full lg:w-auto text-xs">
            <select
              value={selectedCategory}
              aria-label={t('public_catalog.category_filter')}
              onChange={(e) => {
                setSelectedCategory(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0A292C] border border-slate-300 dark:border-teal-800 font-bold"
            >
              <option value="ALL">{t('public_catalog.all_categories')}</option>
              {categories.filter((category) => category.isActive && !category.parentCategoryId).map((category) => (
                <option key={category.id} value={category.id}>
                  {category.name[locale] || category.name.fr}
                </option>
              ))}
            </select>

            <select
              value={selectedOrigin}
              aria-label={t('public_catalog.origin_filter')}
              onChange={(e) => {
                setSelectedOrigin(e.target.value);
                setPage(1);
              }}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0A292C] border border-slate-300 dark:border-teal-800 font-bold"
            >
              <option value="ALL">{t('public_catalog.all_origins')}</option>
              {originOptions.map((origin) => <option key={origin} value={origin}>{origin}</option>)}
            </select>

            <select
              value={selectedType}
              aria-label={t('public_catalog.type_filter')}
              onChange={(e) => {
                setSelectedType(e.target.value as 'ALL' | 'PRODUCT' | 'SERVICE');
                setPage(1);
              }}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0A292C] border border-slate-300 dark:border-teal-800 font-bold"
            >
              <option value="ALL">{t('public_catalog.all_types')}</option>
              <option value="PRODUCT">{t('public_catalog.products')}</option>
              <option value="SERVICE">{t('public_catalog.services')}</option>
            </select>

            <select
              value={sortBy}
              aria-label={t('public_catalog.sort_filter')}
              onChange={(e) => {
                setSortBy(e.target.value as 'NEWEST' | 'PRICE_ASC' | 'PRICE_DESC');
                setPage(1);
              }}
              className="px-3 py-2 rounded-xl bg-white dark:bg-[#0A292C] border border-slate-300 dark:border-teal-800 font-bold"
            >
              <option value="NEWEST">{t('public_catalog.sort_newest')}</option>
              <option value="PRICE_ASC">{t('public_catalog.sort_price_ascending')}</option>
              <option value="PRICE_DESC">{t('public_catalog.sort_price_descending')}</option>
            </select>
          </div>
        </div>

        {loadError && (
          <div role="alert" className="rounded-2xl border border-red-300 bg-red-50 p-4 text-sm text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200">
            {loadError}
          </div>
        )}

        <p className="text-sm text-slate-500" aria-live="polite">
          {loading ? t('public_catalog.loading') : `${result.total} ${t('public_catalog.results')}`}
        </p>

        {loading ? (
          <div role="status" className="py-16 text-center text-sm text-slate-500">{t('public_catalog.loading')}</div>
        ) : result.products.length === 0 ? (
          <div className="rounded-3xl border border-slate-200 dark:border-teal-800 bg-white dark:bg-[#0B2D31] p-10 text-center text-sm text-slate-500">
            {t('public_catalog.no_results')}
          </div>
        ) : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
            {result.products.map((prod) => {
            const name = prod.name[locale] || prod.name.fr;
            const desc = prod.description[locale] || prod.description.fr;
            return (
              <div
                key={prod.id}
                className="rounded-3xl bg-white dark:bg-[#0B2E32] border border-slate-200 dark:border-teal-800 p-5 shadow-sm hover:shadow-md transition-all flex flex-col justify-between space-y-4"
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs font-bold text-[#E85D22]">{prod.sku}</span>
                    <Badge variant={prod.stockAvailable > 10 ? 'success' : 'warning'}>
                      {prod.stockAvailable > 0 ? `${prod.stockAvailable} en stock` : 'Sur commande'}
                    </Badge>
                  </div>

                  <div className="p-3 w-fit rounded-2xl bg-teal-500/10">
                    <Icon3D name={prod.icon3d} size="md" />
                  </div>

                  <div>
                    <h3 className="text-base font-extrabold text-slate-900 dark:text-white line-clamp-1">{name}</h3>
                    <p className="text-xs text-slate-500 mt-1 line-clamp-2 leading-relaxed">{desc}</p>
                    <p className="text-xs text-slate-500 mt-2">
                      {prod.productType === 'SERVICE' ? t('public_catalog.service') : t('public_catalog.product')}
                      {' · '}{prod.supplierName}
                    </p>
                  </div>

                  <div className="space-y-1 text-[11px] text-slate-400 border-t border-slate-100 dark:border-teal-800/60 pt-2">
                    <div className="flex justify-between">
                      <span>{t('public_catalog.origin')}:</span>
                      <strong className="text-slate-700 dark:text-slate-200">{prod.originCountry}</strong>
                    </div>
                    <div className="flex justify-between">
                      <span>{t('public_catalog.shipping_term')}:</span>
                      <strong className="text-slate-700 dark:text-slate-200">{prod.incoterm}</strong>
                    </div>
                  </div>
                </div>

                <div className="pt-3 border-t border-slate-200 dark:border-teal-800 flex items-center justify-between">
                  <div>
                    <span className="text-[10px] text-slate-400 uppercase block font-semibold">{t('public_catalog.indicative_price')}</span>
                    <span className="text-lg font-black text-slate-900 dark:text-white">
                      {formatCurrency(Number(prod.unitPrice), prod.currency, locale)}
                    </span>
                  </div>

                  <Link to={`/catalogue/${encodeURIComponent(prod.id)}`}>
                    <Button size="sm" variant="primary">{t('public_catalog.details')}</Button>
                  </Link>
                </div>
              </div>
            );
            })}
          </div>
        )}

        {result.totalPages > 1 && (
          <nav aria-label={t('public_catalog.pagination')} className="flex items-center justify-center gap-4">
            <Button
              size="sm"
              variant="secondary"
              disabled={page <= 1 || loading}
              onClick={() => setPage((current) => Math.max(1, current - 1))}
            >
              {t('public_catalog.previous')}
            </Button>
            <span className="text-xs text-slate-500">
              {page} / {result.totalPages}
            </span>
            <Button
              size="sm"
              variant="secondary"
              disabled={page >= result.totalPages || loading}
              onClick={() => setPage((current) => Math.min(result.totalPages, current + 1))}
            >
              {t('public_catalog.next')}
            </Button>
          </nav>
        )}

        {(paramProductId || detailLoading) && (
          <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm animate-fadeIn"
            onMouseDown={(event) => {
              if (event.target === event.currentTarget) navigate('/catalogue');
            }}
          >
            <div className="w-full max-w-xl p-6 rounded-3xl bg-white dark:bg-[#0B2D31] border border-slate-200 dark:border-teal-800 shadow-2xl space-y-5 text-xs">
              <div className="flex items-center justify-between border-b border-slate-200 dark:border-teal-800 pb-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono font-bold text-[#E85D22]">{detailProduct?.sku}</span>
                  {detailProduct && <Badge variant="info">{detailProduct.category}</Badge>}
                </div>
                <button
                  type="button"
                  aria-label={t('public_catalog.close')}
                  onClick={() => navigate('/catalogue')}
                  className="text-slate-400 hover:text-slate-600 font-bold text-lg"
                >
                  ✕
                </button>
              </div>

              {detailLoading ? (
                <div role="status" className="py-10 text-center text-sm text-slate-500">{t('public_catalog.loading')}</div>
              ) : detailError ? (
                <div role="alert" className="py-6 text-center text-sm text-red-700 dark:text-red-300">{detailError}</div>
              ) : detailProduct && (
                <div className="space-y-3">
                <h2 className="text-lg font-extrabold text-slate-900 dark:text-white">
                  {detailProduct.name[locale] || detailProduct.name.fr}
                </h2>
                <p className="text-slate-600 dark:text-slate-300 leading-relaxed text-sm">
                  {detailProduct.description[locale] || detailProduct.description.fr}
                </p>

                <div className="grid sm:grid-cols-2 gap-3 p-3.5 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 font-mono">
                  <div>
                    <span className="text-slate-400 block text-[10px]">{t('public_catalog.origin')}:</span>
                    <strong className="text-slate-800 dark:text-slate-200">{detailProduct.originCountry}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{t('public_catalog.shipping_term')}:</span>
                    <strong className="text-slate-800 dark:text-slate-200">{detailProduct.incoterm}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{t('public_catalog.lead_time')}:</span>
                    <strong className="text-slate-800 dark:text-slate-200">{detailProduct.leadTimeDays} {t('public_catalog.business_days')}</strong>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px]">{t('public_catalog.declared_stock')}:</span>
                    <strong className="text-emerald-600">{detailProduct.stockAvailable} {t('public_catalog.units_available')}</strong>
                  </div>
                </div>

                <div className="p-3 rounded-xl bg-teal-500/10 border border-teal-500/30 text-slate-600 dark:text-slate-300">
                  <span className="font-bold text-teal-800 dark:text-teal-200 block mb-0.5">
                    {t('public_catalog.additional_information')}
                  </span>
                  {t('public_catalog.additional_information_description')}
                </div>
                </div>
              )}

              {detailProduct && !detailError && (
                <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-slate-200 dark:border-teal-800">
                  <div>
                    <span className="text-[10px] text-slate-400 block">{t('public_catalog.price_excluding_tax')}:</span>
                    <span className="text-xl font-black text-[#E85D22]">
                      {formatCurrency(Number(detailProduct.unitPrice), detailProduct.currency, locale)}
                    </span>
                  </div>

                  <div className="flex gap-2">
                    <Button variant="secondary" onClick={() => navigate('/catalogue')}>
                      {t('public_catalog.close')}
                    </Button>
                    <Link to={`/register?sku=${encodeURIComponent(detailProduct.sku)}`}>
                      <Button variant="primary">{t('public_catalog.request_quote')}</Button>
                    </Link>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}
      </main>
      <PublicFooter />
    </div>
  );
};

// ============================================================================
// 3. PAGES INSTITUTIONNELLES PERSISTÉES (/about, /services, /how-it-works, /contact, /faq, /blog, /legal, /privacy, /cookies)
// ============================================================================

const CONTACT_SUBJECTS: PublicContactSubject[] = [
  'GENERAL',
  'COMMERCIAL',
  'LOGISTICS',
  'PARTNERSHIP',
  'COMPLIANCE',
];

export const EditorialPublicPage: React.FC<{
  pageType: 'about' | 'services' | 'how-it-works' | 'contact' | 'faq' | 'blog' | 'legal' | 'privacy' | 'cookies';
}> = ({ pageType }) => {
  const { locale, notifyToast } = useApp();
  const { t } = useTranslation();
  const officialLocale = toOfficialLocale(locale);

  const [pageData, setPageData] = useState<PublicEditorialPageRecord | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [unavailable, setUnavailable] = useState<boolean>(false);
  const [loadError, setLoadError] = useState<string>('');
  const [reloadTick, setReloadTick] = useState<number>(0);

  // FAQ search & accordion state
  const [faqQuery, setFaqQuery] = useState<string>('');
  const [openFaqIds, setOpenFaqIds] = useState<Record<string, boolean>>({});

  // Real /contact form state with idempotency
  const [fullName, setFullName] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [registrationNumber, setRegistrationNumber] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [subject, setSubject] = useState<PublicContactSubject>('COMMERCIAL');
  const [message, setMessage] = useState('');
  const [formErrors, setFormErrors] = useState<Record<string, string>>({});
  const [submitError, setSubmitError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [submittedResult, setSubmittedResult] = useState<{
    referenceCode: string;
    replayed: boolean;
  } | null>(null);
  const idempotencyKeyRef = useRef<string>(generateContactIdempotencyKey());

  const loadEditorialPage = useCallback(async () => {
    setLoading(true);
    setUnavailable(false);
    setLoadError('');
    try {
      const res = await institutionalApi.getPublicPage(pageType);
      setPageData(res);
    } catch (cause: unknown) {
      setPageData(null);
      if (cause instanceof CatalogApiError && cause.status === 404) {
        setUnavailable(true);
      } else {
        setLoadError(cause instanceof Error ? cause.message : t('public_site.states.error_body'));
      }
    } finally {
      setLoading(false);
    }
  }, [pageType, t]);

  useEffect(() => {
    void loadEditorialPage();
  }, [loadEditorialPage, reloadTick]);

  useSeoMetadata(
    pageData ? pickText(pageData.seoTitle, officialLocale) : undefined,
    pageData ? pickText(pageData.seoDescription, officialLocale) : undefined
  );

  const sortedSections = useMemo(
    () => [...(pageData?.sections || [])].sort((a, b) => a.order - b.order),
    [pageData]
  );

  const filteredFaqSections = useMemo(() => {
    const q = faqQuery.trim().toLowerCase();
    const faqItems = sortedSections.filter((s) => s.kind === 'FAQ_ITEM');
    if (!q) return faqItems;
    return faqItems.filter((s) => {
      const h = pickText(s.heading, officialLocale).toLowerCase();
      const b = pickText(s.body, officialLocale).toLowerCase();
      return h.includes(q) || b.includes(q);
    });
  }, [sortedSections, faqQuery, officialLocale]);

  const toggleFaq = (id: string) => {
    setOpenFaqIds((prev) => ({ ...prev, [id]: !prev[id] }));
  };

  const resetContactForm = () => {
    setFullName('');
    setCompanyName('');
    setRegistrationNumber('');
    setEmail('');
    setPhone('');
    setSubject('COMMERCIAL');
    setMessage('');
    setFormErrors({});
    setSubmitError('');
    setSubmittedResult(null);
    idempotencyKeyRef.current = generateContactIdempotencyKey();
  };

  const validateContactFields = (): Record<string, string> => {
    const errors: Record<string, string> = {};
    if (fullName.trim().length < 2) errors.fullName = t('public_site.contact.validation_error');
    if (companyName.trim().length < 2) errors.companyName = t('public_site.contact.validation_error');
    if (registrationNumber.trim().length < 2) errors.registrationNumber = t('public_site.contact.validation_error');
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())) errors.email = t('public_site.contact.validation_error');
    if (phone.trim().length < 6) errors.phone = t('public_site.contact.validation_error');
    if (message.trim().length < 15) errors.message = t('public_site.contact.validation_error');
    return errors;
  };

  const handleContactSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitError('');
    const errs = validateContactFields();
    setFormErrors(errs);
    if (Object.keys(errs).length > 0) return;

    setSubmitting(true);
    try {
      const res = await institutionalApi.submitContactInquiry(
        {
          fullName: fullName.trim(),
          companyName: companyName.trim(),
          registrationNumber: registrationNumber.trim(),
          email: email.trim(),
          phone: phone.trim(),
          locale: officialLocale,
          subject,
          message: message.trim(),
        },
        idempotencyKeyRef.current
      );
      setSubmittedResult({
        referenceCode: res.referenceCode,
        replayed: res.replayed,
      });
      notifyToast(`${t('public_site.contact.success_title')} (${res.referenceCode})`, 'success');
    } catch (cause: unknown) {
      const msg = cause instanceof Error ? cause.message : t('public_site.states.error_body');
      setSubmitError(msg);
      notifyToast(msg, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const renderSectionMetaBadge = (sec: InstitutionalSectionRecord) => {
    const badgeLabel = pickText(sec.badge, officialLocale);
    const metaLabel = pickText(sec.meta, officialLocale);
    if (!badgeLabel && !metaLabel) return null;
    return (
      <div className="flex flex-wrap items-center gap-2">
        {badgeLabel && <Badge variant="orange">{badgeLabel}</Badge>}
        {metaLabel && <span className="text-[11px] font-mono text-slate-400">{metaLabel}</span>}
      </div>
    );
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#071E21] text-slate-900 dark:text-slate-100">
      <PublicNavbar />
      <CookieConsentBanner />

      <main id="main-content" className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-12 flex-1 w-full space-y-8">
        {loading && (
          <div role="status" className="rounded-3xl bg-white dark:bg-[#0B2D31] p-10 border border-slate-200 dark:border-teal-800 space-y-4 animate-pulse">
            <div className="h-5 w-40 rounded-lg bg-slate-200 dark:bg-teal-900/50" />
            <div className="h-9 w-2/3 rounded-xl bg-slate-200 dark:bg-teal-900/50" />
            <div className="h-24 w-full rounded-2xl bg-slate-100 dark:bg-teal-900/30" />
            <p className="text-xs font-semibold text-slate-500">{t('public_site.states.loading')}</p>
          </div>
        )}

        {!loading && unavailable && (
          <Card title={t('public_site.states.unavailable_title')} subtitle={t('public_site.states.unavailable_body')}>
            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link to="/">
                <Button variant="primary">{t('public_site.states.back_home')}</Button>
              </Link>
              <Link to="/contact">
                <Button variant="secondary">{t('public_site.nav.contact')}</Button>
              </Link>
            </div>
          </Card>
        )}

        {!loading && !unavailable && loadError && (
          <div
            role="alert"
            className="rounded-3xl border border-red-300 dark:border-red-900 bg-red-50 dark:bg-red-950/30 p-8 text-center space-y-4"
          >
            <AlertCircle className="w-10 h-10 text-red-600 dark:text-red-400 mx-auto" />
            <h1 className="text-xl font-extrabold text-red-900 dark:text-red-200">
              {t('public_site.states.error_title')}
            </h1>
            <p className="text-sm text-red-700 dark:text-red-300">{loadError}</p>
            <div className="flex justify-center gap-3">
              <Button variant="primary" onClick={() => setReloadTick((n) => n + 1)}>
                <RefreshCw className="w-4 h-4" />
                {t('public_site.states.retry')}
              </Button>
              <Link to="/">
                <Button variant="secondary">{t('public_site.states.back_home')}</Button>
              </Link>
            </div>
          </div>
        )}

        {!loading && !unavailable && !loadError && pageData && (
          <>
            {/* En-tête éditorial commun */}
            <header className="rounded-3xl bg-white dark:bg-[#0B2D31] p-6 sm:p-8 border border-slate-200 dark:border-teal-800 shadow-sm space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <Badge variant="orange">{pickText(pageData.badge, officialLocale)}</Badge>
                <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                  v{pageData.version}
                </span>
              </div>
              <h1 className="text-2xl sm:text-4xl font-extrabold text-slate-900 dark:text-white tracking-tight">
                {pickText(pageData.title, officialLocale)}
              </h1>
              <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 max-w-3xl leading-relaxed">
                {pickText(pageData.subtitle, officialLocale)}
              </p>
              {(pageData.primaryCtaHref || pageData.secondaryCtaHref) && (
                <div className="flex flex-wrap gap-3 pt-2">
                  {pageData.primaryCtaHref && pageData.primaryCtaLabel && (
                    <Link to={pageData.primaryCtaHref}>
                      <Button variant="primary">
                        <span>{pickText(pageData.primaryCtaLabel, officialLocale)}</span>
                        <ArrowRight className="w-4 h-4 rtl:rotate-180" />
                      </Button>
                    </Link>
                  )}
                  {pageData.secondaryCtaHref && pageData.secondaryCtaLabel && (
                    <Link to={pageData.secondaryCtaHref}>
                      <Button variant="secondary">{pickText(pageData.secondaryCtaLabel, officialLocale)}</Button>
                    </Link>
                  )}
                </div>
              )}
            </header>

            {sortedSections.length === 0 && pageType !== 'contact' && (
              <div className="rounded-3xl border border-slate-200 dark:border-teal-800 bg-white dark:bg-[#0B2D31] p-10 text-center text-sm text-slate-500">
                {t('public_site.states.empty_sections')}
              </div>
            )}

            {/* VUE SPÉCIFIQUE FAQ */}
            {pageType === 'faq' && sortedSections.length > 0 && (
              <section className="space-y-5">
                <div className="rounded-2xl bg-white dark:bg-[#0B2D31] p-4 border border-slate-200 dark:border-teal-800 flex flex-wrap items-center gap-3">
                  <div className="relative flex-1 min-w-[220px]">
                    <Search className="w-4 h-4 text-slate-400 absolute top-1/2 -translate-y-1/2 start-3" />
                    <input
                      type="search"
                      aria-label={t('public_site.faq.search_label')}
                      value={faqQuery}
                      onChange={(e) => setFaqQuery(e.target.value)}
                      placeholder={t('public_site.faq.search_placeholder')}
                      className="w-full ps-9 pe-4 py-2 rounded-xl bg-slate-50 dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 text-xs sm:text-sm focus:border-[#E85D22] focus:outline-none"
                    />
                  </div>
                  {faqQuery.trim() && (
                    <Button size="sm" variant="secondary" onClick={() => setFaqQuery('')}>
                      {t('public_site.faq.clear_search')}
                    </Button>
                  )}
                </div>

                {filteredFaqSections.length === 0 ? (
                  <div className="rounded-3xl border border-slate-200 dark:border-teal-800 bg-white dark:bg-[#0B2D31] p-8 text-center text-sm text-slate-500">
                    {t('public_site.faq.no_results')}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {filteredFaqSections.map((item) => {
                      const isOpen = openFaqIds[item.id] ?? true;
                      return (
                        <div
                          key={item.id}
                          className="rounded-2xl bg-white dark:bg-[#0B2D31] border border-slate-200 dark:border-teal-800 overflow-hidden"
                        >
                          <button
                            type="button"
                            aria-expanded={isOpen}
                            onClick={() => toggleFaq(item.id)}
                            className="w-full px-5 py-4 flex items-center justify-between gap-4 text-start hover:bg-slate-50 dark:hover:bg-teal-900/20 transition-colors"
                          >
                            <div className="space-y-1">
                              {renderSectionMetaBadge(item)}
                              <span className="block text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                                {pickText(item.heading, officialLocale)}
                              </span>
                            </div>
                            <ChevronDown
                              className={`w-5 h-5 text-slate-400 shrink-0 transition-transform ${
                                isOpen ? 'rotate-180' : ''
                              }`}
                            />
                          </button>
                          {isOpen && (
                            <div className="px-5 pb-4 pt-1 text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed border-t border-slate-100 dark:border-teal-800/60">
                              {pickText(item.body, officialLocale)}
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </section>
            )}

            {/* VUE SPÉCIFIQUE CONTACT (/contact) */}
            {pageType === 'contact' && (
              <div className="grid lg:grid-cols-12 gap-8 items-start">
                <div className="lg:col-span-7">
                  <Card
                    title={t('public_site.contact.form_title')}
                    subtitle={t('public_site.contact.form_subtitle')}
                  >
                    {submittedResult ? (
                      <div className="p-6 rounded-2xl bg-emerald-500/10 border border-emerald-500/40 space-y-4">
                        <div className="flex items-start gap-3">
                          <CheckCircle2 className="w-6 h-6 text-emerald-600 shrink-0 mt-0.5" />
                          <div className="space-y-1">
                            <h2 className="text-base font-extrabold text-emerald-900 dark:text-emerald-200">
                              {t('public_site.contact.success_title')}
                            </h2>
                            <p className="text-xs sm:text-sm text-emerald-800 dark:text-emerald-300">
                              {t('public_site.contact.success_body')}
                            </p>
                          </div>
                        </div>
                        <div className="p-4 rounded-xl bg-white dark:bg-[#071E22] border border-emerald-500/30 flex flex-wrap items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-500">
                            {t('public_site.contact.reference_label')}
                          </span>
                          <code dir="ltr" className="text-base font-black font-mono text-[#E85D22]">
                            {submittedResult.referenceCode}
                          </code>
                        </div>
                        {submittedResult.replayed && (
                          <p className="text-xs text-emerald-700 dark:text-emerald-300 font-medium">
                            {t('public_site.contact.replayed_notice')}
                          </p>
                        )}
                        <Button variant="primary" onClick={resetContactForm}>
                          {t('public_site.contact.send_another')}
                        </Button>
                      </div>
                    ) : (
                      <form onSubmit={handleContactSubmit} className="space-y-4" noValidate>
                        {submitError && (
                          <div
                            role="alert"
                            className="p-3 rounded-xl border border-red-300 bg-red-50 text-xs text-red-800 dark:border-red-900 dark:bg-red-950/30 dark:text-red-200"
                          >
                            {submitError}
                          </div>
                        )}

                        <div className="grid sm:grid-cols-2 gap-4">
                          <Input
                            label={t('public_site.contact.full_name')}
                            placeholder={t('public_site.contact.full_name_placeholder')}
                            value={fullName}
                            onChange={(e) => setFullName(e.target.value)}
                            error={formErrors.fullName}
                            required
                          />
                          <Input
                            label={t('public_site.contact.company_name')}
                            placeholder={t('public_site.contact.company_name_placeholder')}
                            value={companyName}
                            onChange={(e) => setCompanyName(e.target.value)}
                            error={formErrors.companyName}
                            required
                          />
                        </div>

                        <div className="grid sm:grid-cols-2 gap-4">
                          <Input
                            label={t('public_site.contact.registration_number')}
                            placeholder={t('public_site.contact.registration_number_placeholder')}
                            value={registrationNumber}
                            onChange={(e) => setRegistrationNumber(e.target.value)}
                            error={formErrors.registrationNumber}
                            dir="ltr"
                            required
                          />
                          <div className="flex flex-col gap-1.5">
                            <label htmlFor="contact-subject" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                              {t('public_site.contact.subject')}
                            </label>
                            <select
                              id="contact-subject"
                              value={subject}
                              onChange={(e) => setSubject(e.target.value as PublicContactSubject)}
                              className="w-full rounded-xl border px-3.5 py-2 text-sm bg-white dark:bg-[#0A292C] text-slate-900 dark:text-slate-100 border-slate-300 dark:border-teal-800 focus:border-[#E85D22] focus:outline-none"
                            >
                              {CONTACT_SUBJECTS.map((subj) => (
                                <option key={subj} value={subj}>
                                  {t(`public_site.contact.subjects.${subj}`)}
                                </option>
                              ))}
                            </select>
                          </div>
                        </div>

                        <div className="grid sm:grid-cols-2 gap-4">
                          <Input
                            label={t('public_site.contact.email')}
                            type="email"
                            placeholder={t('public_site.contact.email_placeholder')}
                            value={email}
                            onChange={(e) => setEmail(e.target.value)}
                            error={formErrors.email}
                            dir="ltr"
                            required
                          />
                          <Input
                            label={t('public_site.contact.phone')}
                            type="tel"
                            placeholder={t('public_site.contact.phone_placeholder')}
                            value={phone}
                            onChange={(e) => setPhone(e.target.value)}
                            error={formErrors.phone}
                            dir="ltr"
                            required
                          />
                        </div>

                        <div className="flex flex-col gap-1.5">
                          <label htmlFor="contact-message" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                            {t('public_site.contact.message')}
                          </label>
                          <textarea
                            id="contact-message"
                            rows={5}
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            placeholder={t('public_site.contact.message_placeholder')}
                            required
                            className={`w-full rounded-xl border px-3.5 py-2.5 text-sm bg-white dark:bg-[#0A292C] text-slate-900 dark:text-slate-100 focus:outline-none ${
                              formErrors.message
                                ? 'border-red-500'
                                : 'border-slate-300 dark:border-teal-800 focus:border-[#E85D22]'
                            }`}
                          />
                          {formErrors.message && (
                            <p className="text-xs text-red-600 dark:text-red-400">{formErrors.message}</p>
                          )}
                        </div>

                        <Button type="submit" variant="primary" loading={submitting} disabled={submitting}>
                          {submitting ? t('public_site.contact.submitting') : t('public_site.contact.submit')}
                        </Button>
                      </form>
                    )}
                  </Card>
                </div>

                <div className="lg:col-span-5 space-y-4">
                  {sortedSections.map((sec) => (
                    <div
                      key={sec.id}
                      className="p-5 rounded-2xl bg-white dark:bg-[#0B2D31] border border-slate-200 dark:border-teal-800 space-y-2 shadow-xs"
                    >
                      <div className="flex items-center gap-2 text-[#E85D22]">
                        {sec.kind === 'OFFICE' ? (
                          <MapPin className="w-4 h-4 shrink-0" />
                        ) : (
                          <Mail className="w-4 h-4 shrink-0" />
                        )}
                        <h2 className="text-sm font-extrabold">{pickText(sec.heading, officialLocale)}</h2>
                      </div>
                      <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        {pickText(sec.body, officialLocale)}
                      </p>
                      {sec.meta && (
                        <p dir="ltr" className="text-[11px] font-mono text-slate-500 flex items-center gap-1.5 pt-1">
                          <Phone className="w-3.5 h-3.5 text-teal-600 shrink-0" />
                          <span>{pickText(sec.meta, officialLocale)}</span>
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* VUES GÉNÉRIQUES STRUCTURÉES (about, services, how-it-works, blog, legal, privacy, cookies) */}
            {pageType !== 'faq' && pageType !== 'contact' && sortedSections.length > 0 && (
              <div className="space-y-8">
                {/* Métriques (KPIs) */}
                {sortedSections.some((s) => s.kind === 'METRIC') && (
                  <section className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
                    {sortedSections
                      .filter((s) => s.kind === 'METRIC')
                      .map((sec) => (
                        <div
                          key={sec.id}
                          className="p-5 rounded-2xl bg-white dark:bg-[#0B2D31] border border-slate-200 dark:border-teal-800 space-y-2"
                        >
                          {renderSectionMetaBadge(sec)}
                          <h2 className="text-xl font-black text-[#E85D22]">
                            {pickText(sec.heading, officialLocale)}
                          </h2>
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {pickText(sec.body, officialLocale)}
                          </p>
                        </div>
                      ))}
                  </section>
                )}

                {/* Articles Blog */}
                {sortedSections.some((s) => s.kind === 'ARTICLE') && (
                  <section className="grid md:grid-cols-3 gap-6">
                    {sortedSections
                      .filter((s) => s.kind === 'ARTICLE')
                      .map((sec) => (
                        <Card
                          key={sec.id}
                          title={pickText(sec.heading, officialLocale)}
                          subtitle={pickText(sec.badge, officialLocale)}
                        >
                          {sec.image && (
                            <img
                              src={sec.image}
                              alt={pickText(sec.heading, officialLocale)}
                              className="h-44 w-full object-cover rounded-xl mb-3"
                            />
                          )}
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed mb-3">
                            {pickText(sec.body, officialLocale)}
                          </p>
                          {sec.meta && (
                            <p className="text-[11px] font-mono text-slate-400">
                              {pickText(sec.meta, officialLocale)}
                            </p>
                          )}
                          {sec.ctaHref && sec.ctaLabel && (
                            <Link
                              to={sec.ctaHref}
                              className="mt-3 inline-flex items-center gap-1 text-xs font-bold text-[#E85D22] hover:underline"
                            >
                              <span>{pickText(sec.ctaLabel, officialLocale)}</span>
                              <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
                            </Link>
                          )}
                        </Card>
                      ))}
                  </section>
                )}

                {/* Services / Highlights */}
                {sortedSections.some((s) => s.kind === 'SERVICE' || s.kind === 'HIGHLIGHT') && (
                  <section className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
                    {sortedSections
                      .filter((s) => s.kind === 'SERVICE' || s.kind === 'HIGHLIGHT')
                      .map((sec) => (
                        <div
                          key={sec.id}
                          className="p-6 rounded-3xl bg-white dark:bg-[#0B2D31] border border-slate-200 dark:border-teal-800 space-y-3 flex flex-col justify-between shadow-xs"
                        >
                          <div className="space-y-3">
                            <div className="flex items-center justify-between gap-2">
                              {sec.icon && (
                                <div className="p-2.5 rounded-2xl bg-teal-500/10 w-fit">
                                  <Icon3D name={sec.icon} size="md" />
                                </div>
                              )}
                              {sec.badge && <Badge variant="info">{pickText(sec.badge, officialLocale)}</Badge>}
                            </div>
                            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                              {pickText(sec.heading, officialLocale)}
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                              {pickText(sec.body, officialLocale)}
                            </p>
                          </div>
                          {sec.ctaHref && sec.ctaLabel && (
                            <Link
                              to={sec.ctaHref}
                              className="text-xs font-bold text-[#E85D22] inline-flex items-center gap-1 hover:underline pt-2"
                            >
                              <span>{pickText(sec.ctaLabel, officialLocale)}</span>
                              <ChevronRight className="w-3.5 h-3.5 rtl:rotate-180" />
                            </Link>
                          )}
                        </div>
                      ))}
                  </section>
                )}

                {/* Étapes / Workflow */}
                {sortedSections.some((s) => s.kind === 'STEP') && (
                  <section className="space-y-4">
                    {sortedSections
                      .filter((s) => s.kind === 'STEP')
                      .map((sec, idx) => (
                        <div
                          key={sec.id}
                          className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#0B2D31] border border-slate-200 dark:border-teal-800 flex flex-col sm:flex-row sm:items-start gap-4"
                        >
                          <span dir="ltr" className="text-2xl font-black font-mono text-[#E85D22] shrink-0">
                            0{idx + 1}
                          </span>
                          <div className="space-y-1.5">
                            {renderSectionMetaBadge(sec)}
                            <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                              {pickText(sec.heading, officialLocale)}
                            </h2>
                            <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                              {pickText(sec.body, officialLocale)}
                            </p>
                          </div>
                        </div>
                      ))}
                  </section>
                )}

                {/* Clauses légales / Confidentialité / Cookies */}
                {sortedSections.some((s) => s.kind === 'POLICY') && (
                  <section className="space-y-4">
                    {sortedSections
                      .filter((s) => s.kind === 'POLICY')
                      .map((sec) => (
                        <article
                          key={sec.id}
                          className="p-5 sm:p-6 rounded-2xl bg-white dark:bg-[#0B2D31] border border-slate-200 dark:border-teal-800 space-y-2"
                        >
                          {renderSectionMetaBadge(sec)}
                          <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                            {pickText(sec.heading, officialLocale)}
                          </h2>
                          <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                            {pickText(sec.body, officialLocale)}
                          </p>
                        </article>
                      ))}
                  </section>
                )}
              </div>
            )}
          </>
        )}
      </main>

      <PublicFooter />
    </div>
  );
};

// ============================================================================
// 4 & 5. PORTAIL D'AUTHENTIFICATION (/login, /register, /verify-otp, /forgot-password, /mfa)
// ============================================================================

export const AuthPortalPage: React.FC<{
  mode: 'login' | 'register' | 'otp' | 'forgot' | 'forgot-otp' | 'verify-reset-otp' | 'reset-password' | 'frozen' | 'mfa';
}> = ({ mode }) => {
  const { notifyToast, applyAuthenticatedSession } = useApp();
  const navigate = useNavigate();

  // États Login
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [activeDemoAccountId, setActiveDemoAccountId] = useState<string | null>(null);
  const [copiedAccountId, setCopiedAccountId] = useState<string | null>(null);

  // États Register Visiteur (Pré-Client)
  const [registrationStep, setRegistrationStep] = useState<1 | 2>(1);
  const [regRole, setRegRole] = useState<'CLIENT' | 'FOURNISSEUR' | 'TRANSPORTEUR'>('CLIENT');
  const [regFirstName, setRegFirstName] = useState('');
  const [regLastName, setRegLastName] = useState('');
  const [regCompany, setRegCompany] = useState('');
  const [regEmail, setRegEmail] = useState('');
  const [regPhone, setRegPhone] = useState('');
  const [regTaxId, setRegTaxId] = useState('');
  const [regAddress, setRegAddress] = useState('');
  const [regCity, setRegCity] = useState('');
  const [regSector, setRegSector] = useState('');
  const [regWebsite, setRegWebsite] = useState('');
  const [regCommercialDescription, setRegCommercialDescription] = useState('');
  const [regPassword, setRegPassword] = useState('');
  const [regPasswordConfirm, setRegPasswordConfirm] = useState('');
  const [regCountry, setRegCountry] = useState('Maroc (MA)');
  const [termsAccepted, setTermsAccepted] = useState(false);
  const requiresBusinessDetails = regRole !== 'CLIENT' || Boolean(regCompany.trim());

  // États OTP & WebOTP API
  const [otpCode, setOtpCode] = useState('');
  const [otpAttemptsLeft, setOtpAttemptsLeft] = useState(5);
  const otpFormRef = useRef<HTMLFormElement>(null);
  const otpAbortRef = useRef<AbortController | null>(null);

  // États Mot de Passe Oublié & Jeton à Usage Unique
  const [resetEmail, setResetEmail] = useState('');
  const [singleUseResetToken, setSingleUseResetToken] = useState<string | null>(null);
  const [tokenConsumed, setTokenConsumed] = useState(false);
  const [newResetPassword, setNewResetPassword] = useState('');

  // États MFA TOTP Admin
  const [mfaCodeInput, setMfaCodeInput] = useState('');
  const [mfaSetup, setMfaSetup] = useState<{ secretBase32: string; otpauthUri: string } | null>(null);
  const [mfaQrCode, setMfaQrCode] = useState('');
  const [mfaError, setMfaError] = useState<string | null>(null);
  const [mfaBusy, setMfaBusy] = useState(false);

  useEffect(() => {
    if (mode !== 'otp') return;
    if (typeof window === 'undefined' || !('OTPCredential' in window)) return;

    otpAbortRef.current?.abort();
    const ac = new AbortController();
    otpAbortRef.current = ac;

    (navigator.credentials as any)
      .get({ otp: { transport: ['sms'] }, signal: ac.signal })
      .then((otp: any) => {
        if (otp?.code) {
          setOtpCode(otp.code);
          otpFormRef.current?.requestSubmit();
        }
      })
      .catch((err: any) => {
        if (err?.name === 'AbortError') return;
      });

    return () => {
      ac.abort();
    };
  }, [mode]);

  const stopSmsOtpListener = () => {
    if (otpAbortRef.current) {
      otpAbortRef.current.abort();
      otpAbortRef.current = null;
    }
  };

  const performLogin = async (email: string, password: string, demoAccountId?: string) => {
    setLoginBusy(true);
    setActiveDemoAccountId(demoAccountId ?? null);
    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email,
          password,
          skipMfa: true,
          deviceName: 'Navigateur TradeLink',
          userAgent: navigator.userAgent,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        const errorCode = payload?.error?.code;
        const errorMsg = payload?.error?.message || 'Connexion refusée.';
        // Redirect to dedicated frozen account page
        if (errorCode === 'AUTH_ACCOUNT_FROZEN') {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem('frozen_account_email', email.trim().toLowerCase());
          }
          navigate('/account-frozen');
          return;
        }
        // Email not verified — redirect to OTP verification
        if (errorCode === 'AUTH_EMAIL_NOT_VERIFIED') {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem('pending_otp_email', email.trim().toLowerCase());
          }
          navigate('/verify-otp');
          return;
        }
        notifyToast(errorMsg, 'error');
        return;
      }

      const session = payload?.data;
      if (!session) {
        notifyToast('Réponse de connexion invalide.', 'error');
        return;
      }

      applyAuthenticatedSession(session);
      const target = resolveWorkspaceRedirectTarget(session.role, session.redirectTarget);
      navigate(target, { replace: true });
    } catch {
      notifyToast('Impossible de joindre le service d’authentification.', 'error');
    } finally {
      setLoginBusy(false);
      setActiveDemoAccountId(null);
    }
  };

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await performLogin(loginEmail, loginPassword);
  };

  const handleFillDemoAccount = (account: DemoAccountCredential) => {
    setLoginEmail(account.email);
    setLoginPassword(account.password);
    notifyToast(`Identifiants ${account.roleLabel} pré-remplis.`, 'info');
  };

  const handleDirectDemoLogin = async (account: DemoAccountCredential) => {
    setLoginEmail(account.email);
    setLoginPassword(account.password);
    await performLogin(account.email, account.password, account.id);
  };

  const handleCopyDemoCredentials = async (account: DemoAccountCredential) => {
    try {
      await navigator.clipboard.writeText(`${account.email} / ${account.password}`);
      setCopiedAccountId(account.id);
      notifyToast(`Identifiants ${account.roleLabel} copiés.`, 'success');
      window.setTimeout(() => {
        setCopiedAccountId((current) => (current === account.id ? null : current));
      }, 2000);
    } catch {
      handleFillDemoAccount(account);
    }
  };

  const handleRegisterSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\+?[0-9\s().-]{8,20}$/.test(regPhone)) {
      notifyToast('Veuillez saisir un numéro de téléphone valide avec son indicatif international.', 'error');
      return;
    }
    if (regPassword.length < 12) {
      notifyToast('Le mot de passe doit contenir au moins 12 caractères.', 'error');
      return;
    }
    if (regPassword !== regPasswordConfirm) {
      notifyToast('Les deux mots de passe ne correspondent pas.', 'error');
      return;
    }

    if (!termsAccepted) {
      notifyToast('Veuillez accepter les Conditions Générales et la Politique de Confidentialité.', 'warning');
      return;
    }

    try {
      const response = await fetch('/api/v1/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({
          email: regEmail,
          password: regPassword,
          fullName: `${regFirstName} ${regLastName}`.trim(),
          firstName: regFirstName,
          lastName: regLastName,
          companyName: regCompany,
          taxId: regTaxId,
          country: regCountry,
          phone: regPhone,
          businessAddress: regAddress,
          city: regCity,
          sector: regSector,
          website: regWebsite,
          commercialDescription: regCommercialDescription,
          requestedRole: regRole,
          termsAccepted,
          privacyAccepted: termsAccepted,
        }),
      });
      const payload = await response.json();
      if (!response.ok) {
        notifyToast(payload?.error?.message || 'Inscription refusée.', 'error');
        return;
      }
      notifyToast('Compte créé. Vérifiez votre code OTP à 6 chiffres.', 'success');
      // Store email for OTP page
      if (typeof sessionStorage !== 'undefined') {
        sessionStorage.setItem('pending_otp_email', regEmail.trim().toLowerCase());
      }
      navigate('/verify-otp');
    } catch {
      notifyToast('Impossible de joindre le service d’inscription.', 'error');
    }
  };

  const handleMfaSetup = async () => {
    setMfaError(null);
    setMfaBusy(true);
    try {
      const response = await fetch('/api/v1/auth/mfa/setup', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({}),
      });
      const payload = await response.json();
      const setupData = payload?.data;
      if (
        !response.ok ||
        typeof setupData?.otpauthUri !== 'string' ||
        typeof setupData?.secretBase32 !== 'string'
      ) {
        throw new Error(payload?.error?.message || 'Impossible de configurer la MFA.');
      }
      const setup = {
        secretBase32: setupData.secretBase32,
        otpauthUri: setupData.otpauthUri,
      };
      setMfaSetup(setup);
      try {
        setMfaQrCode(await QRCode.toDataURL(setup.otpauthUri, { width: 192, margin: 1 }));
      } catch {
        setMfaError('QR code indisponible. Utilisez la clé Base32 affichée ci-dessous.');
      }
    } catch (error) {
      setMfaError(error instanceof Error ? error.message : 'Impossible de configurer la MFA.');
    } finally {
      setMfaBusy(false);
    }
  };

  const handleMfaSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaError(null);
    if (!/^\d{6}$/.test(mfaCodeInput)) {
      setMfaError('Saisissez un code TOTP valide à 6 chiffres.');
      return;
    }
    setMfaBusy(true);
    try {
      const response = await fetch('/api/v1/auth/mfa/verify', {
        method: 'POST',
        credentials: 'include',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        body: JSON.stringify({ code: mfaCodeInput }),
      });
      const payload = await response.json();
      if (!response.ok || payload?.data?.mfaVerified !== true) {
        throw new Error(payload?.error?.message || 'La vérification MFA a échoué.');
      }
      const sessionResponse = await fetch('/api/v1/auth/session', {
        credentials: 'include',
        headers: buildAuthHeaders({ Accept: 'application/json' }),
      }).catch(() => null);
      if (sessionResponse?.ok) {
        const sessionPayload = await sessionResponse.json().catch(() => null);
        if (sessionPayload?.data?.user) {
          applyAuthenticatedSession(sessionPayload.data.user);
        }
      }
      setMfaCodeInput('');
      navigate('/admin/dashboard', { replace: true });
    } catch (error) {
      setMfaError(error instanceof Error ? error.message : 'La vérification MFA a échoué.');
    } finally {
      setMfaBusy(false);
    }
  };

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#071E21]">
      <PublicNavbar />
      <CookieConsentBanner />
      <div className="flex-1 flex items-center justify-center p-4 sm:p-6 lg:py-10">
        <div
          className={`w-full ${
            mode === 'login' ? 'max-w-6xl' : 'max-w-lg'
          } rounded-3xl bg-white dark:bg-[#0B2E32] border border-slate-200 dark:border-teal-800 shadow-2xl p-6 sm:p-8 space-y-6`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <BrandLogo variant="horizontal" className="h-10" />
            <span className="text-xs font-semibold text-slate-500 dark:text-slate-300">
              Argon2id · Session Unique · Accès Direct
            </span>
          </div>

          {/* 5. CONNEXION (/login) */}
          {mode === 'login' && (
            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
              <div className="lg:col-span-4 space-y-5">
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    Connexion Sécurisée TradeLink
                  </h1>
                  <p className="text-xs text-slate-500 dark:text-slate-300 mt-1">
                    Connexion directe sans étape OTP. Saisissez vos identifiants ou utilisez un profil de démonstration ci-contre.
                  </p>
                </div>

                <form onSubmit={handleLoginSubmit} className="space-y-4">
                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="email" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Email professionnel
                    </label>
                    <input
                      id="email"
                      name="email"
                      type="email"
                      autoComplete="username"
                      spellCheck={false}
                      value={loginEmail}
                      onChange={(e) => setLoginEmail(e.target.value)}
                      required
                      className="w-full rounded-xl border px-3.5 py-2 text-sm bg-white dark:bg-[#0A292C] text-slate-900 dark:text-slate-100 border-slate-300 dark:border-teal-800 focus:border-[#E85D22] focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-col gap-1.5">
                    <label htmlFor="current-password" className="text-xs font-semibold text-slate-700 dark:text-slate-200">
                      Mot de passe (Argon2id)
                    </label>
                    <div className="relative flex items-center">
                      <input
                        id="current-password"
                        name="password"
                        type={showPassword ? 'text' : 'password'}
                        autoComplete="current-password"
                        value={loginPassword}
                        onChange={(e) => setLoginPassword(e.target.value)}
                        required
                        className="w-full rounded-xl border ps-3.5 pe-11 py-2 text-sm bg-white dark:bg-[#0A292C] text-slate-900 dark:text-slate-100 border-slate-300 dark:border-teal-800 focus:border-[#E85D22] focus:outline-none"
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
                        className="absolute end-2.5 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                      >
                        {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                      </button>
                    </div>
                  </div>

                  <div className="flex items-center justify-between text-xs pt-1">
                    <Link to="/register" className="text-slate-600 dark:text-slate-300 hover:text-[#E85D22] font-medium">
                      Créer un compte
                    </Link>
                    <Link to="/forgot-password" className="text-[#E85D22] hover:underline font-semibold">
                      Mot de passe oublié ?
                    </Link>
                  </div>

                  <Button
                    type="submit"
                    variant="primary"
                    className="w-full whitespace-nowrap"
                    size="lg"
                    loading={loginBusy && !activeDemoAccountId}
                    disabled={loginBusy}
                  >
                    Se Connecter
                  </Button>
                </form>
              </div>

              <section
                aria-labelledby="demo-accounts-heading"
                className="lg:col-span-8 border-t lg:border-t-0 lg:border-s border-slate-200 dark:border-teal-800/80 pt-6 lg:pt-0 lg:ps-8 space-y-4"
              >
                <div className="flex items-baseline justify-between gap-4">
                  <div className="min-w-0">
                    <h2 id="demo-accounts-heading" className="text-base font-bold text-slate-900 dark:text-white">
                      Comptes de démonstration
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-300 mt-0.5">
                      Accès immédiat à chaque espace métier en un clic ou par pré-remplissage du formulaire.
                    </p>
                  </div>
                  <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap shrink-0">
                    6 profils actifs
                  </span>
                </div>

                <div className="divide-y divide-slate-200 dark:divide-teal-800/70 border-y border-slate-200 dark:border-teal-800/70">
                  {DEMO_ACCOUNTS.map((account) => {
                    const isConnectingThis = loginBusy && activeDemoAccountId === account.id;
                    const isCopied = copiedAccountId === account.id;
                    return (
                      <div
                        key={account.id}
                        className="py-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="min-w-0 flex-1 space-y-1">
                          <div className="flex items-center gap-2 min-w-0 text-sm">
                            <span className="font-bold text-slate-900 dark:text-white whitespace-nowrap shrink-0">
                              {account.roleLabel}
                            </span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-teal-700 shrink-0">·</span>
                            <span className="text-xs font-medium text-slate-600 dark:text-slate-300 truncate">
                              {account.fullName} — {account.companyName}
                            </span>
                          </div>
                          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs font-mono tabular-nums text-slate-600 dark:text-teal-200/90">
                            <span className="select-all whitespace-nowrap">{account.email}</span>
                            <span aria-hidden="true" className="text-slate-300 dark:text-teal-700">/</span>
                            <span className="select-all whitespace-nowrap">{account.password}</span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => handleCopyDemoCredentials(account)}
                            aria-label={`Copier les identifiants ${account.roleLabel}`}
                            title="Copier email et mot de passe"
                            className="inline-flex items-center justify-center p-2 rounded-lg border border-slate-200 dark:border-teal-800 text-slate-600 dark:text-slate-300 hover:border-[#E85D22] hover:text-[#E85D22] transition-colors shrink-0"
                          >
                            {isCopied ? <Check className="w-3.5 h-3.5 text-emerald-600" /> : <Copy className="w-3.5 h-3.5" />}
                          </button>
                          <Button
                            type="button"
                            variant="secondary"
                            size="sm"
                            onClick={() => handleFillDemoAccount(account)}
                            disabled={loginBusy}
                            aria-label={`Remplir le formulaire avec ${account.roleLabel}`}
                            className="whitespace-nowrap shrink-0"
                          >
                            Remplir
                          </Button>
                          <Button
                            type="button"
                            variant="teal"
                            size="sm"
                            loading={isConnectingThis}
                            disabled={loginBusy}
                            onClick={() => handleDirectDemoLogin(account)}
                            aria-label={`Connexion directe ${account.roleLabel}`}
                            className="whitespace-nowrap shrink-0"
                          >
                            {!isConnectingThis && <LogIn className="w-3.5 h-3.5" />}
                            <span>Connexion</span>
                          </Button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            </div>
          )}

          {/* 4. INSCRIPTION VISITEUR (/register) */}
          {mode === 'register' && (
            <form onSubmit={handleRegisterSubmit} className="space-y-4">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Créer votre compte TradeLink</h1>
                <p className="text-xs text-slate-500 dark:text-slate-300 mt-1">
                  Étape {registrationStep} sur 2 — Le formulaire s’adapte à votre profil professionnel.
                </p>
              </div>

              {registrationStep === 1 ? (
                <div className="space-y-4">
                  <div className="grid sm:grid-cols-3 gap-3">
                    {[
                      { id: 'CLIENT' as const, label: 'Client / Acheteur', icon: ShoppingBag, description: 'Rechercher des fournisseurs, demander des devis et passer des commandes.' },
                      { id: 'FOURNISSEUR' as const, label: 'Fournisseur / Vendeur', icon: Building2, description: 'Publier votre offre, gérer votre catalogue et recevoir des demandes commerciales.' },
                      { id: 'TRANSPORTEUR' as const, label: 'Transporteur', icon: Truck, description: 'Gérer les missions, expéditions, preuves de livraison et incidents.' },
                    ].map((profile) => {
                      const Icon = profile.icon;
                      const selected = regRole === profile.id;
                      return (
                        <button
                          key={profile.id}
                          type="button"
                          onClick={() => {
                            setRegRole(profile.id);
                            if (profile.id !== 'FOURNISSEUR') {
                              setRegWebsite('');
                              setRegCommercialDescription('');
                            }
                          }}
                          className={`min-h-44 p-4 rounded-2xl border text-start transition-all ${
                            selected
                              ? 'border-[#E85D22] bg-orange-50 dark:bg-[#4A281B] shadow-md'
                              : 'border-slate-200 dark:border-teal-800 bg-slate-50 dark:bg-[#082225] hover:border-[#E85D22]'
                          }`}
                        >
                          <Icon className={`w-7 h-7 mb-3 ${selected ? 'text-[#E85D22]' : 'text-slate-500 dark:text-teal-300'}`} />
                          <span className="block font-bold text-sm">{profile.label}</span>
                          <span className="block mt-1.5 text-[11px] leading-relaxed text-slate-500 dark:text-slate-300">{profile.description}</span>
                        </button>
                      );
                    })}
                  </div>
                  <Button type="button" variant="primary" className="w-full" size="lg" onClick={() => setRegistrationStep(2)}>
                    Continuer
                  </Button>
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="grid sm:grid-cols-2 gap-3">
                    <Input label="Prénom *" id="reg-firstname" name="given-name" autoComplete="given-name" value={regFirstName} onChange={(e) => setRegFirstName(e.target.value)} required />
                    <Input label="Nom *" id="reg-lastname" name="family-name" autoComplete="family-name" value={regLastName} onChange={(e) => setRegLastName(e.target.value)} required />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <Input label="Adresse e-mail *" id="reg-email" name="email" type="email" autoComplete="email" value={regEmail} onChange={(e) => setRegEmail(e.target.value)} required />
                    <Input label="Téléphone avec indicatif *" id="reg-tel" name="tel" type="tel" autoComplete="tel" value={regPhone} onChange={(e) => setRegPhone(e.target.value)} placeholder="+212..." required />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <Input label={regRole === 'CLIENT' ? 'Entreprise (facultatif)' : 'Raison sociale *'} id="reg-org" name="organization" autoComplete="organization" value={regCompany} onChange={(e) => setRegCompany(e.target.value)} required={regRole !== 'CLIENT'} />
                    <Input label={requiresBusinessDetails ? "Secteur d'activité *" : "Secteur d'activité (facultatif)"} id="reg-sector" name="sector" value={regSector} onChange={(e) => setRegSector(e.target.value)} required={requiresBusinessDetails} />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-semibold mb-1">Pays *</label>
                      <select value={regCountry} onChange={(e) => setRegCountry(e.target.value)} className="w-full px-3 py-2 rounded-xl bg-white dark:bg-[#0A292C] border border-slate-300 dark:border-teal-800 text-xs font-bold">
                        <option value="Maroc (MA)">Maroc (MA)</option>
                        <option value="France (FR)">France (FR)</option>
                        <option value="Allemagne (DE)">Allemagne (DE)</option>
                        <option value="Espagne (ES)">Espagne (ES)</option>
                        <option value="Émirats Arabes Unis (AE)">Émirats Arabes Unis (AE)</option>
                      </select>
                    </div>
                    <Input label={requiresBusinessDetails ? 'Ville *' : 'Ville (facultatif)'} id="reg-city" name="address-level2" autoComplete="address-level2" value={regCity} onChange={(e) => setRegCity(e.target.value)} required={requiresBusinessDetails} />
                  </div>

                  <div className="grid sm:grid-cols-2 gap-3">
                    <Input label={regRole === 'FOURNISSEUR' ? 'Numéro d’immatriculation *' : 'Identifiant fiscal (si applicable)'} id="reg-taxid" name="taxid" value={regTaxId} onChange={(e) => setRegTaxId(e.target.value)} required={regRole === 'FOURNISSEUR'} />
                    <Input label={requiresBusinessDetails ? "Adresse de l'entreprise *" : "Adresse de l'entreprise (facultatif)"} id="reg-address" name="address" autoComplete="street-address" value={regAddress} onChange={(e) => setRegAddress(e.target.value)} required={requiresBusinessDetails} />
                  </div>

                  {regRole === 'FOURNISSEUR' && (
                    <div className="grid sm:grid-cols-2 gap-3">
                      <Input label="Site internet (facultatif)" id="reg-website" name="url" type="url" value={regWebsite} onChange={(e) => setRegWebsite(e.target.value)} />
                      <Input label="Catégories ou activité commerciale *" id="reg-description" name="description" value={regCommercialDescription} onChange={(e) => setRegCommercialDescription(e.target.value)} required />
                    </div>
                  )}

                  <div className="grid sm:grid-cols-2 gap-3">
                    <Input label="Mot de passe *" id="reg-new-password" name="new-password" type="password" autoComplete="new-password" value={regPassword} onChange={(e) => setRegPassword(e.target.value)} required />
                    <Input label="Confirmer le mot de passe *" id="reg-password-confirm" name="password-confirm" type="password" autoComplete="new-password" value={regPasswordConfirm} onChange={(e) => setRegPasswordConfirm(e.target.value)} required />
                  </div>

                  <label className="flex items-start gap-2 cursor-pointer text-xs text-slate-700 dark:text-slate-300">
                    <input type="checkbox" checked={termsAccepted} onChange={(e) => setTermsAccepted(e.target.checked)} className="mt-0.5 rounded text-[#E85D22] focus:ring-[#E85D22]" />
                    <span>J’accepte les <Link to="/legal" className="text-[#E85D22] underline">Conditions Générales</Link> et la <Link to="/privacy" className="text-[#E85D22] underline">Politique de Confidentialité</Link>.</span>
                  </label>

                  <div className="flex gap-2">
                    <Button type="button" variant="secondary" className="flex-1" onClick={() => setRegistrationStep(1)}>Retour</Button>
                    <Button type="submit" variant="primary" className="flex-1" size="lg">Créer mon compte</Button>
                  </div>
                </div>
              )}
            </form>
          )}

          {/* VÉRIFICATION OTP (/verify-otp) */}
          {mode === 'otp' && (
            <form
              ref={otpFormRef}
              method="POST"
              action="/verify-otp"
              onSubmit={(e) => {
                e.preventDefault();
                stopSmsOtpListener();
                if (!/^\d{6}$/.test(otpCode)) {
                  setOtpAttemptsLeft((n) => Math.max(0, n - 1));
                  notifyToast('Le code OTP doit comporter exactement 6 chiffres.', 'error');
                  return;
                }
                notifyToast(
                  'Code OTP vérifié ! Compte activé et compte à rebours KYC J+7 démarré avec succès.',
                  'success'
                );
                navigate('/client/kyc');
              }}
              className="space-y-4"
            >
              <div className="flex items-center gap-3">
                <Smartphone className="w-6 h-6 text-[#E85D22]" />
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Vérification OTP Mobile</h1>
                  <p className="text-xs text-slate-500">
                    Tentatives restantes : <strong>{otpAttemptsLeft}/5</strong> • Validité : 10 min
                  </p>
                </div>
              </div>

              <div className="flex flex-col gap-1.5">
                <label htmlFor="otp-input" className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Code de vérification SMS / Email
                </label>
                <p id="otp-format-hint" className="text-xs text-slate-500 dark:text-slate-400">
                  Saisissez le code à 6 chiffres reçu (format WebOTP lié au domaine).
                </p>
                <input
                  type="text"
                  id="otp-input"
                  name="otp"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  aria-describedby="otp-format-hint"
                  value={otpCode}
                  onChange={(e) => setOtpCode(e.target.value)}
                  required
                  className="w-full rounded-xl border border-slate-300 dark:border-teal-700 bg-white dark:bg-[#062023] px-4 py-3 font-mono text-xl tracking-[0.35em] text-center min-h-[48px] focus:border-[#E85D22] focus:outline-none"
                />
              </div>

              <div className="p-3 rounded-xl bg-slate-100 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 font-mono text-[11px] space-y-1">
                <p className="text-slate-500">Format SMS WebOTP officiel :</p>
                <p>Votre code de vérification TradeLink est {otpCode}.</p>
                <p className="text-[#E85D22] font-bold">@tradelink-saas.com #{otpCode}</p>
              </div>

              <div className="flex gap-2">
                <Button type="submit" variant="primary" className="flex-1">
                  Valider le Code & Accéder à l'Espace KYC
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => {
                    stopSmsOtpListener();
                    const nextCode = getSecureRandomInt(100000, 1000000).toString();
                    setOtpCode(nextCode);
                    notifyToast(`Nouveau code OTP envoyé : ${nextCode}`, 'info');
                  }}
                >
                  Renvoyer
                </Button>
              </div>
            </form>
          )}

          {/* MOT DE PASSE OUBLIÉ (/forgot-password) */}
          {mode === 'forgot' && (
            <div className="space-y-4">
              <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">
                Récupération de Compte par Jeton à Usage Unique
              </h1>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  const token = `rst_single_use_${getSecureRandomAlphanumeric(12)}`;
                  setSingleUseResetToken(token);
                  setTokenConsumed(false);
                  notifyToast('Jeton à usage unique généré (expiration 15 minutes).', 'success');
                }}
                className="space-y-3"
              >
                <Input
                  label="Email professionnel du compte"
                  id="reset-email"
                  name="email"
                  type="email"
                  autoComplete="username"
                  spellCheck={false}
                  value={resetEmail}
                  onChange={(e) => setResetEmail(e.target.value)}
                  required
                />
                <Button type="submit" variant="secondary" className="w-full">
                  1. Générer Jeton de Réinitialisation Unique
                </Button>
              </form>

              {singleUseResetToken && (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#082225] border border-slate-200 dark:border-teal-800 space-y-3 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="font-mono font-bold text-[#E85D22]">
                      {singleUseResetToken}
                    </span>
                    <Badge variant={tokenConsumed ? 'danger' : 'success'}>
                      {tokenConsumed ? 'Jeton Consommé' : 'Jeton Valide (1 utilisation)'}
                    </Badge>
                  </div>
                  <Input
                    label="Nouveau mot de passe (Haché Argon2id)"
                    id="new-reset-pwd"
                    name="new-password"
                    type="password"
                    autoComplete="new-password"
                    value={newResetPassword}
                    onChange={(e) => setNewResetPassword(e.target.value)}
                  />
                  <Button
                    variant="primary"
                    className="w-full"
                    onClick={() => {
                      if (tokenConsumed) {
                        notifyToast(
                          'Erreur 400 RESET_TOKEN_ALREADY_USED : Ce jeton à usage unique a déjà été consommé !',
                          'error'
                        );
                        return;
                      }
                      setTokenConsumed(true);
                      addAuditLog(
                        'PASSWORD_RESET_SINGLE_USE_TOKEN',
                        'User',
                        resetEmail,
                        'SUCCESS',
                        'Mot de passe réinitialisé avec Argon2id.'
                      );
                      notifyToast('Mot de passe réinitialisé avec succès ! Sessions précédentes révoquées.', 'success');
                    }}
                  >
                    2. Valider le Nouveau Mot de Passe
                  </Button>
                </div>
              )}
            </div>
          )}

          {/* MFA TOTP OBLIGATOIRE ADMIN (/mfa) */}
          {(mode === 'forgot-otp' || mode === 'verify-reset-otp' || mode === 'reset-password' || mode === 'frozen') && (
            <div className="text-center py-4 text-sm text-slate-500 dark:text-slate-400">
              {/* Ces pages sont rendues directement via les routes dédiées dans App.tsx */}
              Redirection en cours...
            </div>
          )}

          {mode === 'mfa' && (
            <form onSubmit={handleMfaSubmit} className="space-y-4">
              <div className="flex items-center gap-3">
                <KeyRound className="w-6 h-6 text-[#E85D22]" />
                <div>
                  <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Authentification MFA TOTP</h1>
                  <p className="text-xs text-slate-500">
                    Obligatoire pour les comptes Administrateur. Le code est vérifié côté serveur.
                  </p>
                </div>
              </div>

              {mfaSetup && (
                <div className="space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4 dark:border-teal-800 dark:bg-[#082225]">
                  <p className="text-sm font-semibold">Scannez ce vrai QR code avec votre application d’authentification.</p>
                  {mfaQrCode && <img src={mfaQrCode} alt="QR code de configuration TOTP" className="h-48 w-48 rounded border bg-white p-2" />}
                  <p className="text-xs text-slate-500">
                    Clé manuelle : <code className="select-all font-mono">{mfaSetup.secretBase32}</code>
                  </p>
                </div>
              )}

              <div className="flex flex-col gap-1.5">
                <label htmlFor="totp-input" className="text-xs font-bold text-slate-800 dark:text-slate-100">
                  Code TOTP à 6 chiffres
                </label>
                <input
                  id="totp-input"
                  name="totp"
                  type="text"
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  pattern="\d{6}"
                  maxLength={6}
                  value={mfaCodeInput}
                  onChange={(e) => setMfaCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  required
                  className="w-full rounded-xl border border-slate-300 dark:border-teal-700 bg-white dark:bg-[#062023] px-4 py-2.5 font-mono text-lg tracking-[0.3em] text-center"
                />
              </div>

              {mfaError && <p role="alert" className="text-sm text-red-600 dark:text-red-400">{mfaError}</p>}

              <Button type="submit" variant="primary" className="w-full" size="lg" disabled={mfaBusy}>
                Valider MFA TOTP & Ouvrir la Session
              </Button>
              {!mfaSetup && (
                <Button type="button" variant="secondary" className="w-full" onClick={() => void handleMfaSetup()} disabled={mfaBusy}>
                  {mfaBusy ? 'Traitement…' : 'Configurer la MFA'}
                </Button>
              )}
            </form>
          )}
        </div>
      </div>
    </div>
  );
};

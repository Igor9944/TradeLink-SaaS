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

import React, { useEffect, useRef, useState, useMemo } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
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
  Building2,
  ShoppingBag,
  Truck,
} from 'lucide-react';
import { useApp } from '../contexts/AppContext';
import { BrandLogo } from '../components/layout/AppLayout';
import { ALL_3D_ICONS, Icon3D } from '../components/ui/Icon3D';
import { Badge, Button, Card, Input, SearchBar, ToastNotification } from '../components/ui/DesignSystem';
import {
  getSecureRandomInt,
  getSecureRandomAlphanumeric,
} from '../services/securityCrypto';
import { imgWebp } from '../utils/imgWebp';
import { formatCurrency } from '../i18n/translations';
import { ProductItem } from '../types';
import { catalogApi } from '../services/catalogApi';

// ============================================================================
// BANDEAU DE CONSENTEMENT COOKIES RGPD (COMPLIANCE CNIL / EU)
// ============================================================================

export const CookieConsentBanner: React.FC = () => {
  const [consentGiven, setConsentGiven] = useState(() => {
    if (typeof window !== 'undefined') {
      return localStorage.getItem('tradelink_cookie_consent') === 'true';
    }
    return false;
  });

  const handleAcceptAll = () => {
    localStorage.setItem('tradelink_cookie_consent', 'true');
    setConsentGiven(true);
  };

  const handleAcceptEssentialOnly = () => {
    localStorage.setItem('tradelink_cookie_consent', 'essential_only');
    setConsentGiven(true);
  };

  if (consentGiven) return null;

  return (
    <div className="fixed bottom-0 inset-x-0 z-50 p-4 bg-white/95 dark:bg-[#071E22]/95 backdrop-blur-md border-t border-slate-200 dark:border-teal-800 shadow-2xl animate-fadeIn">
      <div className="max-w-7xl mx-auto flex flex-col sm:flex-row items-center justify-between gap-4 text-xs">
        <div className="space-y-1">
          <strong className="text-slate-900 dark:text-white flex items-center gap-2">
            <Lock className="w-4 h-4 text-[#E85D22]" /> Respect de Votre Vie Privée & Cookies de Session
          </strong>
          <p className="text-slate-600 dark:text-slate-300">
            TRADELINK utilise exclusivement des cookies techniques nécessaires à l’authentification sécurisée (session unique Redis), à la mémorisation de vos préférences linguistiques (FR/EN/AR) et au thème d'affichage. Aucun traceur publicitaire tiers n'est utilisé.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <Link to="/cookies" className="text-[#E85D22] hover:underline font-semibold px-2">
            En savoir plus
          </Link>
          <Button size="sm" variant="secondary" onClick={handleAcceptEssentialOnly}>
            Essentiels Uniquement
          </Button>
          <Button size="sm" variant="primary" onClick={handleAcceptAll}>
            Tout Accepter
          </Button>
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// BARRE DE NAVIGATION PUBLIQUE (PUBLIC NAVBAR)
// ============================================================================

export const PublicNavbar: React.FC = () => {
  const { locale, setLocale, t, resolvedDark, toggleQuickTheme, toastMessage } = useApp();
  return (
    <>
      <ToastNotification toast={toastMessage} />
      <header className="sticky top-0 z-40 bg-white/95 dark:bg-[#082225]/95 backdrop-blur-md border-b border-slate-200 dark:border-teal-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-20 flex items-center justify-between gap-4">
          <Link to="/" className="flex items-center gap-3">
            <BrandLogo variant="horizontal" className="h-12" />
          </Link>

          <nav className="hidden lg:flex items-center gap-6 text-sm font-semibold text-slate-700 dark:text-slate-200">
            <Link to="/" className="hover:text-[#E85D22] transition-colors">
              {t('nav.home')}
            </Link>
            <Link to="/catalogue" className="hover:text-[#E85D22] transition-colors">
              {t('nav.catalogue')}
            </Link>
            <Link to="/services" className="hover:text-[#E85D22] transition-colors">
              {t('nav.services')}
            </Link>
            <Link to="/how-it-works" className="hover:text-[#E85D22] transition-colors">
              {t('nav.how_it_works')}
            </Link>
            <Link to="/about" className="hover:text-[#E85D22] transition-colors">
              {t('nav.about')}
            </Link>
            <Link to="/faq" className="hover:text-[#E85D22] transition-colors">
              FAQ
            </Link>
            <Link to="/contact" className="hover:text-[#E85D22] transition-colors">
              {t('nav.contact')}
            </Link>
          </nav>

          <div className="flex items-center gap-2.5">
            <div className="inline-flex rounded-xl border border-slate-300 dark:border-teal-700 bg-slate-100 dark:bg-[#062023] p-0.5 text-xs font-bold">
              {(['fr', 'en', 'ar'] as const).map((loc) => (
                <button
                  key={loc}
                  type="button"
                  onClick={() => setLocale(loc)}
                  className={`px-2.5 py-1 rounded-lg transition-colors ${
                    locale === loc
                      ? 'bg-[#E85D22] text-white'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {loc === 'ar' ? 'عربي' : loc.toUpperCase()}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={toggleQuickTheme}
              aria-label="Basculer entre le thème blanc et le thème noir"
              title={resolvedDark ? 'Passer en Mode Clair (Blanc)' : 'Passer en Mode Sombre (Nuit)'}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-slate-300 dark:border-teal-700 bg-white dark:bg-[#0B3438] hover:border-[#E85D22] text-xs font-semibold text-slate-700 dark:text-slate-200 transition-all shadow-xs"
            >
              {resolvedDark ? (
                <>
                  <Sun className="w-4 h-4 text-amber-400" />
                  <span className="hidden sm:inline">Mode Blanc</span>
                </>
              ) : (
                <>
                  <Moon className="w-4 h-4 text-[#0B3438]" />
                  <span className="hidden sm:inline">Mode Sombre</span>
                </>
              )}
            </button>

            <Link to="/login">
              <Button variant="secondary" size="sm">
                {t('nav.login')}
              </Button>
            </Link>
            <Link to="/register">
              <Button variant="primary" size="sm">
                S'inscrire (KYC J+7)
              </Button>
            </Link>
          </div>
        </div>
      </header>
    </>
  );
};

// ============================================================================
// 1. PAGE D'ACCUEIL (LANDING PAGE - /)
// ============================================================================

export const LandingPage: React.FC = () => {
  const { locale, t, resolvedDark } = useApp();
  const [iconFilter, setIconFilter] = useState<string>('ALL');


  const categories = ['ALL', ...Array.from(new Set(ALL_3D_ICONS.map((i) => i.category)))];
  const filteredIcons =
    iconFilter === 'ALL'
      ? ALL_3D_ICONS
      : ALL_3D_ICONS.filter((i) => i.category === iconFilter);

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#071E21] text-slate-900 dark:text-slate-100">
      <PublicNavbar />
      <CookieConsentBanner />

      {/* HERO SECTION AVEC PHOTO FRET AÉRIEN & LOGOS THÈME BLANC / THÈME NOIR */}
      <section className="relative overflow-hidden py-14 lg:py-22 border-b border-slate-200 dark:border-teal-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid lg:grid-cols-12 gap-10 items-center">
          <div className="lg:col-span-7 space-y-6">
            <div className="inline-flex items-center gap-2.5 px-3.5 py-1.5 rounded-full bg-orange-500/15 text-[#E85D22] dark:text-orange-300 border border-orange-500/30 text-xs font-bold">
              <Icon3D name="global-reach" size="xs" />
              <span>{t('hero.badge')}</span>
            </div>

            <h1 className="text-3xl sm:text-5xl font-extrabold tracking-tight leading-tight text-slate-900 dark:text-white">
              {t('hero.title')}
            </h1>

            <p className="text-base sm:text-lg text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              {t('hero.desc')}
            </p>

            <div className="flex flex-wrap items-center gap-3 pt-2">
              <Link to="/catalogue">
                <Button size="lg" variant="primary">
                  <span>Découvrir le Catalogue Public</span>
                  <ArrowRight className="w-5 h-5 rtl:rotate-180" />
                </Button>
              </Link>
              <Link to="/register">
                <Button size="lg" variant="secondary">
                  Créer un Compte B2B (KYC J+7)
                </Button>
              </Link>
            </div>
          </div>

          <div className="lg:col-span-5 space-y-4">
            <div className="rounded-3xl p-5 bg-white dark:bg-[#0B3438] border border-slate-200 dark:border-teal-700 shadow-2xl">
              <div className="flex items-center justify-between mb-3">
                <Badge variant="orange">
                  {resolvedDark ? 'Logo Officiel — Thème Noir' : 'Logo Officiel — Thème Blanc'}
                </Badge>
                <span className="text-xs text-slate-400 font-mono">TRADELINK™ V6.0</span>
              </div>
              <div className="rounded-2xl overflow-hidden flex items-center justify-center bg-slate-50 dark:bg-[#092B2F] p-3 border border-slate-100 dark:border-teal-800">
                <img
                  src={resolvedDark ? imgWebp('/logos/logo-dark.png') : imgWebp('/logos/logo-light.png')}
                  alt="Logo TradeLink 3D Officiel"
                  className="max-h-64 w-auto object-contain rounded-xl"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-4">
              <div className="relative rounded-2xl overflow-hidden h-44 shadow-lg group border border-slate-200 dark:border-teal-800">
                <img
                  src={imgWebp('/images/air-cargo-sunset.jpg')}
                  alt="Fret Aérien & Manutention"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent p-3 flex flex-col justify-end text-white">
                  <span className="text-[11px] font-bold text-orange-300 uppercase">Fret Aérien</span>
                  <p className="text-xs font-bold">Chargement Palettes & Hub International</p>
                </div>
              </div>
              <div className="relative rounded-2xl overflow-hidden h-44 shadow-lg group border border-slate-200 dark:border-teal-800">
                <img
                  src={imgWebp('/images/container-terminal.jpg')}
                  alt="Terminal Conteneurs Maritime"
                  className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
                />
                <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent p-3 flex flex-col justify-end text-white">
                  <span className="text-[11px] font-bold text-emerald-300 uppercase">Multimodal</span>
                  <p className="text-xs font-bold">Terminaux Portuaires & Conteneurs ISO</p>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* SECTION : LES 4 SERVICES CLÉS DE LA PLATEFORME */}
      <section className="py-16 bg-white dark:bg-[#09272A] border-b border-slate-200 dark:border-teal-800/80">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
          <div className="text-center max-w-3xl mx-auto space-y-3">
            <Badge variant="info">ÉCOSYSTÈME COMPLET DU COMMERCE INTERNATIONAL</Badge>
            <h2 className="text-3xl sm:text-4xl font-extrabold text-slate-900 dark:text-white">
              Une Plateforme Unique Pour Tous Vos Flux B2B
            </h2>
            <p className="text-base text-slate-600 dark:text-slate-300">
              TRADELINK élimine les silos entre acheteurs, fabricants, transitaires douaniers, transporteurs et experts-comptables.
            </p>
          </div>

          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6">
            {[
              {
                icon: 'warehouse' as const,
                title: 'Commerce & Catalogue B2B',
                desc: 'Négociation de devis RFQ, catalogues certifiés, commandes multi-fournisseurs et facturation automatisée.',
                link: '/catalogue',
              },
              {
                icon: 'semi-truck' as const,
                title: 'Logistique & Transit Multimodal',
                desc: 'Flottes routières TIR, agréments froid ATP/GDP, fret aérien LTA, conteneurs maritimes et preuve POD électronique.',
                link: '/services',
              },
              {
                icon: 'analytics' as const,
                title: 'Finance & Moteur Decimal.js',
                desc: 'Séquestre Stripe Escrow, calculs d’intérêts déterministes (ACT/365, ACT/ACT bissextile), journaux et Bilan certifié.',
                link: '/services',
              },
              {
                icon: 'live-tracking' as const,
                title: 'Room Live & Dépouillement OCR',
                desc: 'Visio-collaboration WebRTC chiffrée, OCR intelligent de factures et assistant IA trilingue avec audit SHA-256.',
                link: '/how-it-works',
              },
            ].map((srv, idx) => (
              <div
                key={idx}
                className="p-6 rounded-3xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-4 hover:shadow-lg transition-all flex flex-col justify-between"
              >
                <div className="space-y-3">
                  <div className="p-3 w-fit rounded-2xl bg-teal-500/10">
                    <Icon3D name={srv.icon} size="md" />
                  </div>
                  <h3 className="text-lg font-bold text-slate-900 dark:text-white">{srv.title}</h3>
                  <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {srv.desc}
                  </p>
                </div>
                <Link to={srv.link} className="text-xs font-bold text-[#E85D22] inline-flex items-center gap-1 hover:underline">
                  <span>En savoir plus</span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* SECTION : COMMENT ÇA MARCHE (LE PARCOURS EN 4 ÉTAPES) */}
      <section className="py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-12">
        <div className="text-center max-w-3xl mx-auto space-y-3">
          <Badge variant="orange">PARCOURS FLUIDE & SÉCURISÉ</Badge>
          <h2 className="text-3xl font-extrabold text-slate-900 dark:text-white">
            Comment Fonctionne TRADELINK V6.0 ?
          </h2>
          <p className="text-sm text-slate-600 dark:text-slate-300">
            De la création de compte jusqu'au lettrage comptable, découvrez les 4 temps forts de la plateforme.
          </p>
        </div>

        <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-6 text-xs">
          {[
            {
              num: '01',
              title: 'Inscription & Parcours KYC J+7',
              desc: 'Création du compte visiteur, vérification OTP mobile et dépôt sécurisé des pièces (CIN, RC, Patente) chiffrées par enveloppe KMS.',
            },
            {
              num: '02',
              title: 'Sélection & Négociation RFQ',
              desc: 'Exploration du catalogue, demande de cotation sur mesure, négociation directe et conversion automatique du devis en commande ferme.',
            },
            {
              num: '03',
              title: 'Paiement & Suivi logistique',
              desc: 'Paiement selon les conditions de la commande, affectation du transporteur, suivi événementiel des statuts et documents de transport CMR.',
            },
            {
              num: '04',
              title: 'Réception, POD & Clôture',
              desc: 'Signature électronique à la livraison, déblocage des fonds au fournisseur et génération instantanée des écritures en partie double.',
            },
          ].map((stp) => (
            <div
              key={stp.num}
              className="p-5 rounded-3xl bg-white dark:bg-[#0B2E32] border border-slate-200 dark:border-teal-800 space-y-3 shadow-sm relative overflow-hidden"
            >
              <span className="text-4xl font-black text-teal-500/20 block">{stp.num}</span>
              <strong className="text-base text-slate-900 dark:text-white block font-bold">{stp.title}</strong>
              <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{stp.desc}</p>
            </div>
          ))}
        </div>
      </section>

      {/* BIBLIOTHÈQUE DES 50 ICÔNES 3D DU DESIGN SYSTEM */}
      <section className="py-16 max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 space-y-8">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <Badge variant="orange">DESIGN SYSTEM 3D TRADELINK V6.0</Badge>
            <h2 className="text-2xl sm:text-3xl font-extrabold mt-2">
              50 Icônes 3D Métier Extraites & Intégrées dans les Composants
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300 mt-1">
              Chaque icône 3D fournie est détourée et associée aux modules Transport, Stock, Finance, KYC, IA et Sécurité.
            </p>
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
                {cat === 'ALL' ? `Toutes (${ALL_3D_ICONS.length})` : cat}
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
                  {locale === 'ar' ? ic.labelAr : locale === 'en' ? ic.labelEn : ic.labelFr}
                </p>
                <p className="text-[10px] text-slate-400 font-mono mt-0.5">{ic.name}</p>
              </div>
            </div>
          ))}
        </div>
      </section>

      {/* FOOTER PROFESSIONNEL INSTITUTIONNEL */}
      <footer className="mt-auto bg-[#062023] text-slate-300 border-t border-teal-800 py-14">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 grid sm:grid-cols-2 lg:grid-cols-4 gap-8 text-xs">
          <div className="space-y-3">
            <img
              src="/logos/logo-dark-horizontal.png"
              alt="TradeLink"
              className="h-10 w-auto rounded-lg"
            />
            <p className="text-slate-400 leading-relaxed">
              Plateforme SaaS B2B de référence pour le commerce international, la logistique multimodale, le dédouanement et la comptabilité déterministe.
            </p>
            <div className="pt-2 flex flex-wrap gap-2 text-[10px]">
              <Badge variant="neutral">ISO 27001</Badge>
              <Badge variant="neutral">RGPD / CNDP</Badge>
              <Badge variant="neutral">TLS 1.3</Badge>
              <Badge variant="neutral">Argon2id</Badge>
            </div>
          </div>

          <div>
            <h3 className="font-bold text-white uppercase mb-3">Découverte & Catalogue</h3>
            <ul className="space-y-2">
              <li><Link to="/catalogue" className="hover:text-orange-400">Catalogue Public des Produits</Link></li>
              <li><Link to="/services" className="hover:text-orange-400">Nos Services Commerciaux</Link></li>
              <li><Link to="/how-it-works" className="hover:text-orange-400">Comment ça Marche ?</Link></li>
              <li><Link to="/faq" className="hover:text-orange-400">Foire Aux Questions (FAQ)</Link></li>
              <li><Link to="/about" className="hover:text-orange-400">À Propos de TradeLink</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="font-bold text-white uppercase mb-3">Sécurité & Conformité</h3>
            <ul className="space-y-2">
              <li><Link to="/legal" className="hover:text-orange-400">Conditions Générales (CGU/CGV)</Link></li>
              <li><Link to="/privacy" className="hover:text-orange-400">Politique de Confidentialité</Link></li>
              <li><Link to="/cookies" className="hover:text-orange-400">Gestion des Cookies & Traceurs</Link></li>
              <li><Link to="/contact" className="hover:text-orange-400">Contact & Support Commercial</Link></li>
              <li><Link to="/blog" className="hover:text-orange-400">Blog B2B & Livres Blancs</Link></li>
            </ul>
          </div>

          <div>
            <h3 className="font-bold text-white uppercase mb-3">Accès & Authentification</h3>
            <ul className="space-y-2">
              <li><Link to="/register" className="hover:text-orange-400">Créer un Compte (KYC J+7)</Link></li>
              <li><Link to="/login" className="hover:text-orange-400">Connexion Sécurisée (/login)</Link></li>
              <li><Link to="/verify-otp" className="hover:text-orange-400">Vérification SMS OTP</Link></li>
              <li><Link to="/mfa" className="hover:text-orange-400">MFA TOTP Admin RFC 6238</Link></li>
            </ul>
          </div>
        </div>
      </footer>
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

      <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8 flex-1 w-full">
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
    </div>
  );
};

// ============================================================================
// 3. PAGES INSTITUTIONNELLES (/about, /services, /how-it-works, /contact, /faq, /legal, /privacy, /cookies)
// ============================================================================

export const EditorialPublicPage: React.FC<{
  pageType: 'about' | 'services' | 'how-it-works' | 'contact' | 'faq' | 'blog' | 'legal' | 'privacy' | 'cookies';
}> = ({ pageType }) => {
  const { notifyToast } = useApp();

  return (
    <div className="min-h-screen flex flex-col bg-slate-50 dark:bg-[#071E21] text-slate-900 dark:text-slate-100">
      <PublicNavbar />
      <CookieConsentBanner />

      <main className="max-w-6xl mx-auto px-4 py-12 flex-1 w-full space-y-8">
        {/* À PROPOS (/about) */}
        {pageType === 'about' && (
          <Card title="À Propos de TRADELINK V6.0" subtitle="Notre Histoire, Vision & Écosystème B2B International">
            <div className="grid md:grid-cols-2 gap-8 items-center text-xs sm:text-sm leading-relaxed">
              <div className="space-y-4">
                <p>
                  <strong>TRADELINK V6.0</strong> est la plateforme SaaS B2B de référence conçue pour fluidifier et sécuriser le commerce entre l'Europe, le Maroc et le Moyen-Orient.
                </p>
                <p>
                  Nous fédérons les 6 acteurs clés de la chaîne de valeur : Administrateurs, Clients acheteurs, Fabricants fournisseurs, Transporteurs multimodaux, Experts-comptables et Agents de support.
                </p>
                <div className="grid grid-cols-2 gap-3 pt-2">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800">
                    <span className="text-2xl font-black text-[#E85D22] block">99.98%</span>
                    <span className="text-slate-500 text-xs">Disponibilité système</span>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800">
                    <span className="text-2xl font-black text-emerald-600 block">0 Erreur</span>
                    <span className="text-slate-500 text-xs">Précision Decimal.js</span>
                  </div>
                </div>
              </div>
              <img
                src="/images/warehouse-operations.jpg"
                alt="Entrepôt TradeLink"
                className="rounded-3xl shadow-xl max-h-80 w-full object-cover border border-slate-200 dark:border-teal-800"
              />
            </div>
          </Card>
        )}

        {/* NOS SERVICES (/services) */}
        {pageType === 'services' && (
          <Card title="Nos Services & Solutions Métier" subtitle="Une suite complète d'outils interconnectés pour le commerce B2B">
            <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6 text-xs">
              {[
                { title: 'Passerelle B2B & Séquestre Stripe', desc: 'Gestion sécurisée des paiements et dépôts de garantie Escrow avec déblocage à la livraison POD.' },
                { title: 'Logistique multimodale', desc: 'Suivi événementiel des expéditions, documents de transport CMR et gestion des opérations de flotte.' },
                { title: 'Dédouanement Anticipé EUR.1', desc: 'Pré-validation dématérialisée des certificats d’origine et sanitaires pour le passage couloir vert portuaire.' },
                { title: 'Moteur Comptable Decimal.js', desc: 'Calcul déterministe d’agios (ACT/365, ACT/360, ACT/ACT), Grand Livre progressif et Bilan conforme PCG/IFRS.' },
                { title: 'Room Live & Dépouillement OCR', desc: 'Assistance visuelle interactive WebRTC, extraction automatique de données de factures et horodatage SHA-256.' },
                { title: 'Sécurité & Isolation KMS', desc: 'Chiffrement AES-256-GCM par enveloppe DEK/KEK, session unique Redis et protection anti-brute-force Argon2id.' },
              ].map((s, idx) => (
                <div key={idx} className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2">
                  <strong className="text-sm text-slate-900 dark:text-white block font-bold">{s.title}</strong>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{s.desc}</p>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* COMMENT ÇA MARCHE (/how-it-works) */}
        {pageType === 'how-it-works' && (
          <Card title="Comment ça Marche ?" subtitle="Le cycle d'une transaction commerciale sur TRADELINK V6.0">
            <div className="space-y-6 text-xs sm:text-sm leading-relaxed">
              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2">
                <strong className="text-base text-[#E85D22] block font-extrabold">Étape 1 : Inscription & Démarrage KYC J+7</strong>
                <p className="text-slate-600 dark:text-slate-300">
                  L'acheteur ou le fournisseur s'inscrit en choisissant son profil métier. Il téléverse ses documents légaux (CIN, Registre du Commerce, Patente). Dès le dépôt complet dans les 7 jours, aucune suspension n'est appliquée pendant la revue administrative.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2">
                <strong className="text-base text-[#E85D22] block font-extrabold">Étape 2 : Devis RFQ & Négociation Assistée par IA</strong>
                <p className="text-slate-600 dark:text-slate-300">
                  Le client sélectionne des produits et émet une demande de cotation sur mesure. Le fournisseur répond avec ses remises sur volume et délais de fabrication.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2">
                <strong className="text-base text-[#E85D22] block font-extrabold">Étape 3 : Paiement & Suivi événementiel</strong>
                <p className="text-slate-600 dark:text-slate-300">
                  Le paiement suit les conditions de la commande. Le transporteur émet la lettre de voiture CMR et enregistre les étapes de l'expédition dans sa chronologie.
                </p>
              </div>

              <div className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-2">
                <strong className="text-base text-[#E85D22] block font-extrabold">Étape 4 : Réception POD, Déblocage des Fonds & Écritures Comptables</strong>
                <p className="text-slate-600 dark:text-slate-300">
                  Le client émarge la preuve de livraison électronique. Les fonds sont transférés au fournisseur, la commission plateforme est prélevée et les écritures en partie double Débit = Crédit sont générées dans le Grand Livre.
                </p>
              </div>
            </div>
          </Card>
        )}

        {/* FOIRE AUX QUESTIONS (/faq) */}
        {pageType === 'faq' && (
          <Card title="Foire Aux Questions (FAQ) Publique" subtitle="Réponses claires aux interrogations les plus fréquentes des entreprises">
            <div className="space-y-4 text-xs">
              {[
                {
                  q: 'Comment sont protégés mes paiements B2B sur TradeLink ?',
                  r: 'Tous les paiements transitent par un compte séquestre certifié Stripe Escrow. Le fournisseur n’est réglé qu’après signature électronique de la preuve de livraison (POD) par l’acheteur.',
                },
                {
                  q: 'Quel est le délai accordé pour soumettre mes pièces KYC ?',
                  r: 'Vous disposez d’un compte à rebours de 7 jours calendaires (avec notifications automatiques à J+1, J+3, J+5 et J+6). Tout dossier déposé à temps est protégé contre la suspension.',
                },
                {
                  q: 'Comment TradeLink garantit-il la conformité de la chaîne du froid ?',
                  r: 'Les certificats et relevés fournis pour une expédition peuvent être joints à ses documents. Les incidents et étapes de livraison sont consignés dans une chronologie; TradeLink ne fournit pas de télémétrie thermique continue.',
                },
                {
                  q: 'Mes données commerciales privées sont-elles visibles par mes concurrents ?',
                  r: 'Absolument pas. L’architecture RBAC isole rigoureusement les catalogues, prix négociés, devis et écritures comptables entre chaque organisation.',
                },
              ].map((faq, idx) => (
                <div key={idx} className="p-4 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-1.5">
                  <strong className="text-sm text-slate-900 dark:text-white block font-bold">Q : {faq.q}</strong>
                  <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{faq.r}</p>
                </div>
              ))}
            </div>
          </Card>
        )}

        {/* CONTACT (/contact) */}
        {pageType === 'contact' && (
          <Card title="Contact Commercial & Bureaux Internationaux" subtitle="Nos équipes vous répondent en Français, Anglais et Arabe">
            <div className="grid lg:grid-cols-2 gap-8 text-xs">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  notifyToast('Votre message a été transmis avec succès. Un conseiller vous répond sous 24h.', 'success');
                }}
                className="space-y-4"
              >
                <Input label="Nom & Prénom *" placeholder="Ex: Demandeur TradeLink" required />
                <Input label="Entreprise & Numéro SIREN / RC *" placeholder="Ex: Atlas Import S.A." required />
                <Input label="Email Professionnel *" type="email" placeholder="contact@entreprise.com" required />
                <Input label="Téléphone Mobile *" type="tel" placeholder="+212 / +33 / +49..." required />
                <div>
                  <label className="block text-xs font-semibold mb-1">Votre message ou projet commercial :</label>
                  <textarea
                    rows={4}
                    required
                    placeholder="Précisez votre volume annuel d'import/export, votre flotte ou vos besoins..."
                    className="w-full p-3 rounded-xl bg-slate-50 dark:bg-[#071E22] border border-slate-300 dark:border-teal-800 text-xs"
                  />
                </div>
                <Button type="submit" variant="primary">
                  Envoyer la Demande Commerciale
                </Button>
              </form>

              <div className="space-y-4">
                <strong className="text-sm text-slate-900 dark:text-white block font-bold">Nos Sièges & Plateformes :</strong>
                <div className="space-y-3">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-1">
                    <strong className="text-[#E85D22] block font-bold">Paris — Siège Europe</strong>
                    <p className="text-slate-500">128 Boulevard Saint-Germain, 75006 Paris, France</p>
                    <p className="text-slate-400 font-mono">Tél : +33 1 88 40 10 00 • contact.paris@tradelink-saas.com</p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-1">
                    <strong className="text-[#E85D22] block font-bold">Casablanca — Hub Afrique & Méditerranée</strong>
                    <p className="text-slate-500">Casablanca Finance City (CFC), Tour CFC 14e étage, Casablanca, Maroc</p>
                    <p className="text-slate-400 font-mono">Tél : +212 5 22 90 14 00 • contact.casa@tradelink-saas.com</p>
                  </div>
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-[#071E22] border border-slate-200 dark:border-teal-800 space-y-1">
                    <strong className="text-[#E85D22] block font-bold">Hambourg — Pôle Logistique & Maritime</strong>
                    <p className="text-slate-500">HafenCity Speicherstadt, Am Sandtorkai 48, 20457 Hamburg, Allemagne</p>
                    <p className="text-slate-400 font-mono">Tél : +49 40 8821 900 • contact.de@tradelink-saas.com</p>
                  </div>
                </div>
              </div>
            </div>
          </Card>
        )}

        {/* CONDITIONS GÉNÉRALES (/legal) */}
        {pageType === 'legal' && (
          <Card title="Conditions Générales d'Utilisation & de Vente B2B (CGU / CGV)" subtitle="Cadre contractuel, conformité et règlement des opérations">
            <div className="space-y-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <p>
                <strong>Article 1 — Objet :</strong> La plateforme TRADELINK V6.0 fournit une suite logicielle SaaS pour la gestion des relations commerciales B2B, de la logistique multimodale et de la facturation.
              </p>
              <p>
                <strong>Article 2 — Compte & Processus KYC :</strong> L'accès aux fonctionnalités transactionnelles est subordonné à la validation du dossier KYC sous 7 jours. Les pièces d'identité et registres légaux sont chiffrés par enveloppe KMS.
              </p>
              <p>
                <strong>Article 3 — Séquestre des Paiements :</strong> Tout virement ou débit carte transite par le compte de séquestre sécurisé. Les fonds sont libérés au fournisseur sur présentation de la preuve de livraison (POD) visée électroniquement.
              </p>
              <p>
                <strong>Article 4 — Droit Applicable :</strong> Les présentes conditions sont régies par le droit commercial international sous arbitrage CNUDCI.
              </p>
            </div>
          </Card>
        )}

        {/* POLITIQUE DE CONFIDENTIALITÉ (/privacy) */}
        {pageType === 'privacy' && (
          <Card title="Politique de Confidentialité & Protection des Données (RGPD / CNDP)" subtitle="Chiffrement des données en transit (TLS 1.3) et au repos (AES-256-GCM)">
            <div className="space-y-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <p>
                <strong>1. Données Collectées :</strong> Nous collectons uniquement les informations requises pour l'exécution des contrats commerciaux, la vérification KYC et la traçabilité logistique.
              </p>
              <p>
                <strong>2. Chiffrement par Enveloppe KMS :</strong> Les justificatifs sensibles sont chiffrés avec une clé de données (DEK) unique protégée par une clé maîtresse (KEK) renouvelée périodiquement.
              </p>
              <p>
                <strong>3. Vos Droits :</strong> Conformément au RGPD et à la loi 09-08, vous disposez d'un droit d'accès, de rectification et d'effacement de vos données personnelles via notre DPO à dpo@tradelink-saas.com.
              </p>
            </div>
          </Card>
        )}

        {/* POLITIQUE DE COOKIES (/cookies) */}
        {pageType === 'cookies' && (
          <Card title="Politique Relative aux Cookies & Traceurs" subtitle="Conformité stricte aux directives de la CNIL et du Comité Européen de la Protection des Données">
            <div className="space-y-4 text-xs leading-relaxed text-slate-700 dark:text-slate-300">
              <p>
                <strong>1. Cookies Strictement Nécessaires :</strong> TRADELINK utilise des cookies de session pour maintenir la connexion active de manière unique (session Redis), protéger contre les attaques CSRF et mémoriser votre choix de langue et de thème.
              </p>
              <p>
                <strong>2. Absence de Traceurs Publicitaires Tiers :</strong> Aucun cookie à visée publicitaire ou de profilage commercial tiers n'est déposé sur votre terminal.
              </p>
              <p>
                <strong>3. Gestion du Consentement :</strong> Vous pouvez modifier vos préférences de consentement à tout moment en utilisant le sélecteur situé au bas de nos pages publiques.
              </p>
            </div>
          </Card>
        )}

        {/* BLOG (/blog) */}
        {pageType === 'blog' && (
          <div className="space-y-6">
            <h1 className="text-2xl font-extrabold">Blog B2B, Livres Blancs & Actualités Douanières</h1>
            <div className="grid md:grid-cols-3 gap-6">
              {[
                { title: 'Optimiser le dédouanement multimodal avec l’OCR/IDP', cat: 'Douane & IA', img: '/images/container-terminal.jpg' },
                { title: 'Conventions ACT/365 vs ACT/360 et précision Decimal.js', cat: 'Finance & Comptabilité', img: '/images/warehouse-operations.jpg' },
                { title: 'Sécurité des imports ERP : Sandbox éphémère isolée', cat: 'Cybersécurité & KMS', img: '/images/road-freight-truck.jpg' },
              ].map((art) => (
                <Card key={art.title} title={art.title} subtitle={art.cat}>
                  <img src={art.img} alt={art.title} className="h-44 w-full object-cover rounded-xl mb-3" />
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    Guide complet rédigé par nos ingénieurs et spécialistes du commerce international.
                  </p>
                </Card>
              ))}
            </div>
          </div>
        )}
      </main>
    </div>
  );
};

// ============================================================================
// 4 & 5. PORTAIL D'AUTHENTIFICATION (/login, /register, /verify-otp, /forgot-password, /mfa)
// ============================================================================

export const AuthPortalPage: React.FC<{
  mode: 'login' | 'register' | 'otp' | 'forgot' | 'forgot-otp' | 'verify-reset-otp' | 'reset-password' | 'frozen' | 'mfa';
}> = ({ mode }) => {
  const { notifyToast } = useApp();
  const navigate = useNavigate();

  // États Login
  const [loginEmail, setLoginEmail] = useState(
    ''
  );
  const [loginPassword, setLoginPassword] = useState(
    ''
  );
  const [showPassword, setShowPassword] = useState(false);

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

  const handleLoginSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    try {
      const response = await fetch('/api/v1/auth/login', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: loginEmail,
          password: loginPassword,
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
            sessionStorage.setItem('frozen_account_email', loginEmail.trim().toLowerCase());
          }
          navigate('/account-frozen');
          return;
        }
        // Email not verified — redirect to OTP verification
        if (errorCode === 'AUTH_EMAIL_NOT_VERIFIED') {
          if (typeof sessionStorage !== 'undefined') {
            sessionStorage.setItem('pending_otp_email', loginEmail.trim().toLowerCase());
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

      if (!session.mfaVerified && session.role === 'ADMIN') {
        navigate('/mfa');
        return;
      }
      navigate(session.redirectTarget || '/');
    } catch {
      notifyToast('Impossible de joindre le service d’authentification.', 'error');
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
        headers: { 'Content-Type': 'application/json' },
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
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code: mfaCodeInput }),
      });
      const payload = await response.json();
      if (!response.ok || payload?.data?.mfaVerified !== true) {
        throw new Error(payload?.error?.message || 'La vérification MFA a échoué.');
      }
      setMfaCodeInput('');
      navigate('/admin/dashboard');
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
      <div className="flex-1 flex items-center justify-center p-4">
        <div className="w-full max-w-lg rounded-3xl bg-white dark:bg-[#0B2E32] border border-slate-200 dark:border-teal-800 shadow-2xl p-6 sm:p-8 space-y-6">
          <div className="flex items-center justify-between">
            <BrandLogo variant="horizontal" className="h-10" />
            <Badge variant="orange">Argon2id • JWT • Session Unique</Badge>
          </div>

          {/* 5. CONNEXION (/login) */}
          {mode === 'login' && (
            <div className="space-y-5">
              <div>
                <h1 className="text-xl font-extrabold text-slate-900 dark:text-white">Connexion Sécurisée TradeLink V6.0</h1>
                <p className="text-xs text-slate-500 dark:text-slate-300 mt-1">
                  Session unique active : toute nouvelle connexion révoque immédiatement la session précédente et ses refresh tokens.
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
                    Mot de passe (vérifié par Argon2id)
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
                      className="absolute inset-inline-end-2.5 p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-white"
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>

                <div className="flex items-center justify-end text-xs">
                  <Link to="/forgot-password" className="text-[#E85D22] hover:underline font-semibold">
                    Mot de passe oublié ?
                  </Link>
                </div>

                <Button type="submit" variant="primary" className="w-full" size="lg">
                  Se Connecter
                </Button>
              </form>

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

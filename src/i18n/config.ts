// ============================================================================
// TRADELINK V6.0 — CONFIGURATION OFFICIELLE I18NEXT & REACT-I18NEXT (FR / EN / AR)
// Single source of truth: JSON locale files only. No legacy translations object.
// ICU MessageFormat ready via i18next-icu. Suspense-ready for React 18.
// ============================================================================

import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';
import Icu from 'i18next-icu';

import frTranslations from './locales/fr.json';
import enTranslations from './locales/en.json';
import arTranslations from './locales/ar.json';

export const defaultNS = 'translation';
export const supportedLngs = ['fr', 'en', 'ar'] as const;
export type SupportedLng = (typeof supportedLngs)[number];

export const resources = {
  fr: { translation: frTranslations },
  en: { translation: enTranslations },
  ar: { translation: arTranslations },
} as const;

// Détection de la langue initiale depuis le localStorage ou cookie (SSR) ou suggestion du navigateur
const getInitialLocale = (): SupportedLng => {
  if (typeof window !== 'undefined') {
    // Client-side: check localStorage first
    const saved = localStorage.getItem('tradelink_preferred_locale');
    if (saved && supportedLngs.includes(saved as SupportedLng)) {
      return saved as SupportedLng;
    }
    // Fallback: check cookie for SSR hydration consistency
    const cookieMatch = document.cookie.match(/tradelink_preferred_locale=([^;]+)/);
    if (cookieMatch && supportedLngs.includes(cookieMatch[1] as SupportedLng)) {
      return cookieMatch[1] as SupportedLng;
    }
    // Browser preference
    const browserLang = navigator.language.split('-')[0] as SupportedLng;
    if (supportedLngs.includes(browserLang)) {
      return browserLang;
    }
  }
  return 'fr';
};

const initialLocale = getInitialLocale();

i18n
  .use(Icu)
  .use(initReactI18next)
  .init({
    resources,
    lng: initialLocale,
    fallbackLng: 'fr',
    supportedLngs,
    defaultNS,
    interpolation: {
      escapeValue: false, // React gère nativement la protection XSS
    },
    react: {
      useSuspense: true, // Suspense-ready for React 18
    },
    // ICU MessageFormat configuration
    parseMissingKeyHandler: (key: string) => {
      console.warn(`[i18n] Missing translation key: ${key}`);
      return key;
    },
  });

// Synchronisation du document DOM HTML (lang et directionnalité RTL)
const applyDocumentLocale = (lng: string) => {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = lng;
    document.documentElement.dir = lng === 'ar' ? 'rtl' : 'ltr';
  }
};

applyDocumentLocale(initialLocale);

// Persist locale in localStorage AND cookie (for SSR hydration)
i18n.on('languageChanged', (lng: string) => {
  applyDocumentLocale(lng);
  if (typeof localStorage !== 'undefined') {
    localStorage.setItem('tradelink_preferred_locale', lng);
  }
  if (typeof document !== 'undefined') {
    // Cookie with 1 year expiry, SameSite=Lax for SSR compatibility
    document.cookie = `tradelink_preferred_locale=${lng}; max-age=31536000; path=/; SameSite=Lax`;
  }
});

export default i18n;

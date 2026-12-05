// ============================================================================
// TRADELINK V6.0 — INTL FORMATTERS (Currency, Date, Number, Relative Time)
// Uses native Intl APIs with ICU MessageFormat support via i18next-icu
// ============================================================================

import { Locale } from '../types';

const LOCALE_MAP: Record<Locale, string> = {
  fr: 'fr-FR',
  en: 'en-US',
  ar: 'ar-MA',
  es: 'es-ES',
};

const CURRENCY_LOCALE_MAP: Record<Locale, string> = {
  fr: 'fr-FR',
  en: 'en-US',
  ar: 'ar-MA',
  es: 'es-ES',
};

/**
 * Format a currency amount using Intl.NumberFormat
 * @param amount - Amount as string or number
 * @param currency - ISO 4217 currency code (default: EUR)
 * @param locale - Target locale (default: fr)
 * @param options - Additional Intl.NumberFormat options
 */
export function formatCurrency(
  amount: string | number,
  currency = 'EUR',
  locale: Locale = 'fr',
  options: Intl.NumberFormatOptions = {}
): string {
  const num = typeof amount === 'string' ? parseFloat(amount) : amount;
  if (Number.isNaN(num)) return new Intl.NumberFormat(LOCALE_MAP[locale], { style: 'currency', currency, minimumFractionDigits: 2, maximumFractionDigits: 2, ...options }).format(0);
  return new Intl.NumberFormat(CURRENCY_LOCALE_MAP[locale], {
    style: 'currency',
    currency,
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    ...options,
  }).format(num);
}

/**
 * Format a number using Intl.NumberFormat
 * @param value - Number to format
 * @param locale - Target locale (default: fr)
 * @param options - Intl.NumberFormat options
 */
export function formatNumber(
  value: number,
  locale: Locale = 'fr',
  options: Intl.NumberFormatOptions = {}
): string {
  return new Intl.NumberFormat(LOCALE_MAP[locale], options).format(value);
}

/**
 * Format a date using Intl.DateTimeFormat
 * @param date - Date object or ISO string
 * @param locale - Target locale (default: fr)
 * @param options - Intl.DateTimeFormat options
 */
export function formatDate(
  date: Date | string,
  locale: Locale = 'fr',
  options: Intl.DateTimeFormatOptions = {}
): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(LOCALE_MAP[locale], {
    dateStyle: 'medium',
    ...options,
  }).format(d);
}

/**
 * Format a date and time using Intl.DateTimeFormat
 * @param date - Date object or ISO string
 * @param locale - Target locale (default: fr)
 * @param options - Intl.DateTimeFormat options
 */
export function formatDateTime(
  date: Date | string,
  locale: Locale = 'fr',
  options: Intl.DateTimeFormatOptions = {}
): string {
  const d = typeof date === 'string' ? new Date(date) : date;
  if (Number.isNaN(d.getTime())) return '';
  return new Intl.DateTimeFormat(LOCALE_MAP[locale], {
    dateStyle: 'medium',
    timeStyle: 'short',
    ...options,
  }).format(d);
}

/**
 * Format relative time (e.g., "il y a 2 jours", "in 3 hours")
 * @param value - Numeric value
 * @param unit - Unit of time
 * @param locale - Target locale (default: fr)
 */
export function formatRelativeTime(
  value: number,
  unit: Intl.RelativeTimeFormatUnit,
  locale: Locale = 'fr'
): string {
  return new Intl.RelativeTimeFormat(LOCALE_MAP[locale], { numeric: 'auto' }).format(value, unit);
}

/**
 * Format a percentage using Intl.NumberFormat
 * @param value - Decimal value (e.g., 0.25 for 25%)
 * @param locale - Target locale (default: fr)
 * @param options - Additional Intl.NumberFormat options
 */
export function formatPercent(
  value: number,
  locale: Locale = 'fr',
  options: Intl.NumberFormatOptions = {}
): string {
  return new Intl.NumberFormat(LOCALE_MAP[locale], {
    style: 'percent',
    minimumFractionDigits: 1,
    maximumFractionDigits: 2,
    ...options,
  }).format(value);
}

/**
 * Format a file size in human-readable format
 * @param bytes - Size in bytes
 * @param locale - Target locale (default: fr)
 */
export function formatFileSize(bytes: number, locale: Locale = 'fr'): string {
  if (bytes === 0) return '0 B';
  const k = 1024;
  const sizes = ['B', 'KB', 'MB', 'GB', 'TB'];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return formatNumber(bytes / Math.pow(k, i), locale, { maximumFractionDigits: 1 }) + ' ' + sizes[i];
}

/**
 * Get the locale-specific decimal separator
 */
export function getDecimalSeparator(locale: Locale = 'fr'): string {
  return new Intl.NumberFormat(LOCALE_MAP[locale]).formatToParts(1.1).find(p => p.type === 'decimal')?.value ?? '.';
}

/**
 * Get the locale-specific grouping (thousands) separator
 */
export function getGroupingSeparator(locale: Locale = 'fr'): string {
  return new Intl.NumberFormat(LOCALE_MAP[locale]).formatToParts(1000).find(p => p.type === 'group')?.value ?? ',';
}

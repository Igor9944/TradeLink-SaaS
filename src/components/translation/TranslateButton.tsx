// ============================================================================
// TRADELINK V6.2 — TRANSLATE BUTTON COMPONENT
// Universal on-demand translation button for messages, products, profiles.
// Uses i18next keys from common.*, supports RTL, dark mode, mobile-first.
// Never replaces the original text permanently.
// ============================================================================

import React, { useState, useRef } from 'react';
import { useTranslation } from 'react-i18next';
import { buildAuthHeaders } from '../../services/authTokenStorage';

export interface TranslateButtonProps {
  text: string;
  targetLang: 'fr' | 'en' | 'ar';
  sourceLang?: 'fr' | 'en' | 'ar';
  entityType?: string;
  entityId?: string;
  className?: string;
  compact?: boolean;
  onTranslated?: (translatedText: string, provenance: string) => void;
}

type ButtonState = 'idle' | 'loading' | 'translated' | 'error';

export const TranslateButton: React.FC<TranslateButtonProps> = ({
  text,
  targetLang,
  sourceLang,
  entityType,
  entityId,
  className = '',
  compact = false,
  onTranslated,
}) => {
  const { t } = useTranslation();
  const [state, setState] = useState<ButtonState>('idle');
  const [translatedText, setTranslatedText] = useState<string>('');
  const [showOriginal, setShowOriginal] = useState(false);
  const isLoadingRef = useRef(false);

  const handleTranslate = async () => {
    if (isLoadingRef.current) return;
    if (state === 'translated' && translatedText) {
      setShowOriginal(false);
      return;
    }

    isLoadingRef.current = true;
    setState('loading');

    try {
      const response = await fetch('/api/v1/translation/text', {
        method: 'POST',
        headers: buildAuthHeaders({ 'Content-Type': 'application/json' }),
        credentials: 'include',
        body: JSON.stringify({
          text,
          targetLang,
          ...(sourceLang ? { sourceLang } : {}),
          ...(entityType ? { entityType } : {}),
          ...(entityId ? { entityId } : {}),
        }),
      });

      if (!response.ok) {
        const err = await response.json().catch(() => ({})) as Record<string, unknown>;
        throw new Error(
          ((err?.error as Record<string, unknown>)?.message as string) ||
          `HTTP ${response.status}`
        );
      }

      const data = await response.json() as {
        data?: { translatedText?: string; provenance?: string };
      };
      const result = data?.data;

      if (!result?.translatedText) {
        throw new Error('Empty translation received');
      }

      setTranslatedText(result.translatedText);
      setState('translated');
      onTranslated?.(result.translatedText, result.provenance ?? '');
    } catch {
      setState('error');
    } finally {
      isLoadingRef.current = false;
    }
  };

  const handleRetry = () => {
    setState('idle');
    void handleTranslate();
  };

  const isRTLTarget = targetLang === 'ar';

  if (state === 'idle') {
    return (
      <button
        onClick={() => void handleTranslate()}
        className={`inline-flex items-center gap-1.5 text-xs text-blue-600 dark:text-blue-400 hover:text-blue-800 dark:hover:text-blue-200 transition-colors hover:underline underline-offset-2 ${className}`}
        aria-label={t('common.translate', 'Traduire')}
        type="button"
      >
        <svg
          className="w-3.5 h-3.5 flex-shrink-0"
          fill="none"
          stroke="currentColor"
          viewBox="0 0 24 24"
          aria-hidden="true"
        >
          <path
            strokeLinecap="round"
            strokeLinejoin="round"
            strokeWidth={2}
            d="M3 5h12M9 3v2m1.048 9.5A18.022 18.022 0 016.412 9m6.088 9h7M11 21l5-10 5 10M12.751 5C11.783 10.77 8.07 15.61 3 18.129"
          />
        </svg>
        {!compact && t('common.translate', 'Traduire')}
      </button>
    );
  }

  if (state === 'error') {
    return (
      <span className={`inline-flex flex-col gap-0.5 ${className}`}>
        <span className="text-xs text-red-500 dark:text-red-400">
          {t('translation.failed', 'Échec')}{' '}
          <button
            onClick={handleRetry}
            className="underline hover:no-underline"
            type="button"
          >
            {t('translation.retry', 'Réessayer')}
          </button>
        </span>
      </span>
    );
  }

  if (state === 'loading') {
    return (
      <span
        role="status"
        aria-live="polite"
        className={`inline-flex items-center gap-1.5 text-xs text-gray-500 dark:text-gray-400 ${className}`}
      >
        <span
          className="w-3 h-3 border-2 border-blue-400 border-t-transparent rounded-full animate-spin"
          aria-hidden="true"
        />
        {t('common.translating', 'Traduction en cours...')}
      </span>
    );
  }

  // translated state
  return (
    <span className={`flex flex-col gap-1 ${className}`} aria-live="polite">
      {!showOriginal ? (
        <span dir={isRTLTarget ? 'rtl' : 'ltr'} className="text-sm">
          {translatedText}
        </span>
      ) : (
        <span className="text-sm">{text}</span>
      )}
      <span className="inline-flex items-center gap-2 flex-wrap">
        <span className="text-xs text-gray-400 dark:text-gray-500 italic">
          {t('common.auto_translated', 'Traduit automatiquement')}
        </span>
        <button
          onClick={() => setShowOriginal((v) => !v)}
          className="text-xs text-blue-500 dark:text-blue-400 hover:underline"
          type="button"
        >
          {showOriginal
            ? t('common.view_translated', 'Voir la traduction')
            : t('common.view_original', "Voir l'original")}
        </button>
      </span>
    </span>
  );
};

export default TranslateButton;

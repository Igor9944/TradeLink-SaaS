// ============================================================================
// TRADELINK V6.2 — TRANSLATION METRICS DASHBOARD (ADMIN ONLY)
// Real-time display of hybrid engine metrics from /api/v1/translation/metrics
// ============================================================================

import React, { useState, useEffect, useCallback } from 'react';
import { buildAuthHeaders } from '../../services/authTokenStorage';

interface TranslationMetrics {
  totalRequests: number;
  googleCloudRequests: number;
  geminiRequests: number;
  fallbackRequests: number;
  cacheHits: number;
  cacheMisses: number;
  cacheHitRatePct: number;
  googleCloudCharacters: number;
  geminiCharacters: number;
  totalCharacters: number;
  avgLatencyMs: number;
  errorsByProvider: Record<string, number>;
  estimatedCostUsd: number;
  engineVersion: string;
  quotaRemainingCharacters: number;
  database?: {
    totalTranslations: number;
    byLanguage: Array<{ targetLang: string; count: number }>;
    failedCount: number;
    pendingJobsCount: number;
  };
}

function StatCard({
  label,
  value,
  sub,
  highlight,
}: {
  label: string;
  value: string | number;
  sub?: string;
  highlight?: 'green' | 'orange' | 'red';
}) {
  const colorMap = {
    green: 'text-green-600 dark:text-green-400',
    orange: 'text-orange-500 dark:text-orange-400',
    red: 'text-red-600 dark:text-red-400',
  };
  const valueClass = highlight ? colorMap[highlight] : 'text-gray-900 dark:text-white';
  return (
    <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-4">
      <p className="text-xs text-gray-500 dark:text-gray-400 uppercase tracking-wide mb-1">{label}</p>
      <p className={`text-2xl font-bold ${valueClass}`}>{value}</p>
      {sub && <p className="text-xs text-gray-400 dark:text-gray-500 mt-0.5">{sub}</p>}
    </div>
  );
}

export const TranslationMetricsDashboard: React.FC = () => {
  const [metrics, setMetrics] = useState<TranslationMetrics | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const fetchMetrics = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/translation/metrics', {
        credentials: 'include',
        headers: buildAuthHeaders(),
      });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const data = await res.json() as { data: TranslationMetrics };
      setMetrics(data.data);
      setError(null);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void fetchMetrics();
    const interval = setInterval(() => void fetchMetrics(), 30_000);
    return () => clearInterval(interval);
  }, [fetchMetrics]);

  if (loading) {
    return (
      <div className="flex items-center justify-center py-12">
        <div className="w-8 h-8 border-4 border-blue-600 border-t-transparent rounded-full animate-spin" />
      </div>
    );
  }

  if (error || !metrics) {
    return (
      <div className="rounded-lg bg-red-50 dark:bg-red-900/20 border border-red-200 dark:border-red-800 p-4 text-red-700 dark:text-red-400 text-sm">
        Erreur de chargement des métriques : {error}
        <button
          onClick={() => { setLoading(true); void fetchMetrics(); }}
          className="ml-2 underline"
          type="button"
        >
          Réessayer
        </button>
      </div>
    );
  }

  const m = metrics;
  const total = m.googleCloudRequests + m.geminiRequests + m.fallbackRequests;

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
            Moteur de Traduction Hybride
          </h2>
          <p className="text-xs text-gray-400 dark:text-gray-500 font-mono">{m.engineVersion}</p>
        </div>
        <div className="flex gap-2 flex-wrap">
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${m.googleCloudRequests > 0 ? 'bg-blue-100 text-blue-800 dark:bg-blue-900/30 dark:text-blue-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${m.googleCloudRequests > 0 ? 'bg-blue-500' : 'bg-gray-400'}`} />
            Google Cloud Translation
          </span>
          <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-medium ${m.geminiRequests > 0 ? 'bg-purple-100 text-purple-800 dark:bg-purple-900/30 dark:text-purple-300' : 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400'}`}>
            <span className={`w-1.5 h-1.5 rounded-full ${m.geminiRequests > 0 ? 'bg-purple-500' : 'bg-gray-400'}`} />
            Google Gemini
          </span>
        </div>
      </div>

      {/* Key metrics */}
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <StatCard label="Requêtes totales" value={m.totalRequests.toLocaleString('fr-FR')} />
        <StatCard
          label="Taux de cache"
          value={`${m.cacheHitRatePct}%`}
          sub={`${m.cacheHits} hits / ${m.cacheMisses} miss`}
          highlight={m.cacheHitRatePct >= 50 ? 'green' : undefined}
        />
        <StatCard
          label="Coût estimé"
          value={`$${m.estimatedCostUsd.toFixed(4)}`}
          sub="Estimation — non contractuelle"
        />
        <StatCard label="Latence moy." value={`${m.avgLatencyMs} ms`} />
      </div>

      {/* Provider breakdown */}
      <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
        <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-4">
          Répartition par fournisseur
        </h3>
        <div className="space-y-3">
          {[
            { name: 'Google Cloud Translation', count: m.googleCloudRequests, chars: m.googleCloudCharacters, color: 'bg-blue-500' },
            { name: 'Google Gemini', count: m.geminiRequests, chars: m.geminiCharacters, color: 'bg-purple-500' },
            { name: 'Moteur de secours (regex)', count: m.fallbackRequests, chars: 0, color: 'bg-gray-400' },
          ].map((p) => {
            const pct = total > 0 ? Math.round((p.count / total) * 100) : 0;
            return (
              <div key={p.name} className="flex items-center gap-3">
                <span className={`w-2 h-2 rounded-full ${p.color} flex-shrink-0`} />
                <span className="text-sm text-gray-700 dark:text-gray-300 flex-1 min-w-0 truncate">{p.name}</span>
                <span className="text-xs text-gray-400 w-8 text-right">{pct}%</span>
                <span className="text-sm font-medium text-gray-900 dark:text-white w-16 text-right">{p.count.toLocaleString('fr-FR')}</span>
                {p.chars > 0 && (
                  <span className="text-xs text-gray-400 w-20 text-right">{(p.chars / 1000).toFixed(1)}K chars</span>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Database stats */}
      {m.database && (
        <div className="bg-white dark:bg-gray-800 rounded-xl border border-gray-200 dark:border-gray-700 p-5">
          <h3 className="text-sm font-semibold text-gray-700 dark:text-gray-300 mb-4">
            Base de données Prisma
          </h3>
          <div className="grid grid-cols-3 gap-4 text-center">
            <div>
              <p className="text-2xl font-bold text-gray-900 dark:text-white">{m.database.totalTranslations.toLocaleString('fr-FR')}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Persistées</p>
            </div>
            <div>
              <p className={`text-2xl font-bold ${m.database.pendingJobsCount > 0 ? 'text-orange-500' : 'text-gray-900 dark:text-white'}`}>{m.database.pendingJobsCount}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Jobs en attente</p>
            </div>
            <div>
              <p className={`text-2xl font-bold ${m.database.failedCount > 0 ? 'text-red-600' : 'text-gray-900 dark:text-white'}`}>{m.database.failedCount}</p>
              <p className="text-xs text-gray-500 dark:text-gray-400 mt-0.5">Erreurs</p>
            </div>
          </div>
          {m.database.byLanguage.length > 0 && (
            <div className="mt-4 flex gap-3 flex-wrap">
              {m.database.byLanguage.map((l) => (
                <span key={l.targetLang} className="inline-flex items-center gap-1.5 px-2.5 py-1 bg-gray-100 dark:bg-gray-700 rounded-full text-xs text-gray-700 dark:text-gray-300">
                  <span className="font-mono font-medium">{l.targetLang.toUpperCase()}</span>
                  <span className="text-gray-400">{l.count.toLocaleString('fr-FR')}</span>
                </span>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Errors */}
      {Object.keys(m.errorsByProvider).length > 0 && (
        <div className="bg-red-50 dark:bg-red-900/20 rounded-xl border border-red-200 dark:border-red-800 p-4">
          <h3 className="text-sm font-semibold text-red-700 dark:text-red-400 mb-2">Erreurs par fournisseur</h3>
          <div className="space-y-1">
            {Object.entries(m.errorsByProvider).map(([provider, count]) => (
              <div key={provider} className="flex justify-between text-sm text-red-600 dark:text-red-400">
                <span>{provider}</span>
                <span className="font-medium">{count}</span>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className="flex items-center justify-between pt-2">
        <p className="text-xs text-gray-400 dark:text-gray-500">Rafraîchissement automatique toutes les 30 s</p>
        <button
          onClick={() => { setLoading(true); void fetchMetrics(); }}
          className="text-xs text-blue-600 dark:text-blue-400 hover:underline"
          type="button"
        >
          ↻ Rafraîchir maintenant
        </button>
      </div>
    </div>
  );
};

export default TranslationMetricsDashboard;
